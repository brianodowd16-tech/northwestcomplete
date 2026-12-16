<?php
/**
 * Pre-audit questionnaire for paid clients (pre-audit.html?ref=REF&t=TOKEN).
 *   GET  ?ref=&t=   checks the link and returns any saved answers, to prefill the form
 *   POST JSON {ref, t, answers}   validates against pre-audit.json, saves
 *        data_dir/preaudit/{REF}.json and emails the team a readable summary
 * TOKEN is the first 20 hex characters of hash_hmac('sha256', REF, link_secret),
 * with admin_key as the fallback secret. The payment confirmation email uses the same formula.
 */
require __DIR__ . '/_lib.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET' && $method !== 'POST') {
    json_out(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

// Flood limit: 30 requests per visitor per hour.
$rateFile = sys_get_temp_dir() . '/nwc_preaudit_' . hash('sha256', $_SERVER['REMOTE_ADDR'] ?? 'unknown');
$now = time();
$recent = is_readable($rateFile)
    ? array_filter(array_map('intval', explode(',', (string) file_get_contents($rateFile))), fn ($t) => $t > $now - 3600)
    : [];
if (count($recent) >= 30) {
    json_out(['ok' => false, 'error' => 'Too many attempts. Please try again later.'], 429);
}
$recent[] = $now;
@file_put_contents($rateFile, implode(',', $recent), LOCK_EX);

$c = nwc_config();
$input = $method === 'POST' ? json_decode((string) file_get_contents('php://input'), true) : $_GET;
if (!is_array($input)) {
    json_out(['ok' => false, 'error' => 'Something went wrong sending the form. Please try again.'], 400);
}
$ref = strtoupper(one_line((string) ($input['ref'] ?? ''), 40));
$token = strtolower(one_line((string) ($input['t'] ?? ''), 64));

$secret = (string) (($c['link_secret'] ?? '') ?: $c['admin_key']);
$expected = $secret !== '' && valid_ref($ref) && strncmp($ref, 'AUDIT-', 6) === 0 ? substr(hash_hmac('sha256', $ref, $secret), 0, 20) : '';
if ($expected === '' || !hash_equals($expected, $token)) {
    json_out(['ok' => false, 'error' => "This link isn't valid. Please use the link in your booking confirmation email, or email {$c['notify_email']}."], 403);
}

$order = load_record($ref);
if ($order === null) {
    json_out(['ok' => false, 'error' => "We can't find this booking. Please email {$c['notify_email']} and quote $ref."], 404);
}
$paid = ($order['status'] ?? '') === 'paid';
$path = store_dir('preaudit') . '/' . $ref . '.json';
$saved = is_readable($path) ? json_decode((string) file_get_contents($path), true) : null;

if ($method === 'GET') {
    json_out([
        'ok'           => true,
        'ref'          => $ref,
        'paid'         => $paid,
        'submitted_at' => $saved['submitted_at'] ?? null,
        'updated_at'   => $saved['updated_at'] ?? null,
        'answers'      => $saved['answers'] ?? null,
        // Prefill from the booking when nothing is saved yet.
        'order'        => [
            'contact_name'  => (string) ($order['name'] ?? ''),
            'contact_email' => (string) ($order['email'] ?? ''),
            'contact_phone' => (string) ($order['phone'] ?? ''),
            'business'      => (string) ($order['business'] ?? ''),
        ],
    ]);
}

if (trim((string) ($input['website'] ?? '')) !== '') {
    json_out(['ok' => true]);
}
if (!$paid) {
    json_out(['ok' => false, 'error' => "We haven't received payment for $ref yet. If you've just paid, wait a minute and try again, or email {$c['notify_email']}."], 409);
}

$spec = json_decode((string) @file_get_contents(dirname(__DIR__) . '/pre-audit.json'), true);
if (!is_array($spec) || empty($spec['sections'])) {
    json_out(['ok' => false, 'error' => "Sorry, the form isn't available right now. Please email {$c['notify_email']}."], 500);
}

// Clean every answer against the spec; anything not in the spec is dropped.
$raw = is_array($input['answers'] ?? null) ? $input['answers'] : [];
$clean = fn ($v, int $max, bool $multi) => $multi
    ? mb_substr(trim(str_replace("\r", '', preg_replace('/\n{3,}/', "\n\n", (string) $v))), 0, $max)
    : one_line((string) $v, $max);
$answers = [];
$missing = [];
foreach ($spec['sections'] as $section) {
    foreach ($section['fields'] as $f) {
        $id = $f['id'];
        $v = $raw[$id] ?? '';
        if ($f['type'] === 'list') {
            $rows = [];
            foreach (array_slice(is_array($v) ? $v : [], 0, (int) ($f['max_rows'] ?? 40)) as $row) {
                $r = [];
                foreach ($f['columns'] as $col) {
                    $r[$col['id']] = is_array($row) ? $clean(is_scalar($row[$col['id']] ?? '') ? ($row[$col['id']] ?? '') : '', (int) ($col['max'] ?? 200), false) : '';
                }
                if (implode('', $r) !== '') {
                    $rows[] = $r;
                }
            }
            $v = $rows;
            $empty = !$rows;
        } else {
            $v = $clean(is_scalar($v) ? $v : '', (int) ($f['max'] ?? 200), $f['type'] === 'textarea');
            if ($f['type'] === 'select' && $v !== '' && !in_array($v, $f['options'], true)) {
                $v = '';
            }
            if ($f['type'] === 'email' && $v !== '' && !filter_var($v, FILTER_VALIDATE_EMAIL)) {
                json_out(['ok' => false, 'error' => "Please check the email address in \"{$f['label']}\".", 'field' => $id], 422);
            }
            $empty = $v === '';
        }
        if (!empty($f['required']) && $empty) {
            $missing[] = $f['label'];
        }
        $answers[$id] = $v;
    }
}
if ($missing) {
    json_out(['ok' => false, 'error' => 'Please fill in: ' . implode('; ', $missing) . '.', 'missing' => $missing], 422);
}

$first = $saved['submitted_at'] ?? null;
$record = [
    'ref'          => $ref,
    'submitted_at' => $first ?? gmdate('c'),
    'updated_at'   => gmdate('c'),
    'answers'      => $answers,
];
write_json($path, $record);

// A plain-text summary for the team, in the order of the form.
$body = ($first ? "Pre-audit questionnaire UPDATED" : "Pre-audit questionnaire received") . " for $ref.\n"
    . "Next: confirm the audit date with the client within one working day.\n";
foreach ($spec['sections'] as $section) {
    $body .= "\n== {$section['title']} ==\n";
    foreach ($section['fields'] as $f) {
        $v = $answers[$f['id']];
        if ($f['type'] === 'list') {
            $body .= $v ? '' : "(none listed)\n";
            foreach ($v as $n => $r) {
                $body .= ($n + 1) . '. ' . implode(' | ', array_map(fn ($col) => $col['label'] . ': ' . ($r[$col['id']] !== '' ? $r[$col['id']] : '-'), $f['columns'])) . "\n";
            }
        } else {
            $body .= $f['label'] . "\n  " . ($v !== '' ? str_replace("\n", "\n  ", $v) : '-') . "\n";
        }
    }
}
$body .= "\nOrder: {$order['name']} <{$order['email']}>, paid " . ($order['paid_at'] ?? '?') . "\n";
$replyTo = sprintf('"%s" <%s>', str_replace(['"', '\\', '<', '>'], '', $answers['contact_name']), $answers['contact_email']);
$subject = ($first ? 'Updated pre-audit: ' : 'Pre-audit: ') . "{$answers['business']} ({$answers['country']}) $ref";
try {
    $mailed = send_mail($c['notify_email'], $subject, $body, $replyTo);
} catch (Throwable $e) {
    $mailed = false;
}
if (!$mailed) {
    error_log("NWC pre-audit team email failed for $ref");
}

json_out(['ok' => true, 'submitted_at' => $record['submitted_at'], 'updated_at' => $record['updated_at']]);

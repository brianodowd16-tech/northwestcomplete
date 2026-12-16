<?php
/**
 * Setup questionnaire for new service plans (plan-setup.html?ref=PLAN-...&t=TOKEN).
 *   GET  ?ref=&t=   checks the link and returns the tier, any saved answers and a prefill
 *                   (from the plan, and from the client's pre-audit answers if we have them)
 *   POST JSON {ref, t, answers}   validates against plan-setup.json (only the fields for the
 *        plan's tier), saves data_dir/plan-setup/{REF}.json and emails the team a summary
 * TOKEN is preaudit_token(REF), the same signed-link formula as the pre-audit questionnaire.
 */
require __DIR__ . '/plans-lib.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET' && $method !== 'POST') {
    json_out(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

// Flood limit: 30 requests per visitor per hour.
$rateFile = sys_get_temp_dir() . '/nwc_plansetup_' . hash('sha256', $_SERVER['REMOTE_ADDR'] ?? 'unknown');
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
if (link_secret() === '' || !plan_valid_ref($ref) || !hash_equals(preaudit_token($ref), $token)) {
    json_out(['ok' => false, 'error' => "This link isn't valid. Please use the link in your welcome email, or email {$c['notify_email']}."], 403);
}
$plan = plan_load($ref);
if ($plan === null) {
    json_out(['ok' => false, 'error' => "We can't find this plan yet. If you've just paid, wait a minute and refresh, or email {$c['notify_email']} and quote $ref."], 404);
}

$spec = plan_setup_spec();
if (empty($spec['sections'])) {
    json_out(['ok' => false, 'error' => "Sorry, the form isn't available right now. Please email {$c['notify_email']}."], 500);
}
$tier = (string) $plan['tier_id'];
$forTier = fn (array $f) => empty($f['tiers']) || in_array($tier, $f['tiers'], true);
$saved = plan_setup_answers($ref);

if ($method === 'GET') {
    // Prefill: the plan's contact details, the systems for this tier, and the pre-audit answers.
    $pre = [];
    $auditRef = plan_audit_ref($plan);
    if ($auditRef !== '' && preg_match('/^AUDIT-\d{8}-[A-F0-9]{6}$/', $auditRef)) {
        $p = json_decode((string) @file_get_contents(store_dir('preaudit') . '/' . $auditRef . '.json'), true);
        $pre = is_array($p['answers'] ?? null) ? $p['answers'] : [];
    }
    $rows = [];
    foreach (plan_setup_spec()['includes'][$tier] ?? ['core'] as $block) {
        foreach ((array) ($spec['access_rows'][$block] ?? []) as $system) {
            $rows[] = ['system' => $system, 'admin' => '', 'notes' => ''];
        }
    }
    $software = array_values(array_filter(array_map(
        fn ($r) => trim((string) ($r['name'] ?? '')) . (trim((string) ($r['use'] ?? '')) !== '' ? ' (' . trim((string) $r['use']) . ')' : ''),
        is_array($pre['software_list'] ?? null) ? $pre['software_list'] : []
    ), fn ($s) => $s !== '' && $s[0] !== '('));
    $prefill = array_filter([
        'contact_name'   => (string) ($pre['contact_name'] ?? $plan['name']),
        'contact_email'  => (string) ($pre['contact_email'] ?? $plan['email']),
        'contact_phone'  => (string) ($pre['contact_phone'] ?? $plan['phone']),
        'systems_in_use' => implode("\n", $software),
        'connect_first'  => $forTier(['tiers' => ['growth', 'platinum', 'platinum-plus']]) ? (string) ($pre['retyping'] ?? '') : '',
        'quiet_periods'  => (string) ($pre['hours'] ?? ''),
        'timezone'       => (string) ($pre['timezone'] ?? ''),
    ], fn ($v) => $v !== '');
    $prefill['access'] = $rows;
    json_out([
        'ok'           => true,
        'ref'          => $ref,
        'tier_id'      => $tier,
        'tier_name'    => (string) $plan['tier_name'],
        'business'     => (string) $plan['business'],
        'submitted_at' => $saved['submitted_at'] ?? null,
        'updated_at'   => $saved['updated_at'] ?? null,
        'answers'      => $saved['answers'] ?? null,
        'prefill'      => $prefill,
    ]);
}

if (trim((string) ($input['website'] ?? '')) !== '') {
    json_out(['ok' => true]);
}

// Clean every answer against the spec; fields not in the spec or not for this tier are dropped.
$raw = is_array($input['answers'] ?? null) ? $input['answers'] : [];
$clean = fn ($v, int $max, bool $multi) => $multi
    ? mb_substr(trim(str_replace("\r", '', preg_replace('/\n{3,}/', "\n\n", (string) $v))), 0, $max)
    : one_line((string) $v, $max);
$answers = [];
$missing = [];
$sections = [];
foreach ($spec['sections'] as $section) {
    $section['fields'] = array_values(array_filter($section['fields'], $forTier));
    $sections[] = $section;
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
    'tier_id'      => $tier,
    'submitted_at' => $first ?? gmdate('c'),
    'updated_at'   => gmdate('c'),
    'answers'      => $answers,
];
write_json(store_dir('plan-setup') . '/' . $ref . '.json', $record);
try {
    plan_locked($ref, function (?array $p) use ($record) {
        if ($p === null) {
            return null;
        }
        $p['setup_submitted_at'] = $p['setup_submitted_at'] ?? $record['submitted_at'];
        if (($record['answers']['billing_email'] ?? '') !== '') {
            $p['billing_email'] = $record['answers']['billing_email'];
        }
        return $p;
    });
} catch (Throwable $e) {
    error_log("NWC plan-setup could not update plan $ref: " . $e->getMessage());
}

// A plain-text summary for the team, in the order of the form.
$body = ($first ? 'Setup questionnaire UPDATED' : 'Setup questionnaire received') . " for {$plan['tier_name']} plan $ref.\n"
    . "Next: Ibrahim books the kick-off call and arranges the admin access below. Never accept passwords by email.\n";
foreach ($sections as $section) {
    if (!$section['fields']) {
        continue;
    }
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
$body .= "\nPlan: {$plan['name']} <{$plan['email']}>, " . ($plan['business'] ?: '-') . ", started {$plan['start_date']}\n";
try {
    $mailed = plan_team_mail($plan, $first ? 'Updated plan setup' : 'Plan setup answers', $body);
} catch (Throwable $e) {
    $mailed = false;
}
if (!$mailed) {
    error_log("NWC plan-setup team email failed for $ref");
}

json_out(['ok' => true, 'submitted_at' => $record['submitted_at'], 'updated_at' => $record['updated_at']]);

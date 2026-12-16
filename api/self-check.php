<?php
/**
 * Systems self-check: receives the 10 answers and contact details from self-check.html,
 * re-scores them on the server, then runs each step independently:
 * (The visitor's email is in their chosen language: en, de, fr, es or it. The team email stays in English.)
 *   1. saves the lead (shown in the admin dashboard)
 *   2. emails the visitor their score, the fix for every gap, the checklist and next steps
 *   3. alerts the team, marked HOT for scores of 0-5
 *   4. adds the contact and a lead to Odoo CRM (if configured)
 *   5. posts a signed "selfcheck.completed" event to the automation webhook (if configured)
 * A failing step never blocks the others.
 */
require __DIR__ . '/_lib.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_out(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

// Bots fill the hidden field; pretend success.
if (trim((string) ($_POST['website'] ?? '')) !== '') {
    json_out(['ok' => true]);
}

// Flood limit: 10 submissions per visitor per hour.
$rateFile = sys_get_temp_dir() . '/nwc_selfcheck_' . hash('sha256', $_SERVER['REMOTE_ADDR'] ?? 'unknown');
$now = time();
$recent = is_readable($rateFile)
    ? array_filter(array_map('intval', explode(',', (string) file_get_contents($rateFile))), fn ($t) => $t > $now - 3600)
    : [];
if (count($recent) >= 10) {
    json_out(['ok' => false, 'error' => 'Too many attempts. Please try again later.'], 429);
}
$recent[] = $now;
@file_put_contents($rateFile, implode(',', $recent), LOCK_EX);

$name     = one_line((string) ($_POST['name'] ?? ''), 120);
$email    = one_line((string) ($_POST['email'] ?? ''), 200);
$business = one_line((string) ($_POST['business'] ?? ''), 160);
$country  = one_line((string) ($_POST['country'] ?? ''), 80);
$phone    = one_line((string) ($_POST['phone'] ?? ''), 40);
$source   = clean_source((string) ($_POST['source'] ?? 'direct'));
$answers  = strtolower((string) ($_POST['answers'] ?? ''));
$lang     = strtolower(trim((string) ($_POST['lang'] ?? 'en')));
if (!in_array($lang, ['en', 'de', 'fr', 'es', 'it'], true)) {
    $lang = 'en';
}

// English drives scoring, the team email and the CRM; $local is the visitor's language.
$spec = json_decode((string) @file_get_contents(dirname(__DIR__) . '/self-check.json'), true);
$questions = $spec['questions'] ?? [];
$bands = $spec['bands'] ?? [];
$local = $spec;
if ($lang !== 'en') {
    $tr = json_decode((string) @file_get_contents(dirname(__DIR__) . "/self-check.$lang.json"), true);
    if (is_array($tr) && count($tr['questions'] ?? []) === count($questions) && count($tr['bands'] ?? []) === count($bands)) {
        $tr['ui'] = array_merge($spec['ui'] ?? [], (array) ($tr['ui'] ?? []));
        $local = $tr;
    } else {
        $lang = 'en';
    }
}
$langName = ['en' => 'English', 'de' => 'German', 'fr' => 'French', 'es' => 'Spanish', 'it' => 'Italian'][$lang];

if ($name === '' || $business === '' || $country === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    json_out(['ok' => false, 'error' => 'Please give your name, a valid email, your business and country.'], 422);
}
if (($_POST['consent'] ?? '') !== '1') {
    json_out(['ok' => false, 'error' => 'Please tick the box so we can email your results.'], 422);
}
if (!$questions || !preg_match('/^[yn]{' . count($questions) . '}$/', $answers)) {
    json_out(['ok' => false, 'error' => 'Please answer all the questions first.'], 422);
}

$score = substr_count($answers, 'y');
$band = $local['bands'][count($bands) - 1] ?? ['title' => '', 'next' => ''];
foreach ($bands as $i => $b) {
    if ($score >= (int) $b['min']) {
        $band = $local['bands'][$i];
        break;
    }
}
$gaps = [];
$localGaps = [];
foreach ($questions as $i => $q) {
    if ($answers[$i] === 'n') {
        $gaps[] = $q;
        $localGaps[] = $local['questions'][$i];
    }
}
$hot = $score <= 5;
$c = nwc_config();
$site = rtrim($c['site_url'], '/');
$gapList = $gaps ? implode(', ', array_column($gaps, 'area')) : 'none';

$lead = [
    'type'     => 'self-check',
    'name'     => $name,
    'email'    => $email,
    'business' => $business,
    'country'  => $country,
    'phone'    => $phone,
    'service'  => "Self-check $score/10" . ($hot ? ' (HOT)' : ''),
    'source'   => $source,
    'message'  => "Score $score/10. Gaps: $gapList. Country: $country. Language: $langName.",
    'score'    => $score,
    'answers'  => $answers,
    'lang'     => $lang,
    // The generic enquiry nudge doesn't fit self-check leads: they already got a full results email.
    'nudged_at' => gmdate('c'),
];

$steps = [];
$run = function (string $label, callable $fn) use (&$steps) {
    try {
        $steps[$label] = $fn();
    } catch (Throwable $e) {
        error_log("NWC self-check $label failed: " . $e->getMessage());
        $steps[$label] = 'failed: ' . mb_substr($e->getMessage(), 0, 200);
    }
};

$run('lead', function () use (&$lead) {
    $lead['ref'] = save_lead($lead);
    return $lead['ref'];
});

$run('client_email', function () use ($lead, $score, $band, $localGaps, $local, $lang, $site, $c) {
    $t = fn (string $key, array $vars = []) => strtr((string) ($local['ui'][$key] ?? ''), $vars);
    $book = $site . '/book-audit.html?utm_source=selfcheck&utm_medium=email&utm_campaign=selfcheck';
    $lines = $t('email_greeting', ['{name}' => first_name($lead['name'])]) . "\n\n"
        . $t('email_score', ['{score}' => $score]) . "\n\n"
        . $band['title'] . "\n" . $band['next'] . "\n\n";
    if ($localGaps) {
        $lines .= $t('email_where') . "\n\n";
        foreach ($localGaps as $n => $g) {
            $lines .= ($n + 1) . ". {$g['area']}" . ($lang === 'fr' ? "\u{a0}: " : ': ') . "{$g['fix']}\n\n";
        }
    }
    $lines .= $t('email_checklist', ['{url}' => "$site/assets/systems-self-check.pdf"]) . "\n\n"
        . ($c['booking_url'] !== ''
            ? $t('email_call_link', ['{url}' => $c['booking_url']])
            : $t('email_call_reply')) . "\n"
        . $t('email_audit', ['{url}' => $book]) . "\n"
        . "\nBrían O'Dowd\nFounder & CEO, Northwest Complete\n$site\n\n" . $t('email_stop') . "\n";
    return send_personal($lead['email'], $t('email_subject', ['{score}' => $score]), $lines) ? 'sent' : 'failed';
});

$run('team_email', function () use ($lead, $score, $gapList, $hot, $langName, $c) {
    $body = ($hot ? "HOT LEAD: call within the hour.\n\n" : "New self-check lead.\n\n")
        . "Score:     $score/10\n"
        . "Gaps:      $gapList\n\n"
        . "Name:      {$lead['name']}\n"
        . "Business:  {$lead['business']}\n"
        . "Country:   {$lead['country']}\n"
        . "Language:  $langName (results emailed in this language)\n"
        . "Email:     {$lead['email']}\n"
        . "Phone:     " . ($lead['phone'] ?: '-') . "\n"
        . "Source:    {$lead['source']}\n";
    $replyTo = sprintf('"%s" <%s>', str_replace(['"', '\\', '<', '>'], '', $lead['name']), $lead['email']);
    $subject = ($hot ? 'HOT ' : '') . "Self-check $score/10: {$lead['name']} - {$lead['business']} ({$lead['country']})";
    return send_mail($c['notify_email'], $subject, $body, $replyTo) ? 'sent' : 'failed';
});

$run('odoo', fn () => odoo_enabled()
    ? odoo_record_lead($lead['name'], $lead['email'], $lead['business'], $lead['service'], $lead['message'] . ($lead['phone'] ? "\nPhone: {$lead['phone']}" : ''), $lead['source'])
    : 'not configured');

$run('webhook', function () use ($lead, $score, $gaps, $hot, $c) {
    if ($c['automation_webhook_url'] === '') {
        return 'not configured';
    }
    $payload = json_encode([
        'event'    => 'selfcheck.completed',
        'score'    => $score,
        'hot'      => $hot,
        'gaps'     => array_column($gaps, 'area'),
        'customer' => array_intersect_key($lead, array_flip(['name', 'email', 'business', 'country', 'phone', 'source', 'lang'])),
        'at'       => gmdate('c'),
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $ts = (string) time();
    $headers = ['Content-Type: application/json', 'X-NWC-Timestamp: ' . $ts];
    if ($c['automation_webhook_secret'] !== '') {
        $headers[] = 'X-NWC-Signature: sha256=' . hash_hmac('sha256', $ts . '.' . $payload, $c['automation_webhook_secret']);
    }
    $ch = curl_init($c['automation_webhook_url']);
    curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $payload, CURLOPT_HTTPHEADER => $headers,
        CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10]);
    curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    return $status >= 200 && $status < 300 ? 'sent' : "failed (HTTP $status)";
});

if (isset($lead['ref'])) {
    $lead['automation'] = $steps;
    $run('lead_update', fn () => update_lead($lead) ?? 'saved');
}
track_event('lead_created', $source);

json_out(['ok' => true, 'score' => $score]);

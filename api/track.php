<?php
/**
 * Anonymous funnel counters (page views, button clicks, challenge picks).
 * No cookies, no IP addresses and no personal data are stored: only a daily
 * count per event and campaign source, shown in the admin dashboard.
 */
require __DIR__ . '/_lib.php';

header('Cache-Control: no-store');
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    exit;
}

$event = (string) ($_POST['e'] ?? '');
$source = (string) ($_POST['s'] ?? 'direct');

// Crude flood limit per visitor, kept in the server's temp folder.
$rateFile = sys_get_temp_dir() . '/nwc_track_' . hash('sha256', $_SERVER['REMOTE_ADDR'] ?? 'unknown');
$now = time();
$recent = is_readable($rateFile)
    ? array_filter(array_map('intval', explode(',', (string) file_get_contents($rateFile))), fn ($t) => $t > $now - 3600)
    : [];
if (count($recent) < 200) {
    $recent[] = $now;
    @file_put_contents($rateFile, implode(',', $recent), LOCK_EX);
    track_event($event, $source);
}
http_response_code(204);

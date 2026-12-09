<?php
// GET /api/schedule?key=<owner_key> – owner's view of upcoming bookings and members.
declare(strict_types=1);
require __DIR__ . '/_lib/lib.php';
$key = cfg()['owner_key'];
if (!$key || !hash_equals($key, (string) ($_GET['key'] ?? ''))) { http_response_code(404); exit('Not found'); }

$contact = fn($c) => esc($c['name'] ?? '') . '<br><a href="tel:' . esc($c['phone'] ?? '') . '">' . esc($c['phone'] ?? '') . '</a> <a href="mailto:' . esc($c['email'] ?? '') . '">' . esc($c['email'] ?? '') . '</a>';
$byDay = [];
foreach (upcoming_bookings(today()) as $b) $byDay[$b['day']][] = $b;
$members = array_filter(all_members(), fn($m) => $m['status'] !== 'ended');

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Schedule</title>'
  . '<style>body{font:15px/1.45 system-ui,sans-serif;margin:0 auto;max-width:760px;padding:16px;color:#111}h2{font-size:20px;margin:28px 0 4px}h3{font-size:15px;margin:20px 0 4px;border-bottom:2px solid #111;padding-bottom:4px}h3 span{float:right;color:#666;font-weight:400}table{width:100%;border-collapse:collapse}td{padding:7px 4px;border-bottom:1px solid #ddd;vertical-align:top;width:50%}small{color:#666}a{color:#111}</style></head><body><h2>Bookings</h2>';
if (!$byDay) echo '<p>None yet.</p>';
foreach ($byDay as $day => $list) {
  echo '<h3>' . esc(day_label($day)) . ' <span>' . count($list) . '</span></h3><table>';
  foreach ($list as $b) echo '<tr><td>' . esc($b['service']) . '<br><small>' . ($b['kind'] === 'membership' ? 'Member' : '€' . esc($b['paid']) . ($b['kind'] === 'deposit' ? ' deposit' : '')) . (($b['mode'] ?? '') === 'test' ? ' · test' : '') . '</small></td><td>' . $contact($b['customer'] ?? []) . '</td></tr>';
  echo '</table>';
}
echo '<h2>Members (' . count($members) . ')</h2><table>';
if (!$members) echo '<tr><td>None yet.</td></tr>';
foreach ($members as $m) echo '<tr><td>' . esc(find_plan($m['plan'])['name'] ?? '') . '<br><small>' . esc($m['status']) . ' · renews ' . esc(substr($m['nextChargeAt'], 0, 10)) . '</small></td><td>' . $contact($m['customer'] ?? []) . '</td></tr>';
echo '</table></body></html>';

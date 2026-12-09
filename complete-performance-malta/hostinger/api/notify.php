<?php
// POST /api/mypos/notify – myPOS IPCPurchaseNotify: the only trusted proof of payment.
// Must answer exactly "OK"; anything else makes myPOS cancel the transaction.
declare(strict_types=1);
require __DIR__ . '/_lib/lib.php';

function check_notification(array $pairs, array $m): array {
  if (!verify_callback($pairs, $m['publicCert'])) return ['ok' => false, 'reason' => 'bad signature'];
  $d = [];
  foreach ($pairs as [$k, $v]) $d[$k] = $v;
  if (($d['SID'] ?? '') !== $m['sid']) return ['ok' => false, 'reason' => 'wrong store'];
  if (($d['IPCmethod'] ?? '') !== 'IPCPurchaseNotify') return ['ok' => true, 'd' => $d, 'ignored' => true];
  if (str_starts_with((string) ($d['OrderID'] ?? ''), biz('orderPrefix') . '-REN-')) return ['ok' => true, 'd' => $d, 'ignored' => true];
  if (($d['Currency'] ?? '') !== cat()['currency']) return ['ok' => false, 'reason' => 'wrong currency'];
  $o = parse_order_id($d['OrderID'] ?? '');
  if (!$o) return ['ok' => false, 'reason' => 'unknown order'];
  $expected = $o['type'] === 'membership' ? plan_price($o['plan'], $o['cars'], $o['billing'], $o['invited'])['charge'] : $o['service']['payNow'];
  if (money($d['Amount'] ?? 0) !== money($expected)) return ['ok' => false, 'reason' => 'amount mismatch'];
  if ($o['type'] === 'membership' && empty($d['CardToken'])) return ['ok' => false, 'reason' => 'card not stored'];
  return ['ok' => true, 'd' => $d, 'order' => $o];
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') text_out('Method not allowed', 405);
try { $m = mypos(); } catch (Throwable $e) { logline('myPOS config: ' . $e->getMessage()); text_out('CONFIG ERROR', 500); }

$r = check_notification(read_pairs(), $m);
if (!$r['ok']) { logline('notify REJECTED: ' . $r['reason']); text_out('INVALID', 400); }
if (!empty($r['ignored'])) text_out('OK');

$d = $r['d']; $o = $r['order']; $c = customer_from($d);
$test = $m['mode'] === 'test' ? "TEST MODE: no real money.\n\n" : '';

if ($o['type'] === 'membership') {
  $status = with_lock('m-' . $o['memberId'], function () use ($o, $d, $m) {
    if (get_member($o['memberId'])) return 'duplicate';
    save_member(new_member($o, $o['plan'], $d, $o['inviter'], $m['mode']));
    if ($o['inviter']) reward_inviter($o['inviter']);
    return 'saved';
  });
  if ($status === 'duplicate') text_out('OK');
  $terms = $o['cars'] . ' car' . ($o['cars'] > 1 ? 's' : '') . ', ' . ($o['billing'] === 'year' ? 'annual' : 'monthly');
  logline("MEMBER {$o['memberId']} {$o['plan']['name']} $terms {$d['Amount']} ({$m['mode']})");
  send_email("New member: {$o['plan']['name']}, {$c['name']}",
    "{$test}Plan:      {$o['plan']['name']}, $terms\nPaid:      €{$d['Amount']}\nMember:    {$c['name']}\nEmail:     {$c['email']}\nPhone:     {$c['phone']}\nInvited:   " . ($o['inviter'] ? 'yes' : 'no') . "\nReference: {$d['OrderID']}");
  if ($c['email']) send_email("Your {$o['plan']['name']} membership",
    "Welcome to Complete Performance.\n\nYour membership:\n" . member_url($o['memberId']) . "\n\nInvite a friend (half their first month, a full valet for you):\n" . invite_url($o['memberId']) . "\n\n" . biz('phoneDisplay'), $c['email']);
  text_out('OK');
}

$service = $o['service']; $day = $o['day'];
$status = with_lock('b-' . $service['group'], function () use ($service, $day, $d, $c, $m) {
  $rel = booking_rel($service['group'], $day, $d['OrderID']);
  if (read_json($rel)) return 'duplicate';
  if (is_full(booked_counts($service['group']), $service['group'], $day)) return 'full';
  write_json($rel, ['id' => $d['OrderID'], 'service' => $service['name'], 'day' => $day, 'paid' => $d['Amount'], 'kind' => $service['kind'],
    'customer' => $c, 'trnref' => $d['IPC_Trnref'] ?? '', 'createdAt' => now_iso(), 'mode' => $m['mode']]);
  return 'saved';
});
if ($status === 'full') { logline("notify REJECTED {$d['OrderID']}: $day is full"); text_out('FULL', 409); }
if ($status === 'duplicate') text_out('OK');
logline("BOOKED {$d['OrderID']} {$service['name']} $day {$d['Amount']} ({$m['mode']})");
send_email("New booking: {$service['name']}, " . day_label($day),
  "{$test}Service:   {$service['name']}\nDrop-off:  " . day_label($day) . "\nPaid:      €{$d['Amount']}" . ($service['kind'] === 'deposit' ? ' deposit' : '') . "\nCustomer:  {$c['name']}\nEmail:     {$c['email']}\nPhone:     {$c['phone']}\nReference: {$d['OrderID']}");
text_out('OK');

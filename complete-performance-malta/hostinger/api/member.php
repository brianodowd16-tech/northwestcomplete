<?php
// Member actions, identified by the signed link token (m):
//   GET  /api/member?m=…                        plan, services left this month, bookings, bookable days
//   POST /api/member/book    {m, service, day}   book an included service (no payment)
//   POST /api/member/cancel  {m}                 stop billing; stays active until the paid period ends
//   POST /api/member/delete  {m}                 delete the membership and personal data now
declare(strict_types=1);
define('CP_NO_DISPATCH', true);
require __DIR__ . '/availability.php';   // days_for()
cors();

function member_view(array $m): array {
  $plan = find_plan($m['plan']);
  $credits = [];
  foreach ($m['credits'] as $id => $left) $credits[] = ['id' => $id, 'name' => find_service($id)['name'] ?? $id, 'left' => $left, 'of' => $m['includes'][$id] ?? 0];
  $t = today();
  $bookings = array_values(array_map(fn($b) => $b + ['label' => day_label($b['day'])], array_filter($m['bookings'] ?? [], fn($b) => $b['day'] >= $t)));
  return ['plan' => ['id' => $plan['id'], 'name' => $plan['name']], 'cars' => $m['cars'], 'billing' => $m['billing'], 'recurring' => $m['recurring'],
    'referrals' => $m['referrals'] ?? 0, 'invite' => $m['status'] === 'active' ? invite_url($m['id']) : null, 'status' => $m['status'],
    'name' => $m['customer']['name'] ?? '', 'cardLast4' => $m['cardLast4'], 'renews' => substr($m['nextChargeAt'], 0, 10),
    'credits' => $credits, 'bookings' => $bookings];
}

$b = ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST' ? json_body() : [];
$id = id_from_token('member', $b['m'] ?? ($_GET['m'] ?? ''));
if (!$id) json_out(['error' => 'Membership link not recognised.'], 404);
$action = $_GET['action'] ?? '';
$post = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST';

with_lock("m-$id", function () use ($id, $action, $post, $b) {
  $m = get_member($id);
  if (!$m) {
    if (read_json("deleted/$id.json")) json_out(['error' => 'deleted'], 410);
    json_out(['error' => 'pending'], 404);   // payment confirmation not processed yet
  }

  if (!$post && $action === '') {
    $days = [];
    foreach (array_keys($m['credits']) as $sid) if ($s = find_service($sid)) $days[$sid] = days_for($s);
    json_out(member_view($m) + ['days' => $days]);
  }

  if ($post && $action === 'book') {
    $s = find_service($b['service'] ?? null);
    $day = (string) ($b['day'] ?? '');
    if (!$s) json_out(['error' => 'Unknown service.'], 422);
    if (!in_array($day, bookable_days(), true)) json_out(['error' => 'That day can’t be booked.'], 422);
    if (!in_array($m['status'], ['active', 'cancelled'], true)) json_out(['error' => 'Membership not active.'], 422);
    if (($m['credits'][$s['id']] ?? 0) <= 0) json_out(['error' => 'No ' . strtolower($s['name']) . ' left this month.'], 422);
    $err = with_lock('b-' . $s['group'], function () use (&$m, $s, $day) {
      if (is_full(booked_counts($s['group']), $s['group'], $day)) return 'That day is fully booked. Please pick another.';
      $bid = new_order_id('MEM', $m['id'], str_replace('-', '', $day));
      write_json(booking_rel($s['group'], $day, $bid), ['id' => $bid, 'service' => $s['name'], 'day' => $day, 'paid' => '0.00', 'kind' => 'membership',
        'member' => $m['id'], 'customer' => $m['customer'], 'createdAt' => now_iso(), 'mode' => $m['mode'] ?? 'test']);
      $m['credits'][$s['id']] -= 1;
      $m['bookings'][] = ['id' => $bid, 'service' => $s['name'], 'serviceId' => $s['id'], 'day' => $day];
      save_member($m);
      return null;
    });
    if ($err) json_out(['error' => $err], 422);
    send_email("Member booking: {$s['name']}, " . day_label($day),
      "Member:  {$m['customer']['name']} (" . find_plan($m['plan'])['name'] . ")\nEmail:   {$m['customer']['email']}\nPhone:   {$m['customer']['phone']}\nService: {$s['name']}\nDay:     " . day_label($day));
    json_out(member_view($m));
  }

  if ($post && $action === 'cancel') {
    if (in_array($m['status'], ['active', 'past_due'], true)) {
      $m['status'] = $m['status'] === 'active' ? 'cancelled' : 'ended';
      save_member($m);
      send_email("Membership cancelled: {$m['customer']['name']}", find_plan($m['plan'])['name'] . ', ends ' . substr($m['nextChargeAt'], 0, 10) . '.');
    }
    json_out(member_view($m));
  }

  if ($post && $action === 'delete') {
    // Remove upcoming bookings, the stored card and all contact details. A record of
    // payments (amounts and myPOS references only) is kept for the accounts.
    foreach ($m['bookings'] ?? [] as $bk) {
      $s = find_service($bk['serviceId'] ?? '') ?? (array_values(array_filter(cat()['services'], fn($x) => $x['name'] === $bk['service']))[0] ?? null);
      if ($s && is_file($f = data_path(booking_rel($s['group'], $bk['day'], $bk['id'])))) unlink($f);
    }
    write_json("deleted/$id.json", ['id' => $id, 'plan' => $m['plan'], 'payments' => $m['payments'], 'deletedAt' => now_iso()]);
    unlink(data_path('m/' . safe_key($id) . '.json'));
    send_email('Member deleted their account', "A " . find_plan($m['plan'])['name'] . " member deleted their account in the app. Billing has stopped and their details were erased.");
    json_out(['deleted' => true]);
  }

  json_out(['error' => 'Not found'], 404);
});

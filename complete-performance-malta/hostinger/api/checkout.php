<?php
// POST /api/checkout  {service, day} or {plan, cars, billing, invite}  → signed myPOS form (JSON, for the website)
// GET  /api/pay?...same fields...&app=1                              → page that posts the form to myPOS (for the iOS app)
declare(strict_types=1);
require __DIR__ . '/_lib/lib.php';
cors();

function validate_order(array $b): array {
  if (isset($b['plan'])) {
    $plan = find_plan($b['plan']);
    if (!$plan) return ['error' => 'Unknown membership.'];
    $cars = filter_var($b['cars'] ?? 1, FILTER_VALIDATE_INT);
    $max = cat()['maxCars'];
    if ($cars === false || $cars < 1 || $cars > $max) return ['error' => "1 to $max cars. For more, call us."];
    $billing = ($b['billing'] ?? '') === 'year' ? 'year' : 'month';
    $inviter = !empty($b['invite']) ? valid_inviter($b['invite']) : null;
    $price = plan_price($plan, $cars, $billing, (bool) $inviter);
    $terms = $cars . ' car' . ($cars > 1 ? 's' : '') . ', ' . ($billing === 'year' ? 'annual' : 'monthly');
    return [
      'orderId' => new_order_id('SUB', $plan['id'], new_member_id(), $cars . ($billing === 'year' ? 'Y' : 'M'), $inviter ?? 'X'),
      'amount' => $price['charge'], 'item' => "{$plan['name']} membership, $terms",
      'note' => "{$plan['name']} membership, $terms" . ($inviter ? ', invited' : ''), 'storeCard' => true,
    ];
  }
  $service = find_service($b['service'] ?? null);
  if (!$service) return ['error' => 'Unknown service.'];
  $day = (string) ($b['day'] ?? '');
  if (!in_array($day, bookable_days(), true)) return ['error' => 'That day can’t be booked. Please pick another.'];
  if (is_full(booked_counts($service['group']), $service['group'], $day)) return ['error' => 'That day has just been booked up. Please pick another.'];
  $label = $service['kind'] === 'deposit' ? "{$service['name']} (deposit)" : $service['name'];
  return ['orderId' => new_order_id($service['id'], str_replace('-', '', $day)), 'amount' => $service['payNow'],
    'item' => $label, 'note' => "$label, drop-off " . day_label($day), 'storeCard' => false];
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if (!defined('CP_NO_DISPATCH')) {
  $app = $method === 'GET';
  $body = $app ? $_GET : json_body();
  if ($method !== 'POST' && !$app) json_out(['error' => 'Method not allowed'], 405);
  $order = validate_order($body);
  $fail = function (string $msg, int $code) use ($app) {
    if (!$app) json_out(['error' => $msg], $code);
    http_response_code($code);
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:17px system-ui;background:#0c0c0c;color:#efe9df;padding:40px 24px">'
      . '<p>' . esc($msg) . '</p><p><a style="color:#c6a15b" href="' . esc(cfg()['app_scheme']) . '://home">Back to the app</a></p>';
    exit;
  };
  if (isset($order['error'])) $fail($order['error'], 422);
  try { $m = mypos(); } catch (Throwable $e) { logline('myPOS config: ' . $e->getMessage()); $fail('Online payment is unavailable right now. Please call us.', 503); }

  $base = site_url();
  $q = $app ? '?app=1' : '';
  $fields = build_purchase($m, $order + ['urls' => [
    'ok' => "$base/api/mypos/return/ok$q", 'cancel' => "$base/api/mypos/return/cancel$q", 'notify' => "$base/api/mypos/notify",
  ]]);
  logline("checkout {$order['orderId']} " . money($order['amount']) . " ({$m['mode']})" . ($app ? ' app' : ''));

  if (!$app) json_out(['action' => $m['url'], 'fields' => $fields, 'orderId' => $order['orderId'], 'amount' => money($order['amount']), 'mode' => $m['mode']]);

  header('Content-Type: text/html; charset=utf-8');
  header('Cache-Control: no-store');
  header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action https://www.mypos.com https://mypos.com");
  echo '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Secure payment</title>'
    . '<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0c0c0c;color:#efe9df;font:16px system-ui">'
    . '<form id="f" method="post" action="' . esc($m['url']) . '" style="text-align:center;padding:24px"><p>Opening the secure myPOS payment page…</p>';
  foreach ($fields as [$k, $v]) echo '<input type="hidden" name="' . esc($k) . '" value="' . esc($v) . '">';
  echo '<button style="margin-top:12px;padding:14px 22px;border:0;border-radius:4px;background:#c6a15b;color:#14110b;font:600 15px system-ui">Continue to payment</button></form>'
    . '<script>document.getElementById("f").submit()</script></body></html>';
}

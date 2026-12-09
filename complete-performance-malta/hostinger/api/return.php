<?php
// /api/mypos/return/ok|cancel – where myPOS sends the customer after paying. Display only.
declare(strict_types=1);
require __DIR__ . '/_lib/lib.php';

$d = [];
foreach (read_pairs() as [$k, $v]) $d[strtolower($k)] = $v;
$d += array_change_key_case($_GET);
$ref = substr((string) preg_replace('/[^A-Za-z0-9-]/', '', (string) ($d['orderid'] ?? '')), 0, 80);
$o = parse_order_id($ref);
$ok = ($_GET['status'] ?? '') === 'ok';
$app = ($_GET['app'] ?? '') === '1';

if ($ok && $o && $o['type'] === 'membership') {
  $tok = make_token('member', $o['memberId']);
  $web = "/member/?m=$tok&welcome=1";
  $deep = cfg()['app_scheme'] . "://member?m=$tok&welcome=1";
} else {
  $q = [];
  if ($ref) $q['ref'] = $ref;
  if ($ok && $o && $o['type'] === 'booking') { $q['service'] = $o['service']['name']; $q['day'] = day_label($o['day']); }
  $qs = $q ? '?' . http_build_query($q) : '';
  $web = ($ok ? '/payment/success/' : '/payment/cancelled/') . $qs;
  $deep = cfg()['app_scheme'] . '://' . ($ok ? 'paid' : 'cancelled') . $qs;
}

header('Cache-Control: no-store');
if (!$app) { header('Location: ' . $web, true, 303); exit; }

// From the app: hand back to it. The in-app browser closes when the app opens.
header('Content-Type: text/html; charset=utf-8');
$title = $ok ? 'Payment complete' : 'Payment not completed';
echo '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' . $title . '</title>'
  . '<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0c0c0c;color:#efe9df;font:17px system-ui;text-align:center">'
  . '<div style="padding:24px"><p style="font-size:22px">' . $title . '</p>'
  . '<a id="go" href="' . esc($deep) . '" style="display:inline-block;margin-top:12px;padding:14px 24px;border-radius:4px;background:#c6a15b;color:#14110b;text-decoration:none;font-weight:600">Return to the app</a></div>'
  . '<script>location.href=document.getElementById("go").href</script></body></html>';

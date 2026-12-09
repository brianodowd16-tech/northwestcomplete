<?php
// Daily renewals. Hostinger hPanel → Advanced → Cron Jobs, once a day:
//   /usr/bin/php /home/<user>/domains/<domain>/public_html/api/cron/renew.php
// Charges memberships that are due to the stored card, retries failures every few
// days, pauses after RENEWAL_RETRIES, ends cancelled memberships, resets monthly credits.
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require dirname(__DIR__) . '/_lib/lib.php';

function renew_due(DateTimeImmutable $now, callable $charge): array {
  $results = [];
  $c = cat();
  foreach (all_members() as $m0) {
    $results[] = with_lock('m-' . $m0['id'], function () use ($m0, $now, $charge, $c) {
      $m = get_member($m0['id']);
      if (!$m) return null;
      $r = null;
      if (new DateTimeImmutable($m['nextChargeAt']) <= $now) {
        if ($m['status'] === 'cancelled') {
          $m['status'] = 'ended'; $m['credits'] = (object) []; unset($m['cardToken']);
          $r = ['id' => $m['id'], 'result' => 'ended'];
        } elseif (in_array($m['status'], ['active', 'past_due'], true)) {
          $plan = find_plan($m['plan']);
          $res = $charge([
            'orderId' => new_order_id('REN', $m['id'], str_replace('-', '', substr($m['nextChargeAt'], 0, 7))),
            'amount' => $m['recurring'], 'cardToken' => $m['cardToken'] ?? '', 'item' => "{$plan['name']} membership",
            'note' => "{$plan['name']}, {$m['cars']} car" . ($m['cars'] > 1 ? 's' : '') . ', ' . ($m['billing'] === 'year' ? 'annual' : 'monthly'),
          ]);
          if ($res['ok']) {
            $m['status'] = 'active'; $m['failedAttempts'] = 0; $m['credits'] = $m['includes'];
            $m['creditsResetAt'] = add_months($m['nextChargeAt'], 1);
            $m['nextChargeAt'] = add_months($m['nextChargeAt'], $m['billing'] === 'year' ? 12 : 1);
            $m['payments'][] = ['at' => $now->format('Y-m-d\TH:i:s.v\Z'), 'amount' => $m['recurring'], 'trnref' => $res['trnref'] ?? ''];
            $r = ['id' => $m['id'], 'result' => 'renewed'];
          } else {
            $m['failedAttempts'] += 1; $m['status'] = 'past_due';
            $m['nextChargeAt'] = $m['failedAttempts'] > $c['renewalRetries'] ? '9999-12-31T00:00:00.000Z'
              : $now->modify('+' . $c['renewalRetryDays'] . ' days')->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.v\Z');
            $r = ['id' => $m['id'], 'result' => 'failed', 'reason' => $res['message'] ?: $res['status']];
          }
        }
      } elseif (new DateTimeImmutable($m['creditsResetAt']) <= $now && in_array($m['status'], ['active', 'cancelled'], true)) {
        $m['credits'] = $m['includes']; $m['creditsResetAt'] = add_months($m['creditsResetAt'], 1);
        $r = ['id' => $m['id'], 'result' => 'credits-reset'];
      }
      if ($r) {
        save_member($m);
        if ($r['result'] !== 'renewed' && $r['result'] !== 'credits-reset') {
          $p = find_plan($m['plan']);
          send_email(($r['result'] === 'failed' ? 'Membership payment failed: ' : 'Membership ended: ') . ($m['customer']['name'] ?? ''),
            "{$p['name']}, €{$m['recurring']}\nMember: " . ($m['customer']['name'] ?? '') . "\nEmail:  " . ($m['customer']['email'] ?? '') . "\nPhone:  " . ($m['customer']['phone'] ?? '') . "\n" . (isset($r['reason']) ? "Reason: {$r['reason']}\n" : '') . "Attempts: {$m['failedAttempts']}");
        }
      }
      return $r;
    });
  }
  return array_values(array_filter($results));
}

$now = new DateTimeImmutable(getenv('CP_NOW') ?: 'now');
$m = mypos();
$out = renew_due($now, fn(array $c) => charge_token($m, $c));
echo json_encode($out), "\n";

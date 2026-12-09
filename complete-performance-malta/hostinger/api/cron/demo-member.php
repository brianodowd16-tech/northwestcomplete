<?php
// Creates a demo membership for Apple's App Review (no payment, no card).
// Run once on the server (hPanel → Advanced → SSH, or a one-off cron job):
//   php ~/domains/<domain>/public_html/api/cron/demo-member.php
// Paste the printed link into App Store Connect → App Review Information → Notes.
// Delete it later from the app (My card → Delete account) or by removing its file in cp-private/data/m/.
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require dirname(__DIR__) . '/_lib/lib.php';

$plan = find_plan('concierge');
$id = new_member_id();
$m = new_member(['memberId' => $id, 'cars' => 1, 'billing' => 'month', 'invited' => false], $plan,
  ['CardToken' => '', 'PAN' => '0000', 'CustomerFirstNames' => 'App', 'CustomerFamilyName' => 'Review', 'CustomerEmail' => '', 'CustomerPhone' => ''], null, 'test');
$m['demo'] = true;
$m['nextChargeAt'] = '9999-12-31T00:00:00.000Z';   // never billed
save_member($m);
echo "Demo membership link:\n" . member_url($id) . "\n";

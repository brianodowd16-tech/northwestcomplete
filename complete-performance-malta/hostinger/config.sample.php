<?php
// Complete Performance – private settings. Upload as cp-private/config.php, NEXT TO
// public_html (not inside it), e.g. /home/u123456789/domains/completeperformance.mt/cp-private/config.php
// Bookings and members are stored in cp-private/data/ (created automatically).
return [
  // 'test' uses the myPOS sandbox (no real money). Switch to 'live' when ready.
  'mode' => 'test',

  // myPOS → Online → your store → Integration → "Configuration pack" (one long line of text).
  'mypos_config_pack' => '',

  'site_url' => 'https://www.completeperformance.mt',

  // Long random strings. Generate each with:  php -r "echo bin2hex(random_bytes(32));"
  // member_secret signs member and invite links: never change it after launch.
  'member_secret' => '',
  // owner_key opens your schedule page: https://www.completeperformance.mt/api/schedule?key=...
  'owner_key' => '',

  // Emails to you on every booking/membership, and the welcome email to members.
  // notify_from must be a mailbox on your domain (create it in hPanel → Emails).
  'notify_email' => 'concierge@completeperformance.mt',
  'notify_from' => 'Complete Performance <concierge@completeperformance.mt>',
  // Optional: a Resend API key for more reliable delivery; leave empty to use Hostinger mail.
  'resend_api_key' => '',
];

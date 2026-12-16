<?php
/**
 * Shared code for the myPOS audit checkout.
 *
 * Settings live in nwc-config.php OUTSIDE public_html (one level above it on
 * Hostinger), so secret keys never sit in the web root or in GitHub.
 * See nwc-config.sample.php for every setting.
 *
 * When an audit is paid, fulfil_paid_order() runs every enabled step:
 * Xero invoice + payment, Odoo CRM contact + won opportunity, client and team emails,
 * and an optional webhook for any other automation tool.
 */

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    http_response_code(404);
    exit;
}

function nwc_config(): array
{
    static $config = null;
    if ($config !== null) {
        return $config;
    }
    $defaults = [
        'mypos_sid'                 => '',
        'mypos_wallet'              => '',
        'mypos_key_index'           => 1,
        'mypos_private_key'         => '',
        'mypos_public_cert'         => '',
        'mypos_sandbox'             => true,
        'mypos_checkout_url'        => '',
        'site_url'                  => 'https://northwestcomplete.com',
        'audit_amount'              => 100000,
        'currency'                  => 'EUR',
        'audit_name'                => 'Comprehensive systems audit',
        'notify_email'              => 'hello@northwestcomplete.com',
        'from_email'                => 'hello@northwestcomplete.com',
        'from_name'                 => 'Northwest Complete',
        'booking_url'               => '',
        'admin_key'                 => '',
        'link_secret'               => '',
        'founding_enabled'          => false,
        'founding_total'            => 35,
        'founding_deadline'         => '2027-01-15',
        'founding_start'            => '2026-12-16',
        'founding_taken_offset'     => 0,
        'revenue_target'            => 1000000,
        'revenue_deadline'          => '2027-02-28',
        'platinum_min'              => 20000,
        'team_email_mode'           => 'instant',
        'brief_hour'                => 8,
        'brief_timezone'            => 'Europe/Dublin',
        'xero_plan_account_code'    => '',
        'xero_client_id'            => '',
        'xero_client_secret'        => '',
        'xero_scopes'               => 'offline_access accounting.transactions accounting.contacts',
        'xero_sales_account_code'   => '200',
        'xero_payment_account_code' => '',
        'xero_line_amount_types'    => 'NoTax',
        'xero_tax_type'             => '',
        'xero_email_invoice'        => true,
        'odoo_url'                  => '',
        'odoo_db'                   => '',
        'odoo_login'                => '',
        'odoo_api_key'              => '',
        'odoo_legacy_api'           => false,
        'automation_webhook_url'    => '',
        'automation_webhook_secret' => '',
        'data_dir'                  => null,
        'config_file'               => '',
    ];
    $file = getenv('NWC_CONFIG') ?: dirname(__DIR__, 2) . '/nwc-config.php';
    $loaded = is_readable($file) ? require $file : [];
    $defaults['config_file'] = is_readable($file) ? $file : '';
    $config = array_merge($defaults, is_array($loaded) ? $loaded : []);
    $config['data_dir'] = $config['data_dir'] ?: dirname(__DIR__, 2) . '/nwc-data';
    return $config;
}

function json_out(array $data, int $code = 200): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function one_line(string $value, int $maxLen): string
{
    return mb_substr(trim(preg_replace('/[\r\n\t]+/', ' ', $value)), 0, $maxLen);
}

function format_amount(int $minor, string $currency): string
{
    $symbol = ['EUR' => '€', 'GBP' => '£', 'USD' => '$'][$currency] ?? ($currency . ' ');
    return $symbol . number_format($minor / 100, $minor % 100 === 0 ? 0 : 2);
}

/* ---------- Order records (JSON files outside the web root) ---------- */

/** Order references: AUDIT-YYYYMMDD-XXXXXX for audits, PLAN-YYYYMMDD-XXXXXX for service plans. */
function valid_ref(string $ref): bool
{
    return (bool) preg_match('/^(?:AUDIT|PLAN)-\d{8}-[A-F0-9]{6}$/', $ref);
}

function new_ref(string $prefix = 'AUDIT'): string
{
    if ($prefix !== 'AUDIT' && $prefix !== 'PLAN') {
        throw new InvalidArgumentException("Unknown order prefix $prefix");
    }
    return $prefix . '-' . gmdate('Ymd') . '-' . strtoupper(bin2hex(random_bytes(3)));
}

function is_plan_order(array $record): bool
{
    return ($record['type'] ?? '') === 'plan' && str_starts_with((string) ($record['ref'] ?? ''), 'PLAN-');
}

function record_path(string $ref): string
{
    $dir = nwc_config()['data_dir'] . '/orders';
    if (!is_dir($dir) && !mkdir($dir, 0700, true) && !is_dir($dir)) {
        throw new RuntimeException('Cannot create data directory ' . $dir);
    }
    return $dir . '/' . $ref . '.json';
}

function load_record(string $ref): ?array
{
    if (!valid_ref($ref)) {
        return null;
    }
    $path = record_path($ref);
    if (!is_readable($path)) {
        return null;
    }
    $data = json_decode((string) file_get_contents($path), true);
    return is_array($data) ? $data : null;
}

function save_record(array $record): void
{
    $path = record_path($record['ref']);
    $tmp = $path . '.' . bin2hex(random_bytes(4)) . '.tmp';
    file_put_contents($tmp, json_encode($record, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
    rename($tmp, $path);
}

/* ---------- myPOS Checkout ---------- */

/**
 * myPOS Checkout (IPC 1.4): the browser POSTs a signed form to myPOS, the
 * customer pays on myPOS's hosted page, and myPOS then POSTs a signed
 * notification to api/mypos-notify.php. Signatures are RSA-SHA256 over the
 * base64 of every field value joined with "-", in the order the fields are sent.
 * Keys come from the myPOS configuration pack and are never stored in public_html.
 */

/** A key or certificate given either as a file path or as the PEM text itself. */
function mypos_pem(string $value): string
{
    $value = trim($value);
    if ($value !== '' && strpos($value, '-----BEGIN') === false && is_readable($value)) {
        return (string) file_get_contents($value);
    }
    return $value;
}

function mypos_enabled(): bool
{
    $c = nwc_config();
    return $c['mypos_sid'] !== '' && $c['mypos_wallet'] !== '' && mypos_pem($c['mypos_private_key']) !== '' && mypos_pem($c['mypos_public_cert']) !== '';
}

function mypos_checkout_url(): string
{
    $c = nwc_config();
    if ($c['mypos_checkout_url'] !== '') {
        return $c['mypos_checkout_url'];
    }
    return $c['mypos_sandbox'] ? 'https://www.mypos.com/vmp/checkout-test' : 'https://www.mypos.com/vmp/checkout';
}

function mypos_payload(array $fields): string
{
    unset($fields['Signature']);
    return base64_encode(implode('-', array_map('strval', array_values($fields))));
}

function mypos_sign(array $fields): string
{
    $key = openssl_pkey_get_private(mypos_pem(nwc_config()['mypos_private_key']));
    if ($key === false || !openssl_sign(mypos_payload($fields), $signature, $key, OPENSSL_ALGO_SHA256)) {
        throw new RuntimeException('Could not sign the myPOS request. Check mypos_private_key.');
    }
    return base64_encode($signature);
}

function mypos_verify(array $fields): bool
{
    $signature = base64_decode((string) ($fields['Signature'] ?? ''), true);
    $cert = openssl_pkey_get_public(mypos_pem(nwc_config()['mypos_public_cert']));
    if ($signature === false || $signature === '' || $cert === false) {
        return false;
    }
    return openssl_verify(mypos_payload($fields), $signature, $cert, OPENSSL_ALGO_SHA256) === 1;
}

/** The signed form fields the browser posts to myPOS to start a payment. */
function mypos_checkout_fields(array $record): array
{
    $c = nwc_config();
    $site = rtrim($c['site_url'], '/');
    [$first, $last] = array_pad(explode(' ', $record['name'], 2), 2, '');
    $amount = number_format($record['amount'] / 100, 2, '.', '');
    $isPlan = is_plan_order($record);
    $fields = [
        'IPCmethod'                => 'IPCPurchase',
        'IPCVersion'               => '1.4',
        'IPCLanguage'              => 'EN',
        'SID'                      => $c['mypos_sid'],
        'walletnumber'             => $c['mypos_wallet'],
        'Amount'                   => $amount,
        'Currency'                 => $record['currency'],
        'OrderID'                  => $record['ref'],
        'URL_OK'                   => $site . '/payment-complete.html?ref=' . $record['ref'],
        'URL_Cancel'               => $isPlan ? quote_url((string) $record['quote_ref']) . '&cancelled=1' : $site . '/book-audit.html?cancelled=1',
        'URL_Notify'               => $site . '/api/mypos-notify.php',
        'CardTokenRequest'         => '0',
        'KeyIndex'                 => (string) $c['mypos_key_index'],
        'PaymentParametersRequired' => '1',
        'CustomerEmail'            => $record['email'],
        'CustomerFirstNames'       => $first,
        'CustomerFamilyName'       => $last !== '' ? $last : $first,
        'CartItems'                => '1',
        'Article_1'                => $isPlan ? plan_article($record) : $c['audit_name'],
        'Quantity_1'               => '1',
        'Price_1'                  => $amount,
        'Amount_1'                 => $amount,
        'Currency_1'               => $record['currency'],
    ];
    $fields['Signature'] = mypos_sign($fields);
    return $fields;
}

/** Saves a new order and returns what the browser needs to post it to myPOS. Used for audits and plans. */
function mypos_start_checkout(array $record): array
{
    $fields = mypos_checkout_fields($record);
    save_record($record);
    return ['action' => mypos_checkout_url(), 'fields' => $fields, 'reference' => $record['ref']];
}

/** True when this visitor has made $max requests to $bucket in the last hour (and counts this one). */
function rate_limited(string $bucket, int $max): bool
{
    $file = sys_get_temp_dir() . '/nwc_' . $bucket . '_' . hash('sha256', $_SERVER['REMOTE_ADDR'] ?? 'unknown');
    $now = time();
    $recent = is_readable($file)
        ? array_filter(array_map('intval', explode(',', (string) file_get_contents($file))), fn ($t) => $t > $now - 3600)
        : [];
    if (count($recent) >= $max) {
        return true;
    }
    $recent[] = $now;
    @file_put_contents($file, implode(',', $recent), LOCK_EX);
    return false;
}

/* ---------- Fulfilment: runs once per paid order ---------- */

/**
 * Marks the order paid and runs the automations exactly once, even if the
 * webhook and the thank-you page both confirm the payment at the same time.
 */
function fulfil_paid_order(string $ref, array $payment): array
{
    $lock = fopen(record_path($ref) . '.lock', 'c');
    flock($lock, LOCK_EX);
    try {
        $record = load_record($ref);
        if ($record === null) {
            throw new RuntimeException("No local record for $ref");
        }
        if (($record['status'] ?? '') === 'paid') {
            return $record;
        }
        $c = nwc_config();
        $amount = (int) ($payment['amount'] ?? $record['amount']);
        $currency = strtoupper((string) ($payment['currency'] ?? $record['currency']));
        if ($amount !== (int) $record['amount'] || $currency !== $record['currency']) {
            throw new RuntimeException("Amount mismatch for $ref: got $amount $currency");
        }

        $record['status'] = 'paid';
        $record['paid_at'] = gmdate('c');
        $record['mypos_trnref'] = (string) ($payment['transaction_id'] ?? '');
        save_record($record);
        $isPlan = is_plan_order($record);

        // Each step is independent: one failing never blocks the others, and
        // the team email reports how every step went.
        $steps = [];
        if ($isPlan) {
            $steps['quote'] = fn () => quote_mark_paid($record);
        }
        $steps += [
            'xero'    => fn () => xero_enabled() ? xero_record_sale($record) : 'not configured',
            'odoo'    => fn () => odoo_enabled() ? odoo_record_sale($record) : 'not configured',
            'webhook' => fn () => $c['automation_webhook_url'] !== '' ? post_automation_event($record) : 'not configured',
            // For plans the welcome email from plans-lib.php is the one client email (Xero sends the receipt).
            'client_email' => fn () => $isPlan ? (is_readable(__DIR__ . '/plans-lib.php') ? 'in the welcome email' : send_plan_confirmation($record)) : send_client_confirmation($record),
        ];
        if ($isPlan) {
            // Onboarding (welcome email, setup questionnaire, monthly billing) lives in plans-lib.php.
            $steps['plan_activate'] = function () use ($record) {
                if (is_readable(__DIR__ . '/plans-lib.php')) {
                    require_once __DIR__ . '/plans-lib.php';
                }
                if (!function_exists('plan_activate')) {
                    return 'not installed';
                }
                $result = plan_activate($record);
                return is_string($result) || is_array($result) ? $result : ($result === false ? 'failed' : 'done');
            };
        }
        $record['automation'] = [];
        foreach ($steps as $name => $step) {
            try {
                $record['automation'][$name] = $step();
            } catch (Throwable $e) {
                error_log("NWC $name failed for $ref: " . $e->getMessage());
                $record['automation'][$name] = 'failed: ' . mb_substr($e->getMessage(), 0, 300);
            }
        }
        $record['automation']['team_email'] = send_team_notification($record);
        save_record($record);
        track_event($isPlan ? 'plan_paid' : 'paid', (string) ($record['source'] ?? ''));
        return $record;
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function send_mail(string $to, string $subject, string $body, ?string $replyTo = null): bool
{
    $c = nwc_config();
    // In daily mode, team alerts are held for the morning brief instead of sent one by one.
    if ($c['team_email_mode'] === 'daily' && empty($GLOBALS['nwc_sending_brief'])
        && strcasecmp(trim($to), trim($c['notify_email'])) === 0) {
        try {
            write_json(store_dir('brief') . '/' . gmdate('Ymd\THis') . '-' . bin2hex(random_bytes(3)) . '.json',
                ['at' => gmdate('c'), 'subject' => $subject, 'body' => $body]);
            return true;
        } catch (Throwable $e) {
            error_log('NWC brief queue: ' . $e->getMessage()); // fall through and send it now
        }
    }
    $headers = [
        'From'         => sprintf('%s <%s>', $c['from_name'], $c['from_email']),
        'MIME-Version' => '1.0',
        'Content-Type' => 'text/plain; charset=UTF-8',
    ];
    if ($replyTo !== null) {
        $headers['Reply-To'] = $replyTo;
    }
    return mail($to, '=?UTF-8?B?' . base64_encode($subject) . '?=', $body, $headers, '-f' . $c['from_email']);
}

/** The secret that signs client links: link_secret, or admin_key if that isn't set. */
function link_secret(): string
{
    $c = nwc_config();
    return (string) ($c['link_secret'] !== '' ? $c['link_secret'] : $c['admin_key']);
}

/** Token proving a pre-audit link was sent by us: first 20 hex chars of HMAC-SHA256(ref). */
function preaudit_token(string $ref): string
{
    return substr(hash_hmac('sha256', $ref, link_secret()), 0, 20);
}

/** The client's personal pre-audit questionnaire link, or '' if no secret is configured. */
function preaudit_url(string $ref): string
{
    if (link_secret() === '') {
        return '';
    }
    return rtrim(nwc_config()['site_url'], '/') . '/pre-audit.html?ref=' . rawurlencode($ref) . '&t=' . preaudit_token($ref);
}

function send_client_confirmation(array $r): string
{
    $c = nwc_config();
    $amount = format_amount((int) $r['amount'], $r['currency']);
    $firstName = explode(' ', $r['name'])[0];
    $steps = [];
    $preaudit = preaudit_url($r['ref']);
    if ($preaudit !== '') {
        $steps[] = "Fill in the short pre-audit questionnaire (about 10 minutes), so the audit time goes on answers rather than questions: $preaudit";
    }
    $steps[] = $c['booking_url'] !== ''
        ? "Choose a time for your audit here: {$c['booking_url']}"
        : "We'll contact you within one working day to schedule the audit.";
    $steps[] = 'We review your software, integrations, hardware, security and costs.';
    $steps[] = 'We walk you through the findings and a prioritised plan with costs.';
    $list = '';
    foreach ($steps as $i => $step) {
        $list .= ($i + 1) . ". $step\n";
    }
    $body = "Hi $firstName,\n\n"
          . "Thanks for booking your systems audit with Northwest Complete. "
          . "We've received your payment of $amount.\n\n"
          . "Reference: {$r['ref']}\n\n"
          . "What happens next:\n" . $list . "\n"
          . "If you have any questions, just reply to this email.\n\n"
          . "Northwest Complete\n{$c['site_url']}\n";
    return send_mail($r['email'], "Your systems audit is booked ({$r['ref']})", $body, $c['notify_email']) ? 'sent' : 'failed';
}

function send_team_notification(array $r): string
{
    $c = nwc_config();
    $amount = format_amount((int) $r['amount'], $r['currency']);
    $isPlan = is_plan_order($r);
    $paidBy = $r['mypos_trnref'] !== '' ? "myPOS transaction {$r['mypos_trnref']}" : ((int) $r['amount'] === 0 ? 'nothing to pay: audit credit covers the setup fee' : 'no transaction id');
    $planLines = !$isPlan ? '' : "Plan:      {$r['tier_name']} (quote {$r['quote_ref']}" . (($r['audit_ref'] ?? '') !== '' ? ", audit {$r['audit_ref']}" : '') . ")\n"
          . "Option:    " . ($r['pay_option'] === 'year' ? 'first 12 months paid upfront' : 'monthly') . "\n"
          . "Setup:     " . format_amount((int) $r['setup'] * 100, $r['currency']) . ', less audit credit ' . format_amount((int) $r['credit'] * 100, $r['currency']) . "\n"
          . "Monthly:   " . format_amount((int) $r['monthly'] * 100, $r['currency']) . ($r['founding'] ? ' (founding client: price kept for life)' : '') . "\n";
    $body = ($isPlan ? "New service plan started\n\n" : "New paid systems audit\n\n")
          . "Reference: {$r['ref']}\n"
          . "Amount:    $amount ($paidBy)\n"
          . "Paid:      {$r['paid_at']}\n" . $planLines . "\n"
          . "Name:      {$r['name']}\n"
          . "Business:  " . ($r['business'] ?: '-') . "\n"
          . "Email:     {$r['email']}\n"
          . "Phone:     " . ($r['phone'] ?: '-') . "\n"
          . "Source:    " . (($r['source'] ?? '') !== '' ? $r['source'] : 'direct / unknown') . "\n\n"
          . "Notes:\n" . ($r['notes'] ?: '-') . "\n\n"
          . "Automation:\n" . implode('', array_map(
                fn ($k, $v) => sprintf("  %-13s %s\n", $k . ':', is_array($v) ? json_encode($v) : $v),
                array_keys($r['automation'] ?? []), $r['automation'] ?? []
            ));
    $replyTo = sprintf('"%s" <%s>', str_replace(['"', '\\', '<', '>'], '', $r['name']), $r['email']);
    return send_mail($c['notify_email'], ($isPlan ? "Plan started ({$r['tier_name']}): " : 'Paid audit: ') . $r['name'] . ($r['business'] ? " - {$r['business']}" : ''), $body, $replyTo) ? 'sent' : 'failed';
}

/**
 * Sends the paid order to your automation platform (e.g. an n8n Webhook node),
 * which can then create the Xero invoice and payment, the CRM record, the
 * booking email, and so on. Signed so the receiver can check it came from us.
 */
function post_automation_event(array $r): string
{
    $c = nwc_config();
    $isPlan = is_plan_order($r);
    $event = [
        'event'            => $isPlan ? 'plan.paid' : 'audit.paid',
        'reference'        => $r['ref'],
        'product'          => $isPlan ? plan_article($r) : $c['audit_name'],
        'amount'           => (int) $r['amount'],
        'amount_formatted' => format_amount((int) $r['amount'], $r['currency']),
        'currency'         => $r['currency'],
        'paid_at'          => $r['paid_at'],
        'payment_provider' => 'myPOS',
        'transaction_id'   => $r['mypos_trnref'],
        'customer'         => [
            'name'     => $r['name'],
            'email'    => $r['email'],
            'business' => $r['business'],
            'phone'    => $r['phone'],
            'notes'    => $r['notes'],
            'source'   => $r['source'] ?? '',
        ],
    ];
    if ($isPlan) {
        $event['plan'] = array_intersect_key($r, array_flip(['quote_ref', 'audit_ref', 'tier_id', 'tier_name', 'setup', 'credit', 'monthly', 'pay_option', 'founding']));
    }
    $payload = json_encode($event, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $timestamp = (string) time();
    $headers = ['Content-Type: application/json', 'X-NWC-Timestamp: ' . $timestamp];
    if ($c['automation_webhook_secret'] !== '') {
        $headers[] = 'X-NWC-Signature: sha256=' . hash_hmac('sha256', $timestamp . '.' . $payload, $c['automation_webhook_secret']);
    }
    $ch = curl_init($c['automation_webhook_url']);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => $payload,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 15,
    ]);
    curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    if ($status < 200 || $status >= 300) {
        error_log("NWC automation webhook failed for {$r['ref']}: HTTP $status");
        return "failed (HTTP $status)";
    }
    return 'sent';
}

/* ---------- HTTP helper for Xero and Odoo ---------- */

function http_json(string $method, string $url, array $headers, $body = null, bool $form = false): array
{
    $ch = curl_init($url);
    $h = array_merge(['Accept: application/json'], $headers);
    if ($body !== null) {
        $h[] = $form ? 'Content-Type: application/x-www-form-urlencoded' : 'Content-Type: application/json';
        curl_setopt($ch, CURLOPT_POSTFIELDS, $form ? http_build_query($body) : json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    }
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_HTTPHEADER     => $h,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 20,
    ]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $error = curl_error($ch);
    curl_close($ch);
    if ($raw === false) {
        throw new RuntimeException("$method $url failed: $error");
    }
    $data = $raw === '' ? [] : json_decode((string) $raw, true);
    return ['status' => $status, 'data' => is_array($data) ? $data : [], 'raw' => (string) $raw];
}

function http_ok(array $res, string $what): array
{
    if ($res['status'] < 200 || $res['status'] >= 300) {
        throw new RuntimeException("$what returned HTTP {$res['status']}: " . mb_substr($res['raw'], 0, 400));
    }
    return $res['data'];
}

/* ---------- Xero: invoice + payment ---------- */

const XERO_API = 'https://api.xero.com';
const XERO_IDENTITY = 'https://identity.xero.com';

function xero_enabled(): bool
{
    $c = nwc_config();
    return $c['xero_client_id'] !== '' && $c['xero_client_secret'] !== '' && is_readable(xero_token_path());
}

function xero_token_path(): string
{
    $dir = nwc_config()['data_dir'];
    if (!is_dir($dir)) {
        mkdir($dir, 0700, true);
    }
    return $dir . '/xero-tokens.json';
}

function xero_base(string $kind): string
{
    $override = getenv('NWC_XERO_BASE');
    return $override ?: ($kind === 'identity' ? XERO_IDENTITY : XERO_API);
}

/** Exchanges an authorisation code or refresh token for new tokens. */
function xero_token_request(array $params): array
{
    $c = nwc_config();
    $res = http_json('POST', xero_base('identity') . '/connect/token', [
        'Authorization: Basic ' . base64_encode($c['xero_client_id'] . ':' . $c['xero_client_secret']),
    ], $params, true);
    return http_ok($res, 'Xero token');
}

function xero_save_tokens(array $tokens, ?string $tenantId = null): void
{
    $existing = is_readable(xero_token_path()) ? (json_decode((string) file_get_contents(xero_token_path()), true) ?: []) : [];
    $data = [
        'access_token'  => $tokens['access_token'],
        'refresh_token' => $tokens['refresh_token'],
        'expires_at'    => time() + (int) ($tokens['expires_in'] ?? 1800) - 60,
        'tenant_id'     => $tenantId ?? ($existing['tenant_id'] ?? ''),
    ];
    file_put_contents(xero_token_path(), json_encode($data, JSON_PRETTY_PRINT), LOCK_EX);
    @chmod(xero_token_path(), 0600);
}

/** Returns [access token, tenant id], refreshing the token when needed. */
function xero_session(): array
{
    $lock = fopen(xero_token_path() . '.lock', 'c');
    flock($lock, LOCK_EX); // Xero refresh tokens are single-use, so refresh one at a time.
    try {
        $t = json_decode((string) file_get_contents(xero_token_path()), true);
        if (!is_array($t) || empty($t['refresh_token'])) {
            throw new RuntimeException('Xero is not connected. Open /api/xero-connect.php?key=... to connect.');
        }
        if (time() >= (int) $t['expires_at']) {
            xero_save_tokens(xero_token_request(['grant_type' => 'refresh_token', 'refresh_token' => $t['refresh_token']]));
            $t = json_decode((string) file_get_contents(xero_token_path()), true);
        }
        return [$t['access_token'], $t['tenant_id']];
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function xero_call(string $method, string $path, $body = null): array
{
    [$token, $tenant] = xero_session();
    $res = http_json($method, xero_base('api') . '/api.xro/2.0' . $path, [
        'Authorization: Bearer ' . $token,
        'xero-tenant-id: ' . $tenant,
    ], $body);
    return http_ok($res, "Xero $method $path");
}

/**
 * Creates an approved sales invoice for the audit and records the myPOS
 * payment against it, so Xero shows it as paid and it reconciles against your
 * bank feed when myPOS pays out.
 */
function xero_record_sale(array $r): array
{
    $c = nwc_config();
    $date = substr($r['paid_at'], 0, 10);
    $line = fn (string $text, float $amount) => array_filter([
        'Description' => $text,
        'Quantity'    => 1,
        'UnitAmount'  => round($amount, 2),
        'AccountCode' => $c['xero_sales_account_code'],
        'TaxType'     => $c['xero_tax_type'],
    ], fn ($v) => $v !== '');
    if (is_plan_order($r)) {
        // Lines add up to the amount paid: setup fee, less the audit credit, plus any year paid upfront.
        $lines = [$line("{$r['tier_name']} plan setup fee ({$r['ref']}, quote {$r['quote_ref']})", (float) $r['setup'])];
        if ((int) $r['credit'] > 0) {
            $lines[] = $line('Systems audit credit' . (($r['audit_ref'] ?? '') !== '' ? " ({$r['audit_ref']})" : ''), -(float) $r['credit']);
        }
        if ($r['pay_option'] === 'year') {
            $lines[] = $line("{$r['tier_name']} plan, first 12 months paid upfront (" . format_amount((int) $r['monthly'] * 100, $r['currency']) . ' a month, 10% off)',
                $r['amount'] / 100 - (float) $r['setup'] + (float) $r['credit']);
        }
    } else {
        $lines = [$line($c['audit_name'] . ' (' . $r['ref'] . ')', $r['amount'] / 100)];
    }
    $contact = ['Name' => $r['business'] !== '' ? $r['business'] : $r['name'], 'EmailAddress' => $r['email']];
    if ($r['business'] !== '') {
        [$first, $last] = array_pad(explode(' ', $r['name'], 2), 2, '');
        $contact['FirstName'] = $first;
        $contact['LastName'] = $last;
    }
    $invoices = xero_call('POST', '/Invoices', ['Invoices' => [[
        'Type'            => 'ACCREC',
        'Contact'         => $contact,
        'Date'            => $date,
        'DueDate'         => $date,
        'Reference'       => $r['ref'],
        'CurrencyCode'    => $r['currency'],
        'Status'          => 'AUTHORISED',
        'LineAmountTypes' => $c['xero_line_amount_types'],
        'LineItems'       => $lines,
    ]]]);
    $invoice = $invoices['Invoices'][0] ?? null;
    if (!$invoice || empty($invoice['InvoiceID'])) {
        throw new RuntimeException('Xero did not return an invoice');
    }
    $result = ['invoice' => $invoice['InvoiceNumber'] ?? $invoice['InvoiceID']];

    if ($c['xero_payment_account_code'] !== '' && (int) $r['amount'] > 0) {
        xero_call('PUT', '/Payments', ['Payments' => [[
            'Invoice'   => ['InvoiceID' => $invoice['InvoiceID']],
            'Account'   => ['Code' => $c['xero_payment_account_code']],
            'Date'      => $date,
            'Amount'    => (float) ($invoice['AmountDue'] ?? $invoice['Total'] ?? round($r['amount'] / 100, 2)),
            'Reference' => 'myPOS ' . $r['mypos_trnref'],
        ]]]);
        $result['payment'] = 'recorded';
    }
    if ($c['xero_email_invoice']) {
        xero_call('POST', '/Invoices/' . $invoice['InvoiceID'] . '/Email', new stdClass());
        $result['emailed'] = true;
    }
    return $result;
}

/* ---------- Odoo CRM: contact + won opportunity ---------- */

/*
 * Odoo 19+ uses the JSON-2 API (/json/2/<model>/<method>) with an API key.
 * Older Odoo (14-18) uses /jsonrpc, selected with 'odoo_legacy_api' => true
 * (then 'odoo_login' is needed as well). Create the API key in Odoo under
 * Preferences > Account Security, for a user allowed to use CRM and Contacts.
 */

function odoo_enabled(): bool
{
    $c = nwc_config();
    return $c['odoo_url'] !== '' && $c['odoo_api_key'] !== '' && ($c['odoo_db'] !== '' || !$c['odoo_legacy_api']);
}

function odoo_post(string $path, array $headers, array $body): array
{
    $res = http_json('POST', rtrim(nwc_config()['odoo_url'], '/') . $path, $headers, $body);
    $data = $res['data'];
    if ($res['status'] < 200 || $res['status'] >= 300 || isset($data['error'])) {
        $msg = $data['error']['data']['message'] ?? $data['error']['message'] ?? $data['message'] ?? $res['raw'];
        throw new RuntimeException("Odoo returned HTTP {$res['status']}: " . mb_substr(is_string($msg) ? $msg : json_encode($msg), 0, 300));
    }
    return $data;
}

/** Calls a model method. $named holds the method's named arguments (JSON-2 style). */
function odoo_call(string $model, string $method, array $named, array $legacyArgs): mixed
{
    $c = nwc_config();
    if (!$c['odoo_legacy_api']) {
        $headers = ['Authorization: Bearer ' . $c['odoo_api_key']];
        if ($c['odoo_db'] !== '') {
            $headers[] = 'X-Odoo-Database: ' . $c['odoo_db'];
        }
        $res = http_json('POST', rtrim($c['odoo_url'], '/') . "/json/2/$model/$method", $headers, $named);
        if ($res['status'] < 200 || $res['status'] >= 300) {
            $msg = $res['data']['message'] ?? $res['raw'];
            throw new RuntimeException("Odoo $model.$method returned HTTP {$res['status']}: " . mb_substr(is_string($msg) ? $msg : json_encode($msg), 0, 300));
        }
        return json_decode($res['raw'], true);
    }
    static $uid = null;
    $rpc = fn (string $service, string $m, array $args) => odoo_post('/jsonrpc', [], [
        'jsonrpc' => '2.0', 'method' => 'call', 'id' => 1,
        'params'  => ['service' => $service, 'method' => $m, 'args' => $args],
    ])['result'] ?? null;
    $uid ??= $rpc('common', 'authenticate', [$c['odoo_db'], $c['odoo_login'], $c['odoo_api_key'], new stdClass()]);
    if (!$uid) {
        throw new RuntimeException('Odoo login failed: check odoo_db, odoo_login and odoo_api_key');
    }
    return $rpc('object', 'execute_kw', [$c['odoo_db'], $uid, $c['odoo_api_key'], $model, $method, $legacyArgs, new stdClass()]);
}

function odoo_find_partner(string $email): ?int
{
    $domain = [['email', '=ilike', $email]];
    $rows = odoo_call('res.partner', 'search_read', ['domain' => $domain, 'fields' => ['id'], 'limit' => 1], [$domain, ['id'], 0, 1]);
    return $rows[0]['id'] ?? null;
}

function odoo_create(string $model, array $vals): int
{
    $ids = odoo_call($model, 'create', ['vals_list' => [$vals]], [[$vals]]);
    $id = is_array($ids) ? ($ids[0] ?? null) : $ids;
    if (!$id) {
        throw new RuntimeException("Odoo did not create the $model record");
    }
    return (int) $id;
}

/** Finds the contact by email or creates it, and returns its id. */
function odoo_upsert_partner(string $name, string $email, string $business, string $phone = ''): int
{
    $vals = array_filter(['name' => $name, 'email' => $email, 'company_name' => $business, 'phone' => $phone], fn ($v) => $v !== '');
    $id = odoo_find_partner($email);
    if ($id === null) {
        return odoo_create('res.partner', $vals);
    }
    unset($vals['name'], $vals['email']); // don't overwrite what's already on file
    if ($vals) {
        odoo_call('res.partner', 'write', ['ids' => [$id], 'vals' => $vals], [[$id], $vals]);
    }
    return $id;
}

/** A paid audit becomes a contact plus an opportunity marked as won. */
function odoo_record_sale(array $r): array
{
    $c = nwc_config();
    $partner = odoo_upsert_partner($r['name'], $r['email'], $r['business'], $r['phone']);
    if (is_plan_order($r)) {
        $lead = odoo_create('crm.lead', [
            'name'             => "{$r['tier_name']} plan - " . ($r['business'] !== '' ? $r['business'] : $r['name']),
            'type'             => 'opportunity',
            'partner_id'       => $partner,
            'expected_revenue' => plan_year_one($r),
            'description'      => "Service plan accepted online and paid via " . ($r['mypos_trnref'] !== '' ? 'myPOS' : 'audit credit (nothing to pay today)') . ". Reference {$r['ref']}, quote {$r['quote_ref']}"
                . (($r['audit_ref'] ?? '') !== '' ? ", audit {$r['audit_ref']}" : '') . ".\n"
                . "Setup {$r['setup']} EUR less credit {$r['credit']} EUR. Monthly {$r['monthly']} EUR, 12-month minimum. "
                . ($r['pay_option'] === 'year' ? 'First 12 months paid upfront.' : 'Paying monthly.') . ($r['founding'] ? ' Founding client.' : ''),
        ]);
        odoo_call('crm.lead', 'action_set_won', ['ids' => [$lead]], [[$lead]]);
        return ['contact' => $partner, 'opportunity' => $lead];
    }
    $lead = odoo_create('crm.lead', [
        'name'             => $c['audit_name'] . ' - ' . ($r['business'] !== '' ? $r['business'] : $r['name']),
        'type'             => 'opportunity',
        'partner_id'       => $partner,
        'expected_revenue' => round($r['amount'] / 100, 2),
        'description'      => "Paid via myPOS. Reference {$r['ref']}.\nSource: " . (($r['source'] ?? '') !== '' ? $r['source'] : 'direct / unknown') . "\n\n" . $r['notes'],
    ]);
    odoo_call('crm.lead', 'action_set_won', ['ids' => [$lead]], [[$lead]]);
    return ['contact' => $partner, 'opportunity' => $lead];
}

/** A website enquiry becomes a contact plus a new lead in the pipeline. */
function odoo_record_lead(string $name, string $email, string $business, string $service, string $message, string $source): array
{
    $partner = odoo_upsert_partner($name, $email, $business);
    $lead = odoo_create('crm.lead', [
        'name'        => 'Website enquiry' . ($service !== '' ? ": $service" : '') . ($business !== '' ? " - $business" : " - $name"),
        'type'        => 'opportunity',
        'partner_id'  => $partner,
        'contact_name' => $name,
        'email_from'  => $email,
        'description' => ($source !== '' ? "Source: $source\n\n" : '') . $message,
    ]);
    return ['contact' => $partner, 'lead' => $lead];
}

/* ---------- Data store: leads, events, state ---------- */

function store_dir(string $name): string
{
    $dir = nwc_config()['data_dir'] . '/' . $name;
    if (!is_dir($dir) && !mkdir($dir, 0700, true) && !is_dir($dir)) {
        throw new RuntimeException("Cannot create data directory $dir");
    }
    return $dir;
}

function write_json(string $path, array $data): void
{
    $tmp = $path . '.' . bin2hex(random_bytes(4)) . '.tmp';
    file_put_contents($tmp, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
    rename($tmp, $path);
}

/** Every JSON record in a store folder, newest first. */
function list_store(string $name): array
{
    $rows = [];
    foreach (glob(store_dir($name) . '/*.json') ?: [] as $file) {
        $row = json_decode((string) file_get_contents($file), true);
        if (is_array($row)) {
            $rows[] = $row;
        }
    }
    usort($rows, fn ($a, $b) => strcmp((string) ($b['created_at'] ?? ''), (string) ($a['created_at'] ?? '')));
    return $rows;
}

function save_lead(array $lead): string
{
    $lead['ref'] = 'LEAD-' . gmdate('Ymd') . '-' . strtoupper(bin2hex(random_bytes(3)));
    $lead['created_at'] = gmdate('c');
    write_json(store_dir('leads') . '/' . $lead['ref'] . '.json', $lead);
    return $lead['ref'];
}

/** Saves changes to a lead, keeping any fields (such as created_at) the caller's copy lacks. */
function update_lead(array $lead): void
{
    $path = store_dir('leads') . '/' . $lead['ref'] . '.json';
    $existing = is_readable($path) ? json_decode((string) file_get_contents($path), true) : null;
    write_json($path, array_merge(is_array($existing) ? $existing : [], $lead));
}

function nwc_state(): array
{
    $path = store_dir('state') . '/state.json';
    $data = is_readable($path) ? json_decode((string) file_get_contents($path), true) : [];
    return is_array($data) ? $data : [];
}

function nwc_state_set(array $changes): void
{
    write_json(store_dir('state') . '/state.json', array_merge(nwc_state(), $changes));
}

/** First-party, anonymous event counters: no cookies, no personal data. */
const TRACK_EVENTS = ['consult_done', 'view_home', 'view_malta', 'view_booking', 'click_audit',
    'pick_connect', 'pick_see', 'pick_admin', 'pick_legacy', 'pick_customers', 'pick_safe',
    'lead_created', 'checkout_created', 'paid', 'selfcheck_done', 'quote_sent', 'quote_accepted', 'plan_paid'];

function clean_source(string $source): string
{
    $source = strtolower(trim(explode('/', $source)[0]));
    $source = preg_replace('/[^a-z0-9_.-]/', '', $source);
    return $source !== '' ? substr($source, 0, 30) : 'direct';
}

function track_event(string $event, string $source = 'direct'): void
{
    if (!in_array($event, TRACK_EVENTS, true)) {
        return;
    }
    try {
        $file = store_dir('events') . '/' . gmdate('Y-m-d') . '.json';
        $fh = fopen($file . '.lock', 'c');
        flock($fh, LOCK_EX);
        $data = is_readable($file) ? (json_decode((string) file_get_contents($file), true) ?: []) : [];
        $source = clean_source($source);
        $data[$event][$source] = ($data[$event][$source] ?? 0) + 1;
        write_json($file, $data);
        flock($fh, LOCK_UN);
        fclose($fh);
    } catch (Throwable $e) {
        error_log('NWC track: ' . $e->getMessage());
    }
}

/** Event totals for the last $days days: [event => [source => count]]. */
function event_totals(int $days): array
{
    $totals = [];
    for ($i = 0; $i < $days; $i++) {
        $file = store_dir('events') . '/' . gmdate('Y-m-d', time() - $i * 86400) . '.json';
        $day = is_readable($file) ? json_decode((string) file_get_contents($file), true) : null;
        foreach (is_array($day) ? $day : [] as $event => $sources) {
            foreach ($sources as $src => $n) {
                $totals[$event][$src] = ($totals[$event][$src] ?? 0) + (int) $n;
            }
        }
    }
    return $totals;
}

/* ---------- Automatic follow-up emails ---------- */

function first_name(string $name): string
{
    return explode(' ', trim($name))[0] ?: 'there';
}

function followup_footer(): string
{
    $c = nwc_config();
    return "\nBrían O'Dowd\nFounder & CEO, Northwest Complete\n{$c['site_url']}\n\n(If you'd rather not hear from us again, just reply with the word STOP.)\n";
}

function send_personal(string $to, string $subject, string $body): bool
{
    $c = nwc_config();
    $headers = [
        'From'           => sprintf("Brían O'Dowd <%s>", $c['from_email']),
        'Reply-To'       => $c['notify_email'],
        'MIME-Version'   => '1.0',
        'Content-Type'   => 'text/plain; charset=UTF-8',
        'Auto-Submitted' => 'auto-generated',
    ];
    return mail($to, '=?UTF-8?B?' . base64_encode($subject) . '?=', $body, $headers, '-f' . $c['from_email']);
}

function email_abandoned_checkout(array $o): bool
{
    $c = nwc_config();
    $first = first_name($o['name']);
    $link = rtrim($c['site_url'], '/') . '/book-audit.html?utm_source=email&utm_medium=followup&utm_campaign=abandoned';
    return send_personal($o['email'], 'Your systems audit is waiting',
        "Hi $first,\n\nYou started booking your systems audit but didn't finish, and no payment has been taken. If you'd like to pick it up, it only takes a couple of minutes:\n\n$link\n\n"
        . "If something went wrong, or you'd like to ask me anything first, just reply to this email and I'll sort it personally.\n" . followup_footer());
}

function email_enquiry_nudge(array $l): bool
{
    $c = nwc_config();
    $first = first_name($l['name']);
    $link = rtrim($c['site_url'], '/') . '/book-audit.html?utm_source=email&utm_medium=followup&utm_campaign=enquiry';
    return send_personal($l['email'], 'Thanks for getting in touch',
        "Hi $first,\n\nThanks again for your message. If it helps while we talk, the quickest way to see exactly where your technology is costing you time and money is our €1,000 systems audit. It's a fixed price, I run it myself, and you get the findings in plain English with a prioritised plan:\n\n$link\n\n"
        . "Or simply reply to this email with any questions.\n" . followup_footer());
}

function email_audit_feedback(array $o): bool
{
    $first = first_name($o['name']);
    return send_personal($o['email'], 'How did your systems audit go?',
        "Hi $first,\n\nIt's been a little while since your systems audit, so I wanted to check in. Two quick questions. Just reply with a line or two:\n\n"
        . "1. What's the one thing the audit changed or made clearer for you?\n2. Would you be happy for us to quote you on our website?\n\n"
        . "And if the audit turned up something you'd like help fixing, I'd be glad to talk it through whenever suits you.\n" . followup_footer());
}

function email_referral_ask(array $o): bool
{
    $link = rtrim(nwc_config()['site_url'], '/') . '/self-check.html?utm_source=referral';
    return send_personal($o['email'], 'Thank you, and a small favour',
        "Hi " . first_name($o['name']) . ",\n\nThank you for booking your systems audit. I'm looking forward to it.\n\n"
        . "A small favour, only if someone comes to mind: do you know two business owners who'd benefit from the same look at their systems? "
        . "The easiest start for them is our free 3-minute self-check, which emails them their score and what to fix first:\n\n$link\n\n"
        . "Feel free to forward this email, or just reply with their names and I'll take it gently from there. No pressure at all.\n" . followup_footer());
}

/** One practical first step for each self-check area, used in the day-3 email. */
const SELFCHECK_TIPS = [
    'Re-typing'        => "Pick the one figure your team types in twice most often (usually sales or bookings) and write down every place it gets entered. That list is the map for the first connection to build.",
    'Visibility'       => "Choose the three numbers you'd want on your phone at 8am (for example today's sales, bookings and money in the bank) and note where each one lives today. Building a live view gets much simpler once that's clear.",
    'Month-end'        => "At your next month-end, note each task and how long it takes. The longest two are almost always the ones to automate first.",
    'Key-person risk'  => "Ask the person who knows your systems best to spend 30 minutes listing every system, its login owner and who else has admin access. Anything with only one admin is the place to start.",
    'Subscriptions'    => "Download the last three months of card and bank statements and highlight every software charge. Then ask who uses each one.",
    'Sign-in security' => "Turn on two-step sign-in for your main email account today. Email is the key that resets every other password, so it matters most.",
    'Backup'           => "Pick one important file, delete a copy of it, and try to restore it from your backup. How long that takes tells you how ready you are.",
    'Leavers'          => "Think of the last person who left and check whether they can still sign in to email, your booking system and any shared passwords. Then write those checks down as your leavers list.",
    'Enquiries'        => "Send yourself an enquiry through your website, email and social pages, and time how long each takes to get a reply. The slowest channel is where leads are slipping away.",
    'Stock and sales'  => "Compare what your system says you have in stock with a quick count of your ten best sellers. Any gap shows where stock and sales aren't talking to each other.",
];

/** The self-check questions a lead answered "no" to, in the order they were asked. */
function selfcheck_gaps(array $lead): array
{
    static $questions = null;
    $questions ??= json_decode((string) @file_get_contents(dirname(__DIR__) . '/self-check.json'), true)['questions'] ?? [];
    $answers = (string) ($lead['answers'] ?? '');
    $gaps = [];
    foreach ($questions as $i => $q) {
        if (($answers[$i] ?? '') === 'n') {
            $gaps[] = $q;
        }
    }
    return $gaps;
}

function email_selfcheck_tip(array $l): bool
{
    $gap = selfcheck_gaps($l)[0] ?? null;
    if ($gap === null) {
        $intro = "Your self-check showed your systems are in good shape, which is rare. One thing worth doing this month to keep it that way:\n\n";
        $tip = SELFCHECK_TIPS['Backup'];
        $subject = 'One small check worth doing this month';
    } else {
        $intro = "A few days ago your self-check flagged {$gap['area']} as the first place to look. Here's one small step you could take this week:\n\n";
        $tip = SELFCHECK_TIPS[$gap['area']] ?? $gap['fix'];
        $subject = "One small step for {$gap['area']}";
    }
    return send_personal($l['email'], $subject,
        "Hi " . first_name($l['name']) . ",\n\n$intro$tip\n\n"
        . "If you try it and want a second opinion, just reply and I'll take a look.\n" . followup_footer());
}

function email_selfcheck_offer(array $l): bool
{
    $c = nwc_config();
    $book = rtrim($c['site_url'], '/') . '/book-audit.html?utm_source=selfcheck&utm_medium=email&utm_campaign=day8';
    $call = $c['booking_url'] !== ''
        ? "1. A free 20-minute call with me, to talk through your answers and the one fix that would save the most time: {$c['booking_url']}"
        : "1. A free 20-minute call with me, to talk through your answers and the one fix that would save the most time. Just reply with a couple of times that suit you.";
    return send_personal($l['email'], 'Want a hand with your self-check results?',
        "Hi " . first_name($l['name']) . ",\n\nIt's been about a week since your systems self-check ("
        . (int) ($l['score'] ?? 0) . " out of 10), so I wanted to offer two ways I can help:\n\n$call\n\n"
        . "2. The €1,000 systems audit: a fixed-price review of your software, integrations, security and costs, with a prioritised plan in plain English: $book\n\n"
        . "And if now isn't the time, that's completely fine. This is the last follow-up about your self-check.\n" . followup_footer());
}

function weekly_digest(): string
{
    $c = nwc_config();
    $since = gmdate('c', time() - 7 * 86400);
    $all = array_filter(list_store('orders'), fn ($o) => ($o['created_at'] ?? '') >= $since);
    $orders = array_filter($all, fn ($o) => !is_plan_order($o));
    $paid = array_filter($orders, fn ($o) => ($o['status'] ?? '') === 'paid');
    $plans = array_filter($all, fn ($o) => is_plan_order($o) && ($o['status'] ?? '') === 'paid');
    $leads = array_filter(list_store('leads'), fn ($l) => ($l['created_at'] ?? '') >= $since);
    $revenue = array_sum(array_map(fn ($o) => (int) $o['amount'], $paid));
    $ev = event_totals(7);
    $sum = fn (string $e) => array_sum($ev[$e] ?? []);
    $bySource = [];
    foreach ($paid as $o) {
        $k = clean_source((string) ($o['source'] ?? ''));
        $bySource[$k] = ($bySource[$k] ?? 0) + 1;
    }
    arsort($bySource);
    $picks = [];
    foreach (['connect', 'see', 'admin', 'legacy', 'customers', 'safe'] as $k) {
        $picks[$k] = $sum('pick_' . $k);
    }
    arsort($picks);
    $lines = [
        'Northwest Complete: your week',
        '',
        sprintf('Paid audits:        %d (%s)', count($paid), format_amount($revenue, $c['currency'])),
        sprintf('Plans started:      %d (%s paid)', count($plans), format_amount(array_sum(array_map(fn ($o) => (int) $o['amount'], $plans)), $c['currency'])),
        sprintf('Checkouts started:  %d', count($orders)),
        sprintf('Enquiries:          %d', count($leads)),
        sprintf('Home page visits:   %d', $sum('view_home')),
        sprintf('Booking page views: %d', $sum('view_booking')),
        sprintf('Audit button clicks:%d', $sum('click_audit')),
        '',
        'Problems visitors picked in the welcome scene:',
    ];
    foreach ($picks as $k => $n) {
        $lines[] = sprintf('  %-10s %d', $k, $n);
    }
    $lines[] = '';
    $lines[] = 'Paid audits by source: ' . ($bySource ? implode(', ', array_map(fn ($k, $n) => "$k $n", array_keys($bySource), $bySource)) : 'none yet');
    $lines[] = '';
    $lines[] = 'Full dashboard: ' . rtrim($c['site_url'], '/') . '/api/admin.php?key=YOUR_ADMIN_KEY';
    return implode("\n", $lines) . "\n";
}

/* ---------- Service plans: tiers, quotes and plan orders ---------- */

/*
 * Tiers and prices come from tiers.json (the approved price list). After an audit the
 * auditor sends a quote from api/audit-report.php; the client opens
 * quote.html?ref=QUOTE-...&t=TOKEN, accepts the plan agreement and pays through
 * api/quote.php, which creates a PLAN-... order paid like an audit.
 * Quote and order prices (setup, monthly, credit) are whole euros; order amounts are cents.
 */

const PLAN_AGREEMENT_VERSION = 'Version 1, December 2026';

function plan_terms(): array
{
    static $terms = null;
    $terms ??= json_decode((string) @file_get_contents(dirname(__DIR__) . '/tiers.json'), true);
    if (!is_array($terms) || empty($terms['tiers'])) {
        throw new RuntimeException('tiers.json is missing or unreadable');
    }
    return $terms;
}

function plan_tier(string $id): ?array
{
    foreach (plan_terms()['tiers'] as $tier) {
        if ($tier['id'] === $id) {
            return $tier;
        }
    }
    return null;
}

/**
 * Placement rule from tiers.json: the highest tier whose min_gaps <= gaps found;
 * 20+ staff: at least Platinum; 50+ staff or 2+ sites: Platinum Plus.
 */
function plan_place(int $gaps, int $staff, int $sites): array
{
    $tiers = plan_terms()['tiers'];
    usort($tiers, fn ($a, $b) => $a['min_gaps'] <=> $b['min_gaps']);
    $i = 0;
    foreach ($tiers as $n => $t) {
        if ($t['min_gaps'] <= $gaps) {
            $i = $n;
        }
    }
    $index = array_flip(array_column($tiers, 'id'));
    if ($staff >= 20 && isset($index['platinum'])) {
        $i = max($i, $index['platinum']);
    }
    if (($staff >= 50 || $sites >= 2) && isset($index['platinum-plus'])) {
        $i = $index['platinum-plus'];
    }
    return $tiers[$i];
}

/** Every figure the client sees, in whole euros, from a quote or plan order (setup, monthly, credit). */
function plan_figures(array $q): array
{
    $terms = plan_terms();
    $setupAfter = max(0, (int) $q['setup'] - (int) $q['credit']);
    $months = (int) $terms['term_months'];
    $upfront = (int) round($months * (int) $q['monthly'] * (1 - (float) $terms['pay_in_full_discount']));
    return [
        'setup'        => (int) $q['setup'],
        'credit'       => (int) $q['credit'],
        'setup_after'  => $setupAfter,
        'monthly'      => (int) $q['monthly'],
        'term_months'  => $months,
        'discount_pct' => (int) round((float) $terms['pay_in_full_discount'] * 100),
        'year_one'     => $setupAfter + $months * (int) $q['monthly'],
        'year_upfront' => $upfront,
        'pay_in_full'  => $setupAfter + $upfront,
        'saving'       => $months * (int) $q['monthly'] - $upfront,
    ];
}

/** What the client pays today, in cents: setup after credit, plus 12 months at the discount if paying the year. */
function plan_amount_cents(array $q, string $payOption): int
{
    $f = plan_figures($q);
    return 100 * ($payOption === 'year' ? $f['pay_in_full'] : $f['setup_after']);
}

/** Year-one value of a plan order in euros: what the client pays in the first 12 months. */
function plan_year_one(array $r): float
{
    $f = plan_figures($r);
    return (float) ($r['pay_option'] === 'year' ? $f['pay_in_full'] : $f['year_one']);
}

/** The line the client sees on the myPOS page and the invoice. */
function plan_article(array $r): string
{
    return "{$r['tier_name']} plan: " . ($r['pay_option'] === 'year' ? 'setup and first 12 months' : 'setup');
}

function valid_quote_ref(string $ref): bool
{
    return (bool) preg_match('/^QUOTE-\d{8}-[A-F0-9]{6}$/', $ref);
}

function new_quote_ref(): string
{
    return 'QUOTE-' . gmdate('Ymd') . '-' . strtoupper(bin2hex(random_bytes(3)));
}

function quote_path(string $ref): string
{
    return store_dir('quotes') . '/' . $ref . '.json';
}

function load_quote(string $ref): ?array
{
    if (!valid_quote_ref($ref) || !is_readable(quote_path($ref))) {
        return null;
    }
    $q = json_decode((string) file_get_contents(quote_path($ref)), true);
    return is_array($q) ? $q : null;
}

function save_quote(array $q): void
{
    write_json(quote_path($q['ref']), $q);
}

/** Runs $fn with the quote file locked, so acceptance and payment never overwrite each other. */
function with_quote_lock(string $ref, callable $fn)
{
    $lock = fopen(quote_path($ref) . '.lock', 'c');
    flock($lock, LOCK_EX);
    try {
        return $fn();
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

/** The client's signed quote link, or '' if no link secret is configured. */
function quote_url(string $ref): string
{
    if (link_secret() === '') {
        return '';
    }
    return rtrim(nwc_config()['site_url'], '/') . '/quote.html?ref=' . rawurlencode($ref) . '&t=' . preaudit_token($ref);
}

function quote_expired(array $q): bool
{
    return time() > (int) strtotime((string) $q['valid_until']);
}

/** Marks the quote behind a paid plan order as paid. Part of fulfil_paid_order(). */
function quote_mark_paid(array $order): string
{
    $ref = (string) $order['quote_ref'];
    if (load_quote($ref) === null) {
        throw new RuntimeException("Quote $ref not found");
    }
    return with_quote_lock($ref, function () use ($ref, $order) {
        $q = load_quote($ref);
        if (($q['status'] ?? '') === 'paid' && ($q['order_ref'] ?? '') !== $order['ref']) {
            return "check for a double payment: quote already paid by {$q['order_ref']}";
        }
        $q['status'] = 'paid';
        $q['order_ref'] = $order['ref'];
        $q['pay_option'] = $order['pay_option'];
        save_quote($q);
        return 'marked paid';
    });
}

/** Paid audits that count as founding places, oldest first (same window as api/founding.php). */
function founding_audits(): array
{
    $c = nwc_config();
    $tz = new DateTimeZone('Europe/Malta');
    $start = new DateTimeImmutable($c['founding_start'] . ' 00:00:00', $tz);
    $end = new DateTimeImmutable($c['founding_deadline'] . ' 23:59:59', $tz);
    $rows = [];
    foreach (list_store('orders') as $o) {
        if (($o['status'] ?? '') !== 'paid' || empty($o['paid_at']) || !str_starts_with((string) $o['ref'], 'AUDIT-')) {
            continue;
        }
        try {
            $at = new DateTimeImmutable((string) $o['paid_at']);
        } catch (Exception $e) {
            continue;
        }
        if ($at >= $start && $at <= $end) {
            $rows[] = $o;
        }
    }
    usort($rows, fn ($a, $b) => strcmp((string) $a['paid_at'], (string) $b['paid_at']));
    return $rows;
}

/** [bool founding, reason]: audit paid in the founding window, within the first founding_total places. */
function audit_founding(array $audit): array
{
    $c = nwc_config();
    try {
        $list = array_column(founding_audits(), 'ref');
    } catch (Exception $e) {
        return [false, 'founding dates in the config are not valid'];
    }
    $pos = array_search($audit['ref'] ?? '', $list, true);
    if ($pos === false) {
        return [false, "audit not paid between {$c['founding_start']} and {$c['founding_deadline']}"];
    }
    $place = $pos + 1 + (int) $c['founding_taken_offset'];
    return $place <= (int) $c['founding_total']
        ? [true, "founding place $place of {$c['founding_total']}"]
        : [false, "place $place is past the {$c['founding_total']} founding places"];
}

/**
 * [credit in euros, reason]. The audit fee comes off the setup fee if the plan is agreed within
 * 6 months of the audit date (the payment date if no audit date is recorded), once per audit,
 * never more than the setup fee.
 */
function audit_credit(array $audit, string $auditDate, int $setup, string $exceptQuote = ''): array
{
    if (($audit['status'] ?? '') !== 'paid') {
        return [0, 'audit not paid'];
    }
    $from = $auditDate !== '' ? $auditDate : substr((string) ($audit['paid_at'] ?? ''), 0, 10);
    $until = strtotime($from . ' +6 months 23:59:59');
    if ($from === '' || $until === false || time() > $until) {
        return [0, "more than 6 months since the audit ($from)"];
    }
    foreach (list_store('quotes') as $q) {
        if (($q['audit_ref'] ?? '') === $audit['ref'] && ($q['status'] ?? '') === 'paid' && (int) $q['credit'] > 0 && $q['ref'] !== $exceptQuote) {
            return [0, "credit already used on {$q['ref']}"];
        }
    }
    $credit = min((int) plan_terms()['audit_credit'], (int) round(((int) ($audit['amount'] ?? 0)) / 100), $setup);
    return [$credit, 'audit on ' . date('j M Y', strtotime($from)) . ', credit until ' . date('j M Y', $until)];
}

/** The client's payment confirmation for a plan. Onboarding emails come from plans-lib.php. */
function send_plan_confirmation(array $r): string
{
    $c = nwc_config();
    $f = plan_figures($r);
    $eur = fn (int $v) => format_amount($v * 100, $r['currency']);
    $paid = (int) $r['amount'] === 0
        ? "Your audit credit covers the setup fee, so there was nothing to pay today."
        : "We've received your payment of " . format_amount((int) $r['amount'], $r['currency']) . '.';
    $terms = $r['pay_option'] === 'year'
        ? "You've paid the setup fee and your first {$f['term_months']} months upfront."
        : "Your monthly fee is {$eur($f['monthly'])}, with a {$f['term_months']}-month minimum term.";
    $body = "Hi " . first_name($r['name']) . ",\n\n"
          . "Thank you for choosing the {$r['tier_name']} plan. $paid $terms\n\n"
          . "Reference: {$r['ref']} (quote {$r['quote_ref']})\n"
          . "Plan agreement: " . PLAN_AGREEMENT_VERSION . ", " . rtrim($c['site_url'], '/') . "/plan-agreement.html\n\n"
          . "What happens next:\n"
          . "1. You'll get a welcome email with a short setup questionnaire.\n"
          . "2. Once it's back, Ibrahim's team will contact you to schedule your setup.\n\n"
          . ($r['founding'] ? "As a founding client, you keep these prices for as long as your plan continues without a break.\n\n" : '')
          . "If you have any questions, just reply to this email.\n\n"
          . "Northwest Complete\n{$c['site_url']}\n";
    return send_mail($r['email'], "Your {$r['tier_name']} plan has started ({$r['ref']})", $body, $c['notify_email']) ? 'sent' : 'failed';
}

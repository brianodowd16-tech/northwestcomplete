<?php
/**
 * A client's service plan quote (quote.html?ref=QUOTE-...&t=TOKEN).
 *   GET  ?ref=&t=   the quote, with every price worked out (403 bad link, 410 expired)
 *   POST JSON {ref, t, accept: true, pay_option: "monthly"|"year"}
 *        records the acceptance (time, IP, agreement version, pay option), creates a
 *        PLAN-... order and returns the signed myPOS form, like api/checkout.php.
 *        When there is nothing to pay today, the order is fulfilled at once instead.
 * TOKEN is preaudit_token(REF). Quotes are sent from api/audit-report.php.
 */
require __DIR__ . '/_lib.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET' && $method !== 'POST') {
    header('Allow: GET, POST');
    json_out(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

$c = nwc_config();
$contact = $c['notify_email'];
if (rate_limited('quote', 60)) {
    json_out(['ok' => false, 'error' => "Too many attempts. Please try again later or email $contact."], 429);
}

$input = $method === 'POST' ? json_decode((string) file_get_contents('php://input'), true) : $_GET;
if (!is_array($input)) {
    json_out(['ok' => false, 'error' => 'Something went wrong sending the form. Please try again.'], 400);
}
$ref = strtoupper(one_line((string) ($input['ref'] ?? ''), 40));
$token = strtolower(one_line((string) ($input['t'] ?? ''), 64));
if (link_secret() === '' || !valid_quote_ref($ref) || !hash_equals(preaudit_token($ref), $token)) {
    json_out(['ok' => false, 'state' => 'invalid', 'error' => "This link isn't valid. Please use the link in your quote email, or email $contact."], 403);
}
$quote = load_quote($ref);
if ($quote === null) {
    json_out(['ok' => false, 'state' => 'invalid', 'error' => "We can't find this quote. Please email $contact and quote $ref."], 404);
}

/** What the page shows. Never includes internal notes or other clients' data. */
function quote_view(array $q): array
{
    $tier = plan_tier((string) $q['tier_id']);
    $order = ($q['order_ref'] ?? '') !== '' ? load_record((string) $q['order_ref']) : null;
    $f = plan_figures($q);
    return [
        'ref'               => $q['ref'],
        'status'            => $q['status'],
        'tier_name'         => $q['tier_name'],
        'gets'              => (string) ($tier['gets'] ?? ''),
        'name'              => $q['name'],
        'business'          => $q['business'],
        'founding'          => (bool) $q['founding'],
        'currency'          => nwc_config()['currency'],
        'figures'           => $f,
        'pay_today'         => ['monthly' => intdiv(plan_amount_cents($q, 'monthly'), 100), 'year' => intdiv(plan_amount_cents($q, 'year'), 100)],
        'valid_until'       => substr((string) $q['valid_until'], 0, 10),
        'expired'           => quote_expired($q),
        'accepted_at'       => $q['accepted_at'],
        'pay_option'        => $q['pay_option'],
        'agreement_version' => PLAN_AGREEMENT_VERSION,
        'order_ref'         => $q['status'] === 'paid' ? $q['order_ref'] : '',
        'order_paid'        => $order !== null && ($order['status'] ?? '') === 'paid',
    ];
}

if ($method === 'GET') {
    if ($quote['status'] === 'sent' && quote_expired($quote)) {
        json_out(['ok' => false, 'state' => 'expired', 'error' => 'This quote expired on ' . date('j F Y', strtotime((string) $quote['valid_until']))
            . ". Reply to your quote email or email $contact and we'll send you a fresh one."], 410);
    }
    json_out(['ok' => true, 'quote' => quote_view($quote)]);
}

/* ---------- Accept and pay ---------- */

if (trim((string) ($input['website'] ?? '')) !== '') {
    json_out(['ok' => false, 'error' => 'Please use the form.'], 400);
}
$payOption = (string) ($input['pay_option'] ?? '');
if (($input['accept'] ?? false) !== true) {
    json_out(['ok' => false, 'error' => 'Please tick the box to accept the service plan agreement.'], 422);
}
if ($payOption !== 'monthly' && $payOption !== 'year') {
    json_out(['ok' => false, 'error' => 'Please choose to pay monthly or pay the year.'], 422);
}

$result = with_quote_lock($ref, function () use ($ref, $payOption, $c, $contact) {
    $q = load_quote($ref);
    if ($q['status'] === 'paid') {
        return ['code' => 409, 'body' => ['ok' => false, 'state' => 'paid', 'error' => 'This quote is already accepted and paid.', 'quote' => quote_view($q)]];
    }
    // A quote accepted in time can still be paid after its date; an unaccepted one cannot.
    if ($q['status'] === 'sent' && quote_expired($q)) {
        return ['code' => 410, 'body' => ['ok' => false, 'state' => 'expired', 'error' => "This quote has expired. Email $contact and we'll send you a fresh one."]];
    }
    $amount = plan_amount_cents($q, $payOption);
    if ($amount > 0 && !mypos_enabled()) {
        return ['code' => 503, 'body' => ['ok' => false, 'error' => "Online payment is being set up. Please email $contact and we will invoice you directly."]];
    }

    $q['status'] = 'accepted';
    $q['accepted_at'] = gmdate('c');
    $q['accepted_ip'] = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    $q['agreement_version'] = PLAN_AGREEMENT_VERSION;
    $q['pay_option'] = $payOption;

    $order = [
        'ref'          => new_ref('PLAN'),
        'status'       => 'pending',
        'created_at'   => gmdate('c'),
        'amount'       => $amount,
        'currency'     => $c['currency'],
        'name'         => $q['name'],
        'email'        => $q['email'],
        'business'     => $q['business'],
        'phone'        => $q['phone'],
        'notes'        => "Service plan quote {$q['ref']}" . ($q['audit_ref'] !== '' ? " after audit {$q['audit_ref']}" : '') . '. Plan agreement ' . PLAN_AGREEMENT_VERSION . " accepted {$q['accepted_at']}.",
        'source'       => 'quote',
        'mypos_trnref' => '',
        'type'         => 'plan',
        'quote_ref'    => $q['ref'],
        'audit_ref'    => $q['audit_ref'],
        'tier_id'      => $q['tier_id'],
        'tier_name'    => $q['tier_name'],
        'monthly'      => (int) $q['monthly'],
        'setup'        => (int) $q['setup'],
        'credit'       => (int) $q['credit'],
        'pay_option'   => $payOption,
        'founding'     => (bool) $q['founding'],
        // The audit follow-up emails in api/cron.php don't apply to plan orders.
        'reminded_at'  => 'not used for plans',
        'referral_at'  => 'not used for plans',
        'feedback_at'  => 'not used for plans',
    ];
    try {
        $start = $amount > 0 ? mypos_start_checkout($order) : null;
        if ($start === null) {
            save_record($order);
        }
    } catch (Throwable $e) {
        error_log('NWC quote checkout: ' . $e->getMessage());
        return ['code' => 502, 'body' => ['ok' => false, 'error' => "We could not start the payment. Please try again, or email $contact."]];
    }
    $q['order_ref'] = $order['ref'];
    save_quote($q);
    track_event('quote_accepted', 'quote');
    return ['code' => 200, 'order' => $order, 'start' => $start];
});

if ($result['code'] !== 200) {
    json_out($result['body'], $result['code']);
}

$order = $result['order'];
if ($result['start'] === null) {
    // Nothing to pay today (the audit credit covers the setup fee): start the plan now.
    // Runs outside the quote lock, because fulfilment marks the quote paid.
    try {
        fulfil_paid_order($order['ref'], ['amount' => 0, 'currency' => $order['currency'], 'transaction_id' => '']);
    } catch (Throwable $e) {
        error_log('NWC quote zero-amount: ' . $e->getMessage());
        json_out(['ok' => false, 'error' => "Your acceptance is saved, but we couldn't start the plan automatically. We'll be in touch, or email $contact and quote {$order['ref']}."], 500);
    }
    json_out(['ok' => true, 'paid' => true, 'reference' => $order['ref'],
        'redirect' => 'payment-complete.html?ref=' . rawurlencode($order['ref'])]);
}
json_out(['ok' => true, 'paid' => false, 'reference' => $order['ref']] + $result['start']);

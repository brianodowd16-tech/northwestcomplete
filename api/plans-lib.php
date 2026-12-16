<?php
/**
 * Service plans on autopilot: onboarding when a plan is paid, then monthly billing,
 * late-payment reminders, notice and the end of a plan. Used by _lib.php (fulfilment),
 * api/cron.php (billing), api/plan-setup.php and api/plan-admin.php.
 *
 * A plan lives in data_dir/plans/{ORDER_REF}.json:
 *   ref, order_ref, quote_ref, audit_ref, name, email, business, phone, tier_id, tier_name,
 *   setup, credit, monthly (euros, like tiers.json), currency, founding, pay_option ('monthly'|'year'),
 *   start_date, min_end (start + 12 months), next_period, next_invoice_date,
 *   status ('active'|'ended'), notice_at, notice_by, end_date, invoices[], created_at, automation{}
 *
 * Dates are YYYY-MM-DD. end_date and min_end are the first day NOT covered: fees run up to
 * (not including) that date. Period n runs from start + (n-1) months to start + n months.
 *
 * Billing rules (plan agreement section 3):
 *  - The checkout collects the setup fee less the audit credit, plus the first 12 months
 *    (10% off) when pay_option is 'year'. It does not collect a monthly fee for 'monthly'.
 *  - 'monthly': month 1 is invoiced on the start date, by plan_activate(); then each month in
 *    advance on the same day of the month. If an order ever does include month 1 (amount at least
 *    setup - credit + monthly), month 1 is recorded as paid at checkout instead.
 *  - 'year': months 1 to 12 are recorded as paid at checkout; the next invoice is start + 12 months,
 *    at the normal monthly fee (founding clients keep their price; for others, change "monthly"
 *    in the plan file after giving 60 days' notice, agreement 3.7).
 *  - Invoices are due 14 days after their date. 14 days after the due date, if Xero still shows
 *    the invoice unpaid, the client gets one polite reminder; 14 days after that reminder the team
 *    is told the plan may be paused. Nothing is ever paused automatically.
 *  - Notice: set with api/plan-admin.php (or notice_at in the plan file). end_date =
 *    max(notice date + 30 days, min_end). The last part-month is charged pro rata to end_date.
 *    On end_date the plan becomes 'ended' and the team gets the handover checklist (agreement 5.3).
 *
 * Every invoice is raised at most once: a period is recorded before Xero is called, so a crash
 * or a second cron run never bills twice (an interrupted one is flagged to the team instead).
 */

require_once __DIR__ . '/_lib.php';

const PLAN_TERM_MONTHS = 12;
const PLAN_NOTICE_DAYS = 30;
const PLAN_PAYMENT_DAYS = 14;
const PLAN_REMINDER_DAYS = 14;   // after the due date
const PLAN_PAUSE_DAYS = 14;      // after the reminder
const PLAN_HANDOVER_DAYS = 30;
const PLAN_SETUP_CHASE_DAYS = 3; // remind the client once if the setup questionnaire is still empty

/** Today's date. NWC_TODAY (environment only, for tests) moves the clock. */
function plan_today(): string
{
    $t = getenv('NWC_TODAY');
    return is_string($t) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $t) ? $t : gmdate('Y-m-d');
}

function plan_valid_ref(string $ref): bool
{
    return (bool) preg_match('/^PLAN-\d{8}-[A-F0-9]{6}$/', $ref);
}

/** Adds months, keeping the start date's day where the month has it (31 Jan + 1 = 28 or 29 Feb). */
function plan_add_months(string $date, int $months): string
{
    [$y, $m, $d] = array_map('intval', explode('-', substr($date, 0, 10)));
    $index = $y * 12 + ($m - 1) + $months;
    $y = intdiv($index, 12);
    $m = $index % 12 + 1;
    $last = (int) gmdate('t', gmmktime(0, 0, 0, $m, 1, $y));
    return sprintf('%04d-%02d-%02d', $y, $m, min($d, $last));
}

function plan_add_days(string $date, int $days): string
{
    return gmdate('Y-m-d', strtotime(substr($date, 0, 10) . ' 00:00:00 UTC') + $days * 86400);
}

function plan_days_between(string $from, string $to): int
{
    return (int) round((strtotime($to . ' 00:00:00 UTC') - strtotime($from . ' 00:00:00 UTC')) / 86400);
}

function plan_nice_date(string $date): string
{
    return gmdate('j F Y', strtotime($date . ' 00:00:00 UTC'));
}

function plan_money(float $euros, string $currency = 'EUR'): string
{
    return format_amount((int) round($euros * 100), $currency);
}

/* ---------- Storage ---------- */

function plan_path(string $ref): string
{
    return store_dir('plans') . '/' . $ref . '.json';
}

function plan_load(string $ref): ?array
{
    if (!plan_valid_ref($ref) || !is_readable(plan_path($ref))) {
        return null;
    }
    $p = json_decode((string) file_get_contents(plan_path($ref)), true);
    return is_array($p) ? $p : null;
}

function plan_save(array $plan): void
{
    $plan['updated_at'] = gmdate('c');
    write_json(plan_path($plan['ref']), $plan);
}

/** Runs $fn with the plan locked, saves what it returns (if an array) and returns that. */
function plan_locked(string $ref, callable $fn)
{
    $lock = fopen(plan_path($ref) . '.lock', 'c');
    flock($lock, LOCK_EX);
    try {
        $plan = plan_load($ref);
        $result = $fn($plan);
        if (is_array($result) && isset($result['ref'])) {
            plan_save($result);
        }
        return $result;
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

/* ---------- The setup questionnaire spec and checklists (plan-setup.json) ---------- */

function plan_setup_spec(): array
{
    static $spec = null;
    $spec ??= json_decode((string) @file_get_contents(dirname(__DIR__) . '/plan-setup.json'), true) ?: [];
    return $spec;
}

/** The checklist blocks a tier uses, in order: start, core, ...its own..., finish. */
function plan_tier_blocks(string $tierId): array
{
    $includes = plan_setup_spec()['includes'][$tierId] ?? ['core'];
    return array_merge(['start'], $includes, ['finish']);
}

/** The ordered setup steps for a tier: [['block' => title, 'step' => text], ...]. */
function plan_checklist(string $tierId): array
{
    $spec = plan_setup_spec();
    $steps = [];
    foreach (plan_tier_blocks($tierId) as $block) {
        $b = $spec['checklists'][$block] ?? null;
        foreach ((array) ($b['steps'] ?? []) as $s) {
            $steps[] = ['block' => (string) ($b['title'] ?? $block), 'step' => (string) $s];
        }
    }
    return $steps;
}

/** The client's signed setup questionnaire link, or '' if no link secret is configured. */
function plan_setup_url(string $ref): string
{
    if (link_secret() === '') {
        return '';
    }
    return rtrim(nwc_config()['site_url'], '/') . '/plan-setup.html?ref=' . rawurlencode($ref) . '&t=' . preaudit_token($ref);
}

function plan_setup_answers(string $ref): ?array
{
    $path = store_dir('plan-setup') . '/' . $ref . '.json';
    $saved = is_readable($path) ? json_decode((string) file_get_contents($path), true) : null;
    return is_array($saved) ? $saved : null;
}

/** The audit behind a plan: on the order, else on its quote, else the client's latest paid audit. */
function plan_audit_ref(array $plan): string
{
    $ref = (string) ($plan['audit_ref'] ?? '');
    if ($ref !== '') {
        return $ref;
    }
    $quoteRef = (string) ($plan['quote_ref'] ?? '');
    if ($quoteRef !== '' && preg_match('/^[A-Z]+-\d{8}-[A-F0-9]{6}$/', $quoteRef)) {
        $q = json_decode((string) @file_get_contents(store_dir('quotes') . '/' . $quoteRef . '.json'), true);
        if (is_array($q) && !empty($q['audit_ref'])) {
            return (string) $q['audit_ref'];
        }
    }
    $email = strtolower((string) ($plan['email'] ?? ''));
    foreach (list_store('orders') as $o) {
        if (str_starts_with((string) ($o['ref'] ?? ''), 'AUDIT-') && ($o['status'] ?? '') === 'paid' && strtolower((string) ($o['email'] ?? '')) === $email) {
            return (string) $o['ref'];
        }
    }
    return '';
}

/* ---------- Activation ---------- */

/** True if the order already paid for month 1 (pay_option 'year', or an amount that covers it). */
function plan_month1_collected(array $order): bool
{
    if (($order['pay_option'] ?? '') === 'year') {
        return true;
    }
    $setupDue = max(0, (float) $order['setup'] - (float) ($order['credit'] ?? 0));
    return (int) $order['amount'] >= (int) round(($setupDue + (float) $order['monthly']) * 100);
}

/**
 * Called once when a plan order is paid. Creates the plan, then runs each onboarding step
 * independently: the month-1 invoice if due, the Odoo setup project, the client welcome
 * email and the team email. Calling it again for the same order changes nothing.
 */
function plan_activate(array $order): array
{
    $ref = (string) ($order['ref'] ?? '');
    if (!plan_valid_ref($ref) || ($order['status'] ?? '') !== 'paid') {
        throw new InvalidArgumentException("Not a paid plan order: $ref");
    }
    $already = false;
    $plan = plan_locked($ref, function (?array $existing) use ($order, $ref, &$already) {
        if ($existing !== null) {
            $already = true;
            return null;
        }
        $today = plan_today();
        $plan = [
            'ref'        => $ref,
            'order_ref'  => $ref,
            'quote_ref'  => (string) ($order['quote_ref'] ?? ''),
            'audit_ref'  => (string) ($order['audit_ref'] ?? ''),
            'name'       => (string) $order['name'],
            'email'      => (string) $order['email'],
            'business'   => (string) ($order['business'] ?? ''),
            'phone'      => (string) ($order['phone'] ?? ''),
            'tier_id'    => (string) $order['tier_id'],
            'tier_name'  => (string) $order['tier_name'],
            'setup'      => (float) $order['setup'],
            'credit'     => (float) ($order['credit'] ?? 0),
            'monthly'    => (float) $order['monthly'],
            'currency'   => (string) ($order['currency'] ?? 'EUR'),
            'founding'   => (bool) ($order['founding'] ?? false),
            'pay_option' => ($order['pay_option'] ?? '') === 'year' ? 'year' : 'monthly',
            'start_date' => $today,
            'min_end'    => plan_add_months($today, PLAN_TERM_MONTHS),
            'next_period' => 1,
            'next_invoice_date' => $today,
            'status'     => 'active',
            'notice_at'  => null,
            'notice_by'  => null,
            'end_date'   => null,
            'invoices'   => [],
            'created_at' => gmdate('c'),
            'automation' => [],
        ];
        $plan['audit_ref'] = plan_audit_ref($plan);

        // What the checkout already collected.
        if (plan_month1_collected($order)) {
            $months = $plan['pay_option'] === 'year' ? PLAN_TERM_MONTHS : 1;
            $paidFees = round((int) $order['amount'] / 100 - max(0, $plan['setup'] - $plan['credit']), 2);
            $plan['invoices'][] = [
                'period' => 1, 'periods' => $months, 'date' => $today, 'from' => $today, 'to' => plan_add_months($today, $months),
                'amount' => $paidFees, 'status' => 'paid', 'paid_at' => (string) ($order['paid_at'] ?? gmdate('c')),
                'order_ref' => $ref, 'source' => 'checkout',
            ];
            $plan['next_period'] = $months + 1;
            $plan['next_invoice_date'] = plan_add_months($today, $months);
        }

        $steps = [
            'invoice'      => function () use (&$plan, $today) {
                $raised = plan_bill_due($plan, $today);
                return $raised ? implode('; ', $raised) : 'not due (paid at checkout)';
            },
            'odoo'         => function () use (&$plan) { return odoo_enabled() ? plan_odoo_project($plan) : 'not configured'; },
            'client_email' => function () use (&$plan) { return plan_email_welcome($plan) ? 'sent' : 'failed'; },
        ];
        foreach ($steps as $name => $step) {
            try {
                $plan['automation'][$name] = $step();
            } catch (Throwable $e) {
                error_log("NWC plan $name failed for $ref: " . $e->getMessage());
                $plan['automation'][$name] = 'failed: ' . mb_substr($e->getMessage(), 0, 300);
            }
        }
        try {
            $plan['automation']['team_email'] = plan_email_team_start($plan) ? 'sent' : 'failed';
        } catch (Throwable $e) {
            $plan['automation']['team_email'] = 'failed: ' . mb_substr($e->getMessage(), 0, 300);
        }
        return $plan;
    });
    if ($already) {
        return ['plan' => 'already active'];
    }
    return ['plan' => "created, next invoice {$plan['next_invoice_date']}"] + $plan['automation'];
}

/** Odoo project "Setup: BUSINESS (TIER)" with one task per checklist step, in order. */
function plan_odoo_project(array $plan): array
{
    $client = $plan['business'] !== '' ? $plan['business'] : $plan['name'];
    $partner = odoo_upsert_partner($plan['name'], $plan['email'], $plan['business'], $plan['phone']);
    $project = odoo_create('project.project', [
        'name'       => "Setup: $client ({$plan['tier_name']})",
        'partner_id' => $partner,
        'description' => "Plan {$plan['ref']}, started {$plan['start_date']}. Setup questionnaire answers arrive by email.",
    ]);
    $tasks = [];
    foreach (plan_checklist($plan['tier_id']) as $i => $s) {
        $tasks[] = ['name' => $s['step'], 'project_id' => $project, 'sequence' => ($i + 1) * 10, 'description' => $s['block'] . " ({$plan['ref']})"];
    }
    if ($tasks) {
        odoo_call('project.task', 'create', ['vals_list' => $tasks], [$tasks]);
    }
    return ['project' => $project, 'tasks' => count($tasks)];
}

/* ---------- Emails ---------- */

/** Where invoices and payment reminders go: the billing email from the setup questionnaire, else the client. */
function plan_billing_email(array $plan): string
{
    return (string) (($plan['billing_email'] ?? '') !== '' ? $plan['billing_email'] : $plan['email']);
}

function plan_client_mail(array $plan, string $subject, string $body, ?string $to = null): bool
{
    $c = nwc_config();
    return send_mail($to ?? $plan['email'], $subject, $body . "\nNorthwest Complete\n{$c['site_url']}\n", $c['notify_email']);
}

function plan_team_mail(array $plan, string $subject, string $body): bool
{
    $c = nwc_config();
    $client = $plan['business'] !== '' ? $plan['business'] : $plan['name'];
    $replyTo = sprintf('"%s" <%s>', str_replace(['"', '\\', '<', '>'], '', $plan['name']), $plan['email']);
    $admin = rtrim($c['site_url'], '/') . '/api/plan-admin.php?key=YOUR_ADMIN_KEY&ref=' . $plan['ref'];
    return send_mail($c['notify_email'], "$subject: $client ({$plan['tier_name']}) {$plan['ref']}", $body . "\nPlan record: $admin\n", $replyTo);
}

function plan_billing_summary(array $plan): string
{
    $monthly = plan_money($plan['monthly'], $plan['currency']);
    if ($plan['pay_option'] === 'year') {
        $line = "Your first 12 months are paid. From " . plan_nice_date($plan['next_invoice_date']) . " the monthly fee of $monthly is invoiced monthly in advance, payable within 14 days.";
    } else {
        $line = "Your monthly fee of $monthly is invoiced monthly in advance from your start date, payable within 14 days. The first invoice comes separately today.";
    }
    $line .= "\nYour plan started on " . plan_nice_date($plan['start_date']) . ". The minimum term runs to " . plan_nice_date($plan['min_end'])
        . ", then the plan continues month to month until either of us gives 30 days' notice.";
    if ($plan['founding']) {
        $line .= "\nAs a founding client, your price stays the same for as long as your plan continues.";
    }
    return $line;
}

function plan_email_welcome(array $plan): bool
{
    $setup = plan_setup_url($plan['ref']);
    $steps = [];
    $steps[] = $setup !== ''
        ? "Fill in the short setup questionnaire (about 10 minutes): who we work with, who approves each stage, the admin access to arrange, and anything we must not disrupt:\n   $setup"
        : "Reply to this email with your main contact, who approves each stage, and anything we must not disrupt.";
    $steps[] = "Ibrahim, who leads delivery, will be in touch to book a short kick-off call with you.";
    $steps[] = "We set things up in stages and test each one with you before it goes live.";
    $steps[] = "Once everything is live, you get a written handover of what we built, and we keep it running each month.";
    $list = '';
    foreach ($steps as $i => $s) {
        $list .= ($i + 1) . ". $s\n";
    }
    $body = "Hi " . first_name($plan['name']) . ",\n\n"
        . "Welcome to Northwest Complete, and thank you. Your {$plan['tier_name']} plan is confirmed.\n\n"
        . "Reference: {$plan['ref']}\n"
        . (defined('PLAN_AGREEMENT_VERSION') ? 'Plan agreement: ' . PLAN_AGREEMENT_VERSION . ', ' . rtrim(nwc_config()['site_url'], '/') . "/plan-agreement.html\n" : '')
        . (!empty($plan['founding']) ? "As a founding client, you keep these prices for as long as your plan continues without a break.\n" : '')
        . "\nWhat happens next:\n$list\n"
        . "Please never send passwords by email. We set up our own named admin account with you instead.\n\n"
        . "Billing:\n" . plan_billing_summary($plan) . "\n\n"
        . "If you have any questions, just reply to this email.\n";
    return plan_client_mail($plan, "Welcome to your {$plan['tier_name']} plan ({$plan['ref']})", $body);
}

function plan_email_team_start(array $plan): bool
{
    $lines = '';
    foreach (plan_checklist($plan['tier_id']) as $i => $s) {
        $lines .= sprintf("%2d. %s\n", $i + 1, $s['step']);
    }
    $auto = '';
    foreach ($plan['automation'] as $k => $v) {
        $auto .= sprintf("  %-13s %s\n", $k . ':', is_array($v) ? json_encode($v) : $v);
    }
    $body = "New {$plan['tier_name']} plan to set up.\n\n"
        . "Client:    {$plan['name']} <{$plan['email']}>" . ($plan['phone'] !== '' ? ", {$plan['phone']}" : '') . "\n"
        . "Business:  " . ($plan['business'] ?: '-') . "\n"
        . "Started:   {$plan['start_date']} (minimum term to {$plan['min_end']})\n"
        . "Monthly:   " . plan_money($plan['monthly'], $plan['currency']) . ($plan['pay_option'] === 'year' ? ', first 12 months paid upfront' : ', invoiced monthly') . ($plan['founding'] ? ', founding client' : '') . "\n"
        . "Next invoice: {$plan['next_invoice_date']}\n"
        . "Quote:     " . ($plan['quote_ref'] ?: '-') . "   Audit: " . ($plan['audit_ref'] ?: '-') . "\n\n"
        . "Next: Ibrahim books the kick-off call. The client has the setup questionnaire link; its answers arrive by email.\n\n"
        . "Setup checklist (draft, docs/delivery-checklists.md):\n$lines\n"
        . "Automation:\n$auto";
    return plan_team_mail($plan, 'Plan setup to start', $body);
}

/* ---------- Billing ---------- */

/** True if period $n is already covered by an invoice on the plan. */
function plan_period_billed(array $plan, int $n): bool
{
    foreach ($plan['invoices'] as $inv) {
        $p = (int) ($inv['period'] ?? 0);
        if ($n >= $p && $n < $p + (int) ($inv['periods'] ?? 1)) {
            return true;
        }
    }
    return false;
}

/** [from, to, amount in euros, pro rata?] for period $n, cut short at end_date. */
function plan_period(array $plan, int $n): array
{
    $from = plan_add_months($plan['start_date'], $n - 1);
    $to = plan_add_months($plan['start_date'], $n);
    $amount = (float) $plan['monthly'];
    $prorata = false;
    if (!empty($plan['end_date']) && $plan['end_date'] < $to) {
        $amount = round($amount * plan_days_between($from, $plan['end_date']) / plan_days_between($from, $to), 2);
        $to = $plan['end_date'];
        $prorata = true;
    }
    return [$from, $to, $amount, $prorata];
}

/**
 * Raises every invoice that is due by $today, once each, and moves next_invoice_date on.
 * Returns a short description of each invoice raised. Saves nothing: the caller holds the lock.
 */
function plan_bill_due(array &$plan, string $today): array
{
    $done = [];
    for ($guard = 0; $guard < 24; $guard++) {
        $n = (int) $plan['next_period'];
        $date = plan_add_months($plan['start_date'], $n - 1);
        $plan['next_invoice_date'] = $date;
        if (($plan['status'] ?? '') !== 'active' || $date > $today || (!empty($plan['end_date']) && $date >= $plan['end_date'])) {
            break;
        }
        if (!plan_period_billed($plan, $n)) {
            [$from, $to, $amount, $prorata] = plan_period($plan, $n);
            $inv = ['period' => $n, 'periods' => 1, 'date' => $date, 'due_date' => plan_add_days($date, PLAN_PAYMENT_DAYS),
                'from' => $from, 'to' => $to, 'amount' => $amount, 'prorata' => $prorata, 'status' => 'creating', 'created_at' => gmdate('c')];
            // Record the period before calling Xero, so it can never be billed twice.
            $plan['invoices'][] = $inv;
            $i = array_key_last($plan['invoices']);
            plan_save($plan);
            try {
                $plan['invoices'][$i] = plan_raise_invoice($plan, $inv);
            } catch (Throwable $e) {
                error_log("NWC plan invoice failed for {$plan['ref']} period $n: " . $e->getMessage());
                $plan['invoices'][$i]['status'] = 'failed';
                $plan['invoices'][$i]['error'] = mb_substr($e->getMessage(), 0, 300);
                plan_email_raise_invoice($plan, $plan['invoices'][$i], 'Xero could not create it: ' . $plan['invoices'][$i]['error']);
            }
            $done[] = "month $n " . $plan['invoices'][$i]['status'];
        }
        $plan['next_period'] = $n + 1;
        $plan['next_invoice_date'] = plan_add_months($plan['start_date'], $n);
    }
    return $done;
}

function plan_invoice_text(array $plan, array $inv): string
{
    return "{$plan['tier_name']} plan, monthly fee, " . plan_nice_date($inv['from']) . ' to ' . plan_nice_date(plan_add_days($inv['to'], -1))
        . ($inv['prorata'] ? ' (part month, to the end of the plan)' : '') . " ({$plan['ref']})";
}

/** Creates the invoice in Xero, or asks the team to raise it if Xero isn't connected. */
function plan_raise_invoice(array $plan, array $inv): array
{
    if (!xero_enabled()) {
        $inv['status'] = plan_email_raise_invoice($plan, $inv, 'Xero is not connected, so please raise this invoice by hand.') ? 'notice_sent' : 'failed';
        return $inv;
    }
    $c = nwc_config();
    $line = array_filter([
        'Description' => plan_invoice_text($plan, $inv),
        'Quantity'    => 1,
        'UnitAmount'  => round((float) $inv['amount'], 2),
        'AccountCode' => (string) ($c['xero_plan_account_code'] ?? '') !== '' ? $c['xero_plan_account_code'] : $c['xero_sales_account_code'],
        'TaxType'     => $c['xero_tax_type'],
    ], fn ($v) => $v !== '');
    $contact = ['Name' => $plan['business'] !== '' ? $plan['business'] : $plan['name'], 'EmailAddress' => plan_billing_email($plan)];
    $res = xero_call('POST', '/Invoices', ['Invoices' => [[
        'Type'            => 'ACCREC',
        'Contact'         => $contact,
        'Date'            => $inv['date'],
        'DueDate'         => $inv['due_date'],
        'Reference'       => $plan['ref'] . ' M' . $inv['period'],
        'CurrencyCode'    => $plan['currency'],
        'Status'          => 'AUTHORISED',
        'LineAmountTypes' => $c['xero_line_amount_types'],
        'LineItems'       => [$line],
    ]]]);
    $x = $res['Invoices'][0] ?? null;
    if (!$x || empty($x['InvoiceID'])) {
        throw new RuntimeException('Xero did not return an invoice');
    }
    $inv['xero_id'] = $x['InvoiceID'];
    $inv['number'] = $x['InvoiceNumber'] ?? '';
    $inv['status'] = 'raised';
    if ($c['xero_email_invoice']) {
        try {
            xero_call('POST', '/Invoices/' . $x['InvoiceID'] . '/Email', new stdClass());
            $inv['emailed'] = true;
        } catch (Throwable $e) {
            $inv['emailed'] = false;
            plan_team_mail($plan, 'Send plan invoice', "Xero created invoice {$inv['number']} for month {$inv['period']} but could not email it: "
                . mb_substr($e->getMessage(), 0, 200) . "\nPlease send it to " . plan_billing_email($plan) . " from Xero.\n");
        }
    }
    return $inv;
}

function plan_email_raise_invoice(array $plan, array $inv, string $why): bool
{
    $body = "$why\n\n"
        . "Bill to:     " . ($plan['business'] !== '' ? $plan['business'] : $plan['name']) . ' <' . plan_billing_email($plan) . ">\n"
        . "Description: " . plan_invoice_text($plan, $inv) . "\n"
        . "Amount:      " . plan_money((float) $inv['amount'], $plan['currency']) . "\n"
        . "Invoice date: {$inv['date']}\n"
        . "Due date:    {$inv['due_date']} (14 days)\n"
        . "Reference:   {$plan['ref']} M{$inv['period']}\n\n"
        . "Late-payment reminders only run for invoices made through Xero. When it is paid, mark it with:\n"
        . "  api/plan-admin.php  action=paid  ref={$plan['ref']}  period={$inv['period']}\n";
    return plan_team_mail($plan, 'Raise plan invoice', $body);
}

/** Checks Xero for unpaid invoices: one reminder 14 days after due, a team warning 14 days after that. */
function plan_check_payments(array &$plan, string $today, array &$report): void
{
    foreach ($plan['invoices'] as $i => $inv) {
        if (($inv['status'] ?? '') === 'creating' && empty($inv['flagged_at'])) {
            // Interrupted between recording and Xero: never re-bill, ask the team to check.
            plan_team_mail($plan, 'Check plan invoice', "Raising the invoice for month {$inv['period']} ({$inv['date']}, " . plan_money((float) $inv['amount'], $plan['currency'])
                . ") was interrupted. Please check Xero for reference {$plan['ref']} M{$inv['period']} and raise it by hand if it is missing.\n");
            $plan['invoices'][$i]['flagged_at'] = gmdate('c');
            continue;
        }
        if (($inv['status'] ?? '') !== 'raised' || empty($inv['xero_id']) || empty($inv['due_date'])) {
            continue;
        }
        $remindOn = plan_add_days($inv['due_date'], PLAN_REMINDER_DAYS);
        if ($today < $remindOn || ($inv['checked_on'] ?? '') === $today || !xero_enabled()) {
            continue;
        }
        $res = xero_call('GET', '/Invoices/' . rawurlencode($inv['xero_id']));
        $x = $res['Invoices'][0] ?? [];
        $plan['invoices'][$i]['checked_on'] = $today;
        $status = strtoupper((string) ($x['Status'] ?? ''));
        if ($status === 'PAID' || (isset($x['AmountDue']) && (float) $x['AmountDue'] <= 0 && $status !== '')) {
            $plan['invoices'][$i]['status'] = 'paid';
            $plan['invoices'][$i]['paid_at'] = gmdate('c');
            continue;
        }
        if (in_array($status, ['VOIDED', 'DELETED'], true)) {
            $plan['invoices'][$i]['status'] = 'void';
            continue;
        }
        $due = (float) ($x['AmountDue'] ?? $inv['amount']);
        if (empty($inv['reminded_at'])) {
            if (plan_email_reminder($plan, $inv, $due)) {
                $plan['invoices'][$i]['reminded_at'] = $today;
                $report['plan_reminders']++;
            }
        } elseif (empty($inv['pause_warned_at']) && $today >= plan_add_days($inv['reminded_at'], PLAN_PAUSE_DAYS)) {
            $body = "Invoice " . ($inv['number'] ?: $plan['ref'] . ' M' . $inv['period']) . " for " . plan_money($due, $plan['currency'])
                . " (month {$inv['period']}, due {$inv['due_date']}) is still unpaid. We sent the client a reminder on {$inv['reminded_at']}.\n\n"
                . "Under section 3.5 of the plan agreement we may now pause the plan's services until it is paid. Nothing has been paused: "
                . "that is your decision. Usually a friendly call first is best. We never delete or withhold the client's data because of late payment.\n";
            if (plan_team_mail($plan, 'Unpaid plan invoice, may pause', $body)) {
                $plan['invoices'][$i]['pause_warned_at'] = $today;
                $report['plan_pause_warnings']++;
            }
        }
    }
}

function plan_email_reminder(array $plan, array $inv, float $due): bool
{
    $number = $inv['number'] ?: "{$plan['ref']} M{$inv['period']}";
    $body = "Hi " . first_name($plan['name']) . ",\n\n"
        . "A quick, friendly reminder: invoice $number for " . plan_money($due, $plan['currency']) . " (your {$plan['tier_name']} plan, "
        . plan_nice_date($inv['from']) . ' to ' . plan_nice_date(plan_add_days($inv['to'], -1)) . ") was due on " . plan_nice_date($inv['due_date'])
        . " and we haven't received payment yet.\n\n"
        . "If you've already paid, thank you, and please ignore this. If anything about the invoice isn't right, or you'd like a copy, just reply and we'll sort it.\n\n"
        . "As set out in your plan agreement, if an invoice is still unpaid 14 days after this reminder we may pause the plan's services until it is paid. We'd much rather not, so do get in touch if there's a problem.\n";
    return plan_client_mail($plan, "Reminder: invoice $number", $body, plan_billing_email($plan));
}

/* ---------- Notice and the end of a plan ---------- */

/** Works out end_date from notice_at and emails the team and the client, once. */
function plan_apply_notice(array &$plan, array &$report): void
{
    if (empty($plan['notice_at']) || !empty($plan['end_date']) || ($plan['status'] ?? '') !== 'active') {
        return;
    }
    $notice = substr((string) $plan['notice_at'], 0, 10);
    $byNotice = plan_add_days($notice, PLAN_NOTICE_DAYS);
    $plan['notice_at'] = $notice;
    $plan['end_date'] = max($byNotice, $plan['min_end']);
    $report['plan_notices']++;

    // Anything already invoiced past the end date needs a credit note.
    $credit = '';
    foreach ($plan['invoices'] as $inv) {
        $to = (string) ($inv['to'] ?? '');
        $from = (string) ($inv['from'] ?? '');
        if ($to > $plan['end_date'] && in_array($inv['status'] ?? '', ['raised', 'paid', 'notice_sent'], true) && empty($inv['order_ref'])) {
            $days = plan_days_between(max($from, $plan['end_date']), $to);
            $share = round((float) $inv['amount'] * $days / max(1, plan_days_between($from, $to)), 2);
            $credit .= "  Month {$inv['period']} (" . ($inv['number'] ?? '') . ") runs to $to: credit $days days, " . plan_money($share, $plan['currency']) . "\n";
        }
    }
    $inMin = $byNotice < $plan['min_end'];
    $team = "Notice received on $notice" . (!empty($plan['notice_by']) ? " (given by {$plan['notice_by']})" : '') . ".\n\n"
        . "Plan ends:     {$plan['end_date']}" . ($inMin ? " (the end of the minimum term; 30 days from notice would be $byNotice, and agreement 7.1 makes the fees for the rest of the minimum term due)" : '') . "\n"
        . "Invoicing:     continues monthly up to {$plan['end_date']}, the last part month pro rata, then stops on its own.\n"
        . "Handover:      due by " . plan_add_days($plan['end_date'], PLAN_HANDOVER_DAYS) . ". You'll get the handover checklist on {$plan['end_date']}.\n"
        . ($credit !== '' ? "\nAlready invoiced past the end date, please issue credit notes:\n$credit" : '')
        . "\nThe client has been sent a confirmation of the end date.\n";
    plan_team_mail($plan, 'Plan notice', $team);

    $client = "Hi " . first_name($plan['name']) . ",\n\n"
        . "This is to confirm notice to end your {$plan['tier_name']} plan ({$plan['ref']}), received on " . plan_nice_date($notice) . ".\n\n"
        . "Your plan ends on " . plan_nice_date($plan['end_date']) . "."
        . ($inMin ? " That is the end of your 12-month minimum term, so monthly fees continue to that date, as set out in section 7.1 of your plan agreement." : " Monthly fees are invoiced up to that date and no later.") . "\n\n"
        . "Within 30 days of that date we hand over all admin access, the passwords we hold, your documentation and a copy of your data, at no charge. Then we remove our own access and confirm it in writing.\n\n"
        . "If this isn't what you meant, or you'd like to talk it over, just reply to this email.\n";
    plan_client_mail($plan, "Your {$plan['tier_name']} plan: notice received", $client);
}

/** On end_date: status 'ended' and the handover checklist to the team, once. */
function plan_end_if_due(array &$plan, string $today, array &$report): void
{
    if (($plan['status'] ?? '') !== 'active' || empty($plan['end_date']) || $today < $plan['end_date']) {
        return;
    }
    $plan['status'] = 'ended';
    $plan['ended_at'] = gmdate('c');
    $plan['next_invoice_date'] = null;
    $by = plan_add_days($plan['end_date'], PLAN_HANDOVER_DAYS);
    $unpaid = array_filter($plan['invoices'], fn ($i) => in_array($i['status'] ?? '', ['raised', 'notice_sent', 'failed'], true));
    $body = "The plan ended on {$plan['end_date']}. Invoicing has stopped.\n\n"
        . "Handover checklist (agreement 5.3), due by $by, at no charge:\n"
        . "1. Hand over all admin access to every system on the plan, to the client's named contact\n"
        . "2. Hand over the passwords we hold, through a secure route (never plain email)\n"
        . "3. Send the documentation of everything we built and configured\n"
        . "4. Send a copy of the client's data, in a format they can use\n"
        . "5. Remove our own accounts and access everywhere (including the break-glass account and monitoring alerts)\n"
        . "6. Confirm in writing to the client that our access is removed\n"
        . "7. Ibrahim confirms deletion of any client data we still hold, as their processor (agreement 6.1)\n"
        . "8. Close the Odoo setup project and stop any subscriptions we pay on their behalf\n"
        . ($unpaid ? "\nInvoices not yet shown as paid: " . implode(', ', array_map(fn ($i) => 'month ' . $i['period'] . ' (' . plan_money((float) $i['amount'], $plan['currency']) . ')', $unpaid))
            . ". The handover does not wait for payment: agreement 5.3 applies however the plan ends.\n" : '');
    if (plan_team_mail($plan, 'Plan ended, hand over', $body)) {
        $plan['handover_sent_at'] = gmdate('c');
    }
    $report['plan_ended']++;
}

/** One reminder to the client if the setup questionnaire is still empty after a few days. */
function plan_chase_setup(array &$plan, string $today, array &$report): void
{
    if (($plan['status'] ?? '') !== 'active' || !empty($plan['setup_reminded_at']) || !empty($plan['setup_submitted_at'])
        || $today < plan_add_days($plan['start_date'], PLAN_SETUP_CHASE_DAYS) || $today > plan_add_days($plan['start_date'], 30)) {
        return;
    }
    if (plan_setup_answers($plan['ref']) !== null) {
        $plan['setup_submitted_at'] = $plan['setup_submitted_at'] ?? gmdate('c');
        return;
    }
    $url = plan_setup_url($plan['ref']);
    if ($url === '') {
        return;
    }
    $body = "Hi " . first_name($plan['name']) . ",\n\n"
        . "A gentle nudge: before we start setting up your {$plan['tier_name']} plan, we need a few details from you (about 10 minutes): who we work with, who approves each stage, the admin access to arrange, and anything we must not disrupt.\n\n"
        . "$url\n\n"
        . "If it's easier, just reply to this email and we'll go through it on a call.\n";
    if (plan_client_mail($plan, 'A few details before we start your setup', $body)) {
        $plan['setup_reminded_at'] = gmdate('c');
        $report['plan_setup_chasers']++;
    }
}

/**
 * The cron step: for every plan, in this order: notice, end, billing, payments, setup chaser.
 * Each plan is locked while it is worked on, and one failing plan never stops the others.
 */
function plan_cron(?string $today = null): array
{
    $today ??= plan_today();
    $report = ['plan_invoices' => 0, 'plan_reminders' => 0, 'plan_pause_warnings' => 0, 'plan_notices' => 0, 'plan_ended' => 0, 'plan_setup_chasers' => 0, 'plan_errors' => []];
    foreach (glob(store_dir('plans') . '/PLAN-*.json') ?: [] as $file) {
        $ref = basename($file, '.json');
        try {
            plan_locked($ref, function (?array $plan) use ($ref, $today, &$report) {
                if ($plan === null) {
                    return null;
                }
                $active = ($plan['status'] ?? '') === 'active';
                if (!$active && !array_filter($plan['invoices'] ?? [], fn ($i) => ($i['status'] ?? '') === 'raised')) {
                    return null; // ended and nothing left to chase
                }
                // Billing runs before the end check, so every month up to end_date is invoiced.
                $steps = $active ? [
                    'notice'   => function () use (&$plan, &$report) { plan_apply_notice($plan, $report); },
                    'billing'  => function () use (&$plan, $today, &$report) { $report['plan_invoices'] += count(plan_bill_due($plan, $today)); },
                    'end'      => function () use (&$plan, $today, &$report) { plan_end_if_due($plan, $today, $report); },
                    'payments' => function () use (&$plan, $today, &$report) { plan_check_payments($plan, $today, $report); },
                    'setup'    => function () use (&$plan, $today, &$report) { plan_chase_setup($plan, $today, $report); },
                ] : ['payments' => function () use (&$plan, $today, &$report) { plan_check_payments($plan, $today, $report); }];
                foreach ($steps as $name => $fn) {
                    try {
                        $fn();
                    } catch (Throwable $e) {
                        error_log("NWC plan cron $ref $name: " . $e->getMessage());
                        $report['plan_errors'][] = "$ref $name: " . mb_substr($e->getMessage(), 0, 200);
                    }
                }
                return $plan;
            });
        } catch (Throwable $e) {
            error_log("NWC plan cron $ref: " . $e->getMessage());
            $report['plan_errors'][] = "$ref: " . mb_substr($e->getMessage(), 0, 200);
        }
    }
    return $report;
}

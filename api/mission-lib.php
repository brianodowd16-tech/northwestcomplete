<?php
/**
 * Mission data: every number on mission control and in the daily brief, from one place.
 * mission_data() returns the same array mission.php shows and serves as JSON.
 */
if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    http_response_code(404);
    exit;
}
require_once __DIR__ . '/_lib.php';

function mission_data(): array
{
    $c = nwc_config();
    $now = time();
    $start = (string) $c['founding_start'];
    $deadline = (string) $c['founding_deadline'];
    $yearEnd = substr($start, 0, 4) . '-12-31';
    $total = (int) $c['founding_total'];
    $offset = (int) $c['founding_taken_offset'];

    $orders = list_store('orders');
    $leads = list_store('leads');
    $isPlanOrder = fn (array $o) => ($o['type'] ?? '') === 'plan';
    $paidAll = array_values(array_filter($orders, fn ($o) => ($o['status'] ?? '') === 'paid' && (string) ($o['paid_at'] ?? '') >= $start));
    // Audits only: plan orders (type 'plan') are counted in the plan figures below, not as audits.
    $paid = array_values(array_filter($paidAll, fn ($o) => !$isPlanOrder($o)));
    $paidPlanOrders = array_values(array_filter($paidAll, $isPlanOrder));
    $day = fn (array $o) => substr((string) ($o['paid_at'] ?? ''), 0, 10);
    $byYearEnd = count(array_filter($paid, fn ($o) => $day($o) <= $yearEnd)) + $offset;
    $byDeadline = count(array_filter($paid, fn ($o) => $day($o) <= $deadline)) + $offset;
    $daysTo = fn (string $d) => max(0, (int) floor((strtotime($d . ' 23:59:59 UTC') - $now) / 86400) + 1);
    $checks = array_values(array_filter($leads, fn ($l) => ($l['type'] ?? '') === 'self-check'));
    $since = fn (int $days) => gmdate('c', $now - $days * 86400);
    $paidEmails = array_flip(array_map(fn ($o) => strtolower((string) ($o['email'] ?? '')), $paidAll));

    $m = [
        'updated' => gmdate('c', $now),
        'goals' => [
            ['label' => 'Paid audits by ' . date('j M', strtotime($yearEnd)), 'done' => $byYearEnd, 'target' => 12, 'days' => $daysTo($yearEnd)],
            ['label' => 'Founding clients by ' . date('j M', strtotime($deadline)), 'done' => $byDeadline, 'target' => $total, 'days' => $daysTo($deadline)],
        ],
        'places_left' => max(0, $total - $byDeadline),
        'revenue' => array_sum(array_map(fn ($o) => (int) $o['amount'], $paid)) / 100,
    ];
    $m['per_day'] = $m['goals'][1]['days'] > 0 ? round(max(0, $total - $byDeadline) / $m['goals'][1]['days'], 1) : max(0, $total - $byDeadline);

    $week = $since(7);
    $m['week'] = [
        'Self-checks' => count(array_filter($checks, fn ($l) => $l['created_at'] >= $week)),
        'Hot leads' => count(array_filter($checks, fn ($l) => $l['created_at'] >= $week && (int) ($l['score'] ?? 10) <= 5)),
        'Checkouts started' => count(array_filter($orders, fn ($o) => (string) ($o['created_at'] ?? '') >= $week)),
        'Audits paid' => count(array_filter($paid, fn ($o) => $o['paid_at'] >= $week)),
    ];

    // Hot leads to call now: score 0-5, last 14 days, not yet paid.
    $m['call_now'] = array_slice(array_values(array_map(fn ($l) => [
        'name' => $l['name'], 'business' => $l['business'] ?? '', 'country' => $l['country'] ?? '', 'score' => (int) $l['score'],
        'phone' => $l['phone'] ?? '', 'email' => $l['email'], 'when' => $l['created_at'],
    ], array_filter($checks, fn ($l) => $l['created_at'] >= $since(14) && (int) ($l['score'] ?? 10) <= 5 && !isset($paidEmails[strtolower($l['email'])])))), 0, 8);

    // Where buyers come from: paid audits and self-checks by source since the start.
    $src = [];
    foreach ($paidAll as $o) {
        $s = clean_source((string) ($o['source'] ?? 'direct'));
        $src[$s]['paid'] = ($src[$s]['paid'] ?? 0) + 1;
    }
    foreach ($checks as $l) {
        if ($l['created_at'] >= $start) {
            $s = clean_source((string) ($l['source'] ?? 'direct'));
            $src[$s]['checks'] = ($src[$s]['checks'] ?? 0) + 1;
        }
    }
    uasort($src, fn ($a, $b) => [($b['paid'] ?? 0), ($b['checks'] ?? 0)] <=> [($a['paid'] ?? 0), ($a['checks'] ?? 0)]);
    $m['sources'] = array_slice($src, 0, 6, true);

    // Website funnel, last 14 days (anonymous counters).
    $ev = event_totals(14);
    $n = fn (string ...$names) => array_sum(array_map(fn ($e) => array_sum($ev[$e] ?? []), $names));
    $m['funnel'] = [
        'Visits' => $n('view_home', 'view_malta'),
        'Self-checks done' => $n('selfcheck_done'),
        'Audit button clicks' => $n('click_audit'),
        'Checkouts started' => $n('checkout_created'),
        'Paid' => $n('paid'),
    ];

    // Plans and quotes from the website (folders appear empty until the first quote or plan).
    $today = gmdate('Y-m-d', $now);
    $platMin = max(1, (int) $c['platinum_min']);
    $tierFile = json_decode((string) @file_get_contents(dirname(__DIR__) . '/tiers.json'), true);
    $tiers = [];
    foreach ((array) ($tierFile['tiers'] ?? []) as $t) {
        $tiers[strtolower((string) $t['id'])] = $t;
        $tiers[strtolower((string) $t['name'])] = $t;
    }
    $tierOf = function (array $r) use ($tiers): array {
        $t = $tiers[strtolower((string) ($r['tier_id'] ?? $r['tier'] ?? $r['tier_name'] ?? ''))] ?? null;
        return [(string) ($r['tier_name'] ?? $t['name'] ?? $r['tier'] ?? 'Unknown'), $t];
    };
    // Year-1 value in euros: setup + 12 x monthly. Plans may not store setup, so fall back to the tier's setup fee.
    $year1 = function (array $r) use ($tierOf): float {
        $setup = $r['setup'] ?? ($tierOf($r)[1]['setup'] ?? 0);
        return (float) $setup + 12 * (float) ($r['monthly'] ?? 0);
    };
    $who = fn (array $r) => strtolower(trim((string) ($r['email'] ?? ''))) ?: (string) ($r['ref'] ?? '');

    $plans = list_store('plans');
    $active = array_values(array_filter($plans, fn ($p) => ($p['status'] ?? 'active') === 'active'));
    $m['mrr'] = array_sum(array_map(fn ($p) => (float) ($p['monthly'] ?? 0), $active));
    $m['arr'] = $m['mrr'] * 12;

    // Platinum-level website clients: active plans and paid plan orders worth platinum_min or more in year 1,
    // one per client (by email), so a paid plan order and the plan it became count once.
    $platWeb = [];
    foreach (array_merge($active, $paidPlanOrders) as $r) {
        if ($year1($r) >= $platMin) {
            $platWeb[$who($r)] = true;
        }
    }
    // Every client the website already knows about, to keep their Odoo deals out of the totals.
    $webEmails = $paidEmails;
    foreach (array_merge($plans, $paidPlanOrders) as $r) {
        $webEmails[strtolower((string) ($r['email'] ?? ''))] = true;
    }
    unset($webEmails['']);

    // Revenue from the website since founding_start: paid audits + paid plan orders (cents) + invoices raised on plans.
    // Plan invoice amounts are in euros like monthly; an invoice tied to an order_ref is the plan order itself and is
    // already counted, and void or cancelled invoices are skipped.
    $m['audit_revenue'] = array_sum(array_map(fn ($o) => (int) ($o['amount'] ?? 0), $paid)) / 100;
    $m['plan_order_revenue'] = array_sum(array_map(fn ($o) => (int) ($o['amount'] ?? 0), $paidPlanOrders)) / 100;
    $m['plan_invoice_revenue'] = 0;
    foreach ($plans as $p) {
        foreach ((array) ($p['invoices'] ?? []) as $inv) {
            if (is_array($inv) && (string) ($inv['date'] ?? '') >= $start && empty($inv['order_ref'])
                && !in_array(strtolower((string) ($inv['status'] ?? '')), ['void', 'voided', 'cancelled', 'canceled'], true)) {
                $m['plan_invoice_revenue'] += (float) ($inv['amount'] ?? 0);
            }
        }
    }

    // Deal stages from Odoo CRM, if connected.
    $m['pipeline'] = null;
    if (odoo_enabled()) {
        try {
            $dom = [['type', '=', 'opportunity'], ['active', '=', true]];
            $rows = odoo_call('crm.lead', 'search_read', ['domain' => $dom, 'fields' => ['stage_id', 'expected_revenue'], 'limit' => 2000], [$dom, ['stage_id', 'expected_revenue'], 0, 2000]);
            $stages = [];
            foreach ((array) $rows as $r) {
                $name = is_array($r['stage_id'] ?? null) ? (string) $r['stage_id'][1] : 'No stage';
                $stages[$name]['count'] = ($stages[$name]['count'] ?? 0) + 1;
                $stages[$name]['value'] = ($stages[$name]['value'] ?? 0) + (float) ($r['expected_revenue'] ?? 0);
            }
            $m['pipeline'] = $stages;
            $wonDom = [['type', '=', 'opportunity'], ['stage_id.is_won', '=', true], ['date_closed', '>=', $start]];
            $f = ['expected_revenue', 'email_from', 'description'];
            $won = (array) odoo_call('crm.lead', 'search_read', ['domain' => $wonDom, 'fields' => $f, 'limit' => 2000], [$wonDom, $f, 0, 2000]);
            $m['won_revenue'] = array_sum(array_map(fn ($r) => (float) ($r['expected_revenue'] ?? 0), $won));
            // Double-count rule: website records win. A won deal counts towards the goals only if Odoo is its only
            // source, so deals the site created itself (paid via myPOS, or naming an AUDIT-/PLAN-/QUOTE- reference)
            // and deals for any client the site already holds (same email as a paid order or plan) are left out.
            $odooOnly = array_values(array_filter($won, fn ($r) => !isset($webEmails[strtolower(trim((string) ($r['email_from'] ?? '')))])
                && !preg_match('/Paid via myPOS|\b(AUDIT|PLAN|QUOTE)-\d{8}-/', (string) ($r['description'] ?? ''))));
            $m['won_revenue_odoo_only'] = array_sum(array_map(fn ($r) => (float) ($r['expected_revenue'] ?? 0), $odooOnly));
            $m['platinum_won'] = count(array_filter($odooOnly, fn ($r) => (float) ($r['expected_revenue'] ?? 0) >= $platMin));
        } catch (Throwable $e) {
            $m['pipeline_error'] = 'Odoo could not be reached.';
        }
    }

    // Goals by revenue_deadline: website money plus Odoo-only wins; Platinum = website plans plus Odoo-only wins.
    $revDeadline = (string) $c['revenue_deadline'];
    $revDone = $m['audit_revenue'] + $m['plan_order_revenue'] + $m['plan_invoice_revenue'] + ($m['won_revenue_odoo_only'] ?? 0);
    $m['revenue_goal'] = ['label' => 'Revenue by ' . date('j M', strtotime($revDeadline)), 'done' => round($revDone), 'target' => (int) $c['revenue_target'], 'days' => $daysTo($revDeadline)];
    $m['platinum_plans'] = count($platWeb);
    $platTarget = (int) ($c['platinum_target'] ?? ceil($c['revenue_target'] / $platMin));
    $m['platinum_goal'] = ['label' => 'Platinum clients (€' . number_format($platMin / 1000) . 'k+ a year) by ' . date('j M', strtotime($revDeadline)), 'done' => $m['platinum_plans'] + (int) ($m['platinum_won'] ?? 0), 'target' => $platTarget, 'days' => $daysTo($revDeadline)];

    // Quotes: open = sent and still valid. Conversion = paid quotes as a share of every quote sent.
    $quotes = list_store('quotes');
    $qs = fn (array $q) => (string) ($q['status'] ?? 'sent');
    $open = array_values(array_filter($quotes, fn ($q) => $qs($q) === 'sent' && (string) ($q['valid_until'] ?? '9999') >= $today));
    $qPaid = count(array_filter($quotes, fn ($q) => $qs($q) === 'paid'));
    usort($open, fn ($a, $b) => strcmp((string) ($a['created_at'] ?? ''), (string) ($b['created_at'] ?? '')));
    $m['quotes'] = [
        'open' => count($open),
        'expired' => count(array_filter($quotes, fn ($q) => $qs($q) === 'sent')) - count($open),
        'accepted' => count(array_filter($quotes, fn ($q) => $qs($q) === 'accepted')),
        'paid' => $qPaid,
        'conversion' => $quotes ? round($qPaid / count($quotes) * 100) : 0,
        'open_value' => array_sum(array_map($year1, $open)),
        'chase' => array_map(fn ($q) => [
            'ref' => $q['ref'] ?? '', 'name' => $q['name'] ?? '', 'business' => $q['business'] ?? '', 'email' => $q['email'] ?? '',
            'tier' => $tierOf($q)[0], 'year1' => $year1($q), 'valid_until' => $q['valid_until'] ?? '',
            'days' => max(0, (int) floor(($now - strtotime((string) ($q['created_at'] ?? 'now'))) / 86400)),
        ], array_slice($open, 0, 5)),
    ];

    // Plans: active by tier, plans in notice, invoices due in the next 7 days (overdue ones included and flagged).
    $byTier = [];
    foreach ($active as $p) {
        $t = $tierOf($p)[0];
        $byTier[$t]['count'] = ($byTier[$t]['count'] ?? 0) + 1;
        $byTier[$t]['monthly'] = ($byTier[$t]['monthly'] ?? 0) + (float) ($p['monthly'] ?? 0);
    }
    uasort($byTier, fn ($a, $b) => $b['monthly'] <=> $a['monthly']);
    $row = fn (array $p) => ['ref' => $p['ref'] ?? '', 'name' => $p['name'] ?? '', 'business' => $p['business'] ?? '', 'tier' => $tierOf($p)[0], 'monthly' => (float) ($p['monthly'] ?? 0)];
    $notice = array_values(array_filter($active, fn ($p) => !empty($p['notice_at'])));
    usort($notice, fn ($a, $b) => strcmp((string) ($a['end_date'] ?? ''), (string) ($b['end_date'] ?? '')));
    $weekOut = gmdate('Y-m-d', $now + 7 * 86400);
    $due = array_values(array_filter($active, fn ($p) => ($d = (string) ($p['next_invoice_date'] ?? '')) !== '' && $d <= $weekOut && (empty($p['end_date']) || $d <= $p['end_date'])));
    usort($due, fn ($a, $b) => strcmp((string) $a['next_invoice_date'], (string) $b['next_invoice_date']));
    $m['plans'] = [
        'active' => count($active),
        'by_tier' => $byTier,
        'in_notice' => array_map(fn ($p) => $row($p) + ['notice_at' => $p['notice_at'], 'end_date' => $p['end_date'] ?? ''], $notice),
        'due_7_days' => array_map(fn ($p) => $row($p) + ['date' => $p['next_invoice_date'], 'overdue' => $p['next_invoice_date'] < $today, 'pay_option' => $p['pay_option'] ?? ''], $due),
    ];

    // Setup: each item ticks itself from the live configuration.
    $cronLast = nwc_state()['cron_last'] ?? null;
    $m['setup'] = [
        ['Card payments live', $c['mypos_sid'] !== '' && !$c['mypos_sandbox']],
        ['Questionnaire links signed', link_secret() !== ''],
        ['Call booking link', $c['booking_url'] !== ''],
        ['Odoo CRM connected', odoo_enabled() && empty($m['pipeline_error'])],
        ['Xero connected', xero_enabled()],
        ['Follow-up emails running', $cronLast !== null && $now - strtotime($cronLast) < 3600],
        ['Founding offer live', (bool) $c['founding_enabled']],
    ];
    return $m;
}

/**
 * The daily brief: money in one glance, then only what needs a person today, then anything broken.
 * Returns [subject, body]. Held team alerts (team_email_mode 'daily') are listed under "Since yesterday".
 */
function daily_brief(?array $m = null): array
{
    $c = nwc_config();
    $m ??= mission_data();
    $eur = fn ($v) => '€' . number_format((float) $v, 0);
    $since = gmdate('c', time() - 86400);

    $paid = array_filter(list_store('orders'), fn ($o) => ($o['status'] ?? '') === 'paid' && (string) ($o['paid_at'] ?? '') >= $since);
    $paidSum = array_sum(array_map(fn ($o) => (int) ($o['amount'] ?? 0), $paid)) / 100;
    $plans = count(array_filter($paid, fn ($o) => ($o['type'] ?? '') === 'plan'));

    $todo = mission_todo($m);

    $held = [];
    foreach (glob(store_dir('brief') . '/*.json') ?: [] as $f) {
        $j = json_decode((string) file_get_contents($f), true);
        if (is_array($j)) {
            $held[] = '- ' . ($j['subject'] ?? 'Alert');
        }
    }
    $off = array_map(fn ($s) => $s[0], array_filter($m['setup'] ?? [], fn ($s) => !$s[1]));

    $g = $m['goals'][1] ?? ['done' => 0, 'target' => 0];
    $pg = $m['platinum_goal'] ?? ['done' => 0, 'target' => 0, 'days' => 0];
    $rg = $m['revenue_goal'] ?? ['done' => 0, 'target' => 0];
    $body = "MONEY\n"
        . 'In since yesterday: ' . $eur($paidSum) . ($paid ? ' (' . count($paid) . ' payment' . (count($paid) === 1 ? '' : 's') . ($plans ? ", $plans plan" . ($plans === 1 ? '' : 's') : '') . ')' : '') . "\n"
        . 'Recurring: ' . $eur($m['mrr'] ?? 0) . ' a month, ' . $eur($m['arr'] ?? 0) . " a year\n"
        . "Platinum: {$pg['done']} of {$pg['target']} · Revenue " . $eur($rg['done']) . ' of ' . $eur($rg['target']) . " · {$pg['days']} days left\n"
        . "Founding audits: {$g['done']} of {$g['target']} · {$m['places_left']} places left\n\n"
        . 'NEEDS YOU TODAY' . ($todo ? ' (' . count($todo) . ")\n- " . implode("\n- ", $todo) : "\nNothing. Everything else is running on its own.") . "\n";
    if ($held) {
        $body .= "\nSINCE YESTERDAY\n" . implode("\n", $held) . "\n";
    }
    if ($off) {
        $body .= "\nNOT SET UP YET: " . implode(', ', $off) . "\n";
    }
    $body .= "\nDetail: " . rtrim($c['site_url'], '/') . "/api/mission.php?key=… (your admin key)\n";
    $subject = 'Today: ' . ($todo ? count($todo) . ' thing' . (count($todo) === 1 ? '' : 's') . ' need you' : 'nothing needs you')
        . ' · ' . $eur($paidSum) . ' in · ' . $eur($m['mrr'] ?? 0) . '/mo';
    return [$subject, $body];
}

/** Sends the brief once a day at brief_hour local time, then clears the held alerts. Returns true if sent. */
function send_daily_brief(bool $force = false): bool
{
    $c = nwc_config();
    try {
        $local = new DateTimeImmutable('now', new DateTimeZone((string) $c['brief_timezone']));
    } catch (Throwable $e) {
        $local = new DateTimeImmutable('now', new DateTimeZone('Europe/Dublin'));
    }
    $date = $local->format('Y-m-d');
    if (!$force && ((int) $local->format('G') < (int) $c['brief_hour'] || (nwc_state()['brief_date'] ?? '') === $date)) {
        return false;
    }
    $files = glob(store_dir('brief') . '/*.json') ?: [];
    [$subject, $body] = daily_brief();
    $GLOBALS['nwc_sending_brief'] = true;
    $ok = send_mail($c['notify_email'], $subject, $body);
    $GLOBALS['nwc_sending_brief'] = false;
    if ($ok) {
        foreach ($files as $f) {
            @unlink($f);
        }
        nwc_state_set(['brief_date' => $date]);
    }
    return $ok;
}

/** What needs a person today: hot leads, quotes to chase, overdue invoices, handovers due. */
function mission_todo(array $m): array
{
    $todo = [];
    foreach ($m['call_now'] ?? [] as $l) {
        $todo[] = "Call {$l['name']} ({$l['business']}, {$l['country']}), self-check {$l['score']}/10: " . ($l['phone'] !== '' ? $l['phone'] : $l['email']);
    }
    foreach ($m['quotes']['chase'] ?? [] as $q) {
        if ($q['days'] >= 3) {
            $todo[] = "Chase the {$q['tier']} quote for {$q['name']} ({$q['business']}), sent {$q['days']} days ago: {$q['email']}";
        }
    }
    foreach ($m['plans']['due_7_days'] ?? [] as $p) {
        if (!empty($p['overdue'])) {
            $todo[] = "Overdue: {$p['name']} ({$p['tier']}), invoice due {$p['date']}";
        }
    }
    foreach ($m['plans']['in_notice'] ?? [] as $p) {
        if (($p['end_date'] ?? '') !== '' && $p['end_date'] <= gmdate('Y-m-d', time() + 7 * 86400)) {
            $todo[] = "Handover: {$p['name']}'s plan ends {$p['end_date']} (access, passwords, documents, data copy within 30 days)";
        }
    }

    return $todo;
}

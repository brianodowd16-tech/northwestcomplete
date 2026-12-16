<?php
/**
 * Mission control: the launch sprint, fully automated. Nothing is typed in.
 * Reads paid orders, self-check leads and site events from this server, deal stages from Odoo
 * (if configured), and ticks the setup checklist from the live configuration.
 * Open https://northwestcomplete.com/api/mission.php?key=YOUR_ADMIN_KEY  (add &format=json for data)
 * Refreshes itself every 5 minutes.
 */
require __DIR__ . '/_lib.php';

header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
header('Referrer-Policy: no-referrer');

$c = nwc_config();
// Browsers pass ?key=; automated readers send the X-NWC-Key header (survives Apache, unlike Authorization).
$key = (string) ($_GET['key'] ?? $_SERVER['HTTP_X_NWC_KEY'] ?? '');
if ($c['admin_key'] === '' || !hash_equals($c['admin_key'], $key)) {
    http_response_code(403);
    exit('Forbidden');
}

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

if (($_GET['format'] ?? '') === 'json') {
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($m, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

header('Content-Type: text/html; charset=utf-8');
$h = fn ($v) => htmlspecialchars((string) $v, ENT_QUOTES);
$eur = fn ($v) => '€' . number_format((float) $v, 0);
$maxF = max(1, ...array_values($m['funnel']));
?>
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><meta http-equiv="refresh" content="300">
<title>Mission | Northwest Complete</title>
<style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#07090f);--ink:light-dark(#0b1220,#eef1f7);--mute:light-dark(#667085,#9aa3b5);--line:light-dark(#eaecf0,#1d2435);--acc:light-dark(#0f766e,#5eead4);--track:light-dark(#f2f4f7,#151b28);--hot:light-dark(#b42318,#f87171)}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 Inter,system-ui,-apple-system,sans-serif}
main{max-width:880px;margin:0 auto;padding:40px 20px 64px}header{display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap}
h1{font:700 28px/1.1 "Space Grotesk",Inter,system-ui,sans-serif;margin:0;letter-spacing:-.02em}h2{font-size:13px;font-weight:600;color:var(--mute);margin:48px 0 14px}
.mute{color:var(--mute)}small{font-size:13px}
.hero{margin-top:32px;display:grid;gap:22px}.big{font:700 64px/1 "Space Grotesk",Inter,system-ui,sans-serif;letter-spacing:-.04em}.big span{font-size:24px;color:var(--mute);font-weight:500;letter-spacing:0}
.goal p{margin:0 0 6px;display:flex;justify-content:space-between;gap:8px}.bar{height:8px;background:var(--track);border-radius:9px;overflow:hidden}.bar i{display:block;height:100%;background:var(--acc);border-radius:9px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:24px}.stats b{display:block;font:700 28px/1.1 "Space Grotesk",Inter,system-ui,sans-serif}
.row{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid var(--line)}.row:last-child{border-bottom:1px solid var(--line)}.row>span:last-child{text-align:right;flex:none}
.f{display:grid;grid-template-columns:150px 1fr 48px;gap:12px;align-items:center;padding:6px 0}.f .bar{height:10px}.f b{text-align:right}
.hot{color:var(--hot);font-weight:600}a{color:var(--acc)}.tick{display:inline-block;width:18px;font-weight:700}.yes{color:var(--acc)}.no{color:var(--mute)}
@media(max-width:520px){.big{font-size:48px}.f{grid-template-columns:110px 1fr 36px}}
</style></head><body><main>
<header><h1>Launch sprint</h1><small class="mute">Updated <?= $h(gmdate('j M, H:i', $now)) ?> UTC · refreshes every 5 minutes</small></header>

<section class="hero">
  <div class="big"><?= (int) $m['goals'][1]['done'] ?><span> of <?= (int) $total ?> founding clients</span></div>
  <?php foreach ($m['goals'] as $g): $pct = $g['target'] ? min(100, round($g['done'] / $g['target'] * 100)) : 0; ?>
  <div class="goal"><p><span><?= $h($g['label']) ?></span><span class="mute"><?= (int) $g['done'] ?> / <?= (int) $g['target'] ?> · <?= (int) $g['days'] ?> days left</span></p><div class="bar"><i style="width:<?= $pct ?>%"></i></div></div>
  <?php endforeach; $rg = $m['revenue_goal']; $rp = $rg['target'] ? min(100, round($rg['done'] / $rg['target'] * 100)) : 0; ?>
  <?php $pg = $m['platinum_goal']; $pp = $pg['target'] ? min(100, round($pg['done'] / $pg['target'] * 100)) : 0; ?>
  <div class="goal"><p><span><?= $h($pg['label']) ?></span><span class="mute"><?= (int) $pg['done'] ?> / <?= (int) $pg['target'] ?> · <?= (int) $pg['days'] ?> days left</span></p><div class="bar"><i style="width:<?= $pp ?>%"></i></div></div>
  <div class="goal"><p><span><?= $h($rg['label']) ?></span><span class="mute"><?= $h($eur($rg['done'])) ?> / <?= $h($eur($rg['target'])) ?> · <?= (int) $rg['days'] ?> days left</span></p><div class="bar"><i style="width:<?= $rp ?>%"></i></div></div>
  <div class="stats">
    <div><b><?= (int) $m['places_left'] ?></b><small class="mute">places left</small></div>
    <div><b><?= $h($m['per_day']) ?></b><small class="mute">audits needed a day</small></div>
    <div><b><?= $h($eur($m['revenue'])) ?></b><small class="mute">audit revenue</small></div>
    <div><b><?= $h($eur($m['mrr'])) ?></b><small class="mute">monthly recurring revenue</small></div>
    <div><b><?= $h($eur($m['arr'])) ?></b><small class="mute">annual run-rate</small></div>
    <div><b><?= $h($eur($m['plan_order_revenue'] + $m['plan_invoice_revenue'])) ?></b><small class="mute">plan revenue</small></div>
    <div><b><?= $h($eur($m['won_revenue_odoo_only'] ?? 0)) ?></b><small class="mute">won in Odoo only</small></div>
  </div>
</section>

<h2>Call now</h2>
<?php if (!$m['call_now']): ?><p class="mute">No hot leads waiting. Scores of 0 to 5 from the self-check appear here.</p><?php endif; ?>
<?php foreach ($m['call_now'] as $l): ?>
<div class="row"><span><b><?= $h($l['name']) ?></b> <span class="mute">· <?= $h($l['business']) ?> · <?= $h($l['country']) ?></span></span>
<span><span class="hot"><?= (int) $l['score'] ?>/10</span> · <?= $l['phone'] !== '' ? '<a href="tel:' . $h(preg_replace('/[^0-9+]/', '', $l['phone'])) . '">' . $h($l['phone']) . '</a>' : '<a href="mailto:' . $h($l['email']) . '">Email</a>' ?></span></div>
<?php endforeach; ?>

<?php $q = $m['quotes']; ?>
<h2>Quotes</h2>
<div class="stats">
  <div><b><?= (int) $q['open'] ?></b><small class="mute">open</small></div>
  <div><b><?= (int) $q['accepted'] ?></b><small class="mute">accepted, awaiting payment</small></div>
  <div><b><?= (int) $q['paid'] ?></b><small class="mute">paid</small></div>
  <div><b><?= (int) $q['conversion'] ?>%</b><small class="mute">sent to paid</small></div>
  <div><b><?= $h($eur($q['open_value'])) ?></b><small class="mute">open, year-1 value</small></div>
</div>
<?php if ($q['chase']): ?><p class="mute" style="margin:24px 0 6px">Chase first, oldest open quotes</p><?php endif; ?>
<?php foreach ($q['chase'] as $x): ?>
<div class="row"><span><b><?= $h($x['name']) ?></b> <span class="mute">· <?= $h($x['business']) ?> · <?= $h($x['tier']) ?></span></span>
<span><span class="<?= $x['days'] >= 7 ? 'hot' : 'mute' ?>"><?= (int) $x['days'] ?> day<?= $x['days'] === 1 ? '' : 's' ?></span> · <a href="mailto:<?= $h($x['email']) ?>">Email</a></span></div>
<?php endforeach; ?>
<?php if (!$q['open'] && !$q['accepted'] && !$q['paid']): ?><p class="mute">No quotes yet. Quotes sent from the sales app appear here.</p><?php endif; ?>

<?php $pl = $m['plans']; ?>
<h2>Plans</h2>
<?php if (!$pl['active']): ?><p class="mute">No active plans yet. Each paid plan appears here with its tier and monthly fee.</p><?php endif; ?>
<?php foreach ($pl['by_tier'] as $t => $v): ?><div class="row"><span><?= $h($t) ?></span><span><b><?= (int) $v['count'] ?></b> <span class="mute">· <?= $h($eur($v['monthly'])) ?> a month</span></span></div><?php endforeach; ?>
<?php if ($pl['due_7_days']): ?><p class="mute" style="margin:24px 0 6px">Invoices due in the next 7 days</p><?php endif; ?>
<?php foreach ($pl['due_7_days'] as $x): ?>
<div class="row"><span><b><?= $h($x['name']) ?></b> <span class="mute">· <?= $h($x['business']) ?> · <?= $h($x['tier']) ?></span></span>
<span><?= $h($eur($x['monthly'])) ?> <span class="<?= $x['overdue'] ? 'hot' : 'mute' ?>">· <?= $h(date('j M', strtotime($x['date']))) ?><?= $x['overdue'] ? ', overdue' : '' ?></span></span></div>
<?php endforeach; ?>
<?php if ($pl['in_notice']): ?><p class="mute" style="margin:24px 0 6px">In notice</p><?php endif; ?>
<?php foreach ($pl['in_notice'] as $x): ?>
<div class="row"><span><b><?= $h($x['name']) ?></b> <span class="mute">· <?= $h($x['business']) ?> · <?= $h($x['tier']) ?></span></span>
<span class="mute">ends <?= $h($x['end_date'] !== '' ? date('j M Y', strtotime($x['end_date'])) : 'date to confirm') ?></span></div>
<?php endforeach; ?>

<h2>Last 7 days</h2>
<div class="stats"><?php foreach ($m['week'] as $k => $v): ?><div><b><?= (int) $v ?></b><small class="mute"><?= $h($k) ?></small></div><?php endforeach; ?></div>

<h2>Deals in Odoo</h2>
<?php if ($m['pipeline'] === null): ?><p class="mute"><?= $h($m['pipeline_error'] ?? 'Connect Odoo in nwc-config.php and deal stages appear here automatically.') ?></p>
<?php else: foreach ($m['pipeline'] as $stage => $s): ?><div class="row"><span><?= $h($stage) ?></span><span><b><?= (int) $s['count'] ?></b> <span class="mute">· <?= $h($eur($s['value'])) ?></span></span></div><?php endforeach; endif; ?>

<h2>Website, last 14 days</h2>
<?php foreach ($m['funnel'] as $k => $v): ?><div class="f"><span class="mute"><?= $h($k) ?></span><div class="bar"><i style="width:<?= round($v / $maxF * 100) ?>%"></i></div><b><?= (int) $v ?></b></div><?php endforeach; ?>

<h2>Where buyers come from</h2>
<?php if (!$m['sources']): ?><p class="mute">Sources appear with the first self-check or payment.</p><?php endif; ?>
<?php foreach ($m['sources'] as $s => $v): ?><div class="row"><span><?= $h($s) ?></span><span><b><?= (int) ($v['paid'] ?? 0) ?></b> <span class="mute">paid · <?= (int) ($v['checks'] ?? 0) ?> self-check<?= (int) ($v['checks'] ?? 0) === 1 ? '' : 's' ?></span></span></div><?php endforeach; ?>

<h2>Systems</h2>
<?php foreach ($m['setup'] as [$label, $ok]): ?><div class="row"><span><?= $h($label) ?></span><span class="<?= $ok ? 'yes' : 'no' ?>"><span class="tick"><?= $ok ? '✓' : '·' ?></span><?= $ok ? 'On' : 'Not yet' ?></span></div><?php endforeach; ?>
</main></body></html>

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
        $won = odoo_call('crm.lead', 'search_read', ['domain' => $wonDom, 'fields' => ['expected_revenue'], 'limit' => 2000], [$wonDom, ['expected_revenue'], 0, 2000]);
        $m['won_revenue'] = array_sum(array_map(fn ($r) => (float) ($r['expected_revenue'] ?? 0), (array) $won));
        $m['platinum_won'] = count(array_filter((array) $won, fn ($r) => (float) ($r['expected_revenue'] ?? 0) >= (float) $c['platinum_min']));
    } catch (Throwable $e) {
        $m['pipeline_error'] = 'Odoo could not be reached.';
    }
}

// Revenue goal: paid audits plus won Odoo deals since the start.
$revDeadline = (string) $c['revenue_deadline'];
$m['revenue_goal'] = ['label' => 'Revenue by ' . date('j M', strtotime($revDeadline)), 'done' => round($m['revenue'] + ($m['won_revenue'] ?? 0)), 'target' => (int) $c['revenue_target'], 'days' => $daysTo($revDeadline)];
$platMin = max(1, (int) $c['platinum_min']);
$m['platinum_goal'] = ['label' => 'Platinum clients (€' . number_format($platMin / 1000) . 'k+) by ' . date('j M', strtotime($revDeadline)), 'done' => (int) ($m['platinum_won'] ?? 0), 'target' => (int) ceil($c['revenue_target'] / $platMin), 'days' => $daysTo($revDeadline)];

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
    <div><b><?= $h($eur($m['won_revenue'] ?? 0)) ?></b><small class="mute">projects won (Odoo)</small></div>
  </div>
</section>

<h2>Call now</h2>
<?php if (!$m['call_now']): ?><p class="mute">No hot leads waiting. Scores of 0 to 5 from the self-check appear here.</p><?php endif; ?>
<?php foreach ($m['call_now'] as $l): ?>
<div class="row"><span><b><?= $h($l['name']) ?></b> <span class="mute">· <?= $h($l['business']) ?> · <?= $h($l['country']) ?></span></span>
<span><span class="hot"><?= (int) $l['score'] ?>/10</span> · <?= $l['phone'] !== '' ? '<a href="tel:' . $h(preg_replace('/[^0-9+]/', '', $l['phone'])) . '">' . $h($l['phone']) . '</a>' : '<a href="mailto:' . $h($l['email']) . '">Email</a>' ?></span></div>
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

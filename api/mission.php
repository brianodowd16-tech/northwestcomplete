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

require_once __DIR__ . '/mission-lib.php';
$now = time();
$total = (int) $c['founding_total'];
$m = mission_data();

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

<?php $todo = mission_todo($m); ?>
<h2 style="margin-top:28px">Needs you today<?= $todo ? ' (' . count($todo) . ')' : '' ?></h2>
<?php if (!$todo): ?><p class="mute">Nothing. Everything else is running on its own.</p><?php else: foreach ($todo as $t): ?><div class="row"><span><?= $h($t) ?></span></div><?php endforeach; endif; ?>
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

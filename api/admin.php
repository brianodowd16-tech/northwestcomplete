<?php
/**
 * Private dashboard: setup checks, money, funnel, leads and orders.
 * Open https://northwestcomplete.com/api/admin.php?key=YOUR_ADMIN_KEY
 */
require __DIR__ . '/_lib.php';

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
header('Referrer-Policy: no-referrer');

$c = nwc_config();
$key = (string) ($_GET['key'] ?? $_POST['key'] ?? '');
if ($c['admin_key'] === '' || !hash_equals($c['admin_key'], $key)) {
    http_response_code(403);
    exit($c['admin_key'] === '' ? 'Set admin_key in nwc-config.php first.' : 'Forbidden');
}

$h = fn ($v) => htmlspecialchars((string) $v, ENT_QUOTES);
$notice = '';

/* ---- Connection tests (POST) ---- */
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    try {
        switch ($_POST['action'] ?? '') {
            case 'email':
                $notice = send_mail($c['notify_email'], 'Northwest Complete test email', "If you can read this, your site can send email.\n")
                    ? 'Test email sent to ' . $c['notify_email'] : 'Email could not be sent. Check from_email is a real mailbox.';
                break;
            case 'odoo':
                odoo_find_partner('connection-test@invalid.example');
                $notice = 'Odoo connection works.';
                break;
            case 'xero':
                xero_session();
                $notice = 'Xero connection works.';
                break;
            case 'cron':
                $notice = 'Run the cron step from the command line or your hosting cron job; it last ran: ' . (nwc_state()['cron_last'] ?? 'never');
                break;
        }
    } catch (Throwable $e) {
        $notice = 'Failed: ' . mb_substr($e->getMessage(), 0, 300);
    }
}

/* ---- Setup checks ---- */
$state = nwc_state();
$cronAge = isset($state['cron_last']) ? time() - strtotime($state['cron_last']) : null;
$priv = mypos_pem($c['mypos_private_key']);
$cert = mypos_pem($c['mypos_public_cert']);
$checks = [
    ['Config file found', $c['config_file'] !== '', 'Copy nwc-config.sample.php to nwc-config.php above public_html.'],
    ['Data folder writable', is_writable(store_dir('state')), 'Make the nwc-data folder next to the config writable.'],
    ['PHP extensions (curl, openssl, mbstring)', extension_loaded('curl') && extension_loaded('openssl') && extension_loaded('mbstring'), 'Enable them in hPanel > PHP Configuration.'],
    ['myPOS keys readable', $priv !== '' && openssl_pkey_get_private($priv) !== false && $cert !== '' && openssl_pkey_get_public($cert) !== false, 'Set mypos_private_key and mypos_public_cert to the files from your myPOS pack.'],
    ['myPOS store ID and client number', $c['mypos_sid'] !== '' && $c['mypos_wallet'] !== '', 'Add mypos_sid and mypos_wallet.'],
    ['myPOS mode: ' . ($c['mypos_sandbox'] ? 'TEST (no real money)' : 'LIVE'), !$c['mypos_sandbox'], 'Set mypos_sandbox to false when you go live.'],
    ['Xero connected', xero_enabled(), 'Add Xero keys, then open api/xero-connect.php?key=...'],
    ['Odoo configured', odoo_enabled(), 'Add odoo_url, odoo_db and odoo_api_key.'],
    ['Follow-up cron running', $cronAge !== null && $cronAge < 3600, 'Add a Hostinger cron job: php .../api/cron.php every 15 minutes.'],
    ['Booking link set (optional)', $c['booking_url'] !== '', 'Add booking_url (Calendly or Microsoft Bookings) so clients can pick their audit time.'],
];

/* ---- Numbers ---- */
$orders = list_store('orders');
$leads = list_store('leads');
$paid = array_values(array_filter($orders, fn ($o) => ($o['status'] ?? '') === 'paid'));
$sumSince = function (int $days) use ($paid) {
    $since = gmdate('c', time() - $days * 86400);
    $rows = array_filter($paid, fn ($o) => ($o['paid_at'] ?? '') >= $since);
    return [count($rows), array_sum(array_map(fn ($o) => (int) $o['amount'], $rows))];
};
[$n7, $r7] = $sumSince(7);
[$n30, $r30] = $sumSince(30);
$ev = event_totals(14);
$evSum = fn (string $e) => array_sum($ev[$e] ?? []);
$funnel = [
    'Home page visits' => $evSum('view_home'), 'Malta page visits' => $evSum('view_malta'), 'Consultations finished' => $evSum('consult_done'), 'Audit button clicks' => $evSum('click_audit'),
    'Booking page views' => $evSum('view_booking'), 'Checkouts started' => $evSum('checkout_created'), 'Paid audits' => $evSum('paid'), 'Enquiries' => $evSum('lead_created'),
];
$picks = [];
foreach (['connect', 'see', 'admin', 'legacy', 'customers', 'safe'] as $k) {
    $picks[$k] = $evSum('pick_' . $k);
}
$sources = [];
foreach ($ev as $name => $bySrc) {
    foreach ($bySrc as $src => $n) {
        if (in_array($name, ['view_home', 'view_malta'], true)) {
            $sources[$src]['visits'] = ($sources[$src]['visits'] ?? 0) + $n;
        }
        if (in_array($name, ['paid', 'lead_created'], true)) {
            $sources[$src][$name] = ($sources[$src][$name] ?? 0) + $n;
        }
    }
}

/* ---- Mission: founding sprint ---- */
$foundingTotal = (int) ($c['founding_total'] ?? 35);
$foundingStart = (string) ($c['founding_start'] ?? '2026-12-16');
$foundingDeadline = (string) ($c['founding_deadline'] ?? '2027-01-15');
$foundingOffset = (int) ($c['founding_taken_offset'] ?? 0);
$sprintDeadline = substr($foundingStart, 0, 4) . '-12-31';
$paidAt = fn (array $o) => (string) ($o['paid_at'] ?? '');
$paidSinceStart = array_values(array_filter($paid, fn ($o) => $paidAt($o) >= $foundingStart));
$paidByYearEnd = count(array_filter($paidSinceStart, fn ($o) => substr($paidAt($o), 0, 10) <= $sprintDeadline)) + $foundingOffset;
$paidByDeadline = count(array_filter($paidSinceStart, fn ($o) => substr($paidAt($o), 0, 10) <= $foundingDeadline)) + $foundingOffset;
$placesLeft = max(0, $foundingTotal - $paidByDeadline);
$daysLeft = fn (string $date) => max(0, (int) floor((strtotime($date . ' 23:59:59 UTC') - time()) / 86400) + 1);
$goals = [
    ['12 paid audits by ' . date('j M Y', strtotime($sprintDeadline)), $paidByYearEnd, 12, $daysLeft($sprintDeadline)],
    [$foundingTotal . ' founding clients by ' . date('j M Y', strtotime($foundingDeadline)), $paidByDeadline, $foundingTotal, $daysLeft($foundingDeadline)],
];
$today = gmdate('Y-m-d');
$weekStart = gmdate('Y-m-d', strtotime('monday this week', time()));
$selfChecks = array_values(array_filter($leads, fn ($l) => ($l['type'] ?? '') === 'self-check'));
$enquiries = array_values(array_filter($leads, fn ($l) => ($l['type'] ?? '') !== 'self-check'));
$isHot = fn (array $l) => isset($l['score']) && (int) $l['score'] <= 5;
$periodCounts = function (string $from) use ($selfChecks, $paid, $isHot, $paidAt) {
    $checks = array_filter($selfChecks, fn ($l) => (string) ($l['created_at'] ?? '') >= $from);
    return [
        'Self-checks completed' => count($checks),
        'HOT leads (score 0-5)' => count(array_filter($checks, $isHot)),
        'Audits paid' => count(array_filter($paid, fn ($o) => $paidAt($o) >= $from)),
    ];
};
$periods = ['Today' => $periodCounts($today), 'This week (from Monday)' => $periodCounts($weekStart)];
$gapsOf = function (array $l): string {
    return preg_match('/Gaps: (.*?)\. Country:/', (string) ($l['message'] ?? ''), $m) ? $m[1] : '';
};

/* ---- Quotes and plans (folders are created empty until the first one) ---- */
$quotes = list_store('quotes');
$plans = list_store('plans');
$planDate = fn (array $p) => (string) ($p['created_at'] ?? $p['start_date'] ?? '');
usort($plans, fn ($a, $b) => strcmp($planDate($b), $planDate($a)));
$tierNames = [];
foreach ((array) (json_decode((string) @file_get_contents(dirname(__DIR__) . '/tiers.json'), true)['tiers'] ?? []) as $t) {
    $tierNames[strtolower((string) $t['id'])] = (string) $t['name'];
}
$tierLabel = function (array $r) use ($tierNames): string {
    $t = (string) ($r['tier_name'] ?? $r['tier'] ?? $r['tier_id'] ?? '');
    return $tierNames[strtolower($t)] ?? $t;
};
// Plan invoice amounts are in euros, like monthly; void or cancelled invoices are left out.
$invoiced = fn (array $p) => array_sum(array_map(fn ($i) => is_array($i) && !in_array(strtolower((string) ($i['status'] ?? '')), ['void', 'voided', 'cancelled', 'canceled'], true) ? (float) ($i['amount'] ?? 0) : 0, (array) ($p['invoices'] ?? [])));
$euro = fn ($v) => '€' . number_format((float) $v, 0);

/* ---- CSV exports: ?export=leads, orders, quotes or plans ---- */
$export = (string) ($_GET['export'] ?? '');
$exportCols = [
    'leads' => ['created_at', 'ref', 'type', 'name', 'business', 'email', 'phone', 'country', 'lang', 'score', 'hot', 'gaps', 'service', 'source', 'message'],
    'orders' => ['created_at', 'ref', 'status', 'paid_at', 'amount', 'currency', 'name', 'business', 'email', 'phone', 'source', 'notes'],
    'quotes' => ['created_at', 'ref', 'status', 'tier', 'name', 'business', 'email', 'setup', 'monthly', 'credit', 'founding', 'pay_option', 'valid_until', 'order_ref'],
    'plans' => ['start_date', 'ref', 'status', 'tier', 'name', 'business', 'email', 'monthly', 'founding', 'pay_option', 'min_end', 'next_invoice_date', 'notice_at', 'end_date', 'invoice_count', 'invoiced'],
];
if (isset($exportCols[$export])) {
    $cols = $exportCols[$export];
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="nwc-' . $export . '-' . $today . '.csv"');
    $out = fopen('php://output', 'w');
    fwrite($out, "\xEF\xBB\xBF");
    fputcsv($out, $cols, ',', '"', '');
    foreach (['leads' => $leads, 'orders' => $orders, 'quotes' => $quotes, 'plans' => $plans][$export] as $row) {
        $row['hot'] = $export === 'leads' && ($row['type'] ?? '') === 'self-check' ? ($isHot($row) ? 'yes' : 'no') : '';
        $row['gaps'] = $export === 'leads' ? $gapsOf($row) : '';
        if ($export === 'orders') {
            $row['amount'] = number_format(((int) ($row['amount'] ?? 0)) / 100, 2, '.', '');
        }
        if ($export === 'quotes' || $export === 'plans') {
            $row['tier'] = $tierLabel($row);
            $row['founding'] = !empty($row['founding']) ? 'yes' : 'no';
        }
        if ($export === 'plans') {
            $row['invoice_count'] = count((array) ($row['invoices'] ?? []));
            $row['invoiced'] = number_format($invoiced($row), 2, '.', '');
        }
        $line = [];
        foreach ($cols as $col) {
            $v = $row[$col] ?? '';
            $v = is_scalar($v) ? (string) $v : json_encode($v, JSON_UNESCAPED_UNICODE);
            // Stop spreadsheet formula injection from visitor-typed fields.
            $line[] = preg_match('/^[=+\-@\t\r]/', $v) ? "'" . $v : $v;
        }
        fputcsv($out, $line, ',', '"', '');
    }
    exit;
}
?>
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Admin | Northwest Complete</title>
<style>
body{margin:0;background:#07090f;color:#eef1f7;font:15px/1.5 system-ui,sans-serif;padding:24px}
main{max-width:1100px;margin:0 auto}h1{margin:0 0 4px}h2{margin:32px 0 10px;font-size:1.1rem;color:#5eead4}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
.card{background:#111623;border:1px solid #232a3b;border-radius:14px;padding:16px}.card b{display:block;font-size:1.7rem}.card span{color:#9aa3b5;font-size:.85rem}
table{width:100%;border-collapse:collapse;background:#111623;border-radius:12px;overflow:hidden}th,td{text-align:left;padding:9px 12px;border-bottom:1px solid #1d2435;font-size:.9rem;vertical-align:top}th{color:#9aa3b5;font-weight:600}
.ok{color:#5eead4}.no{color:#f87171}.muted{color:#9aa3b5}.notice{background:#161d2d;border:1px solid #5eead4;border-radius:12px;padding:12px 16px;margin:16px 0}
button{background:#5eead4;color:#07090f;border:0;border-radius:999px;padding:8px 16px;font-weight:600;cursor:pointer;margin:0 8px 8px 0}
.scroll{overflow-x:auto}
.goal{margin:0 0 14px}.goal p{margin:0 0 6px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
.bar{height:14px;background:#1d2435;border-radius:999px;overflow:hidden}.bar i{display:block;height:100%;background:#5eead4;border-radius:999px}
.hot{display:inline-block;background:#f87171;color:#07090f;font-weight:700;font-size:.72rem;padding:1px 7px;border-radius:999px;margin-left:6px}
h3{margin:18px 0 8px;font-size:.95rem;color:#9aa3b5;font-weight:600}a{color:#5eead4}
@media(max-width:600px){body{padding:14px}.card b{font-size:1.4rem}th,td{padding:7px 8px}}
</style></head><body><main>
<h1>Northwest Complete</h1><p class="muted">Private dashboard · all times UTC</p>
<?php if ($notice): ?><div class="notice"><?= $h($notice) ?></div><?php endif; ?>

<h2>Mission</h2>
<div class="card">
<?php foreach ($goals as [$label, $done, $target, $days]): $pct = $target > 0 ? min(100, (int) round($done * 100 / $target)) : 0; ?>
<div class="goal"><p><strong><?= $h($label) ?></strong><span><?= (int) $done ?> of <?= (int) $target ?> · <?= (int) $days ?> days left<?= $done < $target && $days > 0 ? ' · need ' . $h(number_format(($target - $done) / $days, 1)) . ' a day' : '' ?></span></p>
<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="<?= (int) $target ?>" aria-valuenow="<?= (int) $done ?>" aria-label="<?= $h($label) ?>"><i style="width:<?= $pct ?>%"></i></div></div>
<?php endforeach; ?>
<p class="muted" style="margin:0">Audits paid since <?= $h($foundingStart) ?><?= $foundingOffset ? ', including ' . $foundingOffset . ' recorded offline' : '' ?>. Founding offer on the site: <?= !empty($c['founding_enabled']) ? 'live' : 'off' ?>.</p>
</div>
<div class="cards" style="margin-top:12px"><div class="card"><b><?= $placesLeft ?></b><span>founding places left of <?= $foundingTotal ?></span></div></div>
<?php foreach ($periods as $label => $nums): ?>
<h3><?= $h($label) ?></h3>
<div class="cards"><?php foreach ($nums as $k => $n): ?><div class="card"><b><?= (int) $n ?></b><span><?= $h($k) ?></span></div><?php endforeach; ?></div>
<?php endforeach; ?>
<p class="muted">Download: <a href="?key=<?= $h(urlencode($key)) ?>&amp;export=leads">leads CSV</a> · <a href="?key=<?= $h(urlencode($key)) ?>&amp;export=orders">orders CSV</a> · <a href="?key=<?= $h(urlencode($key)) ?>&amp;export=quotes">quotes CSV</a> · <a href="?key=<?= $h(urlencode($key)) ?>&amp;export=plans">plans CSV</a> · <a href="audit-report.php?key=<?= $h(urlencode($key)) ?>">Audit reports</a> · <a href="mission.php?key=<?= $h(urlencode($key)) ?>">Mission control</a></p>

<h2>Setup</h2>
<table><?php foreach ($checks as [$label, $ok, $fix]): ?>
<tr><td class="<?= $ok ? 'ok' : 'no' ?>"><?= $ok ? '✓' : '✗' ?></td><td><?= $h($label) ?></td><td class="muted"><?= $ok ? '' : $h($fix) ?></td></tr>
<?php endforeach; ?></table>
<p class="muted">Cron last ran: <?= $h($state['cron_last'] ?? 'never') ?> <?= isset($state['cron_report']) ? '· ' . $h(json_encode($state['cron_report'])) : '' ?></p>
<form method="post" style="margin-top:8px">
<input type="hidden" name="key" value="<?= $h($key) ?>">
<button name="action" value="email">Send test email</button>
<button name="action" value="odoo">Test Odoo</button>
<button name="action" value="xero">Test Xero</button>
</form>

<h2>Money</h2>
<div class="cards">
<div class="card"><b><?= $n7 ?></b><span>paid audits, last 7 days (<?= $h(format_amount($r7, $c['currency'])) ?>)</span></div>
<div class="card"><b><?= $n30 ?></b><span>paid audits, last 30 days (<?= $h(format_amount($r30, $c['currency'])) ?>)</span></div>
<div class="card"><b><?= count($paid) ?></b><span>paid audits, all time</span></div>
<div class="card"><b><?= count($enquiries) ?></b><span>enquiries, all time</span></div>
<div class="card"><b><?= count($selfChecks) ?></b><span>self-checks, all time</span></div>
</div>

<h2>Funnel, last 14 days</h2>
<div class="cards"><?php foreach ($funnel as $label => $n): ?><div class="card"><b><?= $n ?></b><span><?= $h($label) ?></span></div><?php endforeach; ?></div>
<h2>Which problems visitors pick</h2>
<div class="cards"><?php foreach ($picks as $k => $n): ?><div class="card"><b><?= $n ?></b><span><?= $h($k) ?></span></div><?php endforeach; ?></div>
<h2>Sources, last 14 days</h2>
<div class="scroll"><table><tr><th>Source</th><th>Visits</th><th>Enquiries</th><th>Paid</th></tr>
<?php foreach ($sources as $src => $row): ?><tr><td><?= $h($src) ?></td><td><?= (int) ($row['visits'] ?? 0) ?></td><td><?= (int) ($row['lead_created'] ?? 0) ?></td><td><?= (int) ($row['paid'] ?? 0) ?></td></tr><?php endforeach; ?>
<?php if (!$sources): ?><tr><td colspan="4" class="muted">Nothing yet.</td></tr><?php endif; ?></table></div>

<h2>Recent orders</h2>
<div class="scroll"><table><tr><th>When</th><th>Reference</th><th>Client</th><th>Status</th><th>Source</th><th>Automation</th></tr>
<?php foreach (array_slice($orders, 0, 20) as $o): ?>
<tr><td><?= $h(substr($o['created_at'], 0, 16)) ?></td><td><?= $h($o['ref']) ?></td><td><?= $h($o['name']) ?><br><span class="muted"><?= $h($o['email']) ?></span></td>
<td class="<?= ($o['status'] ?? '') === 'paid' ? 'ok' : 'muted' ?>"><?= $h($o['status']) ?></td><td><?= $h(($o['source'] ?? '') ?: 'direct') ?></td>
<td class="muted"><?= $h(implode(', ', array_map(fn ($k, $v) => "$k: " . (is_array($v) ? 'ok' : $v), array_keys($o['automation'] ?? []), $o['automation'] ?? []))) ?></td></tr>
<?php endforeach; ?><?php if (!$orders): ?><tr><td colspan="6" class="muted">No orders yet.</td></tr><?php endif; ?></table></div>

<h2>Quotes</h2>
<div class="scroll"><table><tr><th>Sent</th><th>Reference</th><th>Client</th><th>Tier</th><th>Setup</th><th>Monthly</th><th>Valid until</th><th>Status</th></tr>
<?php foreach (array_slice($quotes, 0, 50) as $q): $qStatus = (string) ($q['status'] ?? 'sent'); $expired = $qStatus === 'sent' && (string) ($q['valid_until'] ?? '9999') < $today; ?>
<tr><td><?= $h(substr((string) ($q['created_at'] ?? ''), 0, 16)) ?></td><td><?= $h($q['ref'] ?? '') ?></td>
<td><?= $h($q['name'] ?? '') ?><br><span class="muted"><?= $h($q['business'] ?? '') ?></span><br><a href="mailto:<?= $h(rawurlencode((string) ($q['email'] ?? ''))) ?>"><?= $h($q['email'] ?? '') ?></a></td>
<td><?= $h($tierLabel($q)) ?><?= !empty($q['founding']) ? '<br><span class="muted">founding</span>' : '' ?></td>
<td><?= $h($euro($q['setup'] ?? 0)) ?><?= !empty($q['credit']) ? '<br><span class="muted">less ' . $h($euro($q['credit'])) . ' credit</span>' : '' ?></td>
<td><?= $h($euro($q['monthly'] ?? 0)) ?></td><td><?= $h($q['valid_until'] ?? '') ?></td>
<td class="<?= $qStatus === 'paid' ? 'ok' : ($expired ? 'no' : 'muted') ?>"><?= $h($expired ? 'expired' : $qStatus) ?><?= !empty($q['order_ref']) ? '<br><span class="muted">' . $h($q['order_ref']) . '</span>' : '' ?></td></tr>
<?php endforeach; ?><?php if (!$quotes): ?><tr><td colspan="8" class="muted">No quotes yet.</td></tr><?php endif; ?></table></div>

<h2>Plans</h2>
<div class="scroll"><table><tr><th>Started</th><th>Reference</th><th>Client</th><th>Tier</th><th>Monthly</th><th>Next invoice</th><th>Minimum term ends</th><th>Status</th><th>Invoiced</th></tr>
<?php foreach (array_slice($plans, 0, 50) as $p): $pStatus = (string) ($p['status'] ?? 'active'); ?>
<tr><td><?= $h($p['start_date'] ?? '') ?></td><td><?= $h($p['ref'] ?? '') ?></td>
<td><?= $h($p['name'] ?? '') ?><br><span class="muted"><?= $h($p['business'] ?? '') ?></span></td>
<td><?= $h($tierLabel($p)) ?><?= !empty($p['founding']) ? '<br><span class="muted">founding</span>' : '' ?></td>
<td><?= $h($euro($p['monthly'] ?? 0)) ?><?= !empty($p['pay_option']) ? '<br><span class="muted">' . $h($p['pay_option']) . '</span>' : '' ?></td>
<td><?= $h($pStatus === 'active' ? ($p['next_invoice_date'] ?? '') : '-') ?></td><td><?= $h($p['min_end'] ?? '') ?></td>
<td class="<?= $pStatus === 'active' && empty($p['notice_at']) ? 'ok' : ($pStatus === 'active' ? 'no' : 'muted') ?>"><?= $h($pStatus === 'active' && !empty($p['notice_at']) ? 'in notice' : $pStatus) ?><?= !empty($p['end_date']) ? '<br><span class="muted">ends ' . $h($p['end_date']) . '</span>' : '' ?></td>
<td><?= $h($euro($invoiced($p))) ?><br><span class="muted"><?= count((array) ($p['invoices'] ?? [])) ?> invoice<?= count((array) ($p['invoices'] ?? [])) === 1 ? '' : 's' ?></span></td></tr>
<?php endforeach; ?><?php if (!$plans): ?><tr><td colspan="9" class="muted">No plans yet.</td></tr><?php endif; ?></table></div>

<h2>Self-check leads</h2>
<div class="scroll"><table><tr><th>When</th><th>Who</th><th>Country</th><th>Score</th><th>Source</th><th>Gaps</th><th>Phone</th></tr>
<?php foreach (array_slice($selfChecks, 0, 50) as $l): $mail = 'mailto:' . rawurlencode((string) ($l['email'] ?? '')) . '?subject=' . rawurlencode('Your systems self-check'); ?>
<tr><td><?= $h(substr((string) ($l['created_at'] ?? ''), 0, 16)) ?></td>
<td><?= $h($l['name'] ?? '') ?><br><span class="muted"><?= $h($l['business'] ?? '') ?></span><br><a href="<?= $h($mail) ?>"><?= $h($l['email'] ?? '') ?></a></td>
<td><?= $h($l['country'] ?? '') ?><?= !empty($l['lang']) ? '<br><span class="muted">' . $h($l['lang']) . '</span>' : '' ?></td>
<td><?= isset($l['score']) ? (int) $l['score'] . '/10' : '-' ?><?= $isHot($l) ? '<span class="hot">HOT</span>' : '' ?></td>
<td><?= $h(($l['source'] ?? '') ?: 'direct') ?></td><td class="muted"><?= $h($gapsOf($l) ?: '-') ?></td>
<td><?= !empty($l['phone']) ? '<a href="tel:' . $h(preg_replace('/[^0-9+]/', '', (string) $l['phone'])) . '">' . $h($l['phone']) . '</a>' : '-' ?></td></tr>
<?php endforeach; ?><?php if (!$selfChecks): ?><tr><td colspan="7" class="muted">No self-checks yet.</td></tr><?php endif; ?></table></div>

<h2>Recent enquiries</h2>
<div class="scroll"><table><tr><th>When</th><th>Who</th><th>Service</th><th>Source</th><th>Message</th></tr>
<?php foreach (array_slice($enquiries, 0, 20) as $l): ?>
<tr><td><?= $h(substr($l['created_at'], 0, 16)) ?></td><td><?= $h($l['name']) ?><br><span class="muted"><?= $h($l['email']) ?></span></td><td><?= $h($l['service'] ?: '-') ?></td><td><?= $h($l['source'] ?: 'direct') ?></td><td class="muted"><?= $h(mb_substr($l['message'], 0, 140)) ?></td></tr>
<?php endforeach; ?><?php if (!$enquiries): ?><tr><td colspan="5" class="muted">No enquiries yet.</td></tr><?php endif; ?></table></div>
</main></body></html>

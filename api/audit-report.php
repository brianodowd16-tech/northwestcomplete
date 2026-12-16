<?php
/**
 * Audit workspace and client report.
 *
 *   ?key=ADMIN_KEY                          paid audits, with questionnaire and report status
 *   ?key=ADMIN_KEY&ref=AUDIT-...            auditor workspace: order, answers, findings form
 *   ?key=ADMIN_KEY&ref=AUDIT-...&view=report  branded client report (print to PDF, A4)
 *
 * Reports are saved to data_dir/reports/{REF}.json.
 * Procedure: docs/audit-playbook.md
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
$p = fn ($v) => nl2br(htmlspecialchars((string) $v, ENT_QUOTES));
$eur = fn (float $v) => format_amount((int) round($v * 100), 'EUR');
$url = fn (array $q = []) => '?' . http_build_query(['key' => $key] + $q);

const AREAS = [
    'software'  => ['Software and subscriptions', 'Every tool in use, who uses it, what it costs, overlaps and unused seats.'],
    'sharing'   => ['How systems share information', 'Where data is typed twice, exported by hand or kept in spreadsheets.'],
    'equipment' => ['Equipment and network', 'Computers, tills, printers, Wi-Fi and internet: age, condition, weak spots.'],
    'security'  => ['Security', 'Passwords, two-step login, admin rights, ex-staff access, updates, antivirus.'],
    'backup'    => ['Backup and recovery', 'What is backed up, where, how often, and whether a restore has been tested.'],
    'costs'     => ['Costs', 'Total monthly spend on software, hardware and support, and where money is wasted.'],
];
const STATUSES = ['good' => 'Good', 'attention' => 'Needs attention', 'urgent' => 'Urgent'];
const DEFAULT_NEXT = "Reply to this report or book a call to approve any step in the plan.\nWe confirm a start date and send an invoice for the steps you choose.\nYou can do the steps yourself, with us, or with anyone else. The report is yours to keep.";

function report_path(string $ref): string
{
    return store_dir('reports') . '/' . $ref . '.json';
}

function load_report(string $ref): ?array
{
    $f = report_path($ref);
    $d = is_readable($f) ? json_decode((string) file_get_contents($f), true) : null;
    return is_array($d) ? $d : null;
}

function load_preaudit(string $ref): ?array
{
    $f = nwc_config()['data_dir'] . '/preaudit/' . $ref . '.json';
    $d = is_readable($f) ? json_decode((string) file_get_contents($f), true) : null;
    return is_array($d) ? $d : null;
}

/** Question id => label from pre-audit.json, whatever shape it takes. */
function preaudit_labels(): array
{
    $spec = json_decode((string) @file_get_contents(dirname(__DIR__) . '/pre-audit.json'), true);
    $labels = [];
    $walk = function ($node) use (&$walk, &$labels) {
        if (!is_array($node)) {
            return;
        }
        $id = $node['id'] ?? $node['key'] ?? $node['name'] ?? null;
        $label = $node['label'] ?? $node['question'] ?? $node['text'] ?? $node['title'] ?? null;
        if (is_string($id) && is_string($label)) {
            $labels[$id] = $label;
        }
        foreach ($node as $child) {
            $walk($child);
        }
    };
    $walk($spec);
    return $labels;
}

function answer_text($v): string
{
    if (is_bool($v)) {
        return $v ? 'Yes' : 'No';
    }
    if (is_array($v)) {
        return implode(', ', array_map('answer_text', $v));
    }
    return (string) $v;
}

function num_or_null($v): ?float
{
    $v = str_replace([',', '€', ' '], '', trim((string) $v));
    return $v !== '' && is_numeric($v) && (float) $v >= 0 ? round((float) $v, 2) : null;
}

/* ---------- List of paid audits ---------- */

$ref = strtoupper(trim((string) ($_GET['ref'] ?? $_POST['ref'] ?? '')));
if ($ref === '') {
    $paid = array_values(array_filter(list_store('orders'), fn ($o) => ($o['status'] ?? '') === 'paid'));
    usort($paid, fn ($a, $b) => strcmp((string) ($b['paid_at'] ?? ''), (string) ($a['paid_at'] ?? '')));
    ?>
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Audits | Northwest Complete</title>
<style>
body{margin:0;background:#07090f;color:#eef1f7;font:15px/1.5 system-ui,sans-serif;padding:24px}main{max-width:1100px;margin:0 auto}
table{width:100%;border-collapse:collapse;background:#111623}th,td{text-align:left;padding:9px 12px;border-bottom:1px solid #1d2435;font-size:.9rem;vertical-align:top}th{color:#9aa3b5}
a{color:#5eead4}.muted{color:#9aa3b5}.ok{color:#5eead4}.no{color:#f87171}.scroll{overflow-x:auto}
</style></head><body><main>
<h1>Paid audits</h1><p class="muted"><a href="admin.php<?= $h($url()) ?>">Dashboard</a> · Procedure: docs/audit-playbook.md</p>
<div class="scroll"><table><tr><th>Paid</th><th>Reference</th><th>Client</th><th>Questionnaire</th><th>Report</th><th></th></tr>
<?php foreach ($paid as $o):
    $r = valid_ref((string) $o['ref']) ? load_report($o['ref']) : null;
    $q = valid_ref((string) $o['ref']) ? load_preaudit($o['ref']) : null; ?>
<tr><td><?= $h(substr((string) ($o['paid_at'] ?? ''), 0, 10)) ?></td><td><?= $h($o['ref']) ?></td>
<td><?= $h($o['name'] ?? '') ?><br><span class="muted"><?= $h($o['business'] ?? '') ?></span></td>
<td class="<?= $q ? 'ok' : 'no' ?>"><?= $q ? 'Received' : 'Not yet' ?></td>
<td class="<?= $r ? 'ok' : 'muted' ?>"><?= $r ? $h(($r['stage'] ?? 'draft') === 'final' ? 'Final' : 'Draft') . ' · ' . $h(substr((string) $r['updated_at'], 0, 10)) : 'None' ?></td>
<td><a href="<?= $h($url(['ref' => $o['ref']])) ?>">Workspace</a><?php if ($r): ?> · <a href="<?= $h($url(['ref' => $o['ref'], 'view' => 'report'])) ?>">Report</a><?php endif; ?></td></tr>
<?php endforeach; ?><?php if (!$paid): ?><tr><td colspan="6" class="muted">No paid audits yet.</td></tr><?php endif; ?></table></div>
</main></body></html>
    <?php
    exit;
}

$order = load_record($ref);
if (!$order) {
    http_response_code(404);
    exit('No order with that reference.');
}

/* ---------- Save ---------- */

$notice = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $old = load_report($ref) ?? [];
    $areas = [];
    foreach (AREAS as $id => $_) {
        $a = $_POST['areas'][$id] ?? [];
        $areas[$id] = [
            'status'   => array_key_exists($a['status'] ?? '', STATUSES) ? $a['status'] : '',
            'findings' => mb_substr(trim((string) ($a['findings'] ?? '')), 0, 6000),
            'hours'    => num_or_null($a['hours'] ?? ''),
            'cost'     => num_or_null($a['cost'] ?? ''),
        ];
    }
    $plan = [];
    foreach ((array) ($_POST['plan'] ?? []) as $row) {
        $step = one_line((string) ($row['step'] ?? ''), 200);
        if ($step === '') {
            continue;
        }
        $plan[] = [
            'order'    => (int) ($row['order'] ?? 0) ?: 999,
            'step'     => $step,
            'area'     => array_key_exists($row['area'] ?? '', AREAS) ? $row['area'] : '',
            'why'      => mb_substr(trim((string) ($row['why'] ?? '')), 0, 1000),
            'price'    => num_or_null($row['price'] ?? ''),
            'timeline' => one_line((string) ($row['timeline'] ?? ''), 80),
        ];
    }
    usort($plan, fn ($a, $b) => $a['order'] <=> $b['order']);
    foreach ($plan as $i => &$row) {
        $row['order'] = $i + 1;
    }
    unset($row);
    $report = [
        'ref'        => $ref,
        'stage'      => ($_POST['stage'] ?? '') === 'final' ? 'final' : 'draft',
        'auditor'    => one_line((string) ($_POST['auditor'] ?? ''), 80),
        'audit_date' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($_POST['audit_date'] ?? '')) ? $_POST['audit_date'] : '',
        'summary'    => mb_substr(trim((string) ($_POST['summary'] ?? '')), 0, 4000),
        'areas'      => $areas,
        'plan'       => $plan,
        'next_steps' => mb_substr(trim((string) ($_POST['next_steps'] ?? '')), 0, 2000),
        'created_at' => $old['created_at'] ?? gmdate('c'),
        'updated_at' => gmdate('c'),
    ];
    write_json(report_path($ref), $report);
    $notice = 'Saved ' . gmdate('H:i') . ' UTC.';
}

$report = load_report($ref) ?? [];
$pre = load_preaudit($ref);
$plan = $report['plan'] ?? [];
$planTotal = array_sum(array_map(fn ($r) => (float) ($r['price'] ?? 0), $plan));
$hoursTotal = array_sum(array_map(fn ($a) => (float) ($a['hours'] ?? 0), $report['areas'] ?? []));
$costTotal = array_sum(array_map(fn ($a) => (float) ($a['cost'] ?? 0), $report['areas'] ?? []));
$client = ($order['business'] ?? '') !== '' ? $order['business'] : ($order['name'] ?? '');

/* ---------- Client report ---------- */

if (($_GET['view'] ?? '') === 'report') {
    $date = $report['audit_date'] ?? '' ?: substr((string) ($report['updated_at'] ?? gmdate('c')), 0, 10);
    $dateText = date('j F Y', strtotime($date));
    ?>
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title><?= $h('Systems audit report · ' . $client . ' · ' . $ref) ?></title>
<style>
@font-face{font-family:"Space Grotesk";font-weight:300 700;src:url("../assets/fonts/space-grotesk.woff2") format("woff2")}
@font-face{font-family:"Inter";font-weight:100 900;src:url("../assets/fonts/inter.woff2") format("woff2")}
@page{size:A4;margin:18mm 16mm 20mm}
*{box-sizing:border-box}
body{margin:0;background:#e9ecf2;color:#141824;font:10.5pt/1.55 Inter,system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.bar{position:sticky;top:0;background:#07090f;color:#eef1f7;padding:10px 20px;display:flex;gap:16px;align-items:center;font:14px system-ui}
.bar a{color:#5eead4}.bar button{margin-left:auto;background:#5eead4;color:#07090f;border:0;border-radius:999px;padding:8px 18px;font-weight:600;cursor:pointer}
.doc{max-width:210mm;margin:24px auto;background:#fff;padding:18mm 16mm;box-shadow:0 4px 24px rgba(0,0,0,.12)}
h1,h2,h3{font-family:"Space Grotesk",system-ui,sans-serif;letter-spacing:-.01em;margin:0}
h2{font-size:17pt;margin:0 0 10px;padding-top:4px}h3{font-size:12.5pt}
p{margin:0 0 8px}
.mark{font:700 13pt "Space Grotesk",sans-serif}.mark span{color:#0d9488}
.cover{min-height:250mm;display:flex;flex-direction:column;page-break-after:always;break-after:page}
.cover .rule{height:6px;width:80px;background:linear-gradient(120deg,#5eead4,#818cf8);border-radius:3px;margin:70mm 0 18px}
.cover h1{font-size:30pt;line-height:1.1;margin-bottom:10px}
.cover .for{font-size:15pt;color:#3a4256;margin-bottom:28px}
.meta{border-collapse:collapse;font-size:10pt}.meta td{padding:3px 18px 3px 0}.meta td:first-child{color:#6b7385}
.cover .foot{margin-top:auto;color:#6b7385;font-size:9pt}
section{margin:0 0 22px}
.lead{font-size:11.5pt}
.totals{display:flex;gap:10px;margin:14px 0 0;flex-wrap:wrap}
.totals div{flex:1;min-width:120px;border:1px solid #dfe3ea;border-radius:8px;padding:10px 12px}.totals b{display:block;font:700 15pt "Space Grotesk",sans-serif}.totals span{font-size:8.5pt;color:#6b7385}
.area{border:1px solid #dfe3ea;border-radius:8px;padding:12px 14px;margin:0 0 10px;break-inside:avoid;page-break-inside:avoid}
.area header{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px}
.badge{font-size:8.5pt;font-weight:600;padding:3px 10px;border-radius:999px;white-space:nowrap}
.b-good{background:#d1fae5;color:#065f46}.b-attention{background:#fef3c7;color:#92400e}.b-urgent{background:#fee2e2;color:#991b1b}.b-none{background:#eef0f4;color:#6b7385}
.loss{font-size:9pt;color:#6b7385;margin:4px 0 0}
table.plan{width:100%;border-collapse:collapse;font-size:9.5pt}
.plan th{text-align:left;background:#f1f4f8;padding:7px 8px;font-weight:600}.plan td{padding:7px 8px;border-bottom:1px solid #e6e9ef;vertical-align:top}
.plan tr{break-inside:avoid;page-break-inside:avoid}.plan .num{text-align:right;white-space:nowrap}.plan tfoot td{font-weight:700;border-bottom:0;border-top:2px solid #141824}
.footer{margin-top:28px;padding-top:10px;border-top:1px solid #dfe3ea;font-size:8.5pt;color:#6b7385;display:flex;justify-content:space-between;gap:10px}
@media print{body{background:#fff}.bar{display:none}.doc{margin:0;padding:0;box-shadow:none;max-width:none}.cover{min-height:255mm}h2{break-after:avoid;page-break-after:avoid}}
</style></head><body>
<div class="bar"><a href="<?= $h($url(['ref' => $ref])) ?>">Back to workspace</a><?php if (($report['stage'] ?? 'draft') !== 'final'): ?><span>Draft: mark it final in the workspace before sending.</span><?php endif; ?><button onclick="window.print()">Print or save as PDF</button></div>
<div class="doc">
<div class="cover">
  <div class="mark">Northwest <span>Complete</span></div>
  <div class="rule"></div>
  <h1>Systems audit report</h1>
  <div class="for"><?= $h($client) ?></div>
  <table class="meta">
    <tr><td>Prepared for</td><td><?= $h($order['name'] ?? '') ?><?= ($order['business'] ?? '') !== '' ? ', ' . $h($order['business']) : '' ?></td></tr>
    <tr><td>Date</td><td><?= $h($dateText) ?></td></tr>
    <tr><td>Reference</td><td><?= $h($ref) ?></td></tr>
    <?php if (($report['auditor'] ?? '') !== ''): ?><tr><td>Auditor</td><td><?= $h($report['auditor']) ?></td></tr><?php endif; ?>
  </table>
  <div class="foot">Northwest Complete Limited · northwestcomplete.com · <?= $h($c['from_email']) ?><br>Confidential. Prepared for the client named above.</div>
</div>

<section>
  <h2>Summary</h2>
  <div class="lead"><?= ($report['summary'] ?? '') !== '' ? '<p>' . $p($report['summary']) . '</p>' : '<p>Summary to follow.</p>' ?></div>
  <div class="totals">
    <?php foreach (STATUSES as $s => $label): $n = count(array_filter($report['areas'] ?? [], fn ($a) => ($a['status'] ?? '') === $s)); ?>
    <div><b><?= $n ?></b><span><?= $h($label) ?></span></div>
    <?php endforeach; ?>
    <?php if ($hoursTotal > 0): ?><div><b><?= $h(rtrim(rtrim(number_format($hoursTotal, 1), '0'), '.')) ?> h</b><span>estimated time lost a month</span></div><?php endif; ?>
    <?php if ($costTotal > 0): ?><div><b><?= $h($eur($costTotal)) ?></b><span>estimated money lost a month</span></div><?php endif; ?>
  </div>
</section>

<section>
  <h2>Findings by area</h2>
  <?php foreach (AREAS as $id => [$label]): $a = $report['areas'][$id] ?? []; $s = $a['status'] ?? ''; ?>
  <div class="area">
    <header><h3><?= $h($label) ?></h3><span class="badge b-<?= $h($s ?: 'none') ?>"><?= $h(STATUSES[$s] ?? 'Not assessed') ?></span></header>
    <?= ($a['findings'] ?? '') !== '' ? '<p>' . $p($a['findings']) . '</p>' : '' ?>
    <?php $loss = array_filter([($a['hours'] ?? null) ? rtrim(rtrim(number_format($a['hours'], 1), '0'), '.') . ' hours' : '', ($a['cost'] ?? null) ? $eur($a['cost']) : '']); ?>
    <?php if ($loss): ?><p class="loss">Estimated loss: <?= $h(implode(' and ', $loss)) ?> a month.</p><?php endif; ?>
  </div>
  <?php endforeach; ?>
</section>

<section>
  <h2>Action plan</h2>
  <p>In order of priority. Every price is fixed.</p>
  <?php if ($plan): ?>
  <table class="plan"><thead><tr><th>#</th><th>Step</th><th>Why</th><th class="num">Fixed price</th><th>Timeline</th></tr></thead><tbody>
  <?php foreach ($plan as $row): ?>
  <tr><td><?= (int) $row['order'] ?></td><td><b><?= $h($row['step']) ?></b><?= ($row['area'] ?? '') !== '' ? '<br><span style="color:#6b7385">' . $h(AREAS[$row['area']][0]) . '</span>' : '' ?></td><td><?= $p($row['why']) ?></td>
  <td class="num"><?= $row['price'] === null ? 'To confirm' : $h($eur($row['price'])) ?></td><td><?= $h($row['timeline']) ?></td></tr>
  <?php endforeach; ?></tbody>
  <tfoot><tr><td></td><td colspan="2"><?= in_array(null, array_column($plan, 'price'), true) ? 'Total for priced steps' : 'Total for every step' ?></td><td class="num"><?= $h($eur($planTotal)) ?></td><td></td></tr></tfoot></table>
  <?php else: ?><p>Action plan to follow.</p><?php endif; ?>
</section>

<section>
  <h2>Next steps</h2>
  <p><?= $p(($report['next_steps'] ?? '') !== '' ? $report['next_steps'] : DEFAULT_NEXT) ?></p>
</section>

<div class="footer"><span>Northwest Complete Limited · northwestcomplete.com · <?= $h($c['from_email']) ?></span><span><?= $h($ref) ?></span></div>
</div>
</body></html>
    <?php
    exit;
}

/* ---------- Auditor workspace ---------- */

$labels = preaudit_labels();
$rows = $plan;
for ($i = 0; $i < 3; $i++) {
    $rows[] = ['order' => '', 'step' => '', 'area' => '', 'why' => '', 'price' => null, 'timeline' => ''];
}
$skip = ['ref', 'status', 'mypos_trnref', 'automation', 'amount', 'currency'];
?>
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title><?= $h($ref) ?> | Audit workspace</title>
<style>
body{margin:0;background:#07090f;color:#eef1f7;font:15px/1.5 system-ui,sans-serif;padding:24px}main{max-width:1100px;margin:0 auto}
h1{margin:0 0 4px}h2{margin:28px 0 10px;font-size:1.1rem;color:#5eead4}a{color:#5eead4}
.muted{color:#9aa3b5}.notice{background:#161d2d;border:1px solid #5eead4;border-radius:12px;padding:12px 16px;margin:16px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px}
.box{background:#111623;border:1px solid #232a3b;border-radius:14px;padding:16px}
dl{margin:0;display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;font-size:.9rem}dt{color:#9aa3b5}dd{margin:0;white-space:pre-wrap;word-break:break-word}
label{display:block;font-size:.85rem;color:#9aa3b5;margin:8px 0 4px}
input,select,textarea{width:100%;box-sizing:border-box;background:#0c1019;color:#eef1f7;border:1px solid #232a3b;border-radius:8px;padding:8px 10px;font:inherit}
textarea{min-height:110px;resize:vertical}.row{display:flex;gap:10px}.row>*{flex:1}
table{width:100%;border-collapse:collapse}td,th{padding:4px;vertical-align:top;text-align:left;font-size:.85rem;color:#9aa3b5}
.actions{position:sticky;bottom:0;background:#07090f;padding:12px 0;border-top:1px solid #232a3b;margin-top:20px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
button{background:#5eead4;color:#07090f;border:0;border-radius:999px;padding:10px 20px;font-weight:600;cursor:pointer}
.scroll{overflow-x:auto}
</style></head><body><main>
<p class="muted"><a href="<?= $h($url()) ?>">All audits</a> · <a href="admin.php<?= $h($url()) ?>">Dashboard</a></p>
<h1><?= $h($client) ?></h1><p class="muted"><?= $h($ref) ?> · paid <?= $h(substr((string) ($order['paid_at'] ?? ''), 0, 10)) ?> · <?= $h(format_amount((int) ($order['amount'] ?? 0), (string) ($order['currency'] ?? 'EUR'))) ?></p>
<?php if ($notice): ?><div class="notice"><?= $h($notice) ?> <a href="<?= $h($url(['ref' => $ref, 'view' => 'report'])) ?>">Open client report</a></div><?php endif; ?>

<div class="grid">
<div class="box"><h2 style="margin-top:0">Order</h2><dl>
<?php foreach ($order as $k => $v): if (in_array($k, $skip, true) || is_array($v) || (string) $v === '') { continue; } ?>
<dt><?= $h(ucfirst(str_replace('_', ' ', $k))) ?></dt><dd><?= $h($v) ?></dd>
<?php endforeach; ?></dl></div>
<div class="box"><h2 style="margin-top:0">Questionnaire</h2>
<?php if ($pre && is_array($pre['answers'] ?? null) && $pre['answers']): ?>
<p class="muted">Submitted <?= $h(substr((string) ($pre['submitted_at'] ?? ''), 0, 16)) ?></p><dl>
<?php foreach ($pre['answers'] as $k => $v): ?><dt><?= $h($labels[$k] ?? ucfirst(str_replace(['_', '-'], ' ', (string) $k))) ?></dt><dd><?= $h(answer_text($v)) ?></dd><?php endforeach; ?>
</dl>
<?php else: ?><p class="muted">Not received yet. Chase it the day before the audit (see the playbook).</p><?php endif; ?>
</div>
</div>

<form method="post" action="<?= $h($url(['ref' => $ref])) ?>">
<input type="hidden" name="key" value="<?= $h($key) ?>"><input type="hidden" name="ref" value="<?= $h($ref) ?>">
<h2>Audit</h2>
<div class="row"><div><label>Auditor</label><input name="auditor" value="<?= $h($report['auditor'] ?? '') ?>" placeholder="Brían O'Dowd"></div>
<div><label>Audit date</label><input type="date" name="audit_date" value="<?= $h($report['audit_date'] ?? '') ?>"></div></div>

<h2>Findings</h2>
<div class="grid">
<?php foreach (AREAS as $id => [$label, $hint]): $a = $report['areas'][$id] ?? []; ?>
<div class="box"><b><?= $h($label) ?></b><div class="muted" style="font-size:.85rem"><?= $h($hint) ?></div>
<label>Status</label><select name="areas[<?= $h($id) ?>][status]"><option value="">Not assessed</option>
<?php foreach (STATUSES as $s => $sl): ?><option value="<?= $h($s) ?>"<?= ($a['status'] ?? '') === $s ? ' selected' : '' ?>><?= $h($sl) ?></option><?php endforeach; ?></select>
<label>Findings (plain English, what you saw and what it means)</label><textarea name="areas[<?= $h($id) ?>][findings]"><?= $h($a['findings'] ?? '') ?></textarea>
<div class="row"><div><label>Hours lost a month</label><input name="areas[<?= $h($id) ?>][hours]" inputmode="decimal" value="<?= $h($a['hours'] ?? '') ?>"></div>
<div><label>€ lost a month</label><input name="areas[<?= $h($id) ?>][cost]" inputmode="decimal" value="<?= $h($a['cost'] ?? '') ?>"></div></div>
</div>
<?php endforeach; ?>
</div>

<h2>Action plan</h2>
<p class="muted">Highest priority first. Leave a step blank to remove it. Save to get more blank rows.</p>
<div class="scroll"><table><tr><th style="width:50px">#</th><th>Step</th><th style="width:150px">Area</th><th>Why</th><th style="width:110px">Fixed price €</th><th style="width:120px">Timeline</th></tr>
<?php foreach ($rows as $i => $row): ?>
<tr><td><input name="plan[<?= $i ?>][order]" value="<?= $h($row['order']) ?>" inputmode="numeric"></td>
<td><input name="plan[<?= $i ?>][step]" value="<?= $h($row['step']) ?>"></td>
<td><select name="plan[<?= $i ?>][area]"><option value="">-</option><?php foreach (AREAS as $id => [$label]): ?><option value="<?= $h($id) ?>"<?= ($row['area'] ?? '') === $id ? ' selected' : '' ?>><?= $h($label) ?></option><?php endforeach; ?></select></td>
<td><textarea name="plan[<?= $i ?>][why]" style="min-height:38px"><?= $h($row['why']) ?></textarea></td>
<td><input name="plan[<?= $i ?>][price]" inputmode="decimal" value="<?= $h($row['price'] ?? '') ?>"></td>
<td><input name="plan[<?= $i ?>][timeline]" value="<?= $h($row['timeline']) ?>" placeholder="e.g. 1 week"></td></tr>
<?php endforeach; ?></table></div>
<p class="muted">Total: <?= $h($eur($planTotal)) ?></p>

<h2>Summary</h2>
<label>Three to five sentences: the overall picture, the biggest risk, the quickest win.</label>
<textarea name="summary"><?= $h($report['summary'] ?? '') ?></textarea>
<label>Next steps (shown at the end of the report)</label>
<textarea name="next_steps" style="min-height:80px"><?= $h(($report['next_steps'] ?? '') !== '' ? $report['next_steps'] : DEFAULT_NEXT) ?></textarea>

<div class="actions">
<select name="stage" style="width:auto"><option value="draft">Draft</option><option value="final"<?= ($report['stage'] ?? '') === 'final' ? ' selected' : '' ?>>Final, ready to send</option></select>
<button>Save</button>
<?php if ($report): ?><a href="<?= $h($url(['ref' => $ref, 'view' => 'report'])) ?>">Open client report</a><span class="muted">Last saved <?= $h(substr((string) $report['updated_at'], 0, 16)) ?> UTC</span><?php endif; ?>
</div>
</form>
</main></body></html>

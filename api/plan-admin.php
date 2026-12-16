<?php
/**
 * Plan admin: record notice, withdraw it, or mark an invoice paid by hand. Needs admin_key.
 *
 *   GET  ?key=KEY                 every plan (HTML), or &format=json
 *   GET  ?key=KEY&ref=PLAN-...    one plan, as JSON
 *   POST key, ref, action=notice, date=YYYY-MM-DD (default today), by=client|us
 *        Records written notice (email counts, agreement 2.3). end_date becomes
 *        max(date + 30 days, minimum term end); the team and the client are emailed at once,
 *        invoicing stops at end_date and the handover checklist is sent on that day.
 *   POST key, ref, action=withdraw_notice   (only before the end date)
 *   POST key, ref, action=paid, period=N    marks month N paid (for invoices raised outside Xero)
 *
 * The same can be done by editing data_dir/plans/{REF}.json: set "notice_at": "YYYY-MM-DD"
 * and leave "end_date": null; the next cron run (every 15 minutes) does the rest.
 */
require __DIR__ . '/plans-lib.php';

$c = nwc_config();
$key = (string) ($_POST['key'] ?? $_GET['key'] ?? '');
if ($c['admin_key'] === '' || !hash_equals($c['admin_key'], $key)) {
    http_response_code(403);
    exit('Forbidden');
}
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$ref = strtoupper(one_line((string) ($_POST['ref'] ?? $_GET['ref'] ?? ''), 40));

if ($method === 'POST') {
    $action = (string) ($_POST['action'] ?? '');
    if (!plan_valid_ref($ref) || plan_load($ref) === null) {
        json_out(['ok' => false, 'error' => 'No such plan.'], 404);
    }
    $report = ['plan_invoices' => 0, 'plan_reminders' => 0, 'plan_pause_warnings' => 0, 'plan_notices' => 0, 'plan_ended' => 0, 'plan_setup_chasers' => 0];
    $error = null;
    $plan = plan_locked($ref, function (?array $p) use ($action, &$report, &$error) {
        $today = plan_today();
        if ($action === 'notice') {
            $date = (string) ($_POST['date'] ?? '') ?: $today;
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) || $date > $today) {
                $error = 'Give the date notice was received, YYYY-MM-DD, not in the future.';
                return null;
            }
            if (($p['status'] ?? '') !== 'active' || !empty($p['notice_at'])) {
                $error = 'This plan is not active, or notice is already recorded (withdraw it first).';
                return null;
            }
            $p['notice_at'] = $date;
            $p['notice_by'] = in_array($_POST['by'] ?? '', ['client', 'us'], true) ? $_POST['by'] : 'client';
            $p['end_date'] = null;
            plan_apply_notice($p, $report);
            return $p;
        }
        if ($action === 'withdraw_notice') {
            if (($p['status'] ?? '') !== 'active' || empty($p['notice_at'])) {
                $error = 'There is no notice to withdraw on an active plan.';
                return null;
            }
            $p['notice_withdrawn'][] = ['notice_at' => $p['notice_at'], 'end_date' => $p['end_date'], 'at' => gmdate('c')];
            $p['notice_at'] = $p['notice_by'] = $p['end_date'] = null;
            plan_team_mail($p, 'Plan notice withdrawn', "Notice on this plan was withdrawn. It continues as normal and invoicing carries on monthly.\n");
            return $p;
        }
        if ($action === 'paid') {
            $n = (int) ($_POST['period'] ?? 0);
            foreach ($p['invoices'] as $i => $inv) {
                if ((int) ($inv['period'] ?? 0) === $n && ($inv['status'] ?? '') !== 'paid') {
                    $p['invoices'][$i]['status'] = 'paid';
                    $p['invoices'][$i]['paid_at'] = gmdate('c');
                    return $p;
                }
            }
            $error = "No unpaid invoice for month $n.";
            return null;
        }
        $error = 'Unknown action.';
        return null;
    });
    if ($error !== null) {
        json_out(['ok' => false, 'error' => $error], 422);
    }
    json_out(['ok' => true, 'plan' => $plan]);
}

if ($ref !== '') {
    $plan = plan_load($ref);
    $plan === null ? json_out(['ok' => false, 'error' => 'No such plan.'], 404) : json_out(['ok' => true, 'plan' => $plan, 'setup' => plan_setup_answers($ref)]);
}

$plans = list_store('plans');
if (($_GET['format'] ?? '') === 'json') {
    json_out(['ok' => true, 'plans' => $plans]);
}
$h = fn ($v) => htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');
?><!doctype html>
<html lang="en-IE"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Plans | Northwest Complete</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:24px;color:#111}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:6px 8px;text-align:left;vertical-align:top}.muted{color:#666}form{display:flex;gap:6px;flex-wrap:wrap}</style>
</head><body>
<h1>Plans</h1>
<p class="muted">Record notice the day it arrives (email counts). The end date, final invoices, client confirmation and handover checklist then happen on their own.</p>
<table><tr><th>Plan</th><th>Client</th><th>Started</th><th>Next invoice</th><th>Status</th><th>Notice</th></tr>
<?php foreach ($plans as $p): ?>
<tr><td><a href="?key=<?= $h(urlencode($key)) ?>&amp;ref=<?= $h($p['ref']) ?>"><?= $h($p['ref']) ?></a><br><span class="muted"><?= $h($p['tier_name'] ?? '') ?></span></td>
<td><?= $h($p['name'] ?? '') ?><br><span class="muted"><?= $h($p['business'] ?? '') ?></span></td>
<td><?= $h($p['start_date'] ?? '') ?><br><span class="muted">min. to <?= $h($p['min_end'] ?? '') ?></span></td>
<td><?= $h($p['next_invoice_date'] ?? '-') ?></td>
<td><?= $h($p['status'] ?? '') ?><?= !empty($p['end_date']) ? '<br><span class="muted">ends ' . $h($p['end_date']) . '</span>' : '' ?></td>
<td><?php if (($p['status'] ?? '') === 'active' && empty($p['notice_at'])): ?>
<form method="post"><input type="hidden" name="key" value="<?= $h($key) ?>"><input type="hidden" name="ref" value="<?= $h($p['ref']) ?>"><input type="hidden" name="action" value="notice">
<input type="date" name="date" value="<?= $h(plan_today()) ?>" max="<?= $h(plan_today()) ?>"><select name="by"><option value="client">from client</option><option value="us">from us</option></select><button>Record notice</button></form>
<?php elseif (!empty($p['notice_at'])): ?>received <?= $h($p['notice_at']) ?><?php endif; ?></td></tr>
<?php endforeach; ?>
<?php if (!$plans): ?><tr><td colspan="6" class="muted">No plans yet.</td></tr><?php endif; ?>
</table>
</body></html>

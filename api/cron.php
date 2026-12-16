<?php
/**
 * The follow-up engine. Run it every 15 minutes with a Hostinger cron job:
 *   php /home/uXXXX/domains/northwestcomplete.com/public_html/api/cron.php
 * (or, if only URL jobs are available: https://northwestcomplete.com/api/cron.php?key=YOUR_ADMIN_KEY)
 *
 * Each step sends at most one email per person and records that it did:
 *  1. Checkouts left unfinished for 45 minutes get a friendly nudge.
 *  2. Enquiries with no booking after 2 days get a gentle follow-up.
 *  3. Paid audits get a thank-you and referral ask 1 to 7 days after payment.
 *  4. Paid audits get a feedback and testimonial request after 10 days.
 *  5. Self-check leads get one practical tip on day 3 and an offer (free call or audit) on day 8,
 *     unless they have already paid; nothing is sent once a lead is 14 days old.
 *  6. Every Monday you get a one-page summary of the week.
 *  7. Service plans (api/plans-lib.php): notice turned into an end date, monthly invoices raised in
 *     Xero once each (or a "raise invoice" email to the team if Xero isn't connected), the plan
 *     ended and the handover checklist sent on its end date, one payment reminder 14 days after an
 *     invoice is due and a team warning 14 days after that (never an automatic pause), and one
 *     nudge if the setup questionnaire is still empty after 3 days.
 */
require __DIR__ . '/_lib.php';
require_once __DIR__ . '/plans-lib.php';

$cli = PHP_SAPI === 'cli';
$c = nwc_config();
if (!$cli) {
    $key = (string) ($_GET['key'] ?? '');
    if ($c['admin_key'] === '' || !hash_equals($c['admin_key'], $key)) {
        http_response_code(403);
        exit('Forbidden');
    }
}

$lock = fopen(store_dir('state') . '/cron.lock', 'c');
if (!flock($lock, LOCK_EX | LOCK_NB)) {
    exit("Already running\n");
}

$now = time();
$age = fn (?string $iso) => $iso ? $now - strtotime($iso) : PHP_INT_MAX;
$report = ['abandoned' => 0, 'nudged' => 0, 'referral' => 0, 'feedback' => 0, 'selfcheck_tip' => 0, 'selfcheck_offer' => 0, 'digest' => false, 'errors' => []];
$step = function (string $name, callable $fn) use (&$report) {
    try {
        $fn();
    } catch (Throwable $e) {
        error_log("NWC cron $name: " . $e->getMessage());
        $report['errors'][] = "$name: " . mb_substr($e->getMessage(), 0, 200);
    }
};

$orders = list_store('orders');
$emailsWithOrders = array_flip(array_map(fn ($o) => strtolower($o['email']), $orders));
$emailsPaid = array_flip(array_map(fn ($o) => strtolower($o['email']), array_filter($orders, fn ($o) => ($o['status'] ?? '') === 'paid')));

$step('abandoned', function () use ($orders, $age, &$report) {
    foreach ($orders as $o) {
        if (($o['status'] ?? '') === 'pending' && empty($o['reminded_at']) && $age($o['created_at']) > 45 * 60 && $age($o['created_at']) < 2 * 86400) {
            if (email_abandoned_checkout($o)) {
                $o['reminded_at'] = gmdate('c');
                save_record($o);
                $report['abandoned']++;
            }
        }
    }
});

$step('nudge', function () use ($age, $emailsWithOrders, &$report) {
    foreach (list_store('leads') as $l) {
        $a = $age($l['created_at']);
        if (empty($l['nudged_at']) && $a > 2 * 86400 && $a < 14 * 86400 && !isset($emailsWithOrders[strtolower($l['email'])])) {
            if (email_enquiry_nudge($l)) {
                $l['nudged_at'] = gmdate('c');
                update_lead($l);
                $report['nudged']++;
            }
        }
    }
});

$step('referral', function () use ($orders, $age, &$report) {
    foreach ($orders as $o) {
        $a = $age($o['paid_at'] ?? null);
        if (($o['status'] ?? '') === 'paid' && empty($o['referral_at']) && $a > 86400 && $a < 7 * 86400) {
            if (email_referral_ask($o)) {
                $o['referral_at'] = gmdate('c');
                save_record($o);
                $report['referral']++;
            }
        }
    }
});

$step('feedback', function () use ($orders, $age, &$report) {
    foreach ($orders as $o) {
        $a = $age($o['paid_at'] ?? null);
        if (($o['status'] ?? '') === 'paid' && empty($o['feedback_at']) && $a > 10 * 86400 && $a < 45 * 86400) {
            if (email_audit_feedback($o)) {
                $o['feedback_at'] = gmdate('c');
                save_record($o);
                $report['feedback']++;
            }
        }
    }
});

// Self-check leads: day 3 tip (fu1_at), day 8 offer (fu2_at). One of each per email address.
$step('selfcheck', function () use ($age, $emailsPaid, &$report) {
    $leads = array_filter(list_store('leads'), fn ($l) => ($l['type'] ?? '') === 'self-check' && !empty($l['email']));
    $sent = ['fu1_at' => [], 'fu2_at' => []];
    foreach ($leads as $l) {
        foreach ($sent as $flag => $_) {
            if (!empty($l[$flag])) {
                $sent[$flag][strtolower($l['email'])] = true;
            }
        }
    }
    foreach ($leads as $l) {
        $email = strtolower($l['email']);
        $a = $age($l['created_at'] ?? null);
        if (isset($emailsPaid[$email]) || $a > 14 * 86400) {
            continue;
        }
        if (empty($l['fu1_at']) && $a > 3 * 86400 && !isset($sent['fu1_at'][$email])) {
            if (email_selfcheck_tip($l)) {
                $l['fu1_at'] = gmdate('c');
                update_lead($l);
                $sent['fu1_at'][$email] = true;
                $report['selfcheck_tip']++;
            }
        } elseif (empty($l['fu2_at']) && !empty($l['fu1_at']) && $age($l['fu1_at']) > 86400 && $a > 8 * 86400 && !isset($sent['fu2_at'][$email])) {
            if (email_selfcheck_offer($l)) {
                $l['fu2_at'] = gmdate('c');
                update_lead($l);
                $sent['fu2_at'][$email] = true;
                $report['selfcheck_offer']++;
            }
        }
    }
});

$step('digest', function () use ($c, &$report) {
    $week = gmdate('o-W');
    if ($c['team_email_mode'] !== 'daily' && gmdate('N') === '1' && (int) gmdate('G') >= 7 && (nwc_state()['digest_week'] ?? '') !== $week) {
        if (send_mail($c['notify_email'], 'Your Northwest Complete week', weekly_digest())) {
            nwc_state_set(['digest_week' => $week]);
            $report['digest'] = true;
        }
    }
});

$step('plans', function () use (&$report) {
    $plans = plan_cron();
    foreach ($plans['plan_errors'] as $e) {
        $report['errors'][] = "plans: $e";
    }
    unset($plans['plan_errors']);
    $report += $plans;
});

// Last, so the brief includes anything the steps above raised.
$step('brief', function () use (&$report) {
    require_once __DIR__ . '/mission-lib.php';
    $report['brief'] = send_daily_brief();
});

nwc_state_set(['cron_last' => gmdate('c'), 'cron_report' => $report]);
flock($lock, LOCK_UN);

if (!$cli) {
    header('Content-Type: application/json');
}
echo json_encode($report, JSON_PRETTY_PRINT) . "\n";

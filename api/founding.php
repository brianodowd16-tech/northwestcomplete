<?php
/**
 * Founding-client offer: how many of the places are left. Read by founding.js.
 * Off until founding_enabled is true in the config. taken counts paid audits
 * since founding_start, plus founding_taken_offset for deals closed offline.
 */
require __DIR__ . '/_lib.php';

$c = nwc_config();
$tz = new DateTimeZone('Europe/Malta');
$enabled  = (bool) ($c['founding_enabled'] ?? false);
$total    = max(0, (int) ($c['founding_total'] ?? 35));
$deadline = (string) ($c['founding_deadline'] ?? '2027-01-15');
$start    = (string) ($c['founding_start'] ?? '2026-12-16');
$offset   = (int) ($c['founding_taken_offset'] ?? 0);

$taken = 0;
$beforeDeadline = false;
try {
    $startAt = new DateTimeImmutable($start . ' 00:00:00', $tz);
    $endAt   = new DateTimeImmutable($deadline . ' 23:59:59', $tz);
    $beforeDeadline = new DateTimeImmutable('now', $tz) <= $endAt;
    if ($enabled) {
        foreach (list_store('orders') as $o) {
            // Founding places are audits only: plan payments (PLAN- refs) never take a place.
            if (($o['status'] ?? '') !== 'paid' || empty($o['paid_at']) || strncmp((string) ($o['ref'] ?? ''), 'AUDIT-', 6) !== 0) {
                continue;
            }
            try {
                if (new DateTimeImmutable((string) $o['paid_at']) >= $startAt) {
                    $taken++;
                }
            } catch (Exception $e) {
                // Unreadable date: leave it out.
            }
        }
    }
} catch (Exception $e) {
    $enabled = false; // Bad dates in the config: keep the offer hidden.
}

$taken = min($total, max(0, $taken + $offset));
$left  = $total - $taken;

http_response_code(200);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: public, max-age=60');
echo json_encode([
    'enabled'  => $enabled,
    'total'    => $total,
    'taken'    => $taken,
    'left'     => $left,
    'deadline' => $deadline,
    'open'     => $enabled && $left > 0 && $beforeDeadline,
], JSON_UNESCAPED_SLASHES);

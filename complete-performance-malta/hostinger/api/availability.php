<?php
// GET /api/availability?service=<id> – bookable days, full days marked.
declare(strict_types=1);
require __DIR__ . '/_lib/lib.php';
cors();
function days_for(array $s): array {
  $counts = booked_counts($s['group']);
  return array_map(fn($d) => ['date' => $d, 'label' => day_label($d), 'full' => is_full($counts, $s['group'], $d)], bookable_days());
}
if (!defined('CP_NO_DISPATCH')) {
  $s = find_service($_GET['service'] ?? null);
  if (!$s) json_out(['error' => 'Unknown service'], 404);
  json_out(['service' => ['id' => $s['id'], 'name' => $s['name'], 'payNow' => $s['payNow'], 'kind' => $s['kind']], 'days' => days_for($s)]);
}

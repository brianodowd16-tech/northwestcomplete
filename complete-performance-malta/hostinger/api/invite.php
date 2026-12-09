<?php
// GET /api/invite?invite=<token> → {valid}
declare(strict_types=1);
require __DIR__ . '/_lib/lib.php';
cors();
json_out(['valid' => (bool) valid_inviter($_GET['invite'] ?? '')]);

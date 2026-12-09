<?php
// Local preview only: `php -S localhost:8080 -t dist-hostinger/public_html hostinger/router.php`
// Mirrors the .htaccess rewrites so the site and API run exactly as on Hostinger.
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$root = $_SERVER['DOCUMENT_ROOT'];
$routes = [
  '#^/api/(checkout|pay)$#' => ['checkout.php', []],
  '#^/api/mypos/notify$#' => ['notify.php', []],
  '#^/api/mypos/return/(ok|cancel)$#' => ['return.php', ['status' => 1]],
  '#^/api/availability$#' => ['availability.php', []],
  '#^/api/invite$#' => ['invite.php', []],
  '#^/api/schedule$#' => ['schedule.php', []],
  '#^/api/member(?:/(book|cancel|delete))?$#' => ['member.php', ['action' => 1]],
];
if (preg_match('#^/api/(_lib|cron)(/|$)#', $path)) { http_response_code(403); exit; }
foreach ($routes as $re => [$file, $params]) {
  if (preg_match($re, $path, $m)) {
    foreach ($params as $k => $i) $_GET[$k] = $m[$i] ?? '';
    $_SERVER['QUERY_STRING'] = http_build_query($_GET);
    chdir("$root/api");
    require "$root/api/$file";
    return true;
  }
}
if (is_file($root . $path)) return false;
if (is_dir($root . $path) && is_file($root . rtrim($path, '/') . '/index.html')) { header('Content-Type: text/html; charset=utf-8'); readfile($root . rtrim($path, '/') . '/index.html'); return true; }
http_response_code(404); readfile("$root/404.html"); return true;

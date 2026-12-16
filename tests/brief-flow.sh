#!/usr/bin/env bash
# The daily brief: in team_email_mode 'daily', team alerts are held (clients still get theirs),
# cron sends one brief at brief_hour listing what needs a person and the held alerts, exactly once a day.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
T="$(mktemp -d)"; SRV=
trap 'kill $SRV 2>/dev/null || true; rm -rf "$T"' EXIT
PORT=${PORT:-8791}; BASE="http://127.0.0.1:$PORT"
fail() { echo "FAIL: $*" >&2; [ -f "$T/mail.log" ] && tail -60 "$T/mail.log" >&2; exit 1; }
cat > "$T/config.php" <<PHP
<?php return [
  'site_url' => 'https://northwestcomplete.com', 'data_dir' => '$T/data', 'admin_key' => 'k',
  'notify_email' => 'team@example.test', 'from_email' => 'hello@example.test', 'link_secret' => 's',
  'team_email_mode' => 'daily', 'brief_hour' => 0, 'brief_timezone' => 'UTC',
];
PHP
printf '#!/bin/sh\ncat >> "%s/mail.log"; echo "-----" >> "%s/mail.log"\n' "$T" "$T" > "$T/sendmail"; chmod +x "$T/sendmail"
export NWC_CONFIG="$T/config.php"; MAILOPT="sendmail_path=$T/sendmail -t"
TMPDIR="$T" php -d "$MAILOPT" -S "127.0.0.1:$PORT" -t "$ROOT" >"$T/server.log" 2>&1 & SRV=$!
for i in $(seq 1 30); do curl -s -o /dev/null "$BASE/self-check.json" && break; sleep 0.2; done
sent_to() { grep -c "^To: $1" "$T/mail.log" 2>/dev/null || true; }

code=$(curl -s -o "$T/r.json" -w '%{http_code}' --data-urlencode 'name=Aoife Byrne' --data-urlencode 'email=aoife@example.test' \
  --data-urlencode 'business=Byrne Lodges' --data-urlencode 'country=Ireland' --data-urlencode 'phone=+353 87 000 0000' \
  --data-urlencode 'answers=ynnnnynnyn' --data-urlencode 'consent=1' --data-urlencode 'source=test' "$BASE/api/self-check.php")
[ "$code" = 200 ] || fail "self-check post: $code $(cat "$T/r.json")"
[ "$(sent_to aoife@example.test)" = 1 ] || fail "client results email not sent at once"
[ "$(sent_to team@example.test)" = 0 ] || fail "team alert sent instead of held"
ls "$T"/data/brief/*.json >/dev/null 2>&1 || fail "team alert not held for the brief"
echo "ok  client email sent at once, team alert held"

: > "$T/mail.log"; php -d "$MAILOPT" "$ROOT/api/cron.php" > "$T/cron.out" || fail "cron: $(cat "$T/cron.out")"
[ "$(sent_to team@example.test)" = 1 ] || fail "brief not sent exactly once"
grep -q "NEEDS YOU TODAY (1)" "$T/mail.log" || fail "hot lead not in the brief"
grep -q "Call Aoife Byrne" "$T/mail.log" || fail "call line missing"
grep -q "SINCE YESTERDAY" "$T/mail.log" || fail "held alerts not listed"
ls "$T"/data/brief/*.json >/dev/null 2>&1 && fail "held alerts not cleared after the brief"
echo "ok  brief sent with the hot lead and the held alert, queue cleared"

: > "$T/mail.log"; php -d "$MAILOPT" "$ROOT/api/cron.php" > "$T/cron.out" || fail "cron 2"
[ "$(sent_to team@example.test)" = 0 ] || fail "brief sent twice in one day"
echo "ok  one brief a day"
echo "ALL PASSED"

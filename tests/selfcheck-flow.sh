#!/usr/bin/env bash
# End-to-end check of the self-check funnel and the follow-up engine, with a local PHP server.
# Verifies: valid and invalid self-check posts, the saved lead, the client and team emails,
# then runs cron with shifted timestamps: day-3 tip and day-8 offer each sent exactly once,
# skipped for leads with a paid order or older than 14 days, the referral ask sent once,
# and the signed pre-audit link in the payment confirmation. No network needed.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
T="$(mktemp -d)"; SRV=
trap 'kill $SRV 2>/dev/null || true; rm -rf "$T"' EXIT
PORT=${PORT:-8775}; BASE="http://127.0.0.1:$PORT"
fail() { echo "FAIL: $*" >&2; [ -f "$T/mail.log" ] && tail -40 "$T/mail.log" >&2; exit 1; }

cat > "$T/config.php" <<PHP
<?php return [
  'site_url' => 'https://northwestcomplete.com', 'data_dir' => '$T/data',
  'notify_email' => 'team@example.test', 'from_email' => 'hello@example.test',
  'link_secret' => 'test-secret',
];
PHP
cat > "$T/sendmail" <<SH
#!/bin/sh
cat >> "$T/mail.log"; echo "-----" >> "$T/mail.log"
SH
chmod +x "$T/sendmail"
export NWC_CONFIG="$T/config.php"
MAILOPT="sendmail_path=$T/sendmail -t"

TMPDIR="$T" php -d "$MAILOPT" -S "127.0.0.1:$PORT" -t "$ROOT" >"$T/server.log" 2>&1 & SRV=$!
for i in $(seq 1 30); do curl -s -o /dev/null "$BASE/self-check.json" && break; sleep 0.2; done

post() { # email answers consent
  curl -s -o "$T/r.json" -w '%{http_code}' --data-urlencode 'name=Aoife Byrne' --data-urlencode "email=$1" \
    --data-urlencode 'business=Byrne Bakery' --data-urlencode 'country=Ireland' --data-urlencode "answers=$2" \
    --data-urlencode "consent=$3" --data-urlencode 'source=test' "$BASE/api/self-check.php"
}
sent_to() { grep -c "^To: $1" "$T/mail.log" 2>/dev/null || true; }
cron() { : > "$T/mail.log"; php -d "$MAILOPT" "$ROOT/api/cron.php" > "$T/cron.out" || fail "cron: $(cat "$T/cron.out")"; }
lead_of() { grep -l "\"email\": \"$1\"" "$T"/data/leads/*.json | head -1; }
shift_json() { # file key=seconds-ago ...
  local f=$1; shift
  php -r '$f=$argv[1]; $d=json_decode(file_get_contents($f),true); foreach(array_slice($argv,2) as $kv){[$k,$s]=explode("=",$kv); $d[$k]=gmdate("c",time()-(int)$s);} file_put_contents($f,json_encode($d,JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES));' "$f" "$@"
}
DAY=86400

# 1. Invalid posts are rejected and save nothing.
[ "$(post a@example.com ynyy 1)" = 422 ] || fail "short answers accepted"
[ "$(post a@example.com ynyyynyyyy 0)" = 422 ] || fail "missing consent accepted"
[ ! -d "$T/data/leads" ] || [ -z "$(ls "$T/data/leads")" ] || fail "invalid post saved a lead"
echo "ok  invalid self-checks rejected"

# 2. Valid posts: lead saved with score and answers, client and team emailed.
[ "$(post a@example.com ynyyynyyyy 1)" = 200 ] || fail "valid post: $(cat "$T/r.json")"
grep -q '"score":8' "$T/r.json" || fail "score: $(cat "$T/r.json")"
A=$(lead_of a@example.com); [ -n "$A" ] || fail "lead not saved"
grep -q '"type": "self-check"' "$A" && grep -q '"created_at"' "$A" && grep -q '"answers": "ynyyynyyyy"' "$A" && grep -q '"nudged_at"' "$A" || fail "lead fields: $(cat "$A")"
[ "$(sent_to a@example.com)" = 1 ] || fail "client results email"
grep -q 'Your score: 8 out of 10' "$T/mail.log" && grep -q 'STOP' "$T/mail.log" || fail "client email content"
[ "$(sent_to team@example.test)" = 1 ] && grep -q 'New self-check lead' "$T/mail.log" || fail "team email"
for e in b@example.com old@example.com; do [ "$(post $e nnyyyyyyyy 1)" = 200 ] || fail "post $e"; done
B=$(lead_of b@example.com); OLD=$(lead_of old@example.com)
echo "ok  valid self-check saved and both emails sent"

# 3. b@ has paid; c@ paid 2 days ago (referral due); d@ paid an hour ago (not yet).
mkorder() { # email paid_seconds_ago extra-json
  php -r 'require "'"$ROOT"'/api/_lib.php"; $r=array_merge(["ref"=>new_ref(),"status"=>"paid","created_at"=>gmdate("c"),"paid_at"=>gmdate("c",time()-(int)$argv[2]),
    "amount"=>100000,"currency"=>"EUR","name"=>"Client Test","email"=>$argv[1],"business"=>"","phone"=>"","notes"=>"","source"=>""], json_decode($argv[3],true)); save_record($r);' "$1" "$2" "$3"
}
mkorder b@example.com $((20*DAY)) '{"referral_at":"x","feedback_at":"x"}'
mkorder c@example.com $((2*DAY)) '{}'
mkorder d@example.com 3600 '{}'

# 4. Before day 3: nothing for leads.
cron
[ "$(sent_to a@example.com)" = 0 ] || fail "tip sent before day 3"
[ "$(sent_to c@example.com)" = 1 ] && grep -q 'self-check.html?utm_source=referral' "$T/mail.log" || fail "referral ask not sent"
[ "$(sent_to d@example.com)" = 0 ] || fail "referral sent too early"
cron; [ "$(sent_to c@example.com)" = 0 ] || fail "referral sent twice"
echo "ok  referral ask sent once, from day 1 after payment"

# 5. Day 4: tip once for a@ (first gap: Visibility), skipped for paid b@ and 15-day-old lead.
shift_json "$A" created_at=$((4*DAY)); shift_json "$B" created_at=$((4*DAY)); shift_json "$OLD" created_at=$((15*DAY))
cron
[ "$(sent_to a@example.com)" = 1 ] || fail "day-3 tip not sent once"
grep -q 'flagged Visibility' "$T/mail.log" && grep -q 'STOP' "$T/mail.log" || fail "tip content"
[ "$(sent_to b@example.com)" = 0 ] || fail "tip sent to paid client"
[ "$(sent_to old@example.com)" = 0 ] || fail "tip sent to lead over 14 days old"
grep -q '"fu1_at"' "$A" || fail "fu1_at not set"
cron; [ "$(sent_to a@example.com)" = 0 ] || fail "tip sent twice"
echo "ok  day-3 tip sent once, paid and old leads skipped"

# 6. Day 9: offer once, with the audit link; then never again.
shift_json "$A" created_at=$((9*DAY)) fu1_at=$((5*DAY)); shift_json "$B" created_at=$((9*DAY)) fu1_at=$((5*DAY))
cron
[ "$(sent_to a@example.com)" = 1 ] || fail "day-8 offer not sent once"
grep -q 'book-audit.html' "$T/mail.log" && grep -q '20-minute call' "$T/mail.log" || fail "offer content"
[ "$(sent_to b@example.com)" = 0 ] || fail "offer sent to paid client"
grep -q '"fu2_at"' "$A" || fail "fu2_at not set"
cron; [ "$(sent_to a@example.com)" = 0 ] || fail "offer sent twice"
grep -q '"selfcheck_offer": 0' "$T/cron.out" || fail "cron report: $(cat "$T/cron.out")"
echo "ok  day-8 offer sent once, paid client skipped"

# 7. Payment confirmation carries the signed pre-audit link as step 1.
REF=$(php -r 'require "'"$ROOT"'/api/_lib.php"; $r=["ref"=>new_ref(),"status"=>"pending","created_at"=>gmdate("c"),"amount"=>100000,"currency"=>"EUR",
  "name"=>"Eve Lynch","email"=>"eve@example.com","business"=>"","phone"=>"","notes"=>"","source"=>""]; save_record($r); echo $r["ref"];')
: > "$T/mail.log"
php -d "$MAILOPT" -r 'require "'"$ROOT"'/api/_lib.php"; fulfil_paid_order($argv[1], []);' "$REF"
TOKEN=$(php -r 'echo substr(hash_hmac("sha256", $argv[1], "test-secret"), 0, 20);' "$REF")
grep -q "^1\. .*https://northwestcomplete.com/pre-audit.html?ref=$REF&t=$TOKEN" "$T/mail.log" || fail "pre-audit link missing or wrong"
echo "ok  confirmation email has the signed pre-audit link"
echo "ALL PASSED"

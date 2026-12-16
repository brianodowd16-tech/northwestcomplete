#!/usr/bin/env bash
# End-to-end check of plan onboarding and billing, with a fake Xero and a fake Odoo. No network.
# Verifies: the delivery checklist doc matches plan-setup.json; plan_activate creates the plan once,
# raises the month-1 invoice, the Odoo setup project and both emails; cron (dates moved with
# NWC_TODAY) raises each month's invoice exactly once, including 31st-of-month starts and catch-up;
# one late-payment reminder and one pause warning; notice ends invoicing at the right date (minimum
# term, and pro rata after it); the handover email; the no-Xero "raise invoice" path; and the
# setup questionnaire and plan admin endpoints.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
T="$(mktemp -d)"; SRV=; XSRV=; OSRV=
trap 'kill $SRV $XSRV $OSRV 2>/dev/null || true; rm -rf "$T"' EXIT
PORT=${PORT:-$((8900 + RANDOM % 90))}; XPORT=$((PORT + 1)); OPORT=$((PORT + 2)); BASE="http://127.0.0.1:$PORT"
fail() { echo "FAIL: $*" >&2; [ -f "$T/mail.log" ] && tail -60 "$T/mail.log" >&2; exit 1; }

# 0. The checklist doc and its machine-readable copy say the same thing.
python3 - "$ROOT" <<'PY' || fail "docs/delivery-checklists.md and plan-setup.json checklists differ"
import json, re, sys
root = sys.argv[1]
md = open(f"{root}/docs/delivery-checklists.md", encoding="utf-8").read()
blocks, cur = {}, None
for line in md.splitlines():
    m = re.match(r"^## .+ \(`([a-z-]+)`\)$", line)
    if m: cur = m.group(1); blocks[cur] = []; continue
    if line.startswith("## "): cur = None; continue
    m = re.match(r"^\d+\. (.+)$", line)
    if cur and m: blocks[cur].append(m.group(1))
spec = json.load(open(f"{root}/plan-setup.json", encoding="utf-8"))
js = {k: v["steps"] for k, v in spec["checklists"].items()}
if blocks != js:
    for k in sorted(set(blocks) | set(js)):
        if blocks.get(k) != js.get(k): print("differs:", k, file=sys.stderr)
    sys.exit(1)
PY
echo "ok  delivery checklist doc matches plan-setup.json"

# Fake Xero: invoices in a JSON state file; new ones get the status in $T/xero-default (AUTHORISED).
cat > "$T/xero.php" <<'PHP'
<?php
$state = getenv('XERO_STATE'); $db = is_readable($state) ? json_decode(file_get_contents($state), true) : [];
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH); $m = $_SERVER['REQUEST_METHOD'];
$body = json_decode(file_get_contents('php://input'), true);
file_put_contents(getenv('XERO_LOG'), "$m $path " . json_encode($body) . "\n", FILE_APPEND);
header('Content-Type: application/json');
if ($m === 'POST' && $path === '/api.xro/2.0/Invoices') {
    $inv = $body['Invoices'][0]; $id = 'inv-' . (count($db) + 1);
    $db[$id] = ['InvoiceID' => $id, 'InvoiceNumber' => 'INV-' . (count($db) + 1), 'Status' => trim(@file_get_contents(dirname($state) . '/xero-default')) ?: 'AUTHORISED',
        'AmountDue' => $inv['LineItems'][0]['UnitAmount'], 'Reference' => $inv['Reference'], 'Date' => $inv['Date'], 'DueDate' => $inv['DueDate'], 'Amount' => $inv['LineItems'][0]['UnitAmount']];
    file_put_contents($state, json_encode($db));
    echo json_encode(['Invoices' => [$db[$id]]]);
} elseif ($m === 'GET' && preg_match('#^/api.xro/2.0/Invoices/([^/]+)$#', $path, $x) && isset($db[$x[1]])) {
    echo json_encode(['Invoices' => [$db[$x[1]]]]);
} elseif ($m === 'POST' && preg_match('#^/api.xro/2.0/Invoices/[^/]+/Email$#', $path)) {
    echo '{}';
} else { http_response_code(404); echo '{}'; }
PHP
export XERO_STATE="$T/xero.json" XERO_LOG="$T/xero.log" ODOO_LOG="$T/odoo.log"
php -S "127.0.0.1:$XPORT" "$T/xero.php" >"$T/xero-server.log" 2>&1 & XSRV=$!
php -S "127.0.0.1:$OPORT" "$ROOT/tests/fake-odoo.php" >"$T/odoo-server.log" 2>&1 & OSRV=$!
export NWC_XERO_BASE="http://127.0.0.1:$XPORT"

cat > "$T/sendmail" <<SH
#!/bin/sh
cat >> "$T/mail.log"; echo "-----" >> "$T/mail.log"
SH
chmod +x "$T/sendmail"
MAILOPT="sendmail_path=$T/sendmail -t"

mkconfig() { # name xero(0|1)
  mkdir -p "$T/$1"
  local x=""; [ "$2" = 1 ] && x="'xero_client_id' => 'id', 'xero_client_secret' => 'secret',"
  cat > "$T/$1/config.php" <<PHP
<?php return [ 'site_url' => 'https://northwestcomplete.com', 'data_dir' => '$T/$1/data',
  'notify_email' => 'team@example.test', 'from_email' => 'hello@example.test', 'link_secret' => 'test-secret', 'admin_key' => 'admin-test',
  'odoo_url' => 'http://127.0.0.1:$OPORT', 'odoo_api_key' => 'k', $x ];
PHP
  mkdir -p "$T/$1/data"
  mkdir -p "$T/$1/data/state"; php -r 'echo json_encode(["digest_week" => gmdate("o-W")]);' > "$T/$1/data/state/state.json" # no weekly digest in the way
  [ "$2" = 1 ] && echo '{"access_token":"a","refresh_token":"r","expires_at":9999999999,"tenant_id":"t"}' > "$T/$1/data/xero-tokens.json"
  true
}
mkconfig a 1; mkconfig b 1; mkconfig c 0

# php with config $1 and date $2 ('' = real today); the rest is PHP code using plans-lib.
p() { local cfg=$1 day=$2 code=$3; shift 3; NWC_CONFIG="$T/$cfg/config.php" NWC_TODAY="$day" php -d "$MAILOPT" -r 'require "'"$ROOT"'/api/plans-lib.php"; '"$code" -- "$@"; }
cron() { : > "$T/mail.log"; NWC_CONFIG="$T/$1/config.php" NWC_TODAY="$2" php -d "$MAILOPT" "$ROOT/api/cron.php" > "$T/cron.out" || fail "cron: $(cat "$T/cron.out")"; grep -q '"errors": \[\]' "$T/cron.out" || fail "cron errors: $(cat "$T/cron.out")"; }
mkorder() { # cfg ref tier_id tier_name setup monthly pay_option amount_cents
  p "$1" "" '$o=["ref"=>$argv[1],"type"=>"plan","status"=>"paid","paid_at"=>gmdate("c"),"created_at"=>gmdate("c"),"quote_ref"=>"QUOTE-20261216-AAAAAA","tier_id"=>$argv[2],"tier_name"=>$argv[3],
    "setup"=>(int)$argv[4],"monthly"=>(int)$argv[5],"credit"=>1000,"pay_option"=>$argv[6],"founding"=>true,"name"=>"Aoife Byrne","email"=>"aoife@example.com","business"=>"Byrne Bakery","phone"=>"",
    "amount"=>(int)$argv[7],"currency"=>"EUR","notes"=>"","source"=>"","mypos_trnref"=>"T1"]; save_record($o);' "$2" "$3" "$4" "$5" "$6" "$7" "$8"
}
inv_count() { grep -c '^POST /api.xro/2.0/Invoices ' "$T/xero.log" 2>/dev/null || true; }
sent_to() { grep -c "^To: $1" "$T/mail.log" 2>/dev/null || true; }
field() { php -r '$p=json_decode(file_get_contents($argv[1]),true); $v=$p; foreach(explode(".",$argv[2]) as $k){$v=$v[$k]??null;} echo is_array($v)?json_encode($v):var_export($v,true);' "$1" "$2"; }
setjson() { php -r '$p=json_decode(file_get_contents($argv[1]),true); $p[$argv[2]]=$argv[3]; file_put_contents($argv[1],json_encode($p,JSON_PRETTY_PRINT));' "$@"; }
xero_status_all() { php -r '$f=$argv[1]; $d=json_decode(file_get_contents($f),true); foreach($d as &$i){$i["Status"]=$argv[2]; if($argv[2]==="PAID"){$i["AmountDue"]=0;}} file_put_contents($f,json_encode($d));' "$XERO_STATE" "$1"; }

# ---------- A: monthly Growth plan starting on the 31st ----------
A=PLAN-20270131-AAAAAA; PA="$T/a/data/plans/$A.json"
mkorder a $A growth Growth 2500 1250 monthly 150000
: > "$T/mail.log"
p a 2027-01-31 'echo json_encode(plan_activate(load_record($argv[1])));' $A > "$T/act.out"
[ -f "$PA" ] || fail "plan not created: $(cat "$T/act.out")"
[ "$(field "$PA" start_date)" = "'2027-01-31'" ] && [ "$(field "$PA" min_end)" = "'2028-01-31'" ] || fail "dates: $(cat "$PA")"
[ "$(field "$PA" next_invoice_date)" = "'2027-02-28'" ] || fail "next invoice after activation: $(field "$PA" next_invoice_date)"
[ "$(inv_count)" = 1 ] && [ "$(field "$PA" invoices.0.status)" = "'raised'" ] && [ "$(field "$PA" invoices.0.due_date)" = "'2027-02-14'" ] || fail "month-1 invoice: $(cat "$PA")"
grep -q '"Reference":"PLAN-20270131-AAAAAA M1"' "$T/xero.log" && grep -q '31 January 2027 to 27 February 2027' "$T/xero.log" || fail "invoice text: $(cat "$T/xero.log")"
TOKEN=$(php -r 'echo substr(hash_hmac("sha256", $argv[1], "test-secret"), 0, 20);' $A)
[ "$(sent_to aoife@example.com)" = 1 ] && grep -q "plan-setup.html?ref=$A&t=$TOKEN" "$T/mail.log" || fail "welcome email with setup link"
grep -q 'founding client, your price stays the same' "$T/mail.log" || fail "welcome: founding line"
[ "$(sent_to team@example.test)" = 1 ] && grep -q 'New Growth plan to set up' "$T/mail.log" || fail "team email"
grep -q '/json/2/project.project/create' "$T/odoo.log" || fail "no Odoo project"
grep -q 'Setup: Byrne Bakery (Growth)' "$T/odoo.log" || fail "Odoo project name"
[ "$(grep '/json/2/project.task/create' "$T/odoo.log" | grep -o '"project_id":101' | wc -l)" = 27 ] || fail "Odoo tasks: expected 27 (start 4 + core 12 + growth 8 + finish 3)"
# Activating again changes nothing.
: > "$T/mail.log"
p a 2027-01-31 'echo json_encode(plan_activate(load_record($argv[1])));' $A | grep -q 'already active' || fail "second activation"
[ "$(inv_count)" = 1 ] && [ ! -s "$T/mail.log" ] || fail "second activation billed or emailed"
echo "ok  activation: plan, month-1 invoice, welcome and team emails, Odoo project with 27 tasks, once"

xero_status_all PAID
cron a 2027-02-27; [ "$(inv_count)" = 1 ] || fail "invoiced before due"
cron a 2027-02-28; [ "$(inv_count)" = 2 ] || fail "month 2 not invoiced on 28 Feb"
[ "$(field "$PA" invoices.0.status)" = "'paid'" ] || fail "paid status not picked up from Xero"
cron a 2027-02-28; [ "$(inv_count)" = 2 ] || fail "month 2 invoiced twice"
[ "$(field "$PA" next_invoice_date)" = "'2027-03-31'" ] || fail "next date after Feb: $(field "$PA" next_invoice_date)"
echo "ok  month 2 invoiced once on the 28th of February, next on 31 March"

# Month 2 (due 14 March) stays unpaid: one reminder on 28 March, team warning 14 days later.
cron a 2027-03-28
[ "$(sent_to aoife@example.com)" = 1 ] && grep -q 'friendly reminder: invoice INV-2' "$T/mail.log" || fail "reminder not sent"
cron a 2027-03-28; [ "$(sent_to aoife@example.com)" = 0 ] || fail "reminder sent twice"
cron a 2027-04-10; [ "$(sent_to team@example.test)" = 0 ] || fail "pause warning too early"
[ "$(inv_count)" = 3 ] || fail "month 3 (31 March) not invoiced by 10 April"
cron a 2027-04-11
grep -q 'may now pause' "$T/mail.log" && grep -q 'Nothing has been paused' "$T/mail.log" || fail "pause warning not sent"
[ "$(sent_to aoife@example.com)" = 0 ] || fail "client emailed again"
cron a 2027-04-12; grep -q 'may now pause' "$T/mail.log" && fail "pause warning sent twice"
grep -q '"status": "active"' "$PA" || fail "plan paused automatically"
echo "ok  one reminder 14 days after due, one team warning 14 days later, never paused"

# Notice during the minimum term: ends at the minimum term end, not 30 days later.
xero_status_all PAID; echo PAID > "$T/xero-default"
setjson "$PA" notice_at 2027-04-20
cron a 2027-04-20
[ "$(field "$PA" end_date)" = "'2028-01-31'" ] || fail "end date: $(field "$PA" end_date)"
grep -q 'section 7.1' "$T/mail.log" && [ "$(sent_to aoife@example.com)" = 1 ] && grep -q 'Notice received on' "$T/mail.log" || fail "notice emails"
cron a 2027-04-21; [ "$(sent_to aoife@example.com)" = 0 ] || fail "notice confirmation sent twice"
cron a 2028-02-15
[ "$(inv_count)" = 12 ] || fail "expected 12 monthly invoices up to the minimum term, got $(inv_count)"
[ "$(field "$PA" status)" = "'ended'" ] && grep -q 'Handover checklist (agreement 5.3)' "$T/mail.log" && grep -q 'passwords we hold' "$T/mail.log" || fail "plan not ended with handover"
grep -q '"Reference":"PLAN-20270131-AAAAAA M12"' "$T/xero.log" && ! grep -q 'M13"' "$T/xero.log" || fail "billing past the end"
cron a 2028-03-31; [ "$(inv_count)" = 12 ] && [ ! -s "$T/mail.log" ] || fail "activity after the plan ended"
echo "ok  notice in minimum term: invoiced to month 12 exactly once each, then ended with handover email"

# ---------- B: Platinum paid for the year; notice after the minimum term, last month pro rata ----------
rm -f "$T/xero-default"
B=PLAN-20270110-BBBBBB; PB="$T/b/data/plans/$B.json"; BEFORE=$(inv_count)
mkorder b $B platinum Platinum 5000 1750 year $(( (4000 + 18900) * 100 ))
p b 2027-01-10 'plan_activate(load_record($argv[1]));' $B
[ "$(inv_count)" = "$BEFORE" ] || fail "year plan invoiced at activation"
[ "$(field "$PB" next_invoice_date)" = "'2028-01-10'" ] && [ "$(field "$PB" invoices.0.periods)" = 12 ] && [ "$(field "$PB" invoices.0.amount)" = "18900" ] || fail "year plan: $(cat "$PB")"
cron b 2027-12-31; [ "$(inv_count)" = "$BEFORE" ] || fail "year plan invoiced early"
cron b 2028-01-10; [ "$(inv_count)" = $((BEFORE + 1)) ] && grep -q 'M13"' "$T/xero.log" || fail "month 13 not invoiced"
setjson "$PB" notice_at 2028-01-20
cron b 2028-01-20; [ "$(field "$PB" end_date)" = "'2028-02-19'" ] || fail "end date after minimum term: $(field "$PB" end_date)"
cron b 2028-02-10; [ "$(inv_count)" = $((BEFORE + 2)) ] || fail "final month not invoiced"
[ "$(field "$PB" invoices.2.amount)" = "543.1" ] && [ "$(field "$PB" invoices.2.prorata)" = "true" ] || fail "pro rata: $(field "$PB" invoices.2)"
cron b 2028-02-19; [ "$(field "$PB" status)" = "'ended'" ] && [ "$(inv_count)" = $((BEFORE + 2)) ] || fail "B did not end cleanly"
echo "ok  year plan: no invoice until month 13; notice after the term ends 30 days on, last month pro rata"

# ---------- C: no Xero, real dates, plus the setup questionnaire and admin endpoints ----------
C=PLAN-20261216-CCCCCC; PC="$T/c/data/plans/$C.json"
AUD=AUDIT-20261201-DDDDDD
mkdir -p "$T/c/data/quotes" "$T/c/data/preaudit"
echo '{"ref":"QUOTE-20261216-AAAAAA","audit_ref":"'$AUD'"}' > "$T/c/data/quotes/QUOTE-20261216-AAAAAA.json"
echo '{"ref":"'$AUD'","answers":{"contact_name":"Aoife Byrne","contact_email":"ops@byrne.example","timezone":"Europe/Dublin","hours":"7am to 6pm, busiest at Christmas","retyping":"Till sales typed into Xero","software_list":[{"name":"Xero","use":"accounts"},{"name":"Square","use":"tills"}]}}' > "$T/c/data/preaudit/$AUD.json"
mkorder c $C core Core 1000 490 monthly 0
: > "$T/mail.log"
p c '' 'plan_activate(load_record($argv[1]));' $C
[ "$(field "$PC" invoices.0.status)" = "'notice_sent'" ] && grep -q 'Xero is not connected' "$T/mail.log" || fail "no-Xero raise invoice notice"
[ "$(field "$PC" audit_ref)" = "'$AUD'" ] || fail "audit not found through the quote"
echo "ok  without Xero the team gets a 'raise invoice' email"

NWC_CONFIG="$T/c/config.php" TMPDIR="$T" php -d "$MAILOPT" -S "127.0.0.1:$PORT" -t "$ROOT" >"$T/server.log" 2>&1 & SRV=$!
for i in $(seq 1 30); do curl -s -o /dev/null "$BASE/plan-setup.json" && break; sleep 0.2; done
TC=$(php -r 'echo substr(hash_hmac("sha256", $argv[1], "test-secret"), 0, 20);' $C)
code() { curl -s -o "$T/r.json" -w '%{http_code}' "$@"; }
[ "$(code "$BASE/api/plan-setup.php?ref=$C&t=0000")" = 403 ] || fail "bad token accepted"
[ "$(code "$BASE/api/plan-setup.php?ref=$C&t=$TC")" = 200 ] || fail "setup GET: $(cat "$T/r.json")"
grep -q '"tier_id":"core"' "$T/r.json" && grep -q '"contact_email":"ops@byrne.example"' "$T/r.json" && grep -q 'Xero (accounts)' "$T/r.json" \
  && grep -q 'Microsoft 365 (global admin)' "$T/r.json" && ! grep -q 'Booking system' "$T/r.json" && ! grep -q 'connect_first' "$T/r.json" || fail "prefill: $(cat "$T/r.json")"
post_setup() { code -X POST -H 'Content-Type: application/json' --data "$1" "$BASE/api/plan-setup.php"; }
[ "$(post_setup '{"ref":"'$C'","t":"'$TC'","answers":{"contact_name":"Aoife"}}')" = 422 ] || fail "missing fields accepted"
: > "$T/mail.log"
[ "$(post_setup '{"ref":"'$C'","t":"'$TC'","answers":{"contact_name":"Aoife Byrne","contact_email":"ops@byrne.example","approver_name":"Aoife Byrne","approver_email":"aoife@example.com","billing_email":"accounts@byrne.example","setup_window":"Weekends","timezone":"Europe/Dublin","do_not_disrupt":"Tills on Saturday","connect_first":"dropped for Core","access":[{"system":"Microsoft 365 (global admin)","admin":"Aoife","notes":"ready"}]}}')" = 200 ] || fail "setup POST: $(cat "$T/r.json")"
S="$T/c/data/plan-setup/$C.json"; [ -f "$S" ] && grep -q 'Tills on Saturday' "$S" && ! grep -q 'dropped for Core' "$S" || fail "setup answers saved: $(cat "$S" 2>/dev/null)"
grep -q 'Setup questionnaire received' "$T/mail.log" && grep -q 'Microsoft 365 (global admin) | Who holds the admin login: Aoife' "$T/mail.log" || fail "setup team email"
[ "$(field "$PC" billing_email)" = "'accounts@byrne.example'" ] || fail "billing email not stored on the plan"
echo "ok  setup questionnaire: signed link, tier fields, prefill from the audit, saved and emailed"

[ "$(code "$BASE/api/plan-admin.php?key=wrong")" = 403 ] || fail "admin without key"
[ "$(code "$BASE/api/plan-admin.php?key=admin-test")" = 200 ] && grep -q "$C" "$T/r.json" || fail "admin list"
: > "$T/mail.log"
[ "$(code --data "key=admin-test&ref=$C&action=notice&by=client" "$BASE/api/plan-admin.php")" = 200 ] || fail "notice: $(cat "$T/r.json")"
MINEND=$(php -r 'require "'"$ROOT"'/api/plans-lib.php"; echo plan_add_months(gmdate("Y-m-d"), 12);')
[ "$(field "$PC" end_date)" = "'$MINEND'" ] && grep -q 'This is to confirm notice' "$T/mail.log" || fail "admin notice: $(cat "$PC")"
[ "$(code --data "key=admin-test&ref=$C&action=notice" "$BASE/api/plan-admin.php")" = 422 ] || fail "notice recorded twice"
[ "$(code --data "key=admin-test&ref=$C&action=paid&period=1" "$BASE/api/plan-admin.php")" = 200 ] && [ "$(field "$PC" invoices.0.status)" = "'paid'" ] || fail "mark paid"
[ "$(code --data "key=admin-test&ref=$C&action=withdraw_notice" "$BASE/api/plan-admin.php")" = 200 ] && [ "$(field "$PC" end_date)" = "NULL" ] || fail "withdraw notice"
echo "ok  plan admin: notice, mark paid, withdraw notice"
echo "ALL PASSED"

#!/usr/bin/env bash
# End-to-end check of quote to cash for service plans, with throwaway keys and local servers.
# Verifies: tier placement and the quote panel in api/audit-report.php, sending a quote,
# the signed quote link (bad token, expired), accepting (agreement, pay option, IP),
# the signed myPOS checkout form, signed notifications marking the PLAN order paid exactly
# once with the right amount for both pay options, the zero-amount path, the audit credit
# used only once, Xero and Odoo records, and quote status sent -> accepted -> paid. No network needed.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
T="$(mktemp -d)"; SRV=; ODOO=; XERO=
trap 'kill $SRV $ODOO $XERO 2>/dev/null || true; rm -rf "$T"' EXIT
PORT=${PORT:-8885}; BASE="http://127.0.0.1:$PORT"
fail() { echo "FAIL: $*" >&2; [ -f "$T/server.log" ] && grep -v "Accepted\|Closing\|\]: " "$T/server.log" | tail -20 >&2; [ -n "${DEBUG:-}" ] && cat "$T/mail.log" >&2; exit 1; }

for k in merchant mypos; do
  openssl genrsa -out "$T/$k.key" 2048 2>/dev/null
  openssl rsa -in "$T/$k.key" -pubout -out "$T/$k.pub" 2>/dev/null
  openssl req -new -x509 -key "$T/$k.key" -subj "/CN=$k" -days 2 -out "$T/$k.crt"
done
cat > "$T/config.php" <<PHP
<?php return [
  'mypos_sid' => '000000000000010', 'mypos_wallet' => '61938166610', 'mypos_key_index' => 1,
  'mypos_private_key' => '$T/merchant.key', 'mypos_public_cert' => '$T/mypos.crt',
  'site_url' => 'https://northwestcomplete.com', 'data_dir' => '$T/data',
  'admin_key' => 'ADMINKEY', 'link_secret' => 'test-secret',
  'founding_start' => '$(date -u -d '-1 day' +%F)', 'founding_deadline' => '$(date -u -d '+30 days' +%F)', 'founding_total' => 2,
  'odoo_url' => 'http://127.0.0.1:$((PORT+1))', 'odoo_api_key' => 'KEY123',
  'xero_client_id' => 'XID', 'xero_client_secret' => 'XSECRET', 'xero_payment_account_code' => '090',
  'notify_email' => 'team@example.test', 'from_email' => 'hello@example.test',
];
PHP
cat > "$T/sendmail" <<SH
#!/bin/sh
cat >> "$T/mail.log"; echo "-----" >> "$T/mail.log"
SH
chmod +x "$T/sendmail"
cat > "$T/xero.php" <<'PHP'
<?php // Stand-in for Xero: logs every call, answers like the Accounting API.
$body = file_get_contents('php://input');
file_put_contents(getenv('XERO_LOG'), $_SERVER['REQUEST_METHOD'] . ' ' . $_SERVER['REQUEST_URI'] . ' ' . $body . "\n", FILE_APPEND);
header('Content-Type: application/json');
if (preg_match('#/Invoices$#', $_SERVER['REQUEST_URI'])) {
    $inv = json_decode($body, true)['Invoices'][0];
    $total = array_sum(array_map(fn ($l) => $l['UnitAmount'] * $l['Quantity'], $inv['LineItems']));
    echo json_encode(['Invoices' => [['InvoiceID' => 'inv-' . $inv['Reference'], 'InvoiceNumber' => 'INV-' . $inv['Reference'], 'AmountDue' => $total]]]);
} else {
    echo '{}';
}
PHP
mkdir -p "$T/data"
echo '{"access_token":"AT","refresh_token":"RT","expires_at":9999999999,"tenant_id":"TEN"}' > "$T/data/xero-tokens.json"
export NWC_CONFIG="$T/config.php"

ODOO_LOG="$T/odoo.log" php -S "127.0.0.1:$((PORT+1))" "$ROOT/tests/fake-odoo.php" >/dev/null 2>&1 & ODOO=$!
XERO_LOG="$T/xero.log" php -S "127.0.0.1:$((PORT+2))" "$T/xero.php" >/dev/null 2>&1 & XERO=$!
TMPDIR="$T" NWC_XERO_BASE="http://127.0.0.1:$((PORT+2))" php -d "sendmail_path=$T/sendmail -t" -S "127.0.0.1:$PORT" -t "$ROOT" >"$T/server.log" 2>&1 & SRV=$!
for i in $(seq 1 30); do curl -s -o /dev/null "$BASE/api/order-status.php" && break; sleep 0.2; done
touch "$T/mail.log" "$T/xero.log" "$T/odoo.log"

json() { php -r '$d=json_decode(file_get_contents($argv[1]),true); foreach(explode(".",$argv[2]) as $k){$d=$d[$k]??null;} echo is_bool($d)?($d?"true":"false"):(is_array($d)?json_encode($d):$d);' "$@"; }
# A paid audit with a report: mkaudit email paid_seconds_ago "status,status,..." staff sites
mkaudit() {
  php -r 'require "'"$ROOT"'/api/_lib.php";
    $r=["ref"=>new_ref(),"status"=>"paid","created_at"=>gmdate("c"),"paid_at"=>gmdate("c",time()-(int)$argv[2]),"amount"=>100000,"currency"=>"EUR",
        "name"=>"Client ".$argv[1],"email"=>$argv[1],"business"=>"Biz ".$argv[1],"phone"=>"+353 1 000","notes"=>"","source"=>"","mypos_trnref"=>"T"]; save_record($r);
    $ids=["software","sharing","equipment","security","backup","costs"]; $st=explode(",",$argv[3]); $areas=[];
    foreach($ids as $i=>$id){$areas[$id]=["status"=>$st[$i],"findings"=>"","hours"=>null,"cost"=>null];}
    write_json(store_dir("reports")."/".$r["ref"].".json",["ref"=>$r["ref"],"stage"=>"final","auditor"=>"","audit_date"=>gmdate("Y-m-d"),"summary"=>"","areas"=>$areas,"plan"=>[],"next_steps"=>"","created_at"=>gmdate("c"),"updated_at"=>gmdate("c")]);
    write_json(store_dir("preaudit")."/".$r["ref"].".json",["ref"=>$r["ref"],"submitted_at"=>gmdate("c"),"answers"=>["staff"=>$argv[4],"sites"=>$argv[5]]]);
    echo $r["ref"];' "$@"
}
report() { curl -s "$BASE/api/audit-report.php?key=ADMINKEY&ref=$1" "${@:2}"; }
send_quote() { # audit [extra curl args]
  : > "$T/mail.log"
  report "$1" --data-urlencode key=ADMINKEY --data-urlencode "ref=$1" --data-urlencode action=send_quote "${@:2}" > "$T/page.html"
  grep -q 'emailed to' "$T/page.html" || fail "quote not sent for $1"
  LINK=$(grep -o 'https://northwestcomplete.com/quote.html?ref=QUOTE-[0-9]*-[A-F0-9]*&t=[0-9a-f]*' "$T/mail.log" | head -1)
  [ -n "$LINK" ] || fail "no quote link in the email"
  Q=$(echo "$LINK" | sed 's/.*ref=\(QUOTE-[^&]*\).*/\1/'); TOK=${LINK##*t=}
  [ "$TOK" = "$(php -r 'echo substr(hash_hmac("sha256",$argv[1],"test-secret"),0,20);' "$Q")" ] || fail "quote token is not HMAC(ref)"
}
qfile() { echo "$T/data/quotes/$1.json"; }
get_quote() { curl -s -o "$T/q.json" -w '%{http_code}' "$BASE/api/quote.php?ref=$1&t=$2"; }
accept() { # quote token option [accept=true]
  curl -s -o "$T/a.json" -w '%{http_code}' -H 'Content-Type: application/json' \
    -d "{\"ref\":\"$1\",\"t\":\"$2\",\"accept\":${4:-true},\"pay_option\":\"$3\"}" "$BASE/api/quote.php"
}
notify() { # ref amount
  local vals="IPCPurchaseNotify-000000000000010-$2-EUR-$1-IPC_TRN_$1-STAN1-2026-12-16 10:00:00"
  printf '%s' "$vals" | base64 -w0 > "$T/np.txt"
  openssl dgst -sha256 -sign "$T/mypos.key" -out "$T/np.sig" "$T/np.txt"
  curl -s -o "$T/n.out" -w '%{http_code}' --data-urlencode 'IPCmethod=IPCPurchaseNotify' --data-urlencode 'SID=000000000000010' \
    --data-urlencode "Amount=$2" --data-urlencode 'Currency=EUR' --data-urlencode "OrderID=$1" \
    --data-urlencode "IPC_Trnref=IPC_TRN_$1" --data-urlencode 'RequestSTAN=STAN1' --data-urlencode 'RequestDateTime=2026-12-16 10:00:00' \
    --data-urlencode "Signature=$(base64 -w0 < "$T/np.sig")" "$BASE/api/mypos-notify.php"
}
check_signed() { # response file
  php -r '$d=json_decode(file_get_contents($argv[1]),true); foreach($d["fields"] as $k=>$v){ if($k!=="Signature") echo $v,"\n"; }' "$1" > "$T/values.txt"
  paste -sd- "$T/values.txt" | tr -d '\n' | base64 -w0 > "$T/payload.txt"
  json "$1" fields.Signature | base64 -d > "$T/sig.bin"
  openssl dgst -sha256 -verify "$T/merchant.pub" -signature "$T/sig.bin" "$T/payload.txt" >/dev/null || fail "checkout signature invalid"
}

# Audits: A1 3 gaps (Growth), A2 no gaps, A3 no gaps (3rd founding place of 2), A4 25 staff.
A1=$(mkaudit a1@example.com 400 attention,urgent,good,attention,good,good "about 12" 1)
A2=$(mkaudit a2@example.com 300 good,good,good,good,good,good 8 1)
A3=$(mkaudit a3@example.com 200 good,good,good,good,good,good 3 1)
A4=$(mkaudit a4@example.com 100 good,good,good,good,good,good 25 1)

# 1. Quote panel: placement, prefill, override, prices with credit.
[ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/audit-report.php?key=WRONG&ref=$A1")" = 403 ] || fail "audit-report without key"
report "$A1" > "$T/page.html"
grep -q 'Automatic: Growth' "$T/page.html" && grep -q 'name="staff" inputmode="numeric" value="12"' "$T/page.html" || fail "A1 should place Growth with 12 staff"
grep -q '€1,500' "$T/page.html" && grep -q 'founding place 1 of 2' "$T/page.html" || fail "A1 prices or founding"
report "$A4" > "$T/page.html"; grep -q 'Automatic: Platinum<' "$T/page.html" || fail "25 staff should place Platinum"
report "$A4" --data-urlencode key=ADMINKEY --data-urlencode action=preview_quote --data-urlencode sites=2 > "$T/page.html"; grep -q 'Automatic: Platinum Plus' "$T/page.html" || fail "2 sites should place Platinum Plus"
report "$A3" > "$T/page.html"; grep -q 'past the 2 founding places' "$T/page.html" || fail "A3 should not be founding"
curl -s "$BASE/api/audit-report.php?key=ADMINKEY" > "$T/page.html"; grep -q "$A1" "$T/page.html" || fail "audit list"
echo "ok  quote panel places tiers, prefills staff and sites, shows credit and founding"

# 2. Send Q1 (A1, Growth) and open it.
send_quote "$A1"; Q1=$Q; T1=$TOK
grep -q "^To: a1@example.com" "$T/mail.log" && grep -q 'Subject: =?UTF-8?B?' "$T/mail.log" || fail "quote email"
grep -q 'less your €1,000 audit credit: €1,500' "$T/mail.log" && grep -q 'founding client' "$T/mail.log" || fail "quote email content"
[ "$(json "$(qfile "$Q1")" status)" = sent ] && [ "$(json "$(qfile "$Q1")" tier_id)" = growth ] && [ "$(json "$(qfile "$Q1")" audit_ref)" = "$A1" ] || fail "quote record"
for k in ref audit_ref tier_id tier_name name email business phone gaps staff sites setup monthly credit founding created_at valid_until status accepted_at accepted_ip agreement_version pay_option order_ref; do
  php -r 'exit(array_key_exists($argv[2], json_decode(file_get_contents($argv[1]),true))?0:1);' "$(qfile "$Q1")" "$k" || fail "quote record missing $k"
done
[ "$(get_quote "$Q1" 0000000000aaaaaaaaaa)" = 403 ] || fail "bad token accepted"
[ "$(get_quote "$Q1" "$T1")" = 200 ] || fail "quote GET: $(cat "$T/q.json")"
[ "$(json "$T/q.json" quote.figures.setup_after)" = 1500 ] && [ "$(json "$T/q.json" quote.pay_today.year)" = 15000 ] && [ "$(json "$T/q.json" quote.founding)" = true ] || fail "quote figures: $(cat "$T/q.json")"
echo "ok  quote sent and opened; bad token rejected ($Q1)"

# 3. Accept Q1, pay monthly.
[ "$(accept "$Q1" "$T1" monthly false)" = 422 ] || fail "accepted without the agreement box"
[ "$(accept "$Q1" "$T1" weekly)" = 422 ] || fail "unknown pay option accepted"
[ "$(accept "$Q1" 0000000000aaaaaaaaaa monthly)" = 403 ] || fail "accept with bad token"
[ "$(accept "$Q1" "$T1" monthly)" = 200 ] || fail "accept: $(cat "$T/a.json")"
P1=$(json "$T/a.json" reference); [[ $P1 =~ ^PLAN-[0-9]{8}-[A-F0-9]{6}$ ]] || fail "plan ref $P1"
check_signed "$T/a.json"
[ "$(json "$T/a.json" fields.Amount)" = 1500.00 ] && [ "$(json "$T/a.json" fields.OrderID)" = "$P1" ] || fail "checkout amount: $(cat "$T/a.json")"
[ "$(json "$T/a.json" fields.Article_1)" = 'Growth plan: setup' ] && [ "$(json "$T/a.json" fields.URL_Cancel)" = "https://northwestcomplete.com/quote.html?ref=$Q1&t=$T1&cancelled=1" ] || fail "article or cancel URL"
[ "$(json "$(qfile "$Q1")" status)" = accepted ] && [ "$(json "$(qfile "$Q1")" accepted_ip)" = 127.0.0.1 ] && [ "$(json "$(qfile "$Q1")" agreement_version)" = 'Version 1, December 2026' ] \
  && [ "$(json "$(qfile "$Q1")" pay_option)" = monthly ] && [ "$(json "$(qfile "$Q1")" order_ref)" = "$P1" ] || fail "acceptance not recorded: $(cat "$(qfile "$Q1")")"
O1="$T/data/orders/$P1.json"
[ "$(json "$O1" type)" = plan ] && [ "$(json "$O1" amount)" = 150000 ] && [ "$(json "$O1" credit)" = 1000 ] && [ "$(json "$O1" quote_ref)" = "$Q1" ] && [ "$(json "$O1" status)" = pending ] || fail "plan order: $(cat "$O1")"
echo "ok  accepted (time, IP, agreement version, option); signed checkout for €1,500"

: > "$T/mail.log"
[ "$(notify "$P1" 1.00)" = 200 ] && [ "$(json "$O1" status)" = pending ] || fail "wrong amount marked paid"
[ "$(notify "$P1" 1500.00)" = 200 ] && grep -qx OK "$T/n.out" || fail "notification not acknowledged"
[ "$(notify "$P1" 1500.00)" = 200 ] || fail "repeat notification"
[ "$(json "$O1" status)" = paid ] && [ "$(json "$(qfile "$Q1")" status)" = paid ] || fail "order or quote not paid"
curl -s "$BASE/api/order-status.php?ref=$P1" > "$T/s.json"; grep -q '"paid"' "$T/s.json" || fail "order-status for PLAN ref"
[ "$(grep -c 'Your Growth plan is confirmed' "$T/mail.log")" = 1 ] || fail "plan welcome email not sent once"
grep -q 'Thank you for choosing' "$T/mail.log" && fail "duplicate plan confirmation email"
grep -q 'setup questionnaire' "$T/mail.log" && grep -q "plan-agreement.html" "$T/mail.log" || fail "welcome next steps and agreement link"
[ "$(grep -c 'New service plan started' "$T/mail.log")" = 1 ] || fail "team email"
php -r '$a=json_decode(file_get_contents($argv[1]),true)["automation"]; exit(isset($a["plan_activate"]) && $a["quote"]==="marked paid" ? 0 : 1);' "$O1" || fail "automation: $(json "$O1" automation)"
grep "Invoices .*$P1" "$T/xero.log" > "$T/x.txt" || true; grep -q '"UnitAmount":2500' "$T/x.txt" && grep -q '"UnitAmount":-1000' "$T/x.txt" || fail "Xero invoice lines"
grep -q "PUT /api.xro/2.0/Payments .*\"Amount\":1500" "$T/xero.log" || fail "Xero payment"
grep -q 'Growth plan - Biz a1@example.com' "$T/odoo.log" || fail "Odoo plan opportunity"
echo "ok  paid exactly once: quote paid, emails once, Xero invoice and payment, Odoo won"

# 4. Q2: A2 with the tier overridden to Growth, pay the year upfront.
send_quote "$A2" --data-urlencode tier=growth; Q2=$Q; T2=$TOK
[ "$(json "$(qfile "$Q2")" tier_id)" = growth ] && [ "$(json "$(qfile "$Q2")" gaps)" = 0 ] || fail "override not applied"
[ "$(accept "$Q2" "$T2" year)" = 200 ] || fail "accept year: $(cat "$T/a.json")"
P2=$(json "$T/a.json" reference); check_signed "$T/a.json"
[ "$(json "$T/a.json" fields.Amount)" = 15000.00 ] || fail "year amount $(json "$T/a.json" fields.Amount)"
[ "$(json "$T/a.json" fields.Article_1)" = 'Growth plan: setup and first 12 months' ] || fail "year article"
[ "$(notify "$P2" 15000.00)" = 200 ] && [ "$(json "$T/data/orders/$P2.json" status)" = paid ] && [ "$(json "$(qfile "$Q2")" status)" = paid ] || fail "year option not paid"
grep -q "Invoices .*$P2.*\"UnitAmount\":13500" "$T/xero.log" || fail "Xero year line"
echo "ok  pay the year: €15,000 (setup €1,500 + 12 x €1,250 less 10%), paid once"

# 5. Q3: A3 Core, monthly: nothing to pay, fulfilled without myPOS.
send_quote "$A3"; Q3=$Q; T3=$TOK
[ "$(json "$(qfile "$Q3")" tier_id)" = core ] && [ "$(json "$(qfile "$Q3")" founding)" = false ] || fail "A3 quote"
[ "$(accept "$Q3" "$T3" monthly)" = 200 ] && [ "$(json "$T/a.json" paid)" = true ] || fail "zero amount: $(cat "$T/a.json")"
P3=$(json "$T/a.json" reference)
[ "$(json "$T/data/orders/$P3.json" status)" = paid ] && [ "$(json "$T/data/orders/$P3.json" amount)" = 0 ] && [ "$(json "$(qfile "$Q3")" status)" = paid ] || fail "zero order not paid"
grep -q 'Your Core plan is confirmed' "$T/mail.log" || fail "zero-amount welcome email"
! grep -q "PUT /api.xro/2.0/Payments .*$P3" "$T/xero.log" || fail "Xero payment recorded for a zero amount"
[ "$(get_quote "$Q3" "$T3")" = 200 ] && [ "$(json "$T/q.json" quote.status)" = paid ] || fail "paid quote state"
[ "$(accept "$Q3" "$T3" monthly)" = 409 ] || fail "paid quote accepted again"
echo "ok  zero amount: plan started without payment, quote paid, can't be accepted twice"

# 6. Credit used once; expired quotes.
report "$A1" > "$T/page.html"; grep -q "credit already used on $Q1" "$T/page.html" || fail "credit offered twice for one audit"
send_quote "$A4"; Q4=$Q; T4=$TOK
php -r '$f=$argv[1]; $d=json_decode(file_get_contents($f),true); $d["valid_until"]=gmdate("c",time()-60); file_put_contents($f,json_encode($d));' "$(qfile "$Q4")"
[ "$(get_quote "$Q4" "$T4")" = 410 ] && [ "$(accept "$Q4" "$T4" monthly)" = 410 ] || fail "expired quote still open"
echo "ok  audit credit used once; expired quote refused"
echo "ALL PASSED"

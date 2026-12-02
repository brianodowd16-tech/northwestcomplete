#!/usr/bin/env bash
# Moves an existing Complete server to a new address, e.g.:
#   bash deploy/hostinger/move-domain.sh complete.drumhierny.com www.complete.drumhierny.com
# The first address is the main one (APP_URL); any others also get HTTPS and serve the same app.
# First add the DNS records: A records for "complete" (and "www.complete") on drumhierny.com pointing at this server's IP.
set -euo pipefail
NEW="${1:?Usage: bash move-domain.sh new.domain [alias.domain ...]}"
shift
ALIASES="$*"
cd "$(dirname "$0")/../.."
[ -f .env ] || { echo "No .env here: run setup.sh first"; exit 1; }
IP=$(curl -fsS https://api.ipify.org || true)
for H in "$NEW" $ALIASES; do
  DNS=$(getent hosts "$H" | awk '{print $1}' | head -1 || true)
  [ -n "$DNS" ] && [ "$DNS" = "$IP" ] || { echo "$H points to '${DNS:-nothing}', this server is $IP. Fix the DNS record first (it can take a few minutes)."; exit 1; }
done
SITES="$NEW"; for H in $ALIASES; do SITES="$SITES, $H"; done
cp .env ".env.before-$(date +%Y%m%d%H%M)"
sed -i "s|^APP_URL=.*|APP_URL=https://$NEW|; s|^DOMAIN=.*|DOMAIN=$NEW|; s|^VAPID_SUBJECT=mailto:hello@.*|VAPID_SUBJECT=mailto:hello@$NEW|" .env
if grep -q '^SITE_ADDRESSES=' .env; then sed -i "s|^SITE_ADDRESSES=.*|SITE_ADDRESSES=$SITES|" .env; else echo "SITE_ADDRESSES=$SITES" >> .env; fi
bash deploy/hostinger/update.sh
echo "Done: https://$NEW (the certificate is issued on the first visit, within a minute)."
cat <<EOT
Now update the addresses registered with partners (replace {venue} with the venue's slug, e.g. drumhierny):
  Xero app (developer.xero.com) redirect URI:     https://$NEW/api/xero/callback
  Sage app redirect URI:                          https://$NEW/api/sage/callback
  Revolut sign-in (Continue with Revolut):        https://$NEW/api/auth/revolut/callback
  myPOS / Revolut payment webhooks:               https://$NEW/api/webhooks/{mypos|revolut}/{venue}
  Complete memberships webhook:                   https://$NEW/api/webhooks/complete/{provider}
  Veriff age-check webhook:                       https://$NEW/api/webhooks/veriff
  WooCommerce webhook (WooCommerce > Settings > Advanced > Webhooks): https://$NEW/api/integrations/woocommerce/{venue}
  Trybe webhook:                                  https://$NEW/api/integrations/trybe/{venue}
  Delivery platform webhook:                      https://$NEW/api/integrations/delivery/{venue}
  Star CloudPRNT printers: re-add each printer in Set-up > Printers (its URL changes)
  Table QR codes and posters: reprint from Set-up > QR codes / Tables
EOT

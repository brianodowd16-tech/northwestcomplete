<?php
/**
 * Settings for the audit checkout and automations.
 *
 * Copy this file to nwc-config.php in the folder ABOVE public_html on
 * Hostinger (e.g. /home/u123456789/domains/northwestcomplete.com/nwc-config.php
 * when the site is in .../northwestcomplete.com/public_html). Never put the
 * real file in public_html or commit it to GitHub.
 */
return [
    // --- myPOS Checkout (myPOS Online > Checkout > Your online store > configuration pack) ---
    // The pack contains your Store ID, client (wallet) number, key index, your private key
    // and myPOS's public certificate. Save the two key files NEXT TO this file (above public_html).
    'mypos_sid'         => '',            // Store ID
    'mypos_wallet'      => '',            // client / wallet number
    'mypos_key_index'   => 1,             // key index shown with your keys
    'mypos_private_key' => '',            // path to your private key (.pem), or the PEM text itself
    'mypos_public_cert' => '',            // path to the myPOS public certificate (.crt/.pem)
    'mypos_sandbox'     => true,          // true while testing with a myPOS test store, then false
    'mypos_checkout_url' => '',           // only if the pack gives a different checkout address

    // --- The product ---
    'site_url'     => 'https://northwestcomplete.com',
    'audit_amount' => 100000,              // in cents: 100000 = €1,000.00
    'currency'     => 'EUR',
    'audit_name'   => 'Comprehensive systems audit',

    // --- Emails ---
    'notify_email' => 'hello@northwestcomplete.com',  // gets a notification for every paid audit
    'from_email'   => 'hello@northwestcomplete.com',  // must be a real mailbox on the domain
    'from_name'    => 'Northwest Complete',
    'booking_url'  => '',                 // optional: Calendly / Microsoft Bookings link sent to the client

    // --- Admin ---
    'admin_key' => '',                    // long random string; needed to open /api/xero-connect.php
    'link_secret' => '',                  // long random string that signs clients' pre-audit and quote links;
                                          // blank = use admin_key. Changing it breaks links already sent.

    // --- Service plans ---
    // Tiers, prices, the audit credit, the 10% pay-in-full discount and how long a quote is
    // valid all come from tiers.json in the site. Quotes are sent from api/audit-report.php,
    // and plan payments use the same myPOS store, Xero and Odoo settings as the audit.
    // Founding clients are worked out from founding_start, founding_deadline and founding_total below.

    // --- Founding client offer (shown by /api/founding.php) ---
    'founding_enabled'      => false,     // true to show the founding offer and places left
    'founding_total'        => 35,        // number of founding places
    'founding_deadline'     => '2027-01-15', // last day of the offer (YYYY-MM-DD)
    'founding_start'        => '2026-12-16', // paid audits from this date count as places taken
    'founding_taken_offset' => 0,         // add places taken offline (invoiced, not paid on the site)

    // --- Revenue goal shown in api/mission.php: paid audits plus won Odoo deals since founding_start ---
    'revenue_target'   => 1000000,        // in euros
    'revenue_deadline' => '2027-02-28',
    'platinum_min'     => 20000,          // a won Odoo deal of at least this many euros counts as a Platinum client

    // --- Daily brief: the one email the team checks each morning ---
    // 'daily': alerts to notify_email are held and listed in the next brief (clients still get theirs at once).
    // 'instant': every alert is emailed as it happens, plus the brief.
    'team_email_mode' => 'daily',
    'brief_hour'      => 8,               // local hour the brief is sent
    'brief_timezone'  => 'Europe/Dublin',

    // --- Plan billing (optional): Xero revenue account for monthly plan fees; falls back to xero_sales_account_code ---
    'xero_plan_account_code' => '',

    // Follow-up emails (api/cron.php, every 15 minutes) need no settings: abandoned checkout,
    // enquiry nudge, referral ask 1-7 days after payment, feedback after 10 days, and self-check
    // day 3 tip and day 8 offer. booking_url, if set, is used for the free call link.

    // --- Xero (developer.xero.com > My Apps > New app, "Web app") ---
    // Redirect URI: https://northwestcomplete.com/api/xero-connect.php
    'xero_client_id'            => '',
    'xero_client_secret'        => '',
    // If Xero rejects these scopes for a new app, use the scopes Xero lists for it
    // that cover invoices, payments and contacts.
    'xero_scopes'               => 'offline_access accounting.transactions accounting.contacts',
    'xero_sales_account_code'   => '200', // revenue account for audit income
    'xero_payment_account_code' => '',    // code of the Xero bank account your myPOS payouts land in
    'xero_line_amount_types'    => 'NoTax', // not VAT registered. Once registered: Inclusive or Exclusive
    'xero_tax_type'             => '',    // only needed once VAT registered
    'xero_email_invoice'        => true,  // Xero emails the paid invoice to the client

    // --- Odoo CRM (open source). Paid audits and website enquiries are added automatically ---
    // Create the API key in Odoo: your avatar > Preferences > Account Security > New API Key.
    'odoo_url'        => '',              // e.g. https://yourcompany.odoo.com
    'odoo_db'         => '',              // database name (needed for self-hosted or Odoo 18 and older)
    'odoo_api_key'    => '',
    'odoo_legacy_api' => false,           // true only for Odoo 18 or older (uses /jsonrpc)
    'odoo_login'      => '',              // your Odoo login email; only needed when odoo_legacy_api is true

    // --- Optional: send each paid order to another tool (n8n, Make, Zapier) ---
    'automation_webhook_url'    => '',
    'automation_webhook_secret' => '',
];

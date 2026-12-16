import { COMPANY } from "@round/core";

// Complete's legal pages (terms, DPA, guest privacy). Draft for solicitor review; company blanks live in COMPANY.

export type LegalDoc = { title: string; updated: string; intro: string; sections: { h: string; items: string[] }[] };
const C = COMPANY.name;
const contact = COMPANY.email || "the email shown in your account";

export const SUBPROCESSORS = [
  { name: "Hostinger", what: "Hosting, database and email (EU data centres)", where: "EU" },
  { name: "Twilio", what: "Text messages with sign-in codes (phone number and code only)", where: "EU/US, Standard Contractual Clauses" },
  { name: "Anthropic", what: "AI drafts for briefings and review replies (no guest personal data)", where: "US, Standard Contractual Clauses" },
  { name: "Veriff", what: "Online age checks for guests who choose them (outcome only kept)", where: "EU" },
  { name: "Revolut", what: "Card payments to Complete for memberships, points and invoices", where: "EU" },
];

export const TERMS: LegalDoc = {
  title: "Terms of service",
  updated: "16 December 2026",
  intro: `These terms are a contract between the business that signs up ("you") and ${C} ("we"). They apply from sign-up, including the free trial. Complete is for businesses only.`,
  sections: [
    { h: "1. Account and free trial", items: [
      "Your trial lasts 30 days and costs nothing. We don't take a card at sign-up.",
      "Each new venue starts in test mode. Test payments are never billed and guests can't order until you go live from the set-up checklist.",
      "Your subscription starts on day 31 unless you cancel before then.",
      "You decide who on your team has access. Only managers reach the back office. Keep sign-in details private and tell us at once about misuse.",
    ] },
    { h: "2. Plans, fees and invoices", items: [
      "You pay a monthly subscription per venue (the plan price at /pricing when you chose it, or a price agreed in writing) plus 1% of completed guest app payments, net of refunds. Tips, till sales, cash, room charges and test payments are excluded.",
      "Volume discount: 10% off each venue from 3 venues, 20% from 10. Prices exclude VAT, added at the Irish rate (currently 23%).",
      "Invoices are emailed on the 1st of each month with a link to pay by card, and are due within 14 days. Late amounts carry interest and compensation under the European Communities (Late Payment in Commercial Transactions) Regulations 2012.",
      "You can change modules any time in Settings; the next invoice follows. We don't refund part-months. We give 30 days' notice of any list price rise.",
      "Tell us within 30 days if an invoice looks wrong. We work out the app fee from our own order records and will show you the orders behind it.",
    ] },
    { h: "3. Guest payments", items: [
      "Guests pay straight into your own payment provider account (such as myPOS or Revolut). We never receive, hold or move your takings.",
      "Your contract with your provider covers its fees, payouts, chargebacks and holds. Your keys are stored encrypted and never shown in a browser.",
      "Orders reach the bar or kitchen only after your provider confirms payment. Refunds are made at your provider first.",
      "Card details go to the provider, never to us. Gold and Platinum memberships and Complete Points are sold by us to guests; points spent with you are paid to you on your monthly invoice.",
    ] },
    { h: "4. Your responsibilities", items: [
      "You run your venue lawfully, including licensing law and the Public Health (Alcohol) Act 2018. The Service blocks loyalty and discounts on alcohol and asks for ID checks, but your staff must still refuse sales where required.",
      "You declare each item's 14 EU allergens and keep prices, VAT rates and hours accurate.",
      "Your VAT returns, accounts, payroll and Revenue filings remain your responsibility, even where Complete prepares them. Check figures before you file.",
      "You contact guests for marketing only with their consent. You don't use the Service unlawfully, attack its security, or resell it without our agreement.",
    ] },
    { h: "5. Integrations", items: [
      "When you connect a service (for example Xero, Sage, Mews, Trybe, WooCommerce, HubSpot, myPOS or Revolut), you authorise us to exchange data with it for your venue. Your contract with it still applies.",
      "Xero connects read-only. We post to accounting software only if you switch that on.",
      "We aren't responsible for another service's outages or changes, and we tell you when a sync fails. You can disconnect any integration in Settings.",
      "AI features draft briefings and replies; guest personal data is never sent to the venue assistant. Check AI drafts before relying on them.",
    ] },
    { h: "6. Data protection", items: [
      "For your guests' and staff's personal data you are the controller and we are your processor, under our data processing agreement (/dpa), which forms part of these terms.",
      "Data is hosted in the EU. We never sell it, and never store card data, PPS numbers, ID images or ID document numbers.",
      "A guest's own Complete account, memberships and points are ours as controller, under our guest privacy notice (/privacy).",
    ] },
    { h: "7. Availability and support", items: [
      "We aim for 99.5% monthly availability outside planned maintenance, but don't guarantee uninterrupted service and don't give service credits.",
      "The till keeps taking sales offline and syncs later. Keep a fallback way to take payment, such as your provider's own terminal.",
      `Support is by email during Irish business hours; service-stopping faults are handled as soon as we can. Contact: ${contact}.`,
      "We won't remove a feature you pay for without 60 days' notice and the option to cancel that module.",
    ] },
    { h: "8. Ownership and confidentiality", items: [
      "Your data, menus, branding and records stay yours; you let us use them only to run the Service for you. The software is ours, licensed to you while you subscribe.",
      "We may use figures that identify nobody to improve the Service. Brand insights are only ever combined across at least 3 opted-in venues.",
      "Each of us keeps the other's confidential information private for 3 years after the contract ends, and for as long as the law requires for personal data.",
    ] },
    { h: "9. Liability", items: [
      "Our total liability in any 12 months is capped at the fees you paid in those 12 months; under the DPA, at 3 times that.",
      "Nothing limits liability for death or personal injury caused by negligence, for fraud, or where the law doesn't allow it.",
      "Neither of us is liable for lost profit, revenue, goodwill or data, or indirect loss. You cover us for claims caused by your own breach of law in running your venue.",
    ] },
    { h: "10. Cancelling and your data", items: [
      "Cancel any venue any time, effective at the end of the month paid for. No minimum term unless agreed in writing.",
      "We may suspend access if an invoice is over 30 days overdue after a reminder, or at once for unlawful use or security risk. We may end the contract with 60 days' notice, or for a material breach not fixed within 14 days.",
      "You can export your data for 60 days after cancelling; then we delete it, except what the law requires us to keep (such as invoices and order records for VAT).",
    ] },
    { h: "11. General", items: [
      "Irish law governs these terms and the Irish courts decide disputes.",
      "We email managers at least 30 days before a change that affects you; if you object you can cancel before it takes effect.",
      "These terms, the DPA, your plan and any price agreed in writing are the whole agreement. You may not transfer it without our agreement.",
      `${C}${COMPANY.number ? `, company number ${COMPANY.number}` : ""}${COMPANY.office ? `, ${COMPANY.office}` : ""}${COMPANY.vatNumber ? `, VAT ${COMPANY.vatNumber}` : ""}. Notices: ${contact}.`,
    ] },
  ],
};

export const DPA: LegalDoc = {
  title: "Data processing agreement",
  updated: "16 December 2026",
  intro: `This agreement forms part of the terms of service between you (controller) and ${C} (processor), under Article 28 of the GDPR.`,
  sections: [
    { h: "1. What we process", items: [
      "Subject matter: running Complete for your venues. Duration: the contract plus the 60-day export period.",
      "Data subjects: your guests, staff, job applicants and contractors.",
      "Personal data: names, phone numbers, emails, dates of birth (age only), orders, bookings, loyalty activity, rota, clock-ins, pay figures, training and HR records you enter. Never card data, PPS numbers, ID images or ID document numbers.",
    ] },
    { h: "2. Our duties", items: [
      "We process personal data only on your documented instructions, which are these terms and your use of the Service.",
      "Everyone with access is bound by confidentiality. Access is limited by role and venue and enforced in the database.",
      "Security: EU hosting, encryption in transit, encrypted keys and secrets, hashed passwords and tokens, passkeys and authenticator codes, row-level separation between businesses, audit logs.",
      "We help you answer data subject requests (guests can export and delete their data in the app) and with impact assessments where needed.",
      "We tell you of a personal data breach without undue delay and within 48 hours of becoming aware of it.",
      "On request we give you the information needed to show compliance and allow a reasonable audit once a year, at your cost, with 30 days' notice.",
    ] },
    { h: "3. Sub-processors", items: [
      "You authorise the sub-processors listed below. We give 30 days' notice of a new one by email; you may object and, if we can't resolve it, cancel the affected module or venue.",
      "Your own connected services (payment providers, PMS, accounting, CRM) are your processors or independent controllers under your contracts with them, not ours.",
    ] },
    { h: "4. Transfers outside the EU", items: [
      "Where a sub-processor handles data outside the EU we rely on the European Commission's Standard Contractual Clauses or an adequacy decision.",
    ] },
    { h: "5. Deletion and retention", items: [
      "At the end of the contract you can export your data for 60 days, after which we delete it, except where the law requires us to keep it (such as order records for VAT, kept without personal details).",
      "During the contract: sign-in codes, links, email bodies and rate-limit records are deleted after 90 days, raw payment notifications after 18 months, unsuccessful applicants after 6 months, team chat after a year, hotel stay guest names 90 days after departure.",
    ] },
  ],
};

export const PRIVACY: LegalDoc = {
  title: "Guest privacy notice",
  updated: "16 December 2026",
  intro: `How ${C} uses your information when you order, pay, book or collect rewards with Complete at a venue.`,
  sections: [
    { h: "Who is responsible", items: [
      "Each venue is the controller for your orders, bookings and loyalty with that venue; we process that data for them.",
      `${C} is the controller for your Complete account itself, your Gold or Platinum membership and Complete Points. Contact: ${contact}.`,
    ] },
    { h: "What we keep", items: [
      "Your name, phone number, email (if given), date of birth to confirm you're 18 or over, orders, bookings and rewards.",
      "Never your card details (they go to the payment provider), ID images or ID document numbers. An online age check keeps only the outcome.",
    ] },
    { h: "Why", items: [
      "To take and deliver your orders and bookings (contract), to meet VAT and licensing law (legal obligation), to run loyalty you joined (contract), and to send marketing only if you said yes (consent, withdrawable any time).",
    ] },
    { h: "Your rights", items: [
      "Download everything we hold about you, or delete your account, from your profile in the app. Orders are kept without your details for VAT records.",
      "You can also ask for correction or restriction, object, or complain to the Data Protection Commission (dataprotection.ie).",
    ] },
    { h: "Where and how long", items: [
      "Stored in the EU. Our service providers are listed in our data processing agreement (/dpa).",
      "Sign-in codes are deleted after 90 days; your account stays until you delete it.",
    ] },
  ],
};

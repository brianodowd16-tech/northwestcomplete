import type { OptionGroup } from "@round/core";
import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  integer,
  jsonb,
  pgTable,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  index,
  primaryKey,
  customType,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const tenantId = () => uuid("tenant_id").notNull();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// Tenant-scoped tables carry tenant_id and are protected by RLS (sql/rls.sql).
// customer, otp_code and webhook_event are platform-level: no tenant.

export const tenant = pgTable("tenant", {
  id: id(),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

export const programme = pgTable("programme", {
  id: id(),
  tenantId: tenantId(),
  name: text("name").notNull(),
  pointsPerEuro: integer("points_per_euro").notNull(),
  pointsPerCreditEuro: integer("points_per_credit_euro").notNull(),
  signupCreditCents: integer("signup_credit_cents").notNull(),
  referralPoints: integer("referral_points").notNull(),
  /** venue redemption rules: see RedemptionRules in packages/core/src/decisions.ts */
  redemptionRules: jsonb("redemption_rules").notNull().default({}).$type<Record<string, unknown>>(),
});

export const programmeLevel = pgTable("programme_level", {
  id: id(),
  tenantId: tenantId(),
  programmeId: uuid("programme_id").notNull().references(() => programme.id),
  name: text("name").notNull(),
  minSpend12mCents: integer("min_spend_12m_cents").notNull(),
  levelupPoints: integer("levelup_points").notNull(),
  doublePointsCount: integer("double_points_count").notNull(),
  birthdayCreditCents: integer("birthday_credit_cents").notNull(),
});

export const venue = pgTable("venue", {
  id: id(),
  tenantId: tenantId(),
  programmeId: uuid("programme_id").notNull().references(() => programme.id),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  tagline: text("tagline").notNull().default(""),
  town: text("town").notNull().default(""),
  brandColor: text("brand_color").notNull().default("#1f4d3a"),
  vatNumber: text("vat_number").notNull().default(""),
  timezone: text("timezone").notNull().default("Europe/Dublin"),
  bookingMaxAdvanceDays: integer("booking_max_advance_days").notNull().default(31),
  /** Mark menu items sold out when an ingredient runs out. */
  autoSoldOut: boolean("auto_sold_out").notNull().default(false),
  /** List Ireland's top televised games each day in What's on. */
  autoSports: boolean("auto_sports").notNull().default(true),
  /** Share anonymised, aggregated sales with drinks brands (never guest data). */
  shareBrandInsights: boolean("share_brand_insights").notNull().default(false),
  /** Table bookings: seats bookable per 30-minute slot (0 = bookings off). */
  bookingSeatsPerSlot: integer("booking_seats_per_slot").notNull().default(0),
  /** Opening hours per station and weekday (0 = Sunday): [["12:00","23:30"], ...]. Null = always open. */
  hours: jsonb("hours").$type<{ bar?: ([string, string] | null)[]; kitchen?: ([string, string] | null)[] } | null>(),
  /** Staff paused new app orders for a station until this time (ISO). */
  pausedUntil: jsonb("paused_until").notNull().default({}).$type<{ bar?: string; kitchen?: string }>(),
  /** Offer a tip at app checkout (all of it goes to the staff). */
  tipsEnabled: boolean("tips_enabled").notNull().default(true),
  /** Sunday premium on top of the hourly rate (Organisation of Working Time Act); 0 if rates already include it. */
  sundayPremiumPct: integer("sunday_premium_pct").notNull().default(0),
  /** The venue's own meeting room link for chat calls (Teams, Zoom, Meet); a Jitsi room otherwise. */
  meetingUrl: text("meeting_url"),
  /** Labour cost target as a % of net sales (rota and live warnings). */
  labourTargetPct: integer("labour_target_pct").notNull().default(30),
  /** where staff and guests gather when the fire alarm sounds (shown with the fire action steps) */
  fireAssembly: text("fire_assembly").notNull().default(""),
  /** the venue's cash drawers, chosen on each till device (e.g. Bar, Restaurant, Reception) */
  drawers: jsonb("drawers").$type<string[]>().notNull().default(["Bar"]),
  /** The venue's Fantasy Premier League mini-league invite code; guests join via /v/{slug}/fpl. */
  fplCode: text("fpl_code"),
  fplClicks: integer("fpl_clicks").notNull().default(0),
  paymentProvider: text("payment_provider", { enum: ["mock", "revolut", "mypos"] }).notNull().default("mock"),
  googlePlaceId: text("google_place_id"),
  /** setup: test mode while the venue gets ready; live: taking real orders; suspended: closed by the platform. */
  status: text("status", { enum: ["setup", "live", "suspended"] }).notNull().default("live"),
  kind: text("kind", { enum: ["bar", "restaurant", "hotel", "cafe"] }).notNull().default("bar"),
  /** for county and country leaderboards and network posts */
  county: text("county"),
  country: text("country").notNull().default("IE"),
  /** happy to be featured in Complete's own network posts and cross-promotion */
  shareNetwork: boolean("share_network").notNull().default(false),
  /** guests in group sessions can send song requests to the staff Music list */
  songRequests: boolean("song_requests").notNull().default(true),
  /** price of a paid song request any guest can send to the bar (null = paid requests off) */
  songRequestCents: integer("song_request_cents"),
  /** Complete Books: nothing on or before this date can change (year end, or after the accountant signs off) */
  booksLockedTo: date("books_locked_to"),
  /** when a Complete pay run was checked against the venue's existing payroll software and matched */
  payrollVerifiedAt: timestamp("payroll_verified_at", { withTimezone: true }),
  /** optional features this venue uses (null = all, for venues that never chose) */
  features: jsonb("features").$type<string[]>(),
  /** business units costs are tracked to */
  businessUnits: jsonb("business_units").$type<string[]>(),
  liveAt: timestamp("live_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** A venue's connection to an outside service. Secrets are AES-GCM encrypted (packages/core/src/secrets.ts). */
export const venueIntegration = pgTable(
  "venue_integration",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    kind: text("kind", { enum: ["revolut", "mypos", "xero", "delivery", "pms", "sage", "payroll", "deel", "bizimply", "meta", "google_business", "social", "homeassistant", "lifx", "controls_webhook", "woocommerce", "trybe", "mews", "revolut_business", "mypos_reports", "hubspot", "revolut_pos", "marketman", "snapfix"] }).notNull(),
    config: jsonb("config").notNull().$type<Record<string, unknown>>(),
    secretEnc: text("secret_enc"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("venue_integration_kind").on(t.venueId, t.kind)],
);

export const venueTable = pgTable(
  "venue_table",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    number: integer("number").notNull(),
    qrToken: text("qr_token").notNull().unique(),
    active: boolean("active").notNull().default(true),
  },
  (t) => [uniqueIndex("venue_table_number").on(t.venueId, t.number)],
);

export const staffUser = pgTable("staff_user", {
  id: id(),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id),
  email: text("email").notNull().unique(),
  /** sign-in name, firstname.surname (unique across Complete) */
  username: text("username").unique(),
  name: text("name").notNull(),
  role: text("role", { enum: ["admin", "staff"] }).notNull(),
  /** Pay per hour (cents) for labour cost and payroll export. */
  hourlyRateCents: integer("hourly_rate_cents").notNull().default(0),
  /** The employee's number in the payroll package (BrightPay, Thesaurus, Sage), for exports. */
  payrollRef: text("payroll_ref").notNull().default(""),
  passwordHash: text("password_hash").notNull(),
  /** Set for invited staff with a temporary password: they choose their own on first sign-in. */
  /** authenticator app (TOTP) secret, encrypted; asked for after the password when set */
  totpSecretEnc: text("totp_secret_enc"),
  totpLastStep: integer("totp_last_step"),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
}, (t) => [index("staff_user_venue").on(t.venueId)]);

export const menuCategory = pgTable("menu_category", {
  id: id(),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id),
  name: text("name").notNull(),
  sort: integer("sort").notNull().default(0),
});

export const menuItem = pgTable("menu_item", {
  id: id(),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id),
  categoryId: uuid("category_id").notNull().references(() => menuCategory.id),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  priceCents: integer("price_cents").notNull(),
  vatRate: smallint("vat_rate").notNull().$type<9 | 23>(),
  station: text("station", { enum: ["bar", "kitchen"] }).notNull(),
  containsAlcohol: boolean("contains_alcohol").notNull().default(false),
  /** EU allergens (FIC 1169/2011) this item contains. */
  allergens: jsonb("allergens").notNull().default([]).$type<string[]>(),
  /** priced options: [{ name: "Milk", required?, max?, choices: [{ name: "Oat", priceCents: 40 }] }] */
  options: jsonb("options").notNull().default([]).$type<OptionGroup[]>(),
  /** guest-facing translations by language code: { fr: { name, description } } (dockets stay in English) */
  translations: jsonb("translations").notNull().default({}).$type<Record<string, { name: string; description?: string }>>(),
  availableForCollect: boolean("available_for_collect").notNull().default(false),
  active: boolean("active").notNull().default(true),
  soldOut: boolean("sold_out").notNull().default(false),
  /** Sold out because stock ran out (not by staff): comes back automatically after a delivery or count. */
  soldOutByStock: boolean("sold_out_by_stock").notNull().default(false),
  externalItemId: text("external_item_id"),
  sort: integer("sort").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [index("menu_item_venue").on(t.venueId)]);

export const customer = pgTable("customer", {
  id: id(),
  phone: text("phone").notNull().unique(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  dateOfBirth: date("date_of_birth").notNull(),
  marketingConsent: boolean("marketing_consent").notNull().default(false),
  ageVerifiedAt: timestamp("age_verified_at", { withTimezone: true }),
  ageVerifiedByStaffId: uuid("age_verified_by_staff_id"),
  ageVerificationMethod: text("age_verification_method", { enum: ["staff_id_check", "digital_id", "online_check"] }),
  /** the Revolut ID subject, for "Continue with Revolut" */
  revolutSub: text("revolut_sub").unique(),
  ageDocumentType: text("age_document_type", { enum: ["age_card", "passport", "driving_licence"] }),
  /** Set when the guest deleted their account: personal details are wiped, orders kept for VAT records. */
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  /** Opted in to public leaderboards, shown under this name (never their real name unless they type it) */
  leaderboardOptIn: boolean("leaderboard_opt_in").notNull().default(false),
  leaderboardName: text("leaderboard_name"),
  /** revolut.me handle, so friends can settle a split by Revolut */
  revolutHandle: text("revolut_handle"),
  createdAt: createdAt(),
});

export const otpCode = pgTable("otp_code", {
  phone: text("phone").primaryKey(),
  codeHash: text("code_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  attempts: integer("attempts").notNull().default(0),
}, (t) => [index("otp_code_phone").on(t.phone)]);

export const membership = pgTable(
  "membership",
  {
    id: id(),
    tenantId: tenantId(),
    programmeId: uuid("programme_id").notNull().references(() => programme.id),
    customerId: uuid("customer_id").notNull().references(() => customer.id),
    referralCode: text("referral_code").notNull().unique(),
    referredByMembershipId: uuid("referred_by_membership_id"),
    createdAt: createdAt(),
  },
  (t) => [index("membership_customer").on(t.customerId), uniqueIndex("membership_programme_customer").on(t.programmeId, t.customerId)],
);

export const loyaltyLedger = pgTable(
  "loyalty_ledger",
  {
    id: id(),
    tenantId: tenantId(),
    membershipId: uuid("membership_id").notNull().references(() => membership.id),
    kind: text("kind", { enum: ["points", "credit", "double"] }).notNull(),
    delta: integer("delta").notNull(),
    reason: text("reason").notNull(),
    orderId: uuid("order_id"),
    createdAt: createdAt(),
  },
  (t) => [index("ledger_order").on(t.orderId), index("ledger_membership").on(t.membershipId)],
);

export const orders = pgTable(
  "orders",
  {
    /** the till drawer the sale's cash or card went through (set per till device), and the one a refund came out of */
    drawer: text("drawer"),
    refundDrawer: text("refund_drawer"),
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    number: serial("number").notNull(),
    /** counter = rung up on the till by staff (no guest account, earns no loyalty). */
    channel: text("channel", { enum: ["table", "collect", "counter", "delivery"] }).notNull(),
    /** Hotel room the bill was charged to, and the delivery platform an order came from. */
    roomNumber: text("room_number"),
    externalRef: text("external_ref"),
    tableId: uuid("table_id").references(() => venueTable.id),
    customerId: uuid("customer_id").references(() => customer.id),
    membershipId: uuid("membership_id").references(() => membership.id),
    /** Who rang up a till sale. */
    staffId: uuid("staff_id"),
    /** Table number food from the till goes to. */
    tableNumber: integer("table_number"),
    /** open = rung up on a till tab, not paid yet. */
    status: text("status", { enum: ["pending_payment", "open", "paid", "cancelled", "refunded"] }).notNull(),
    /** Tip for the staff (in amount_paid, outside VAT, loyalty and the app fee). */
    tipCents: integer("tip_cents").notNull().default(0),
    /** The non-alcohol part paid by card: the only part that earns points or counts towards levels (Irish law). */
    rewardableCents: integer("rewardable_cents").notNull().default(0),
    /** Discount or comp given at the till, with the reason. */
    discountCents: integer("discount_cents").notNull().default(0),
    discountReason: text("discount_reason"),
    tabId: uuid("tab_id"),
    /** an online payment of a Books invoice (not a sale: settles what the customer owes) */
    invoiceId: uuid("invoice_id"),
    /** bought for a business on Complete: its digital receipt goes into that business's Books */
    expenseVenueId: uuid("expense_venue_id"),
    expenseUnit: text("expense_unit"),
    /** placed during a group session, so the group sees its orders together */
    sessionId: uuid("session_id"),
    grossCents: integer("gross_cents").notNull(),
    vat9Cents: integer("vat9_cents").notNull(),
    vat23Cents: integer("vat23_cents").notNull(),
    creditUsedCents: integer("credit_used_cents").notNull().default(0),
    /** Complete Points spent on this order: bought points (any item) and bonus points (never alcohol). Complete settles these to the venue monthly. */
    walletPaidCents: integer("wallet_paid_cents").notNull().default(0),
    walletBonusCents: integer("wallet_bonus_cents").notNull().default(0),
    amountPaidCents: integer("amount_paid_cents").notNull(),
    refundedCents: integer("refunded_cents").notNull().default(0),
    useDouble: boolean("use_double").notNull().default(false),
    provider: text("provider").notNull(),
    providerOrderId: text("provider_order_id").unique(),
    providerToken: text("provider_token"),
    providerTxnRef: text("provider_txn_ref"),
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    reviewClickedAt: timestamp("review_clicked_at", { withTimezone: true }),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("orders_venue_paid").on(t.venueId, t.paidAt), index("orders_customer").on(t.customerId, t.createdAt), index("orders_session").on(t.sessionId), index("orders_tab").on(t.tabId), index("orders_venue_created").on(t.venueId, t.createdAt)],
);

export const orderLine = pgTable("order_line", {
  id: id(),
  tenantId: tenantId(),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  /** null for lines that aren't menu items (a paid song request) */
  menuItemId: uuid("menu_item_id").references(() => menuItem.id),
  name: text("name").notNull(),
  qty: integer("qty").notNull(),
  unitPriceCents: integer("unit_price_cents").notNull(),
  grossCents: integer("gross_cents").notNull(),
  vatRate: smallint("vat_rate").notNull().$type<9 | 23>(),
  vatCents: integer("vat_cents").notNull(),
  station: text("station", { enum: ["bar", "kitchen"] }).notNull(),
  containsAlcohol: boolean("contains_alcohol").notNull(),
  /** The guest's note for the kitchen or bar ("no onions"). */
  note: text("note"),
}, (t) => [index("order_line_order").on(t.orderId)]);

export const docket = pgTable(
  "docket",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    orderId: uuid("order_id").notNull().references(() => orders.id),
    station: text("station", { enum: ["bar", "kitchen"] }).notNull(),
    status: text("status", { enum: ["new", "in_progress", "ready", "done"] }).notNull().default("new"),
    idCheckRequired: boolean("id_check_required").notNull().default(false),
    idCheckedAt: timestamp("id_checked_at", { withTimezone: true }),
    idCheckedByStaffId: uuid("id_checked_by_staff_id"),
    createdAt: createdAt(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    doneAt: timestamp("done_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("docket_order_station").on(t.orderId, t.station), index("docket_venue_status").on(t.venueId, t.status)],
);

export const webhookEvent = pgTable("webhook_event", {
  id: id(),
  provider: text("provider").notNull(),
  event: text("event"),
  providerOrderId: text("provider_order_id"),
  raw: text("raw").notNull(),
  signatureValid: boolean("signature_valid").notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  error: text("error"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("webhook_event_order").on(t.provider, t.providerOrderId)]);

/** One row per venue per trading day pushed to Xero, so the nightly job never posts a day twice. */
export const xeroSync = pgTable(
  "xero_sync",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    /** which system the day (or pay period, keyed by its first day) was sent to */
    target: text("target", { enum: ["xero", "sage", "payroll", "deel", "bizimply", "woocommerce", "trybe", "mews", "revolut_business", "mypos", "hubspot", "revolut_pos", "marketman", "snapfix"] }).notNull().default("xero"),
    businessDate: date("business_date").notNull(),
    status: text("status", { enum: ["done", "nothing", "error"] }).notNull(),
    invoiceId: text("invoice_id"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("xero_sync_day").on(t.venueId, t.target, t.businessDate)],
);

/**
 * An AI assistant a guest has allowed to act for them at one venue. The token is shown
 * to the guest once; only its SHA-256 hash is stored.
 */
export const agentGrant = pgTable(
  "agent_grant",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    customerId: uuid("customer_id").notNull().references(() => customer.id),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    tokenHint: text("token_hint").notNull(),
    scopes: jsonb("scopes").notNull().$type<string[]>(),
    maxOrderCents: integer("max_order_cents").notNull(),
    maxCreditCents: integer("max_credit_cents").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("agent_grant_customer").on(t.customerId)],
);

/** Every request an AI assistant made, what was decided, and what happened. */
export const agentAction = pgTable(
  "agent_action",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    grantId: uuid("grant_id").notNull().references(() => agentGrant.id),
    customerId: uuid("customer_id").notNull(),
    tool: text("tool").notNull(),
    input: jsonb("input"),
    allowed: boolean("allowed").notNull(),
    reasons: jsonb("reasons").notNull().$type<string[]>(),
    outcome: text("outcome"),
    createdAt: createdAt(),
  },
  (t) => [index("agent_action_venue").on(t.venueId, t.createdAt), index("agent_action_grant").on(t.grantId)],
);

export const subscription = pgTable("subscription", {
  id: id(),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id).unique(),
  monthlyFeeCents: integer("monthly_fee_cents").notNull(),
  appFeeBps: integer("app_fee_bps").notNull().default(100),
  /** No subscription or app fee for months that end before this. Null: no trial. */
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
});

/** Platform-level: email codes for business sign-up. No tenant yet. */
export const signupCode = pgTable("signup_code", {
  email: text("email").primaryKey(),
  codeHash: text("code_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  attempts: integer("attempts").notNull().default(0),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLog = pgTable("audit_log", {
  id: id(),
  tenantId: tenantId(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  detail: jsonb("detail"),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------- push notifications (platform-level, like customer)

export const pushSubscription = pgTable("push_subscription", {
  id: id(),
  customerId: uuid("customer_id").notNull().references(() => customer.id),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------- inventory
// Stock on hand is the sum of stock_movement, like loyalty balances. Quantities are integers in
// base units (ml, g or each); money is integer cents excluding VAT.

export const supplier = pgTable("supplier", {
  id: id(),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id),
  name: text("name").notNull(),
  email: text("email").notNull().default(""),
  phone: text("phone").notNull().default(""),
  createdAt: createdAt(),
});

export const stockItem = pgTable(
  "stock_item",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    name: text("name").notNull(),
    category: text("category").notNull().default(""),
    unit: text("unit", { enum: ["ml", "g", "each"] }).notNull(),
    supplierId: uuid("supplier_id").references(() => supplier.id),
    /** What one pack holds, in base units (a 50 L keg = 50000 ml). */
    packSize: integer("pack_size").notNull(),
    packName: text("pack_name").notNull().default("pack"),
    /** Latest price paid per pack, excluding VAT. */
    packCostCents: integer("pack_cost_cents").notNull().default(0),
    /** Reorder when stock falls below this (base units). */
    parLevel: integer("par_level").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("stock_item_venue_name").on(t.venueId, t.name)],
);

export const recipeLine = pgTable(
  "recipe_line",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    menuItemId: uuid("menu_item_id").notNull().references(() => menuItem.id),
    stockItemId: uuid("stock_item_id").notNull().references(() => stockItem.id),
    qty: integer("qty").notNull(),
  },
  (t) => [uniqueIndex("recipe_line_item_stock").on(t.menuItemId, t.stockItemId)],
);

export const stockMovement = pgTable(
  "stock_movement",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    stockItemId: uuid("stock_item_id").notNull().references(() => stockItem.id),
    kind: text("kind", { enum: ["delivery", "sale", "till_sale", "refund", "waste", "count"] }).notNull(),
    /** Signed base units: deliveries add, sales and waste take away, counts correct. */
    qty: integer("qty").notNull(),
    /** Signed value at cost when it happened (excl. VAT). */
    costCents: integer("cost_cents").notNull(),
    reason: text("reason"),
    orderId: uuid("order_id"),
    menuItemId: uuid("menu_item_id"),
    /** Delivery, count or till import this belongs to. */
    refId: uuid("ref_id"),
    staffId: uuid("staff_id"),
    createdAt: createdAt(),
  },
  (t) => [index("stock_movement_venue_time").on(t.venueId, t.createdAt), index("stock_movement_item").on(t.stockItemId), index("stock_movement_ref").on(t.refId)],
);

export const delivery = pgTable("delivery", {
  id: id(),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id),
  supplierId: uuid("supplier_id").references(() => supplier.id),
  purchaseOrderId: uuid("purchase_order_id"),
  reference: text("reference").notNull().default(""),
  totalCents: integer("total_cents").notNull(),
  /** VAT on the supplier's invoice, reclaimable (optional: 0 if not entered) */
  vatCents: integer("vat_cents").notNull().default(0),
  staffId: uuid("staff_id"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stockCount = pgTable("stock_count", {
  id: id(),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id),
  staffId: uuid("staff_id"),
  /** Per item: expected (from the ledger), counted, difference at cost. */
  lines: jsonb("lines").notNull().$type<{ stockItemId: string; name: string; unit: string; expected: number; counted: number; diffCents: number }[]>(),
  valueCents: integer("value_cents").notNull(),
  varianceCents: integer("variance_cents").notNull(),
  countedAt: timestamp("counted_at", { withTimezone: true }).notNull().defaultNow(),
});

export const purchaseOrder = pgTable("purchase_order", {
  id: id(),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id),
  supplierId: uuid("supplier_id").notNull().references(() => supplier.id),
  status: text("status", { enum: ["draft", "sent", "received", "cancelled"] }).notNull().default("draft"),
  lines: jsonb("lines").notNull().$type<{ stockItemId: string; name: string; packs: number; packName: string; packCostCents: number }[]>(),
  totalCents: integer("total_cents").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const tillImport = pgTable(
  "till_import",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    businessDate: date("business_date").notNull(),
    /** grossCents and vatRate come with imports from a till API (Revolut POS); CSV imports price at the menu price. */
    lines: jsonb("lines").notNull().$type<{ name: string; qty: number; menuItemId: string | null; grossCents?: number; vatRate?: 9 | 23 }[]>(),
    /** "csv" (staff upload) or the till it was pulled from */
    source: text("source").notNull().default("csv"),
    staffId: uuid("staff_id"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("till_import_venue_date").on(t.venueId, t.businessDate)],
);

// ---------------------------------------------------------------- what's on

export const venueEvent = pgTable(
  "venue_event",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    kind: text("kind", { enum: ["music", "sport", "quiz", "comedy", "other"] }).notNull(),
    title: text("title").notNull(),
    details: text("details").notNull().default(""),
    where: text("where").notNull().default(""),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    durationMins: integer("duration_mins").notNull().default(120),
    repeatWeekly: boolean("repeat_weekly").notNull().default(false),
    repeatUntil: date("repeat_until"),
    coverCents: integer("cover_cents").notNull().default(0),
    /** online tickets: how many per occurrence (null = no online tickets); the price is cover_cents, with these parts per head */
    ticketCapacity: integer("ticket_capacity"),
    ticketDrinksCents: integer("ticket_drinks_cents").notNull().default(0),
    ticketFoodCents: integer("ticket_food_cents").notNull().default(0),
    /** co-hosted with another venue on Complete: posted to both venues' social accounts */
    partnerVenueId: uuid("partner_venue_id"),
    createdAt: createdAt(),
  },
  (t) => [index("venue_event_venue").on(t.venueId, t.startsAt)],
);

/** Platform-level: the day's top televised games for Irish pubs (from the fixtures feed, ranked). */
export const sportFixture = pgTable(
  "sport_fixture",
  {
    id: id(),
    externalId: text("external_id").notNull().unique(),
    sport: text("sport").notNull(),
    league: text("league").notNull(),
    home: text("home").notNull(),
    away: text("away").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    durationMins: integer("duration_mins").notNull().default(120),
    score: integer("score").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sport_fixture_time").on(t.startsAt)],
);

// ---------------------------------------------------------------- bookings, shifts

export const booking = pgTable(
  "booking",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    customerId: uuid("customer_id").notNull().references(() => customer.id),
    partySize: integer("party_size").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    /** "Book for Ireland v France": the What's on occurrence key. */
    eventKey: text("event_key"),
    eventTitle: text("event_title"),
    note: text("note").notNull().default(""),
    status: text("status", { enum: ["confirmed", "seated", "no_show", "cancelled"] }).notNull().default("confirmed"),
    createdAt: createdAt(),
  },
  (t) => [index("booking_venue_time").on(t.venueId, t.startsAt)],
);

export const staffShift = pgTable(
  "staff_shift",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    staffId: uuid("staff_id").notNull().references(() => staffUser.id),
    clockIn: timestamp("clock_in", { withTimezone: true }).notNull().defaultNow(),
    clockOut: timestamp("clock_out", { withTimezone: true }),
    /** Pay rate when the shift was worked. */
    hourlyRateCents: integer("hourly_rate_cents").notNull(),
    /** Unpaid break taken, in minutes; breakStartedAt is set while on a break. */
    breakMinutes: integer("break_minutes").notNull().default(0),
    breakStartedAt: timestamp("break_started_at", { withTimezone: true }),
    /** Timesheet approval (a manager's edits keep their reason in adjustNote). */
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedBy: uuid("approved_by"),
    adjustNote: text("adjust_note").notNull().default(""),
  },
  (t) => [index("staff_shift_venue").on(t.venueId, t.clockIn)],
);

// ---------------------------------------------------------------- till tabs and cash-up

export const tab = pgTable(
  "tab",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    name: text("name").notNull(),
    tableNumber: integer("table_number"),
    openedBy: uuid("opened_by"),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    method: text("method"),
  },
  (t) => [index("tab_venue_open").on(t.venueId, t.closedAt)],
);

export const cashUp = pgTable("cash_up", {
  id: id(),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id),
  businessDate: date("business_date").notNull(),
  staffId: uuid("staff_id"),
  floatCents: integer("float_cents").notNull(),
  expectedCents: integer("expected_cents").notNull(),
  countedCents: integer("counted_cents").notNull(),
  varianceCents: integer("variance_cents").notNull(),
  note: text("note").notNull().default(""),
  /** which drawer (Bar, Restaurant, Reception…): the latest count per drawer counts */
  drawer: text("drawer").notNull().default("Main"),
  /** cash taken out of the drawer for small purchases, with what for */
  paidOutCents: integer("paid_out_cents").notNull().default(0),
  paidOutNote: text("paid_out_note").notNull().default(""),
  /** the count by note and coin, in cents per denomination */
  denoms: jsonb("denoms").$type<Record<string, number>>(),
  createdAt: createdAt(),
});

/** Tickets bought in the app for one occurrence of an event; the payment is the order. */
export const eventTicket = pgTable(
  "event_ticket",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    eventId: uuid("event_id").notNull().references(() => venueEvent.id),
    occursAt: timestamp("occurs_at", { withTimezone: true }).notNull(),
    customerId: uuid("customer_id").notNull(),
    orderId: uuid("order_id").notNull().references(() => orders.id),
    qty: integer("qty").notNull(),
    status: text("status", { enum: ["pending", "paid", "refunded"] }).notNull().default("pending"),
    /** shown at the door; checked in once */
    code: text("code").notNull().unique(),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("event_ticket_occ").on(t.eventId, t.occursAt), uniqueIndex("event_ticket_order").on(t.orderId)],
);

/** A cloud printer (Star CloudPRNT) that polls Complete for dockets from one station. Its URL token is stored as SHA-256. */
export const printer = pgTable(
  "printer",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    name: text("name").notNull(),
    station: text("station", { enum: ["bar", "kitchen"] }).notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("printer_venue").on(t.venueId)],
);

/** One docket printed on one printer (so each prints once, and a reprint is a deliberate delete). */
export const printLog = pgTable(
  "print_log",
  {
    tenantId: tenantId(),
    printerId: uuid("printer_id").notNull().references(() => printer.id),
    docketId: uuid("docket_id").notNull().references(() => docket.id),
    printedAt: timestamp("printed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.printerId, t.docketId] })],
);

/** Cash moved in or out of a drawer during the day, live from the till: who, how much and why. */
export const cashEvent = pgTable(
  "cash_event",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    businessDate: date("business_date", { mode: "string" }).notNull(),
    drawer: text("drawer").notNull(),
    /** paid_out: small purchase from the drawer; drop: cash taken to the safe; pay_in: change or float added */
    kind: text("kind", { enum: ["paid_out", "drop", "pay_in"] }).notNull(),
    cents: integer("cents").notNull(),
    note: text("note").notNull().default(""),
    staffId: uuid("staff_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("cash_event_day").on(t.venueId, t.businessDate)],
);

/** A unit's trading day signed off by a manager: a snapshot of the checks, variances and the lodgement. */
export const dayClose = pgTable(
  "day_close",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    businessDate: date("business_date", { mode: "string" }).notNull(),
    status: text("status", { enum: ["closed", "reopened"] }).notNull().default("closed"),
    /** what the till card terminal said at the end of the day (null when myPOS's report was used) */
    terminalCents: integer("terminal_cents"),
    cashVarianceCents: integer("cash_variance_cents").notNull().default(0),
    cardVarianceCents: integer("card_variance_cents").notNull().default(0),
    cashReason: text("cash_reason"),
    cardReason: text("card_reason"),
    nextFloatCents: integer("next_float_cents").notNull().default(0),
    lodgementCents: integer("lodgement_cents").notNull().default(0),
    bagRef: text("bag_ref").notNull().default(""),
    note: text("note").notNull().default(""),
    /** every check and total as shown at sign-off */
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    closedBy: uuid("closed_by").notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }).notNull().defaultNow(),
    reopenedBy: uuid("reopened_by"),
    reopenReason: text("reopen_reason"),
  },
  (t) => [uniqueIndex("day_close_unit").on(t.venueId, t.businessDate)],
);

// ---------------------------------------------------------------- rota

export const rotaShift = pgTable(
  "rota_shift",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    staffId: uuid("staff_id").notNull().references(() => staffUser.id),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    role: text("role", { enum: ["bar", "floor", "kitchen", "manager", "other"] }).notNull().default("bar"),
    note: text("note").notNull().default(""),
    published: boolean("published").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("rota_shift_venue_time").on(t.venueId, t.startsAt)],
);

export const staffUnavailable = pgTable(
  "staff_unavailable",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    staffId: uuid("staff_id").notNull().references(() => staffUser.id),
    date: date("date").notNull(),
    note: text("note").notNull().default(""),
  },
  (t) => [uniqueIndex("staff_unavailable_day").on(t.staffId, t.date)],
);

// ---------------------------------------------------------------- running at scale

/** Shared rate limits (fixed windows), so every app instance counts the same attempts. Not tenant data. */
export const rateBucket = pgTable("rate_bucket", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  hits: integer("hits").notNull(),
});

/** Every email Complete sends: sent at once where possible, retried with back-off when the mail server fails. */
export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: id(),
    /** stops the same email (a nudge, an alert, an invoice) going twice */
    dedupeKey: text("dedupe_key"),
    to: text("to").notNull(),
    subject: text("subject").notNull(),
    text: text("text").notNull(),
    html: text("html"),
    replyTo: text("reply_to"),
    attachments: jsonb("attachments").$type<{ filename: string; content: string; contentType: string }[]>(),
    status: text("status", { enum: ["pending", "sent", "failed"] }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    lastError: text("last_error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("email_outbox_dedupe").on(t.dedupeKey), index("email_outbox_due").on(t.status, t.nextAttemptAt)],
);

/** Server errors, grouped by fingerprint, for the operator console. */
export const appError = pgTable("app_error", {
  fingerprint: text("fingerprint").primaryKey(),
  message: text("message").notNull(),
  context: text("context").notNull().default(""),
  stack: text("stack").notNull().default(""),
  count: integer("count").notNull().default(1),
  firstAt: timestamp("first_at", { withTimezone: true }).notNull().defaultNow(),
  lastAt: timestamp("last_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One-time links for staff: invitations (set your password) and password resets. Only the SHA-256 is stored. */
export const staffToken = pgTable("staff_token", {
  id: id(),
  staffId: uuid("staff_id").notNull().references(() => staffUser.id),
  tokenHash: text("token_hash").notNull().unique(),
  purpose: text("purpose", { enum: ["invite", "reset"] }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** Problems a venue should know about (failed syncs, stuck payments), raised and cleared automatically. */
export const venueAlert = pgTable(
  "venue_alert",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    key: text("key").notNull(),
    severity: text("severity", { enum: ["warn", "error"] }).notNull().default("warn"),
    title: text("title").notNull(),
    detail: text("detail").notNull().default(""),
    href: text("href").notNull().default(""),
    firstAt: timestamp("first_at", { withTimezone: true }).notNull().defaultNow(),
    lastAt: timestamp("last_at", { withTimezone: true }).notNull().defaultNow(),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("venue_alert_key").on(t.venueId, t.key)],
);

/** Complete's monthly invoice to a venue: subscription plus the app fee, computed from Complete's own orders. */
export const billingInvoice = pgTable(
  "billing_invoice",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    period: text("period").notNull(), // YYYY-MM
    number: text("number").notNull(),
    statement: jsonb("statement").notNull(),
    totalCents: integer("total_cents").notNull(),
    status: text("status", { enum: ["issued", "paid", "void"] }).notNull().default("issued"),
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("billing_invoice_period").on(t.venueId, t.period)],
);

// ---------------------------------------------------------------- groups, sessions, splits (guest-level, across venues)

/** A group of guests (friends, a team, a hen party). Not venue data: members are checked in the service layer. */
export const guestGroup = pgTable("guest_group", {
  id: id(),
  name: text("name").notNull(),
  inviteCode: text("invite_code").notNull().unique(),
  createdBy: uuid("created_by").notNull().references(() => customer.id),
  /** a personal Spotify playlist the group shares (a link only: Spotify can't be used to play music in venues) */
  playlistUrl: text("playlist_url"),
  createdAt: createdAt(),
});

export const groupMember = pgTable(
  "group_member",
  {
    id: id(),
    groupId: uuid("group_id").notNull().references(() => guestGroup.id),
    customerId: uuid("customer_id").notNull().references(() => customer.id),
    role: text("role", { enum: ["owner", "member"] }).notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp("left_at", { withTimezone: true }),
  },
  (t) => [index("group_member_customer").on(t.customerId), uniqueIndex("group_member_unique").on(t.groupId, t.customerId)],
);

export const groupMessage = pgTable(
  "group_message",
  {
    id: id(),
    groupId: uuid("group_id").notNull().references(() => guestGroup.id),
    customerId: uuid("customer_id").references(() => customer.id),
    kind: text("kind", { enum: ["text", "system", "song"] }).notNull().default("text"),
    body: text("body").notNull(),
    reportedAt: timestamp("reported_at", { withTimezone: true }),
    hiddenAt: timestamp("hidden_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("group_message_group").on(t.groupId, t.createdAt)],
);

/** A night out at a venue (session, now) or a planned party, for one group. */
export const groupSession = pgTable(
  "group_session",
  {
    id: id(),
    groupId: uuid("group_id").notNull().references(() => guestGroup.id),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    kind: text("kind", { enum: ["session", "party"] }).notNull(),
    title: text("title").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    bookingId: uuid("booking_id"),
    createdBy: uuid("created_by").notNull().references(() => customer.id),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("group_session_group").on(t.groupId, t.startsAt)],
);

export const sessionRsvp = pgTable(
  "session_rsvp",
  {
    sessionId: uuid("session_id").notNull().references(() => groupSession.id),
    customerId: uuid("customer_id").notNull().references(() => customer.id),
    answer: text("answer", { enum: ["going", "maybe", "no"] }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("session_rsvp_unique").on(t.sessionId, t.customerId)],
);

/** A song a group asks the venue to play. Staff see these on the Music list and play them on their own licensed system. */
export const songRequest = pgTable(
  "song_request",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    sessionId: uuid("session_id"),
    customerId: uuid("customer_id"),
    title: text("title").notNull(),
    link: text("link"),
    /** pending_payment → requested (paid) → queued (accepted at the bar) → played; or declined / refunded */
    status: text("status", { enum: ["pending_payment", "requested", "queued", "played", "declined", "refunded"] }).notNull().default("requested"),
    /** the guest's payment, for paid requests */
    orderId: uuid("order_id"),
    queuedAt: timestamp("queued_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("song_request_venue").on(t.venueId, t.createdAt), uniqueIndex("song_request_order").on(t.orderId)],
);

/**
 * A shared cost split between group members, like a group bill: someone paid (an app order,
 * tickets, a taxi) and the others owe their share. Money never moves through Complete:
 * shares are settled between friends (Revolut link or marked paid). Balances are sums of shares.
 */
export const billSplit = pgTable("bill_split", {
  id: id(),
  groupId: uuid("group_id").notNull().references(() => guestGroup.id),
  sessionId: uuid("session_id"),
  venueId: uuid("venue_id"),
  orderId: uuid("order_id"),
  title: text("title").notNull(),
  /** who paid the bill in the first place */
  paidBy: uuid("paid_by").notNull().references(() => customer.id),
  totalCents: integer("total_cents").notNull(),
  method: text("method", { enum: ["equal", "items", "custom"] }).notNull(),
  /** bill lines (from the order, or typed in: tickets, deposits), for splitting by item */
  lines: jsonb("lines").$type<{ id: string; name: string; cents: number; ticket?: boolean }[]>().notNull().default([]),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("bill_split_group").on(t.groupId)]);

export const billShare = pgTable(
  "bill_share",
  {
    id: id(),
    splitId: uuid("split_id").notNull().references(() => billSplit.id),
    customerId: uuid("customer_id").notNull().references(() => customer.id),
    amountCents: integer("amount_cents").notNull(),
    /** line ids this person had, when split by item */
    lineIds: jsonb("line_ids").$type<string[]>().notNull().default([]),
    status: text("status", { enum: ["owed", "paid", "covered"] }).notNull().default("owed"),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    remindedAt: timestamp("reminded_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("bill_share_unique").on(t.splitId, t.customerId)],
);

// ---------------------------------------------------------------- social media

/** A post for a venue's social accounts (or Complete's network accounts when venueId is null). */
export const socialPost = pgTable(
  "social_post",
  {
    id: id(),
    tenantId: uuid("tenant_id"),
    venueId: uuid("venue_id"),
    /** what made it: event:{id}:{date}, games:{date}, weekly:{week}, item:{id}, network:{county}:{week}, manual */
    sourceKey: text("source_key").notNull(),
    channels: jsonb("channels").$type<("facebook" | "instagram" | "google")[]>().notNull(),
    text: text("text").notNull(),
    link: text("link"),
    /** Instagram handles of co-hosting venues (collaborators) */
    collaborators: jsonb("collaborators").$type<string[]>().notNull().default([]),
    imageTitle: text("image_title").notNull().default(""),
    imageSubtitle: text("image_subtitle").notNull().default(""),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    status: text("status", { enum: ["draft", "approved", "posted", "failed", "skipped"] }).notNull().default("draft"),
    results: jsonb("results").$type<Record<string, string>>().notNull().default({}),
    error: text("error"),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("social_post_source").on(t.venueId, t.sourceKey), index("social_post_due").on(t.status, t.scheduledFor)],
);

// ---------------------------------------------------------------- venue controls (music, lighting, HVAC)

/** A light, heating/cooling unit, music player, switch or scene found through the venue's control system. */
export const venueDevice = pgTable(
  "venue_device",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    provider: text("provider", { enum: ["homeassistant", "lifx", "webhook"] }).notNull(),
    externalId: text("external_id").notNull(),
    kind: text("kind", { enum: ["light", "climate", "media", "switch", "scene"] }).notNull(),
    name: text("name").notNull(),
    zone: text("zone").notNull().default(""),
    /** shown on the staff Controls screen at all */
    enabled: boolean("enabled").notNull().default(false),
    /** staff (not only managers) may use it */
    staffAllowed: boolean("staff_allowed").notNull().default(false),
    /** heating/cooling limits staff can't go past, in °C */
    minTemp: integer("min_temp").notNull().default(17),
    maxTemp: integer("max_temp").notNull().default(24),
    /** music volume ceiling staff can't go past, 0-100 */
    maxVolume: integer("max_volume").notNull().default(80),
    missingSince: timestamp("missing_since", { withTimezone: true }),
    sort: integer("sort").notNull().default(0),
  },
  (t) => [uniqueIndex("venue_device_ext").on(t.venueId, t.provider, t.externalId)],
);

/** A saved set of device settings ("Opening", "Match on", "Closing"), optionally run on a schedule. */
export const venueScene = pgTable("venue_scene", {
  id: id(),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id),
  name: text("name").notNull(),
  steps: jsonb("steps").$type<{ deviceId: string; action: string; value?: number | string }[]>().notNull().default([]),
  /** weekdays (0 = Sunday) and local time to run it, if scheduled */
  days: jsonb("days").$type<number[]>().notNull().default([]),
  at: text("at"),
  staffAllowed: boolean("staff_allowed").notNull().default(true),
  createdAt: createdAt(),
});

/** Every control action: who, what, and whether the system accepted it. */
export const controlLog = pgTable(
  "control_log",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    actor: text("actor").notNull(),
    deviceId: uuid("device_id"),
    sceneId: uuid("scene_id"),
    action: text("action").notNull(),
    value: text("value"),
    ok: boolean("ok").notNull(),
    error: text("error"),
    /** scheduled scene runs: scene:{id}:{date}:{time}, run once */
    runKey: text("run_key"),
    createdAt: createdAt(),
  },
  (t) => [index("control_log_venue").on(t.venueId, t.createdAt), uniqueIndex("control_log_run").on(t.runKey)],
);

// ---------------------------------------------------------------- passkeys

/**
 * A passkey (WebAuthn credential): Face ID / Touch ID, Windows Hello, Android or Google
 * Password Manager, or a security key. Only the public key is stored. Owners are guests or staff.
 */
export const passkey = pgTable(
  "passkey",
  {
    id: id(),
    ownerKind: text("owner_kind", { enum: ["guest", "staff"] }).notNull(),
    ownerId: uuid("owner_id").notNull(),
    credentialId: text("credential_id").notNull().unique(),
    publicKey: text("public_key").notNull(),
    counter: integer("counter").notNull().default(0),
    transports: jsonb("transports").$type<string[]>().notNull().default([]),
    name: text("name").notNull().default("Passkey"),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [index("passkey_owner").on(t.ownerKind, t.ownerId)],
);

export const TENANT_TABLES = [
  "venue_device",
  "venue_scene",
  "control_log",
  "song_request",
  "venue_alert",
  "billing_invoice",
  "rota_shift",
  "staff_unavailable",
  "tab",
  "cash_up",
  "booking",
  "staff_shift",
  "venue_event",
  "supplier",
  "stock_item",
  "recipe_line",
  "stock_movement",
  "delivery",
  "stock_count",
  "purchase_order",
  "till_import",
  "programme",
  "programme_level",
  "venue",
  "venue_table",
  "staff_user",
  "menu_category",
  "menu_item",
  "membership",
  "loyalty_ledger",
  "orders",
  "order_line",
  "docket",
  "subscription",
  "audit_log",
  "venue_integration",
  "xero_sync",
  "agent_grant",
  "agent_action",
] as const;

/** A booking made in a partner system (Trybe spa and activities), shown to staff and to the guest. Idempotent by the partner's id. */
export const partnerBooking = pgTable(
  "partner_booking",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    source: text("source", { enum: ["trybe"] }).notNull(),
    externalId: text("external_id").notNull(),
    ref: text("ref"),
    status: text("status", { enum: ["confirmed", "cancelled"] }).notNull(),
    guestName: text("guest_name").notNull(),
    /** lower-case, to show the booking in the guest's own hub */
    email: text("email"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    items: jsonb("items").notNull().default([]).$type<string[]>(),
    totalCents: integer("total_cents").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("partner_booking_ext").on(t.venueId, t.source, t.externalId), index("partner_booking_when").on(t.venueId, t.startsAt), index("partner_booking_email").on(t.email)],
);

/** A party or group package a venue sells, e.g. "Buffet and a drink on arrival, €30 a head, 20 people minimum". */
export const partyPackage = pgTable(
  "party_package",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    name: text("name").notNull(),
    /** what's included, shown to guests */
    description: text("description").notNull().default(""),
    pricePerPersonCents: integer("price_per_person_cents").notNull(),
    minGuests: integer("min_guests").notNull().default(1),
    maxGuests: integer("max_guests").notNull().default(200),
    /** paid online when a guest books (0 = nothing to pay until the night) */
    depositPerPersonCents: integer("deposit_per_person_cents").notNull().default(0),
    /** VAT on the package: 9 for food-led, 23 when it's mainly drink */
    vatRate: smallint("vat_rate").notNull().default(9).$type<9 | 23>(),
    /** booked at least this many days ahead */
    minNoticeDays: integer("min_notice_days").notNull().default(2),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("party_package_venue").on(t.venueId)],
);

/**
 * A party reservation. Guests book in the app (deposit through the venue's own checkout) or staff take
 * one by phone. Staff confirm or decline; declining refunds the deposit at the provider first.
 */
export const partyBooking = pgTable(
  "party_booking",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    packageId: uuid("package_id").notNull().references(() => partyPackage.id),
    /** the guest's account, when booked in the app */
    customerId: uuid("customer_id"),
    /** staff member who took it by phone or in person */
    staffId: uuid("staff_id"),
    contactName: text("contact_name").notNull(),
    contactPhone: text("contact_phone").notNull().default(""),
    contactEmail: text("contact_email").notNull().default(""),
    occasion: text("occasion").notNull().default(""),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    guests: integer("guests").notNull(),
    /** price per person and total at the time of booking */
    pricePerPersonCents: integer("price_per_person_cents").notNull(),
    totalCents: integer("total_cents").notNull(),
    depositCents: integer("deposit_cents").notNull().default(0),
    depositOrderId: uuid("deposit_order_id"),
    notes: text("notes").notNull().default(""),
    /** pending_payment → requested → confirmed / declined / cancelled → completed */
    status: text("status", { enum: ["pending_payment", "requested", "confirmed", "declined", "cancelled", "completed"] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("party_booking_venue_time").on(t.venueId, t.startsAt), uniqueIndex("party_booking_deposit").on(t.depositOrderId)],
);

// ---------------------------------------------------------------- Complete membership and points (guest-level, across venues)

/** A guest's Gold or Platinum membership of Complete itself (not a venue programme). */
export const guestMembership = pgTable(
  "guest_membership",
  {
    id: id(),
    customerId: uuid("customer_id").notNull().references(() => customer.id),
    tier: text("tier", { enum: ["gold", "platinum"] }).notNull(),
    period: text("period", { enum: ["monthly", "annual"] }).notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: text("status", { enum: ["active", "cancelled"] }).notNull().default("active"),
    paymentId: uuid("payment_id"),
    createdAt: createdAt(),
  },
  (t) => [index("guest_membership_customer").on(t.customerId, t.endsAt)],
);

/** Complete Points. A guest's balance is the sum of their lines, by kind; never stored. */
export const walletLedger = pgTable(
  "wallet_ledger",
  {
    id: id(),
    customerId: uuid("customer_id").notNull().references(() => customer.id),
    /** paid = bought at face value (any item); bonus = given free (never alcohol) */
    kind: text("kind", { enum: ["paid", "bonus"] }).notNull(),
    delta: integer("delta").notNull(),
    reason: text("reason", { enum: ["purchase", "purchase_bonus", "tier_monthly", "redeem", "reversal", "refund", "adjustment"] }).notNull(),
    venueId: uuid("venue_id"),
    orderId: uuid("order_id"),
    paymentId: uuid("payment_id"),
    /** makes each grant or spend happen once (e.g. tier_monthly:{membership}:{month}) */
    refKey: text("ref_key").notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [index("wallet_ledger_customer").on(t.customerId), index("wallet_ledger_venue").on(t.venueId, t.createdAt)],
);

/** Payments to Complete itself (memberships, points), through Complete's own merchant account. */
export const completePayment = pgTable("complete_payment", {
  id: id(),
  customerId: uuid("customer_id").notNull().references(() => customer.id),
  kind: text("kind", { enum: ["tier", "points"] }).notNull(),
  amountCents: integer("amount_cents").notNull(),
  meta: jsonb("meta").notNull().$type<{ tier?: "gold" | "platinum"; period?: "monthly" | "annual"; cents?: number }>(),
  status: text("status", { enum: ["pending_payment", "paid", "cancelled", "refunded"] }).notNull().default("pending_payment"),
  provider: text("provider").notNull(),
  providerOrderId: text("provider_order_id").unique(),
  providerToken: text("provider_token"),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** A venue paying Complete's monthly invoice by card, through Complete's own merchant account. Settled once, on the verified notification. */
export const invoicePayment = pgTable("invoice_payment", {
  id: id(),
  invoiceId: uuid("invoice_id").notNull().references(() => billingInvoice.id),
  amountCents: integer("amount_cents").notNull(),
  status: text("status", { enum: ["pending_payment", "paid", "cancelled"] }).notNull().default("pending_payment"),
  provider: text("provider").notNull(),
  providerOrderId: text("provider_order_id").unique(),
  providerToken: text("provider_token"),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------- sponsorship

/** A sponsor's placements in the app, e.g. Drumhierny Woodland Hideaway as the wedding partner. */
export const sponsorship = pgTable("sponsorship", {
  id: id(),
  slug: text("slug").notNull().unique(),
  sponsorVenueId: uuid("sponsor_venue_id").notNull().references(() => venue.id),
  title: text("title").notNull(),
  headline: text("headline").notNull(),
  body: text("body").notNull(),
  ctaLabel: text("cta_label").notNull().default("Enquire"),
  /** the sponsor's offer shown to Platinum members */
  platinumPerk: text("platinum_perk").notNull().default(""),
  /** where it shows: landing, hub, venue (every venue page), platinum */
  placements: jsonb("placements").notNull().default([]).$type<string[]>(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  /** what the sponsor pays Complete a month, for the operator's records */
  feeCents: integer("fee_cents").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

/** Daily counts per placement, for the sponsor's report. No personal data. */
export const sponsorStat = pgTable(
  "sponsor_stat",
  {
    id: id(),
    sponsorshipId: uuid("sponsorship_id").notNull().references(() => sponsorship.id),
    date: date("date").notNull(),
    placement: text("placement").notNull(),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    leads: integer("leads").notNull().default(0),
  },
  (t) => [uniqueIndex("sponsor_stat_day").on(t.sponsorshipId, t.date, t.placement)],
);

/** A wedding (or other) enquiry for the sponsor, sent only with the person's consent. The sponsor venue's data. */
export const sponsorLead = pgTable(
  "sponsor_lead",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    sponsorshipId: uuid("sponsorship_id").notNull().references(() => sponsorship.id),
    customerId: uuid("customer_id"),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull().default(""),
    eventDate: date("event_date"),
    guests: integer("guests"),
    message: text("message").notNull().default(""),
    consentAt: timestamp("consent_at", { withTimezone: true }).notNull(),
    status: text("status", { enum: ["new", "contacted", "booked", "closed"] }).notNull().default("new"),
    createdAt: createdAt(),
  },
  (t) => [index("sponsor_lead_venue").on(t.venueId, t.createdAt)],
);

// ---------------------------------------------------------------- Complete Books

/** A bill that never passes through the app (rent, power, repairs, licences). Everything else is booked automatically. */
export const booksBill = pgTable(
  "books_bill",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    date: date("date").notNull(),
    supplier: text("supplier").notNull(),
    /** an account code from the fixed chart (e.g. 6400 light, heat and power) */
    account: text("account").notNull(),
    netCents: integer("net_cents").notNull(),
    vatRate: text("vat_rate").notNull().default("23"),
    vatCents: integer("vat_cents").notNull().default(0),
    paidAt: date("paid_at"),
    /** the bank line that paid it (its journal books the payment) */
    paidLineId: uuid("paid_line_id"),
    /** equipment and fit-out: written off over this many months (a fixed asset) */
    lifeMonths: integer("life_months"),
    /** a staff member's expense claim: owed to them, not a supplier */
    claimStaffId: uuid("claim_staff_id"),
    /** the receipt photo (asset path), if one was read */
    receipt: text("receipt"),
    /** the business unit it's tracked to (Bar, Kitchen, Rooms…) */
    unit: text("unit"),
    /** a digital receipt: the purchase at another business on Complete that created this bill */
    sourceOrderId: uuid("source_order_id"),
    receiptData: jsonb("receipt_data"),
    dueDate: date("due_date"),
    note: text("note").notNull().default(""),
    staffId: uuid("staff_id"),
    createdAt: createdAt(),
  },
  (t) => [index("books_bill_venue_date").on(t.venueId, t.date)],
);

/** A VAT period marked as filed on ROS, with the figures as filed (later changes show as a difference). */
export const booksPeriod = pgTable(
  "books_period",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    periodKey: text("period_key").notNull(),
    filed: jsonb("filed").notNull().$type<{ T1: number; T2: number; T3: number; T4: number }>(),
    filedAt: timestamp("filed_at", { withTimezone: true }).notNull().defaultNow(),
    staffId: uuid("staff_id"),
  },
  (t) => [uniqueIndex("books_period_unique").on(t.venueId, t.periodKey)],
);

/** A bank account the venue's money moves through: Revolut Business (API feed), myPOS account, Alunafi or another bank (statements). */
export const bankAccount = pgTable(
  "bank_account",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    kind: text("kind", { enum: ["revolut_business", "mypos", "alunafi", "other"] }).notNull(),
    name: text("name").notNull(),
    /** the account's own IBAN (for paying wages from it by SEPA file) */
    iban: text("iban"),
    lastImportAt: timestamp("last_import_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("bank_account_kind").on(t.venueId, t.kind)],
);

/** A line on a bank statement, and how it was reconciled (the journal is built from `how`). */
export const bankLine = pgTable(
  "bank_line",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    bankAccountId: uuid("bank_account_id").notNull().references(() => bankAccount.id),
    externalId: text("external_id").notNull(),
    date: date("date").notNull(),
    amountCents: integer("amount_cents").notNull(),
    description: text("description").notNull().default(""),
    status: text("status", { enum: ["open", "reconciled", "pair"] }).notNull().default("open"),
    how: jsonb("how").$type<Record<string, unknown> | null>(),
    /** what it settled: payout:mypos:2026-11-27, bill:{id}, invoice:{id}, wages:{run}, revenue:{run}, transfer:{line} */
    matchRef: text("match_ref"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("bank_line_ext").on(t.bankAccountId, t.externalId), index("bank_line_venue").on(t.venueId, t.status, t.date), index("bank_line_match").on(t.venueId, t.matchRef)],
);

/** "Lines that mention ESB go to light, heat and power at 13.5%." */
export const bankRule = pgTable("bank_rule", {
  id: id(),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id),
  contains: text("contains").notNull(),
  account: text("account").notNull(),
  vatRate: text("vat_rate").notNull().default("23"),
  createdAt: createdAt(),
});

/** A sales invoice for a function, a wedding balance or a corporate account. */
export const booksInvoice = pgTable(
  "books_invoice",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    number: text("number").notNull(),
    customer: text("customer").notNull(),
    email: text("email").notNull().default(""),
    date: date("date").notNull(),
    dueDate: date("due_date").notNull(),
    lines: jsonb("lines").notNull().$type<{ description: string; netCents: number; vatRate: number }[]>(),
    totalCents: integer("total_cents").notNull(),
    /** invoice, a quote (no accounting until accepted) or a credit note (reduces what's owed) */
    kind: text("kind", { enum: ["invoice", "quote", "credit"] }).notNull().default("invoice"),
    status: text("status", { enum: ["sent", "paid", "void", "accepted"] }).notNull().default("sent"),
    /** repeat every N months (rent recharges, a company's monthly account) */
    repeatMonths: integer("repeat_months"),
    nextDate: date("next_date"),
    /** secret for the customer's "pay online" link */
    payToken: text("pay_token"),
    remindersSent: integer("reminders_sent").notNull().default(0),
    paidAt: date("paid_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("books_invoice_number").on(t.venueId, t.number)],
);

/** An accountant's journal, or the opening balances when a venue moves to Complete Books. */
export const booksJournal = pgTable("books_journal", {
  id: id(),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id),
  date: date("date").notNull(),
  memo: text("memo").notNull().default(""),
  lines: jsonb("lines").notNull().$type<{ account: string; amount: number }[]>(),
  opening: boolean("opening").notNull().default(false),
  staffId: uuid("staff_id"),
  createdAt: createdAt(),
});

/** A pay run's totals from the venue's payroll software (BrightPay, Thesaurus, Sage…). */
export const payrollRun = pgTable(
  "payroll_run",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    provider: text("provider").notNull(),
    /** draft until a manager approves it (Complete payroll); entered runs are final */
    status: text("status", { enum: ["draft", "final"] }).notNull().default("final"),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    payDate: date("pay_date").notNull(),
    grossCents: integer("gross_cents").notNull(),
    tipsCents: integer("tips_cents").notNull().default(0),
    employerPrsiCents: integer("employer_prsi_cents").notNull(),
    payeCents: integer("paye_cents").notNull(),
    uscCents: integer("usc_cents").notNull(),
    employeePrsiCents: integer("employee_prsi_cents").notNull(),
    otherDeductionsCents: integer("other_deductions_cents").notNull().default(0),
    netCents: integer("net_cents").notNull(),
    staffId: uuid("staff_id"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("payroll_run_period").on(t.venueId, t.periodEnd)],
);

/** An employee's pay set-up for Complete payroll: frequency, their RPN figures, and where net pay goes. */
export const employeePay = pgTable(
  "employee_pay",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    staffId: uuid("staff_id").notNull().references(() => staffUser.id),
    frequency: text("frequency", { enum: ["weekly", "fortnightly", "monthly"] }).notNull().default("weekly"),
    rpn: jsonb("rpn").notNull(),
    /** IBAN for net pay, encrypted; never shown again in full */
    ibanEnc: text("iban_enc"),
    ibanLast4: text("iban_last4"),
    /** the employment ID Revenue knows them by (on the RPN); no PPS numbers are stored */
    employmentId: text("employment_id").notNull().default(""),
    /** pay before joining (from their previous employer's figures), for the cumulative basis */
    priorYtd: jsonb("prior_ytd"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("employee_pay_staff").on(t.venueId, t.staffId)],
);

/** One employee's payslip in a pay run. */
export const payslip = pgTable(
  "payslip",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    runId: uuid("run_id").notNull().references(() => payrollRun.id),
    staffId: uuid("staff_id").notNull(),
    name: text("name").notNull(),
    period: integer("period").notNull(),
    minutes: integer("minutes").notNull().default(0),
    grossCents: integer("gross_cents").notNull(),
    tipsCents: integer("tips_cents").notNull().default(0),
    payeCents: integer("paye_cents").notNull(),
    uscCents: integer("usc_cents").notNull(),
    employeePrsiCents: integer("employee_prsi_cents").notNull(),
    employerPrsiCents: integer("employer_prsi_cents").notNull(),
    netCents: integer("net_cents").notNull(),
    ytd: jsonb("ytd").notNull(),
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("payslip_run_staff").on(t.runId, t.staffId)],
);

/** A monthly budget per profit-and-loss account. */
export const booksBudget = pgTable(
  "books_budget",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    account: text("account").notNull(),
    monthlyCents: integer("monthly_cents").notNull(),
  },
  (t) => [uniqueIndex("books_budget_account").on(t.venueId, t.account)],
);

/** Someone who buys for a business: their purchases at other venues on Complete go straight into its Books. */
export const spendLink = pgTable(
  "spend_link",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    customerId: uuid("customer_id").notNull().references(() => customer.id),
    /** the team member, if they're staff (own-money purchases become their expense claim) */
    staffId: uuid("staff_id"),
    label: text("label").notNull(),
    paidWith: text("paid_with", { enum: ["company_card", "own_money"] }).notNull().default("company_card"),
    defaultUnit: text("default_unit"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("spend_link_unique").on(t.venueId, t.customerId), index("spend_link_customer").on(t.customerId)],
);

/** An online age check (Veriff or the test provider). Only the outcome is kept: no images, document numbers or selfies. */
export const ageCheck = pgTable(
  "age_check",
  {
    id: id(),
    customerId: uuid("customer_id").notNull().references(() => customer.id),
    provider: text("provider").notNull(),
    sessionRef: text("session_ref").notNull().unique(),
    status: text("status", { enum: ["pending", "passed", "failed"] }).notNull().default("pending"),
    reason: text("reason"),
    createdAt: createdAt(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [index("age_check_customer").on(t.customerId)],
);

// ---------------------------------------------------------------- food safety and training

/** Something whose temperature is checked: a fridge, freezer, probe for cooking, hot hold, deliveries. */
export const safetyPoint = pgTable(
  "safety_point",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    name: text("name").notNull(),
    kind: text("kind", { enum: ["fridge", "freezer", "cook", "reheat", "hot_hold", "cooling", "delivery"] }).notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("safety_point_venue").on(t.venueId)],
);

/** One temperature reading or one opening/closing checklist. Out of range or not ticked needs an action. */
export const safetyLog = pgTable(
  "safety_log",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    /** The venue's local trading date. */
    date: date("date", { mode: "string" }).notNull(),
    pointId: uuid("point_id").references(() => safetyPoint.id),
    checklist: text("checklist", { enum: ["opening", "closing", "fire"] }),
    tempTenths: integer("temp_tenths"),
    item: text("item"),
    ok: boolean("ok").notNull(),
    missed: jsonb("missed").$type<string[]>(),
    action: text("action"),
    staffId: uuid("staff_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("safety_log_venue_date").on(t.venueId, t.date)],
);

/** The fire safety register and health and safety file: periodic tests, drills and service visits. */
export const safetyRegister = pgTable(
  "safety_register",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    kind: text("kind").notNull(),
    /** the venue's local date it was done */
    date: date("date", { mode: "string" }).notNull(),
    ok: boolean("ok").notNull(),
    /** fire drills: how long the evacuation took */
    seconds: integer("seconds"),
    /** where or who, e.g. "call point 3, bar" or the engineer's company */
    note: text("note").notNull().default(""),
    action: text("action"),
    staffId: uuid("staff_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("safety_register_venue").on(t.venueId, t.kind, t.date)],
);

/** A course passed on Complete or a certificate from elsewhere (name and dates only, no files). */
export const trainingRecord = pgTable(
  "training_record",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    staffId: uuid("staff_id").notNull(),
    course: text("course").notNull(),
    source: text("source", { enum: ["complete", "external"] }).notNull(),
    score: integer("score"),
    passedOn: date("passed_on", { mode: "string" }).notNull(),
    expiresOn: date("expires_on", { mode: "string" }),
    recordedBy: uuid("recorded_by"),
    createdAt: createdAt(),
  },
  (t) => [index("training_record_staff").on(t.venueId, t.staffId)],
);

// ---------------------------------------------------------------- people (hiring, contracts, leave, noticeboard)

export const jobPost = pgTable(
  "job_post",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    title: text("title").notNull(),
    hours: text("hours").notNull().default(""),
    pay: text("pay").notNull().default(""),
    about: text("about").notNull().default(""),
    open: boolean("open").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("job_post_venue").on(t.venueId)],
);

/** An application from the public jobs page. Unsuccessful ones are deleted after 6 months. */
export const jobApplication = pgTable(
  "job_application",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    postId: uuid("post_id").notNull().references(() => jobPost.id),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    availability: text("availability").notNull().default(""),
    note: text("note").notNull().default(""),
    stage: text("stage", { enum: ["new", "interview", "offer", "hired", "declined"] }).notNull().default("new"),
    staffId: uuid("staff_id"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("job_application_venue").on(t.venueId, t.stage)],
);

/** A written statement of terms, issued by a manager and signed by typing a name. The text is kept as signed. */
export const staffContract = pgTable(
  "staff_contract",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    staffId: uuid("staff_id").notNull().references(() => staffUser.id),
    terms: jsonb("terms").notNull(),
    text: text("text").notNull(),
    issuedBy: uuid("issued_by").notNull(),
    issuedAt: createdAt(),
    signedName: text("signed_name"),
    signedAt: timestamp("signed_at", { withTimezone: true }),
  },
  (t) => [index("staff_contract_staff").on(t.staffId)],
);

/** HR facts per person: right to work (type and expiry only, never documents) and an emergency contact. */
export const staffHr = pgTable("staff_hr", {
  staffId: uuid("staff_id").primaryKey().references(() => staffUser.id),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id),
  rightToWork: text("right_to_work"),
  rtwExpires: date("rtw_expires", { mode: "string" }),
  rtwCheckedBy: uuid("rtw_checked_by"),
  emergencyContact: text("emergency_contact"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const leaveRequest = pgTable(
  "leave_request",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    staffId: uuid("staff_id").notNull().references(() => staffUser.id),
    kind: text("kind", { enum: ["annual", "sick", "unpaid", "other"] }).notNull(),
    fromDate: date("from_date", { mode: "string" }).notNull(),
    toDate: date("to_date", { mode: "string" }).notNull(),
    days: integer("days").notNull(),
    note: text("note").notNull().default(""),
    status: text("status", { enum: ["pending", "approved", "declined", "cancelled"] }).notNull().default("pending"),
    decidedBy: uuid("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("leave_request_venue").on(t.venueId, t.status)],
);

/** The team noticeboard: notices, must-reads (acknowledged by each person) and shout-outs. */
export const teamPost = pgTable(
  "team_post",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    authorId: uuid("author_id").notNull().references(() => staffUser.id),
    kind: text("kind", { enum: ["notice", "must_read", "shoutout"] }).notNull(),
    toStaffId: uuid("to_staff_id"),
    title: text("title").notNull().default(""),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("team_post_venue").on(t.venueId, t.createdAt)],
);

export const teamPostRead = pgTable(
  "team_post_read",
  {
    postId: uuid("post_id").notNull().references(() => teamPost.id, { onDelete: "cascade" }),
    staffId: uuid("staff_id").notNull().references(() => staffUser.id),
    tenantId: tenantId(),
    readAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.staffId] })],
);

// ---------------------------------------------------------------- maintenance (fix, plan, track, comply)

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/** A place things break: Gents, Cellar, Room 4, Beer garden. Each has a QR code for reporting. */
export const fixLocation = pgTable(
  "fix_location",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    name: text("name").notNull(),
    code: text("code").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("fix_location_code").on(t.venueId, t.code)],
);

/** A planned maintenance job on a schedule; its tasks are created a week before each due date. */
export const fixPlan = pgTable(
  "fix_plan",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    locationId: uuid("location_id").references(() => fixLocation.id),
    title: text("title").notNull(),
    every: text("every", { enum: ["week", "month", "quarter", "half", "year"] }).notNull(),
    startOn: date("start_on", { mode: "string" }).notNull(),
    /** a photo or note is needed to close it (inspections, services) */
    proof: boolean("proof").notNull().default(false),
    contractor: text("contractor").notNull().default(""),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("fix_plan_venue").on(t.venueId)],
);

export const fixTask = pgTable(
  "fix_task",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    locationId: uuid("location_id").references(() => fixLocation.id),
    planId: uuid("plan_id").references(() => fixPlan.id),
    dueOn: date("due_on", { mode: "string" }),
    title: text("title").notNull(),
    note: text("note").notNull().default(""),
    priority: text("priority", { enum: ["urgent", "normal", "low"] }).notNull().default("normal"),
    status: text("status", { enum: ["open", "doing", "done"] }).notNull().default("open"),
    reportedBy: uuid("reported_by"),
    reporterName: text("reporter_name").notNull().default(""),
    assignedTo: uuid("assigned_to"),
    contractor: text("contractor").notNull().default(""),
    /** a link for a contractor to update this task without an account (SHA-256 stored) */
    contractorTokenHash: text("contractor_token_hash"),
    contractorTokenExpires: timestamp("contractor_token_expires", { withTimezone: true }),
    doneAt: timestamp("done_at", { withTimezone: true }),
    doneBy: text("done_by").notNull().default(""),
    doneNote: text("done_note").notNull().default(""),
    /** set when the task came from another system ("snapfix:{uuid}"); that system stays the source of its status */
    externalId: text("external_id"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("fix_task_venue").on(t.venueId, t.status), uniqueIndex("fix_task_plan_due").on(t.planId, t.dueOn), index("fix_task_token").on(t.contractorTokenHash), uniqueIndex("fix_task_external").on(t.venueId, t.externalId)],
);

/** Before and after photos, shrunk in the browser. Pruned 18 months after the task is done. */
export const fixPhoto = pgTable(
  "fix_photo",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    taskId: uuid("task_id").notNull().references(() => fixTask.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["before", "after"] }).notNull(),
    mime: text("mime").notNull(),
    data: bytea("data").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("fix_photo_task").on(t.taskId)],
);

/**
 * An open shift (no one yet: anyone can claim it) or a swap (someone offers their rota shift). A claim
 * waits for a manager; approving it writes the rota.
 */
export const shiftOffer = pgTable(
  "shift_offer",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    kind: text("kind", { enum: ["open", "swap"] }).notNull(),
    rotaShiftId: uuid("rota_shift_id").references(() => rotaShift.id, { onDelete: "cascade" }),
    fromStaffId: uuid("from_staff_id"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    role: text("role", { enum: ["bar", "floor", "kitchen", "manager", "other"] }).notNull().default("bar"),
    note: text("note").notNull().default(""),
    claimedBy: uuid("claimed_by"),
    status: text("status", { enum: ["open", "claimed", "approved", "declined", "cancelled"] }).notNull().default("open"),
    decidedBy: uuid("decided_by"),
    createdAt: createdAt(),
  },
  (t) => [index("shift_offer_venue").on(t.venueId, t.status)],
);

// ---------------------------------------------------------------- know-how: SOPs and quality audits

export const sop = pgTable(
  "sop",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    title: text("title").notNull(),
    category: text("category").notNull().default("other"),
    body: text("body").notNull(),
    /** quiz questions, the right answer first ({q, options, answer: 0}) */
    quiz: jsonb("quiz").$type<{ q: string; options: string[]; answer: number }[]>().notNull().default([]),
    /** bumped on each edit; everyone reads (and passes) the current version */
    version: integer("version").notNull().default(1),
    mustRead: boolean("must_read").notNull().default(true),
    active: boolean("active").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index("sop_venue").on(t.venueId)],
);

export const sopRead = pgTable(
  "sop_read",
  {
    sopId: uuid("sop_id").notNull().references(() => sop.id, { onDelete: "cascade" }),
    staffId: uuid("staff_id").notNull().references(() => staffUser.id),
    version: integer("version").notNull(),
    tenantId: tenantId(),
    score: integer("score"),
    readAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.sopId, t.staffId, t.version] })],
);

/** A quality audit / inspection form: weighted items, some critical. */
export const auditTemplate = pgTable("audit_template", {
  id: id(),
  tenantId: tenantId(),
  venueId: uuid("venue_id").notNull().references(() => venue.id),
  name: text("name").notNull(),
  items: jsonb("items").$type<{ text: string; weight: 1 | 2 | 3; critical: boolean }[]>().notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const auditRun = pgTable(
  "audit_run",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    templateId: uuid("template_id").notNull().references(() => auditTemplate.id),
    staffId: uuid("staff_id").notNull(),
    /** the items as they were, with each answer and note */
    answers: jsonb("answers").$type<{ text: string; weight: number; critical: boolean; answer: "yes" | "no" | "na"; note: string }[]>().notNull(),
    score: integer("score").notNull(),
    passed: boolean("passed").notNull(),
    notes: text("notes").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [index("audit_run_venue").on(t.venueId, t.createdAt)],
);

// ---------------------------------------------------------------- guest experience: feedback, reviews, complaints, campaigns

export const guestFeedback = pgTable(
  "guest_feedback",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    orderId: uuid("order_id"),
    customerId: uuid("customer_id"),
    rating: integer("rating").notNull(),
    nps: integer("nps"),
    comment: text("comment").notNull().default(""),
    /** for anonymous feedback (QR), only if the guest chose to leave it */
    contact: text("contact").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [index("guest_feedback_venue").on(t.venueId, t.createdAt), uniqueIndex("guest_feedback_order").on(t.orderId)],
);

export const review = pgTable(
  "review",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    source: text("source", { enum: ["google", "tripadvisor", "booking", "facebook", "other"] }).notNull(),
    externalId: text("external_id").notNull(),
    rating: integer("rating").notNull(),
    text: text("text").notNull().default(""),
    author: text("author").notNull().default(""),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull(),
    reply: text("reply"),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    replyBy: uuid("reply_by"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("review_external").on(t.venueId, t.source, t.externalId), index("review_venue").on(t.venueId, t.postedAt)],
);

export const complaint = pgTable(
  "complaint",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    source: text("source", { enum: ["in_person", "phone", "email", "feedback", "review", "social"] }).notNull(),
    category: text("category").notNull(),
    severity: text("severity", { enum: ["high", "normal"] }).notNull().default("normal"),
    summary: text("summary").notNull(),
    detail: text("detail").notNull().default(""),
    guestName: text("guest_name").notNull().default(""),
    contact: text("contact").notNull().default(""),
    customerId: uuid("customer_id"),
    orderId: uuid("order_id"),
    feedbackId: uuid("feedback_id"),
    reviewId: uuid("review_id"),
    status: text("status", { enum: ["open", "in_progress", "resolved"] }).notNull().default("open"),
    ownerId: uuid("owner_id"),
    loggedBy: uuid("logged_by"),
    firstResponseAt: timestamp("first_response_at", { withTimezone: true }),
    resolution: text("resolution").notNull().default(""),
    gesture: text("gesture").notNull().default("none"),
    gestureCents: integer("gesture_cents").notNull().default(0),
    rootCause: text("root_cause").notNull().default(""),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("complaint_venue").on(t.venueId, t.status), uniqueIndex("complaint_feedback").on(t.feedbackId), uniqueIndex("complaint_review").on(t.reviewId)],
);

export const campaign = pgTable(
  "campaign",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    name: text("name").notNull(),
    segment: text("segment").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    status: text("status", { enum: ["draft", "sent"] }).notNull().default("draft"),
    recipients: integer("recipients").notNull().default(0),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("campaign_venue").on(t.venueId)],
);

// ---------------------------------------------------------------- Pro QR wizard

/** A dynamic QR code: prints /q/{code}, which redirects to `target` (changeable later) and counts scans. */
export const qrLink = pgTable(
  "qr_link",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    code: text("code").notNull().unique(),
    label: text("label").notNull(),
    purpose: text("purpose").notNull(),
    target: text("target").notNull(),
    colour: text("colour").notNull().default("#111111"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("qr_link_venue").on(t.venueId)],
);

/** Scan counts per code per day: no device, location or personal data. */
export const qrScan = pgTable(
  "qr_scan",
  {
    qrId: uuid("qr_id").notNull().references(() => qrLink.id, { onDelete: "cascade" }),
    tenantId: tenantId(),
    date: date("date", { mode: "string" }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.qrId, t.date] })],
);

// ---------------------------------------------------------------- team chat

/** A channel (Everyone, Bar, Kitchen…) or a direct/group message (`dmKey` = sorted member ids). */
export const chatChannel = pgTable(
  "chat_channel",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    kind: text("kind", { enum: ["channel", "dm"] }).notNull(),
    key: text("key"),
    name: text("name").notNull().default(""),
    about: text("about").notNull().default(""),
    managersOnly: boolean("managers_only").notNull().default(false),
    dmKey: text("dm_key"),
    archived: boolean("archived").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("chat_channel_key").on(t.venueId, t.key), uniqueIndex("chat_channel_dm").on(t.venueId, t.dmKey)],
);

/** Who's in a direct message, and where everyone is up to in every conversation. */
export const chatMember = pgTable(
  "chat_member",
  {
    channelId: uuid("channel_id").notNull().references(() => chatChannel.id, { onDelete: "cascade" }),
    staffId: uuid("staff_id").notNull().references(() => staffUser.id),
    tenantId: tenantId(),
    /** members of a DM; for channels a row exists only to remember lastReadAt */
    member: boolean("member").notNull().default(false),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.channelId, t.staffId] })],
);

export const chatMessage = pgTable(
  "chat_message",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    channelId: uuid("channel_id").notNull().references(() => chatChannel.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull().references(() => staffUser.id),
    /** a reply in a thread */
    parentId: uuid("parent_id"),
    body: text("body").notNull(),
    mentions: jsonb("mentions").$type<string[]>().notNull().default([]),
    here: boolean("here").notNull().default(false),
    kind: text("kind", { enum: ["text", "call"] }).notNull().default("text"),
    photoMime: text("photo_mime"),
    photo: bytea("photo"),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("chat_message_channel").on(t.channelId, t.createdAt), index("chat_message_parent").on(t.parentId)],
);

export const chatReaction = pgTable(
  "chat_reaction",
  {
    messageId: uuid("message_id").notNull().references(() => chatMessage.id, { onDelete: "cascade" }),
    staffId: uuid("staff_id").notNull().references(() => staffUser.id),
    tenantId: tenantId(),
    emoji: text("emoji").notNull(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.staffId, t.emoji] })],
);

// ---------------------------------------------------------------- employee files and function sheets

/** A document on a person's file: uploaded by HR or the employee. Never ID or permit copies. */
export const staffDocument = pgTable(
  "staff_document",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    staffId: uuid("staff_id").notNull().references(() => staffUser.id),
    category: text("category").notNull(),
    title: text("title").notNull(),
    fileName: text("file_name").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    data: bytea("data").notNull(),
    expiresOn: date("expires_on", { mode: "string" }),
    /** HR asks the employee to read and acknowledge it (e.g. a policy or a new contract) */
    needsAck: boolean("needs_ack").notNull().default(false),
    ackAt: timestamp("ack_at", { withTimezone: true }),
    uploadedBy: uuid("uploaded_by").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("staff_document_staff").on(t.venueId, t.staffId)],
);

/** HR signing off an employee's SOP, course or document: who checked it and when. */
export const hrSignoff = pgTable(
  "hr_signoff",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    staffId: uuid("staff_id").notNull().references(() => staffUser.id),
    kind: text("kind", { enum: ["sop", "course", "document"] }).notNull(),
    /** the SOP id + version, the course key, or the document id */
    ref: text("ref").notNull(),
    signedOffBy: uuid("signed_off_by").notNull(),
    note: text("note").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("hr_signoff_once").on(t.staffId, t.kind, t.ref)],
);

/** A wedding or corporate function sheet, shared with the staff rostered across it. */
export const functionSheet = pgTable(
  "function_sheet",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    kind: text("kind", { enum: ["wedding", "corporate", "private", "other"] }).notNull(),
    title: text("title").notNull(),
    client: text("client").notNull().default(""),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    guests: integer("guests").notNull().default(0),
    location: text("location").notNull().default(""),
    /** running order, menu, room set-up, notes */
    details: text("details").notNull().default(""),
    dietary: text("dietary").notNull().default(""),
    fileName: text("file_name"),
    mime: text("mime"),
    data: bytea("data"),
    extraStaff: jsonb("extra_staff").$type<string[]>().notNull().default([]),
    /** bumped on each edit; staff confirm they've read the current version */
    version: integer("version").notNull().default(1),
    cancelled: boolean("cancelled").notNull().default(false),
    createdBy: uuid("created_by").notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("function_sheet_venue").on(t.venueId, t.startsAt)],
);

export const functionRead = pgTable(
  "function_read",
  {
    functionId: uuid("function_id").notNull().references(() => functionSheet.id, { onDelete: "cascade" }),
    staffId: uuid("staff_id").notNull().references(() => staffUser.id),
    version: integer("version").notNull(),
    tenantId: tenantId(),
    readAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.functionId, t.staffId, t.version] })],
);

// ---------------------------------------------------------------- daily spin

/** One free spin per membership per venue-local day; the prize is the ledger line written with it. */
export const dailySpin = pgTable(
  "daily_spin",
  {
    membershipId: uuid("membership_id").notNull().references(() => membership.id),
    date: date("date", { mode: "string" }).notNull(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    points: integer("points").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.membershipId, t.date] })],
);

// ---------------------------------------------------------------- hotel operations (rooms, housekeeping, front desk)

export const room = pgTable(
  "room",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    name: text("name").notNull(),
    area: text("area").notNull().default(""),
    roomType: text("room_type").notNull().default(""),
    /** cleaning effort, for balancing housekeepers' work (a standard room is 10) */
    credits: integer("credits").notNull().default(10),
    hkStatus: text("hk_status", { enum: ["dirty", "cleaning", "clean", "inspected", "out_of_order"] }).notNull().default("inspected"),
    occupied: boolean("occupied").notNull().default(false),
    note: text("note").notNull().default(""),
    active: boolean("active").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("room_name").on(t.venueId, t.name)],
);

/** A stay in a room (entered at the front desk, or later from the PMS). Guest names are cleared 90 days after check-out. */
export const stay = pgTable(
  "stay",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    roomId: uuid("room_id").notNull().references(() => room.id),
    guestName: text("guest_name").notNull().default(""),
    arrival: date("arrival", { mode: "string" }).notNull(),
    departure: date("departure", { mode: "string" }).notNull(),
    adults: integer("adults").notNull().default(2),
    note: text("note").notNull().default(""),
    status: text("status", { enum: ["booked", "in_house", "checked_out", "cancelled"] }).notNull().default("booked"),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }),
    checkedOutAt: timestamp("checked_out_at", { withTimezone: true }),
    /** where the booking came from: entered at the desk, or synced from the hotel's PMS (Mews) */
    source: text("source", { enum: ["manual", "mews"] }).notNull().default("manual"),
    /** the PMS reservation id, for idempotent syncing */
    externalId: text("external_id"),
    createdAt: createdAt(),
  },
  (t) => [index("stay_venue_dates").on(t.venueId, t.arrival, t.departure), uniqueIndex("stay_external").on(t.venueId, t.source, t.externalId)],
);

export const hkTask = pgTable(
  "hk_task",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    roomId: uuid("room_id").notNull().references(() => room.id),
    date: date("date", { mode: "string" }).notNull(),
    kind: text("kind", { enum: ["departure", "stayover", "clean", "inspect"] }).notNull(),
    credits: integer("credits").notNull(),
    priority: integer("priority").notNull().default(2),
    assignedTo: uuid("assigned_to"),
    status: text("status", { enum: ["todo", "cleaning", "done", "inspected", "failed"] }).notNull().default("todo"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    doneAt: timestamp("done_at", { withTimezone: true }),
    inspectedBy: uuid("inspected_by"),
    note: text("note").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("hk_task_room_day").on(t.roomId, t.date, t.kind)],
);

export const guestRequest = pgTable(
  "guest_request",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    roomId: uuid("room_id").notNull().references(() => room.id),
    type: text("type").notNull(),
    note: text("note").notNull().default(""),
    status: text("status", { enum: ["open", "done"] }).notNull().default("open"),
    createdBy: uuid("created_by"),
    doneBy: uuid("done_by"),
    doneAt: timestamp("done_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("guest_request_venue").on(t.venueId, t.status)],
);

export const lostItem = pgTable(
  "lost_item",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    description: text("description").notNull(),
    foundWhere: text("found_where").notNull().default(""),
    roomId: uuid("room_id"),
    foundBy: uuid("found_by").notNull(),
    status: text("status", { enum: ["stored", "returned", "disposed"] }).notNull().default("stored"),
    outcome: text("outcome").notNull().default(""),
    createdAt: createdAt(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [index("lost_item_venue").on(t.venueId, t.status)],
);

// ---------------------------------------------------------------- marketing hub (rules in core/marketing.ts)

/** One plan per venue: monthly ad budget and the split by channel and by goal (whole percentages adding to 100). */
export const marketingPlan = pgTable("marketing_plan", {
  venueId: uuid("venue_id").primaryKey().references(() => venue.id),
  tenantId: tenantId(),
  budgetCents: integer("budget_cents").notNull().default(500000),
  channels: jsonb("channels").notNull().$type<Record<string, number>>(),
  goals: jsonb("goals").notNull().$type<Record<string, number>>(),
  autoRebalance: boolean("auto_rebalance").notNull().default(true),
  targetYear: integer("target_year").notNull().default(2027),
  targetMultiple: integer("target_multiple").notNull().default(5),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Spend and revenue credited to a channel for one week (entered, or read from the ad platforms once connected). */
export const marketingSpend = pgTable(
  "marketing_spend",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    weekStart: date("week_start", { mode: "string" }).notNull(),
    channel: text("channel").notNull(),
    spendCents: integer("spend_cents").notNull(),
    revenueCents: integer("revenue_cents").notNull().default(0),
    source: text("source").notNull().default("entered"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("marketing_spend_week").on(t.venueId, t.weekStart, t.channel)],
);

/** Partners who send bookings for commission: golf clubs, agencies, planners. Their code is used in Mews, Trybe and vouchers. */
export const marketingPartner = pgTable(
  "marketing_partner",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    name: text("name").notNull(),
    type: text("type").notNull(),
    code: text("code").notNull(),
    stage: text("stage").notNull().default("contacted"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("marketing_partner_code").on(t.venueId, t.code)],
);

/** Every change to the plan, partner or rebalance, with who made it (null for the weekly job). */
export const marketingLog = pgTable(
  "marketing_log",
  {
    id: id(),
    tenantId: tenantId(),
    venueId: uuid("venue_id").notNull().references(() => venue.id),
    staffId: uuid("staff_id"),
    text: text("text").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("marketing_log_venue").on(t.venueId, t.createdAt)],
);

/**
 * Features a venue switches on as it needs them. Ordering, the till, bar and kitchen screens, the menu,
 * team, reports, settings and integrations are always there. A venue that has never chosen (null) has
 * everything on (the pilots); a new venue starts with the essentials and Books.
 */
export const FEATURES = {
  books: { name: "Books", about: "Accounts, VAT, bank and sales invoices, kept for you" },
  payroll: { name: "Payroll", about: "Pay runs from clock-ins, payslips, PAYE/USC/PRSI" },
  stock: { name: "Stock and waste", about: "Stock levels, deliveries, waste, recipes, menu planner" },
  rota: { name: "Rota", about: "Shifts, availability, working-time checks" },
  events: { name: "What's on", about: "Music, quizzes, sport, bookings for events" },
  social: { name: "Social", about: "Posts to Facebook, Instagram, Google; community and enquiries" },
  songs: { name: "Song requests", about: "Guests request (and pay for) songs; the bar queues them" },
  parties: { name: "Parties", about: "Party packages with deposits" },
  spending: { name: "Business spending", about: "Receipts: digital from Complete, photos from elsewhere" },
  controls: { name: "Venue controls", about: "Lights, heating and music from the staff screens" },
  safety: { name: "Food safety and training", about: "Temperature logs, opening and closing checks, staff courses and certificates" },
  people: { name: "HR", about: "Hiring, contracts, right to work, leave, team noticeboard" },
  maintenance: { name: "Maintenance", about: "Snap a fault, QR reporting, contractors, planned jobs" },
  knowhow: { name: "SOPs and audits", about: "Your own procedures with quizzes, and quality inspections" },
  experience: { name: "Guest experience", about: "Feedback and NPS, reviews inbox, complaints, email campaigns" },
  chat: { name: "Team chat", about: "Channels, direct messages, threads, photos and calls for staff" },
  functions: { name: "Functions", about: "Wedding and corporate function sheets, shared with the staff rostered on them" },
  spin: { name: "Daily spin", about: "Members get one free spin a day for 5 to 100 points (about 14 points a spin on average)" },
  rooms: { name: "Rooms and housekeeping", about: "Hotels: front desk, room status, housekeeping plan and inspection, guest requests, lost property" },
  groups: { name: "Crews and leaderboards", about: "Group chat, bill splitting, leaderboards for guests" },
} as const;
export type Feature = keyof typeof FEATURES;
/** The same areas as the back office, for the Settings list. */
export const FEATURE_GROUPS: [string, Feature[]][] = [
  ["Money", ["books", "payroll", "spending"]],
  ["Menu & stock", ["stock"]],
  ["People", ["rota", "people", "chat"]],
  ["Operations", ["rooms", "functions", "safety", "maintenance", "knowhow", "controls"]],
  ["Guests", ["spin", "experience", "events", "social", "songs", "parties", "groups"]],
];
export const ALL_FEATURES = Object.keys(FEATURES) as Feature[];
export const STARTER_FEATURES: Feature[] = ["books"];

export const featureOn = (features: string[] | null | undefined, f: Feature) => features == null || features.includes(f);

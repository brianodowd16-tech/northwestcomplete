// ---------------------------------------------------------------
// Services, memberships, prices and booking rules. The website, the
// booking flow and the payment server all read from this file. Amounts
// are charged by the server from this list, never from the browser.
//
// Services
//   payNow  – amount (EUR) paid online when booking.
//   kind    – 'full' (paid in full) or 'deposit' (balance on collection).
//   from    – optional starting price shown for deposit services.
//   group   – which daily capacity the booking uses (see CAPACITY).
//
// Memberships (billed monthly to the card saved at sign-up)
//   monthly  – EUR per month for one car (see planPrice for more cars and annual billing).
//   includes – services included each month per car: { serviceId: count }.
// ---------------------------------------------------------------
export const SERVICES = [
  { id: 'mechanical',  name: 'Servicing and repairs',  blurb: 'Services, brakes, clutches, timing belts, suspension.', kind: 'deposit', payNow: 120, group: 'workshop' },
  { id: 'diagnostics', name: 'Diagnostics',            blurb: 'Fault code reading and fault finding.',                 kind: 'full',    payNow: 300, group: 'workshop' },
  { id: 'tyres',       name: 'Tyres',                  blurb: 'Supply and fit, balancing, puncture repair.',           kind: 'deposit', payNow: 120, group: 'workshop' },
  { id: 'remap',       name: 'ECU remapping',          blurb: 'Stage 1, Stage 2 and economy maps.',                    kind: 'deposit', payNow: 300, group: 'workshop' },
  { id: 'vrt',         name: 'Pre-VRT check',          blurb: 'Inspection before the VRT or before you buy.',          kind: 'full',    payNow: 360, group: 'workshop' },
  { id: 'mini-valet',  name: 'Mini valet',             blurb: 'Hand wash, wheels, interior hoover.',                   kind: 'full',    payNow: 240, group: 'valet' },
  { id: 'full-valet',  name: 'Full valet',             blurb: 'Clay bar, shampoo, wax, trims.',                        kind: 'full',    payNow: 720, group: 'valet' },
  { id: 'correction',  name: 'Paint correction and ceramic', blurb: 'Machine polish and ceramic coating.',             kind: 'deposit', payNow: 300, from: 1800, group: 'valet' },
];

export const PLANS = [
  { id: 'signature', name: 'Signature', monthly: 390,  includes: { 'mini-valet': 2 } },
  { id: 'concierge', name: 'Concierge', monthly: 690,  includes: { 'full-valet': 1, 'mini-valet': 1 }, featured: true },
  { id: 'complete',  name: 'Complete',  monthly: 1190, includes: { 'full-valet': 1, 'mini-valet': 2, diagnostics: 1 } },
];

// ---------- Bespoke membership pricing ----------
export const MAX_CARS = 4;              // more cars: priced on request
export const EXTRA_CAR_SHARE = 0.6;     // each extra car costs 60% of the plan price
export const ANNUAL_MONTHS = 10;        // annual billing: 12 months for the price of 10
export const FRIEND_FIRST_DISCOUNT = 0.5;            // a friend's first month is half price
export const REFERRER_REWARD = { 'full-valet': 1 };  // the member who invited them gets this, once

const round10 = n => Math.round(n / 10) * 10;

/**
 * Price of a membership. Returns { monthly, charge, recurring, interval, includes }:
 * monthly – effective monthly price; charge – first payment; recurring – each
 * renewal; interval – 'month' | 'year'; includes – services per month.
 */
export function planPrice(plan, { cars = 1, billing = 'month', invited = false } = {}) {
  const monthly = round10(plan.monthly * (1 + EXTRA_CAR_SHARE * (cars - 1)));
  const annual = billing === 'year';
  const recurring = annual ? monthly * ANNUAL_MONTHS : monthly;
  const discount = invited ? round10(monthly * FRIEND_FIRST_DISCOUNT) : 0;
  const includes = Object.fromEntries(Object.entries(plan.includes).map(([id, n]) => [id, n * cars]));
  return { monthly, charge: recurring - discount, recurring, interval: annual ? 'year' : 'month', includes, discount };
}

export const CURRENCY = 'EUR';

// Bookings each day can take, per group.
export const CAPACITY = { workshop: 4, valet: 3 };

// Earliest bookable day (1 = tomorrow) and how far ahead customers can book.
export const LEAD_DAYS = 1;
export const WINDOW_DAYS = 21;

// Drop-off time shown to customers.
export const DROP_OFF = '8:00';

// Failed monthly payments are retried this many times, this many days apart.
export const RENEWAL_RETRIES = 3;
export const RENEWAL_RETRY_DAYS = 3;

export const findService = id => SERVICES.find(s => s.id === id);
export const findPlan = id => PLANS.find(p => p.id === id);

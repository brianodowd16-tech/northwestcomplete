// ---------------------------------------------------------------
// Services and online prices – the single source of truth.
//
// The website, the booking form and the payment server all read from
// this file, so a price changed here changes everywhere. Amounts are
// charged by the server from this list, never from the browser.
//
//   payNow  – amount (EUR) taken online when the customer books.
//             0 = no online payment, the booking is sent as an enquiry.
//   kind    – 'deposit' (balance paid on collection) or 'full'.
//   from    – optional "from" price shown on the website (deposit services).
//   blurb   – one line shown in the price list.  hidden – booking form only.
//
// !! PLACEHOLDER PRICES – set your real prices before going live !!
// ---------------------------------------------------------------
export const SERVICES = [
  { id: 'mechanical',  name: 'Servicing & repairs',      blurb: 'Services, brakes, clutches, timing belts, suspension – all makes.', kind: 'deposit', payNow: 20 },
  { id: 'diagnostics', name: 'Diagnostics',              blurb: 'Warning light on? We find the fault fast.',                         kind: 'full',    payNow: 50 },
  { id: 'tyres',       name: 'Tyres',                    blurb: 'Supplied & fitted, balancing, puncture repairs.',                    kind: 'deposit', payNow: 20 },
  { id: 'remap',       name: 'ECU remapping',            blurb: 'Stage 1, Stage 2 & economy maps. Original file always saved.',       kind: 'deposit', payNow: 50 },
  { id: 'mini-valet',  name: 'Mini valet',               blurb: 'Hand wash, wheels, interior hoover & wipe-down.',                    kind: 'full',    payNow: 40 },
  { id: 'full-valet',  name: 'Full valet',               blurb: 'Inside & out: clay bar, shampoo, wax and trims.',                   kind: 'full',    payNow: 120 },
  { id: 'correction',  name: 'Paint correction & ceramic', blurb: 'Machine polish to remove swirls, plus ceramic protection.',       kind: 'deposit', payNow: 50, from: 300 },
  { id: 'nct',         name: 'NCT prep / pre-purchase check', blurb: 'We check it over and fix issues before the test or the sale.', kind: 'full',    payNow: 60 },
  { id: 'other',       name: 'Something else',           blurb: '',                                                                   kind: 'deposit', payNow: 0, hidden: true },
];

export const CURRENCY = 'EUR';

// true = customers may choose "pay on collection" instead of paying online when booking.
export const ALLOW_PAY_LATER = true;

// Limits for "Pay a bill" (customer enters the amount from their invoice).
export const INVOICE_MIN = 1;
export const INVOICE_MAX = 5000;

export const findService = id => SERVICES.find(s => s.id === id);

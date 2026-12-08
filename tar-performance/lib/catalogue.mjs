// ---------------------------------------------------------------
// Services, prices and booking rules. The website, the booking flow and
// the payment server all read from this file. Amounts are charged by the
// server from this list, never from the browser.
//
//   payNow  – amount (EUR) paid online when booking.
//   kind    – 'full' (paid in full) or 'deposit' (balance paid on collection).
//   from    – optional starting price shown for deposit services.
//   group   – which daily capacity the booking uses (see CAPACITY).
// ---------------------------------------------------------------
export const SERVICES = [
  { id: 'mechanical',  name: 'Servicing and repairs',  blurb: 'Services, brakes, clutches, timing belts, suspension.', kind: 'deposit', payNow: 40,  group: 'workshop' },
  { id: 'diagnostics', name: 'Diagnostics',            blurb: 'Fault code reading and fault finding.',                 kind: 'full',    payNow: 100, group: 'workshop' },
  { id: 'tyres',       name: 'Tyres',                  blurb: 'Supply and fit, balancing, puncture repair.',           kind: 'deposit', payNow: 40,  group: 'workshop' },
  { id: 'remap',       name: 'ECU remapping',          blurb: 'Stage 1, Stage 2 and economy maps.',                    kind: 'deposit', payNow: 100, group: 'workshop' },
  { id: 'nct',         name: 'Pre-NCT check',          blurb: 'Inspection before the test or before you buy.',         kind: 'full',    payNow: 120, group: 'workshop' },
  { id: 'mini-valet',  name: 'Mini valet',             blurb: 'Hand wash, wheels, interior hoover.',                   kind: 'full',    payNow: 80,  group: 'valet' },
  { id: 'full-valet',  name: 'Full valet',             blurb: 'Clay bar, shampoo, wax, trims.',                        kind: 'full',    payNow: 240, group: 'valet' },
  { id: 'correction',  name: 'Paint correction and ceramic', blurb: 'Machine polish and ceramic coating.',             kind: 'deposit', payNow: 100, from: 600, group: 'valet' },
];

export const CURRENCY = 'EUR';

// Bookings each day can take, per group.
export const CAPACITY = { workshop: 4, valet: 3 };

// Earliest bookable day (1 = tomorrow) and how far ahead customers can book.
export const LEAD_DAYS = 1;
export const WINDOW_DAYS = 21;

// Drop-off time shown to customers.
export const DROP_OFF = '9:00';

export const findService = id => SERVICES.find(s => s.id === id);

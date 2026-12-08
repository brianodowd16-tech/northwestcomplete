// ---------------------------------------------------------------
// Business details. Edit here; every page updates on the next build.
// Phone, email, address and site URL are placeholders.
// ---------------------------------------------------------------
export const BUSINESS = {
  name: 'Complete Performance',
  legalName: 'Complete Performance Ltd',
  siteUrl: process.env.SITE_URL || process.env.URL || 'https://www.completeperformance.mt',
  orderPrefix: 'CP',                     // start of every payment reference
  timeZone: 'Europe/Malta',

  phoneDisplay: '+356 0000 0000',
  phoneIntl: '+35600000000',
  email: 'concierge@completeperformance.mt',

  street: 'Address line',
  town: 'Malta',
  county: '',
  postcode: '',
  country: 'MT',
  geo: { lat: 35.8989, lng: 14.5146 },   // approximate – set to the workshop's exact spot

  hours: [
    { days: 'Mon–Fri', schema: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], opens: '08:00', closes: '17:00' },
    { days: 'Sat', schema: ['Saturday'], opens: '08:00', closes: '13:00' },
  ],
  closedNote: 'Sun closed',
  // Malta public holidays: no bookings on these days (YYYY-MM-DD).
  closedDates: ['2026-12-08', '2026-12-13', '2026-12-25', '2027-01-01', '2027-02-10', '2027-03-19', '2027-03-26', '2027-03-31'],

  areaServed: ['Malta', 'Gozo'],
  social: [],
};

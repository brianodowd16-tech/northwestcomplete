// ---------------------------------------------------------------
// Business details. Edit here; every page updates on the next build.
// Phone, email, Eircode and site URL are placeholders.
// ---------------------------------------------------------------
export const BUSINESS = {
  name: 'TAR Performance',
  legalName: 'TAR Performance',          // registered business / company name (shown on Terms page)
  siteUrl: process.env.SITE_URL || process.env.URL || 'https://www.tarperformance.ie',

  phoneDisplay: '000 000 0000',
  phoneIntl: '+353000000000',
  whatsapp: '353000000000',              // international format, no + or spaces
  email: 'info@tarperformance.ie',

  street: 'Teelesh',
  town: 'Carrick-on-Shannon',
  county: 'Co. Leitrim',
  eircode: '',                           // e.g. N41 XXXX – helps Google Maps & SEO
  geo: { lat: 53.9469, lng: -8.0900 },   // approximate – fine-tune to the workshop's exact spot

  // Opening hours: shown on the site and given to Google.
  hours: [
    { days: 'Mon–Fri', schema: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], opens: '09:00', closes: '18:00' },
    { days: 'Sat', schema: ['Saturday'], opens: '09:00', closes: '14:00' },
  ],
  closedNote: 'Sun closed',
  closedDates: ['2026-12-25', '2026-12-26', '2027-01-01'],   // holidays: no bookings on these days (YYYY-MM-DD)

  areaServed: ['Carrick-on-Shannon', 'Leitrim', 'Roscommon', 'Boyle', 'Drumshanbo', 'Mohill', 'Dromod', 'Ballinamore'],
  social: [],                            // e.g. ['https://www.facebook.com/tarperformance', 'https://www.instagram.com/tarperformance']
};

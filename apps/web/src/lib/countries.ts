/** Where an organization can be. */
export const COUNTRIES = [
  'FR',
  'BE',
  'CH',
  'LU',
  'MA',
  'TN',
  'DZ',
  'SN',
  'CI',
  'CA',
  'US',
  'GB',
  'IE',
  'DE',
  'AT',
  'NL',
  'ES',
  'PT',
  'IT',
  'PL',
  'CZ',
  'RO',
  'GR',
  'SE',
  'NO',
  'DK',
  'FI',
  'AU',
  'NZ',
  'IN',
  'SG',
  'AE',
  'IL',
  'ZA',
  'BR',
  'MX',
];

/** The clock of a computer says where it is better than its language, often left in English. */
const ZONES: Record<string, string> = {
  'Europe/Paris': 'FR',
  'Europe/Brussels': 'BE',
  'Europe/Zurich': 'CH',
  'Europe/Luxembourg': 'LU',
  'Africa/Casablanca': 'MA',
  'Africa/Tunis': 'TN',
  'Africa/Algiers': 'DZ',
  'Africa/Dakar': 'SN',
  'Africa/Abidjan': 'CI',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Montreal': 'CA',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'Europe/London': 'GB',
  'Europe/Dublin': 'IE',
  'Europe/Berlin': 'DE',
  'Europe/Vienna': 'AT',
  'Europe/Amsterdam': 'NL',
  'Europe/Madrid': 'ES',
  'Europe/Lisbon': 'PT',
  'Europe/Rome': 'IT',
  'Europe/Warsaw': 'PL',
  'Europe/Prague': 'CZ',
  'Europe/Bucharest': 'RO',
  'Europe/Athens': 'GR',
  'Europe/Stockholm': 'SE',
  'Europe/Oslo': 'NO',
  'Europe/Copenhagen': 'DK',
  'Europe/Helsinki': 'FI',
  'Australia/Sydney': 'AU',
  'Australia/Melbourne': 'AU',
  'Pacific/Auckland': 'NZ',
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'Asia/Singapore': 'SG',
  'Asia/Dubai': 'AE',
  'Asia/Jerusalem': 'IL',
  'Africa/Johannesburg': 'ZA',
  'America/Sao_Paulo': 'BR',
  'America/Mexico_City': 'MX',
};

/** The clocks of a country, among those that this browser knows. */
export const zonesOf = (country: string, known: readonly string[] = Intl.supportedValuesOf('timeZone')) =>
  Object.keys(ZONES).filter((zone) => ZONES[zone] === country && known.includes(zone));

/**
 * The clocks to propose when the one in use does not fit the country. `changed`: the person has just chosen this
 * country. Without it, a clock that is not in our list may well be right.
 */
export function betterZones(country: string, zone: string, changed: boolean): string[] {
  if (ZONES[zone] === country || (!ZONES[zone] && !changed)) return [];
  return zonesOf(country);
}

/** A first guess, that the person can change. */
export function likelyCountry(zone: string, languages: readonly string[]): string {
  const spoken = languages
    .map((tag) => tag.split('-')[1]?.toUpperCase())
    .find((c) => c && COUNTRIES.includes(c));
  return ZONES[zone] ?? spoken ?? 'FR';
}

import { type CountryCode, parsePhoneNumberFromString } from 'libphonenumber-js';

/** Returns the E.164 form, or null when the input cannot be a phone number. */
export function toE164(input: string, country = 'FR'): string | null {
  const parsed = parsePhoneNumberFromString(input, country as CountryCode);
  return parsed?.isPossible() ? parsed.number : null;
}

export function formatPhone(e164: string, homeCountry = 'FR'): string {
  const parsed = parsePhoneNumberFromString(e164);
  if (!parsed) return e164;
  return parsed.country === homeCountry ? parsed.formatNational() : parsed.formatInternational();
}

export function phoneCountry(e164: string): string | null {
  return parsePhoneNumberFromString(e164)?.country ?? null;
}

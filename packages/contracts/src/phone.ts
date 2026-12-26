import {
  AsYouType,
  type CountryCode,
  getCountries,
  getCountryCallingCode,
  getExampleNumber,
  isSupportedCountry,
  parsePhoneNumberFromString,
} from 'libphonenumber-js';
import examples from 'libphonenumber-js/mobile/examples';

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

/** "+33", or nothing for a country we do not know. */
export const callingCode = (country: string) =>
  isSupportedCountry(country) ? `+${getCountryCallingCode(country)}` : '';

export const phoneCountries = (): string[] => getCountries();

/**
 * What a person is typing, in the country they chose. A number that starts with + or 00 carries its own country,
 * and wins. Several countries share +1 or +44: the chosen one stays when it is one of them.
 */
export function readPhone(typed: string, chosen: string): { country: string; e164: string | null } {
  const text = typed.trim().replace(/^00/, '+');
  const e164 = toE164(text, chosen);
  if (!text.startsWith('+')) return { country: chosen, e164 };
  const code = callingCode(chosen);
  const own = parsePhoneNumberFromString(text);
  const country = own?.country ?? (code && own && `+${own.countryCallingCode}` === code ? chosen : null);
  return { country: country ?? chosen, e164 };
}

/**
 * Whether the country knows such a number. `toE164` is less strict: a digit short can still be "possible". New ranges
 * are missing here for a while, so this is a doubt and never a refusal.
 */
export const isLikelyPhone = (e164: string) => !!parsePhoneNumberFromString(e164)?.isValid();

/** Digits pressed one by one, spaced as people of this country write them. */
export const typePhone = (typed: string, country: string) =>
  new AsYouType(country as CountryCode).input(typed) || typed;

/** The number as it is written inside its own country: what goes next to a country that is already chosen. */
export const nationalPhone = (e164: string) => parsePhoneNumberFromString(e164)?.formatNational() ?? e164;

/** A mobile number that could be of this country, for the examples on screen. */
export const examplePhone = (country: string): string =>
  (isSupportedCountry(country) && getExampleNumber(country, examples)?.number) || '+33612345678';

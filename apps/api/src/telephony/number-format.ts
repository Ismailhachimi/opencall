import { type ConnectSipInput, toE164 } from '@opencall/contracts';
import { getCountryCallingCode, isSupportedCountry, parsePhoneNumberFromString } from 'libphonenumber-js';

export type NumberFormat = ConnectSipInput['numberFormat'];

/**
 * Reads a number the way a carrier wrote it: +33..., 0033..., 33... or 0X..., with the country of our own number.
 * Null when it is not a phone number, for instance a hidden caller.
 */
export function fromCarrier(written: string, country = 'FR'): string | null {
  // LiveKit puts a + before everything, so +0612345678 is 0612345678.
  const number = written.replace(/[^\d+]/g, '').replace(/^\+0/, '0');
  if (number.startsWith('+') || number.startsWith('0')) {
    return toE164(number.startsWith('00') ? `+${number.slice(2)}` : number, country);
  }
  const abroad = parsePhoneNumberFromString(`+${number}`);
  return abroad?.isValid() ? abroad.number : toE164(number, country);
}

/** Writes a number the way a carrier wants it. `country` is where the line is. */
export function toCarrier(e164: string, format: NumberFormat, country = 'FR'): string {
  if (format === 'e164') return e164;
  const parsed = parsePhoneNumberFromString(e164);
  const home = isSupportedCountry(country) && getCountryCallingCode(country);
  if (format === 'national' && parsed && parsed.countryCallingCode === home) {
    return parsed.formatNational().replace(/\D/g, '');
  }
  return `00${e164.slice(1)}`;
}

/** All the ways a carrier may write one of our numbers when it sends a call to it. */
export function spellings(e164: string, country: string, national: boolean): string[] {
  const formats: NumberFormat[] = national ? ['e164', '00', 'national'] : ['e164', '00'];
  return formats.map((format) => toCarrier(e164, format, country));
}

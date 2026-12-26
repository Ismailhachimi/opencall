'use client';
import { countryName } from '@/lib/format';
import { useLanguage } from '@/lib/i18n';

/** Countries by name, for a `<Select>`. */
export function CountryOptions({ codes }: { codes: Iterable<string> }) {
  const { language } = useLanguage();
  return [...new Set(codes)]
    .map((code) => [code, countryName(code, language)] as const)
    .sort(([, a], [, b]) => a.localeCompare(b, language))
    .map(([code, name]) => (
      <option key={code} value={code}>
        {name}
      </option>
    ));
}

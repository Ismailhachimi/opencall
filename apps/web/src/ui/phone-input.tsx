'use client';
import {
  callingCode,
  examplePhone,
  nationalPhone,
  phoneCountries,
  phoneCountry,
  readPhone,
  toE164,
} from '@opencall/contracts';
import { ChevronDown } from 'lucide-react';
import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react';
import { countryName } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';

/** "FR +33", and the whole list of countries behind it. */
export function CountryPicker({
  value,
  onChange,
  className = '',
}: {
  value: string;
  onChange: (country: string) => void;
  className?: string;
}) {
  const t = useT();
  const { language } = useLanguage();
  const home = useMe().data?.workspace?.country;
  const countries = useMemo(
    () =>
      phoneCountries()
        .map((code) => ({ code, name: countryName(code, language) }))
        .sort((a, b) => a.name.localeCompare(b.name, language)),
    [language],
  );
  const option = (code: string, name: string, key = code) => (
    <option key={key} value={code}>
      {name} ({callingCode(code)})
    </option>
  );
  return (
    <span
      className={`num relative flex shrink-0 items-center gap-1 rounded-md pl-2.5 pr-1.5 text-ink hover:bg-well has-focus-visible:outline-2 has-focus-visible:outline-ink ${className}`}
    >
      <span aria-hidden>
        <span className="font-semibold">{value}</span> {callingCode(value)}
      </span>
      <ChevronDown size={14} aria-hidden />
      <select
        aria-label={t('Country of the number', 'Pays du numéro')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 w-full cursor-pointer opacity-0"
      >
        {home && home !== value && option(home, countryName(home, language), 'home')}
        {countries.map(({ code, name }) => option(code, name))}
      </select>
    </span>
  );
}

/**
 * One phone number and its country. Gives back the E.164 form as soon as the number is whole, and until then what is
 * written: never a number read in the wrong country.
 */
export function PhoneInput({
  value,
  onChange,
  ...props
}: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & {
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const home = useMe().data?.workspace?.country ?? 'FR';
  const field = useRef<HTMLInputElement>(null);
  const read = (given: string) =>
    toE164(given, home) && given.startsWith('+')
      ? { country: phoneCountry(given) ?? home, text: nationalPhone(given), sent: given }
      : { country: home, text: given, sent: given };
  const [{ country, text, sent }, setState] = useState(() => read(value));
  const [left, setLeft] = useState(false);
  // Another number was put here by the page, not by the keyboard.
  if (value !== sent) setState(read(value));
  const write = (typed: string, chosen: string) => {
    const now = readPhone(typed, chosen);
    const given = now.e164 ?? typed;
    setState({ country: now.country, text: typed, sent: given });
    onChange(given);
  };
  const wrong =
    text.trim() && !readPhone(text, country).e164
      ? t(
          `This is not a whole number for ${countryName(country, language)}.`,
          `Numéro incomplet pour ce pays (${countryName(country, language)}).`,
        )
      : '';
  useEffect(() => field.current?.setCustomValidity(wrong), [wrong]);
  return (
    <div className="min-w-0 flex-1">
      <div className="flex h-8 rounded-md border border-field bg-paper has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-1 has-[input:focus-visible]:outline-ink max-lg:h-11">
        <CountryPicker value={country} onChange={(chosen) => write(text, chosen)} />
        <input
          {...props}
          ref={field}
          type="tel"
          autoComplete="off"
          maxLength={40}
          placeholder={nationalPhone(examplePhone(country))}
          value={text}
          onChange={(e) => write(e.target.value, country)}
          onBlur={() => {
            setLeft(true);
            const { e164 } = readPhone(text, country);
            if (e164) setState({ country, text: nationalPhone(e164), sent });
          }}
          aria-invalid={left && !!wrong}
          className="num w-full min-w-0 rounded-r-md border-l border-rule bg-transparent px-2.5 outline-none placeholder:text-faint"
        />
      </div>
      {left && wrong && (
        <p role="alert" className="mt-1 text-sm text-stop">
          {wrong}
        </p>
      )}
    </div>
  );
}

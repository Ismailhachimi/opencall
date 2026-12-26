'use client';
import type { ModelPrice, ModelTask } from '@opencall/contracts';
import { useT } from '@/lib/i18n';
import { Input } from '@/ui/kit';

/** `0,15` and `0.15` are the same price. */
export const amount = (typed: string) => Number(typed.replace(',', '.'));

export const priceFrom = (task: ModelTask, { input, output }: Typed): ModelPrice =>
  task === 'speech'
    ? { minute: amount(input) }
    : task === 'voice'
      ? { thousand: amount(input) }
      : { input: amount(input), output: amount(output) };

interface Typed {
  input: string;
  /** Only for texts, which have two prices. */
  output: string;
}

/** The price of a model that we do not know, as its service writes it. */
export function PriceFields({
  task,
  value,
  onChange,
}: {
  task: ModelTask;
  value: Typed;
  onChange: (value: Partial<Typed>) => void;
}) {
  const t = useT();
  const fields: [keyof Typed, string][] =
    task === 'speech'
      ? [['input', t('$ per minute of sound', '$ par minute de son')]]
      : task === 'voice'
        ? [['input', t('$ per 1,000 characters', '$ pour 1 000 caractères')]]
        : [
            ['input', t('$ per million tokens read', '$ par million de jetons lus')],
            ['output', t('$ per million tokens written', '$ par million de jetons écrits')],
          ];
  return (
    <fieldset>
      <legend className="mb-1.5 font-semibold">{t('Its price', 'Son prix')}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {fields.map(([key, label]) => (
          <span key={key} className="flex items-center gap-2">
            <Input
              aria-label={label}
              required
              inputMode="decimal"
              pattern="\d+([.,]\d+)?"
              className="num w-24!"
              value={value[key]}
              onChange={(e) => onChange({ [key]: e.target.value })}
            />
            <span aria-hidden>{label}</span>
          </span>
        ))}
      </div>
      <p className="mt-1 text-sm text-soft">
        {t(
          'On the price page of the service. Used to respect your limit.',
          'Sur la page des prix du service. Sert à respecter votre limite.',
        )}
      </p>
    </fieldset>
  );
}

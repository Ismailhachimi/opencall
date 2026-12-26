'use client';
import { type BusinessHours } from '@opencall/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { localeOf, useLanguage, useT } from '@/lib/i18n';
import { IconButton, Input, Switch } from '@/ui/kit';

const DAYS = ['1', '2', '3', '4', '5', '6', '7'] as const;
const OFFICE: BusinessHours = Object.fromEntries(DAYS.slice(0, 5).map((d) => [d, [['09:00', '18:00']]]));

/** `null` means always open. */
export function OpeningHours({
  value,
  onChange,
}: {
  value: BusinessHours | null;
  onChange: (value: BusinessHours | null) => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const dayName = (d: string) =>
    new Date(2026, 0, 4 + Number(d)).toLocaleDateString(localeOf(language), { weekday: 'long' });
  const setDay = (d: (typeof DAYS)[number], ranges: [string, string][]) =>
    onChange({ ...value, [d]: ranges });
  return (
    <>
      <Switch
        label={t('Always open', 'Toujours ouvert')}
        checked={!value}
        onChange={(on) => onChange(on ? null : OFFICE)}
      />
      {value && (
        <ul className="grid gap-1.5">
          {DAYS.map((d) => {
            const ranges = value[d] ?? [];
            return (
              <li key={d} className="flex min-h-10 flex-wrap items-center gap-2">
                <span className="w-24 first-letter:uppercase">{dayName(d)}</span>
                {!ranges.length && <span className="text-soft">{t('Closed', 'Fermé')}</span>}
                {ranges.map(([from, to], i) => (
                  <span key={i} className="flex items-center gap-1">
                    {[from, to].map((time, side) => (
                      <Input
                        key={side}
                        type="time"
                        required
                        aria-label={`${dayName(d)} ${side ? t('until', 'jusqu’à') : t('from', 'de')}`}
                        className="num w-28!"
                        value={time}
                        onChange={(e) =>
                          setDay(
                            d,
                            ranges.map((r, j) =>
                              j === i ? (side ? [r[0], e.target.value] : [e.target.value, r[1]]) : r,
                            ),
                          )
                        }
                      />
                    ))}
                    <IconButton
                      label={t('Remove', 'Retirer')}
                      onClick={() =>
                        setDay(
                          d,
                          ranges.filter((_, j) => j !== i),
                        )
                      }
                    >
                      <Trash2 size={16} />
                    </IconButton>
                  </span>
                ))}
                {ranges.length < 4 && (
                  <IconButton
                    label={t(`Add hours on ${dayName(d)}`, `Ajouter une plage ${dayName(d)}`)}
                    onClick={() =>
                      setDay(d, [...ranges, ranges.length ? ['19:00', '20:00'] : ['09:00', '18:00']])
                    }
                  >
                    <Plus size={16} />
                  </IconButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

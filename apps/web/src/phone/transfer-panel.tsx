'use client';
import type { MemberView, TransferMode } from '@opencall/contracts';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { isNamed } from '@/lib/names';
import { useMe, useMembers, usePresenceNames } from '@/lib/queries';
import { Button, moveInGroup, PresenceDot, SearchField } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { run } from './run';
import { transfer, usePhone } from './store';

/** One line per colleague, free ones first. Nothing in the bar moves while it is open. */
export function TransferPanel({ onDone }: { onDone: () => void }) {
  const t = useT();
  const { data: me } = useMe();
  const { data: members = [], isPending } = useMembers();
  const busy = usePhone((s) => s.busy);
  const presence = usePresenceNames();
  const [search, setSearch] = useState('');
  const free = (p: keyof typeof presence) => p === 'available' || p === 'after_call' || p === 'away';
  const others = members
    .filter((m) => m.id !== me?.member?.id)
    .sort((a, b) => Number(free(b.presence)) - Number(free(a.presence)) || a.name.localeCompare(b.name));
  const shown = others.filter((m) => isNamed(m.name, search));
  const go = ({ id, name }: MemberView, mode: TransferMode) =>
    run(async () => {
      await transfer(id, mode);
      onDone();
      if (mode === 'blind') toast(t(`The call rings for ${name}`, `L’appel sonne chez ${name}`));
    });
  if (!isPending && !others.length) {
    return (
      <p className="p-4 text-soft">
        {t('Nobody else in your organization yet.', 'Personne d’autre dans votre organisation.')}
      </p>
    );
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the arrows go from the field to the buttons
    <div onKeyDown={(e) => moveInGroup(e, '[data-stop]')}>
      <div className="p-3">
        <SearchField
          data-stop
          value={search}
          onChange={setSearch}
          label={t('Colleague', 'Collègue')}
          onKeyDown={(e) => {
            const first = shown.find((m) => free(m.presence));
            if (e.key === 'Enter' && search && first) go(first, 'warm');
          }}
        />
      </div>
      <ul className="max-h-72 overflow-y-auto border-t border-ink">
        {shown.map((m) => (
          <li
            key={m.id}
            className="flex min-h-11 items-center gap-2 border-b border-rule px-3 last:border-0 max-lg:min-h-14"
          >
            <PresenceDot presence={m.presence} />
            {/* On a small screen the state goes under the name, which keeps its whole width. */}
            <span className="flex min-w-0 flex-1 max-lg:flex-col lg:items-center lg:gap-2">
              <span className={`truncate ${free(m.presence) ? 'font-semibold' : 'text-soft'}`}>{m.name}</span>
              <span className="whitespace-nowrap text-sm text-soft lg:ml-auto">{presence[m.presence]}</span>
            </span>
            {free(m.presence) && (
              <>
                <Button
                  size="sm"
                  data-stop
                  disabled={busy}
                  aria-label={t(`Talk first, ${m.name}`, `Parler d’abord, ${m.name}`)}
                  onClick={() => go(m, 'warm')}
                >
                  {t('Talk first', 'Parler d’abord')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  data-stop
                  disabled={busy}
                  aria-label={t(`Send now, ${m.name}`, `Envoyer, ${m.name}`)}
                  onClick={() => go(m, 'blind')}
                >
                  {t('Send now', 'Envoyer')}
                </Button>
              </>
            )}
          </li>
        ))}
        {!isPending && !shown.length && (
          <li className="px-3 py-3 text-soft">{t('Nobody by that name', 'Personne de ce nom')}</li>
        )}
      </ul>
    </div>
  );
}

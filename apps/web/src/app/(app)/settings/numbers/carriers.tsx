'use client';
import { type ConnectionView, examplePhone, formatPhone, nationalPhone } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { type T, useT } from '@/lib/i18n';
import { useCan, useMe } from '@/lib/queries';
import { Button, IconButton } from '@/ui/kit';
import { Confirm, ListHead, Refusal } from '../parts';

/** The simulator is ours, so its name follows the language. The others have the name they were given. */
export const carrierName = (c: ConnectionView, t: T) =>
  c.kind === 'simulator' ? t('Simulator', 'Simulateur') : c.label;

/** What the carrier answers when we say that we are here. A trunk that does not ask for it says nothing. */
export function registrationText({ registration }: ConnectionView, t: T) {
  if (!registration) return null;
  const { state, code } = registration;
  if (state === 'registered') return { ok: true, text: t('Connected', 'Connecté') };
  if (state === 'pending') return { ok: null, text: t('Connecting…', 'Connexion en cours…') };
  if (state === 'unreachable') {
    return {
      ok: false,
      text: t(
        'The carrier does not answer. Check the server name. We keep trying.',
        'L’opérateur ne répond pas. Vérifiez le nom du serveur. Nous continuons d’essayer.',
      ),
    };
  }
  if (state === 'off') {
    return {
      ok: false,
      text: t(
        'The registration service of this server is not started (profile “register”): no call comes in.',
        'Le service d’inscription de ce serveur n’est pas démarré (profil « register ») : aucun appel n’arrive.',
      ),
    };
  }
  return {
    ok: false,
    text: [401, 403, 404, 407].includes(code ?? 0)
      ? t(
          `The carrier refuses the username or the password (answer ${code}).`,
          `L’opérateur refuse l’identifiant ou le mot de passe (réponse ${code}).`,
        )
      : t(
          `The carrier refuses the connection${code ? ` (answer ${code})` : ''}.`,
          `L’opérateur refuse la connexion${code ? ` (réponse ${code})` : ''}.`,
        ),
  };
}

/** How a carrier writes a number, by example. */
export function numberFormats(country = 'FR') {
  const example = examplePhone(country);
  // Another home than its own: written with its prefix.
  const abroad = formatPhone(example, '');
  return { e164: abroad, '00': abroad.replace('+', '00 '), national: nationalPhone(example) };
}

export function Carriers({ carriers, onConnect }: { carriers: ConnectionView[]; onConnect: () => void }) {
  const t = useT();
  const country = useMe().data?.workspace?.country;
  const owner = useCan('owner');
  const queries = useQueryClient();
  const [leaving, setLeaving] = useState<ConnectionView | null>(null);
  const disconnect = useMutation({
    mutationFn: (id: string) => api(`/connections/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setLeaving(null);
      await queries.invalidateQueries({ queryKey: ['numbers'] });
    },
    meta: { shown: true },
  });
  return (
    <section>
      <ListHead title={t('Carriers', 'Opérateurs')}>
        {owner && (
          <Button variant="secondary" onClick={onConnect}>
            <Plus size={16} />
            {carriers.length
              ? t('Connect another', 'En connecter un autre')
              : t('Connect a carrier', 'Connecter un opérateur')}
          </Button>
        )}
      </ListHead>
      <ul>
        {carriers.map((c) => {
          const state = registrationText(c, t);
          return (
            <li key={c.id} className="flex items-center gap-3 border-b border-rule py-2">
              <span className="grid min-w-0 flex-1 gap-x-4 sm:grid-cols-2">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{carrierName(c, t)}</span>
                  <span className="num block truncate text-sm text-soft">
                    {c.kind === 'simulator'
                      ? t('Pretend calls, on this server only', 'De faux appels, sur ce serveur seulement')
                      : c.detail}
                  </span>
                  {c.numberFormat && c.kind !== 'simulator' && (
                    <span className="num block text-sm text-soft">
                      {t('Numbers written', 'Numéros écrits')} {numberFormats(country)[c.numberFormat]}
                    </span>
                  )}
                </span>
                {state && (
                  <span
                    className={
                      state.ok ? 'text-live' : state.ok === false ? 'font-semibold text-stop' : 'text-soft'
                    }
                  >
                    {state.text}
                  </span>
                )}
              </span>
              {owner && (
                <IconButton
                  label={t(`Disconnect ${carrierName(c, t)}`, `Déconnecter ${carrierName(c, t)}`)}
                  onClick={() => {
                    disconnect.reset();
                    setLeaving(c);
                  }}
                >
                  <Trash2 size={16} />
                </IconButton>
              )}
            </li>
          );
        })}
      </ul>
      <Confirm
        open={!!leaving}
        onClose={() => setLeaving(null)}
        title={
          leaving
            ? t(`Disconnect ${carrierName(leaving, t)}?`, `Déconnecter ${carrierName(leaving, t)} ?`)
            : ''
        }
        action={t('Disconnect', 'Déconnecter')}
        busy={disconnect.isPending}
        onConfirm={() => leaving && disconnect.mutate(leaving.id)}
      >
        <p>
          {t(
            'No call can come in or go out through it any more.',
            'Plus aucun appel ne pourra entrer ni sortir par cet opérateur.',
          )}
        </p>
        <Refusal error={disconnect.error} />
      </Confirm>
    </section>
  );
}

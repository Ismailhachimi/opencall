'use client';
import type { AssistantMode, AssistantView, NumberView } from '@opencall/contracts';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { type T, useT } from '@/lib/i18n';
import { Button, Dialog, Field, Select } from '@/ui/kit';
import { ModeRow, Notice, Section } from '../parts';
import { TryAssistant } from './try-assistant';

/** Who takes over when no phone is answered: the ordinary voicemail, or somebody who asks what they want. */
export function WhenNobodyAnswers({
  number,
  value,
  alwaysOpen,
  voicemail,
  onChange,
}: {
  number: NumberView;
  alwaysOpen: boolean;
  /** Messages are taken on this number. */
  voicemail: boolean;
  value: AssistantMode;
  onChange: (mode: AssistantMode) => void;
}) {
  const t = useT();
  const { data } = useQuery({
    queryKey: ['knowledge', 'assistant'],
    queryFn: () => api<AssistantView>('/assistant'),
  });
  const [trying, setTrying] = useState(false);
  const talks = value !== 'off';
  return (
    <Section title={t('When nobody can answer', 'Quand personne ne peut répondre')}>
      <div className="border-t border-rule">
        <ModeRow
          name="nobody"
          checked={!talks}
          onChange={() => onChange('off')}
          title={t('Take a message', 'Prendre un message')}
        >
          {t('They hear the voicemail below.', 'L’appelant entend la messagerie ci-dessous.')}
        </ModeRow>
        <ModeRow
          name="nobody"
          checked={talks}
          onChange={() => onChange(alwaysOpen ? 'always' : 'closed')}
          title={t('Talk with the caller', 'Parler avec l’appelant')}
        >
          {t(
            'An automatic assistant says that it is one, asks what they want, answers from your pages and writes the request down for you. It never confirms anything. If something is wrong, they hear the voicemail.',
            'Un assistant automatique se présente comme tel, demande ce qu’il faut, répond d’après vos pages et vous note la demande. Il ne confirme jamais rien. En cas de problème, l’appelant entend la messagerie.',
          )}
        </ModeRow>
      </div>
      {talks && (
        <>
          <Field label={t('When', 'À quel moment')}>
            {(id) => (
              <Select id={id} value={value} onChange={(e) => onChange(e.target.value as AssistantMode)}>
                <option value="closed">
                  {t('Only outside opening hours', 'Seulement hors des horaires d’ouverture')}
                </option>
                <option value="always">
                  {t('Also when nobody answers', 'Aussi quand personne ne répond')}
                </option>
              </Select>
            )}
          </Field>
          {alwaysOpen && value === 'closed' && (
            <Notice>
              {t(
                'This number has no opening hours: it is never closed, so callers would never talk with it.',
                'Ce numéro n’a pas d’horaires : il n’est jamais fermé, donc personne ne lui parlerait.',
              )}
            </Notice>
          )}
          {!voicemail && (
            <Notice>
              {t(
                'Turn “Take messages” on below: callers who do not want to talk with it must be able to leave one.',
                'Activez « Prendre des messages » ci-dessous : qui ne veut pas lui parler doit pouvoir laisser un message.',
              )}
            </Notice>
          )}
          {data && <Pages view={data} />}
          {data?.missing ? (
            <Notice>
              <p>
                {missing(data.missing, t)}{' '}
                {t(
                  'Until then, callers hear the voicemail.',
                  'En attendant, l’appelant entend la messagerie.',
                )}
              </p>
              {data.missing !== 'off' && (
                <Link href="/settings/models" className="link">
                  {t('Models and keys', 'Modèles et clés')}
                </Link>
              )}
            </Notice>
          ) : (
            <div>
              <Button variant="secondary" disabled={!data} onClick={() => setTrying(true)}>
                {t('Call it now', 'L’appeler maintenant')}
              </Button>
              <p className="mt-1.5 text-sm text-soft">
                {t(
                  'From this computer, before you save. Nothing is kept.',
                  'Depuis cet ordinateur, avant de valider. Rien n’est gardé.',
                )}
              </p>
            </div>
          )}
          <Dialog
            open={trying}
            onClose={() => setTrying(false)}
            title={t('Talk with it', 'Parler avec l’assistant')}
          >
            <TryAssistant number={number} />
          </Dialog>
        </>
      )}
    </Section>
  );
}

function Pages({ view: { pages, internal, left } }: { view: AssistantView }) {
  const t = useT();
  return (
    <p>
      {pages === 0
        ? t(
            'You have no public page yet: it only takes requests.',
            'Vous n’avez pas encore de page publique : il prend seulement les demandes.',
          )
        : pages === 1
          ? t('It answers from 1 page.', 'Il répond d’après 1 page.')
          : t(`It answers from ${pages} pages.`, `Il répond d’après ${pages} pages.`)}
      {internal > 0 &&
        (internal === 1
          ? t(' 1 is internal and never used.', ' 1 est interne et jamais utilisée.')
          : t(
              ` ${internal} are internal and never used.`,
              ` ${internal} sont internes et jamais utilisées.`,
            ))}
      {left > 0 &&
        t(
          ` ${left} did not fit: shorten your pages.`,
          left === 1
            ? ' 1 n’a pas la place : raccourcissez vos pages.'
            : ` ${left} n’ont pas la place : raccourcissez vos pages.`,
        )}{' '}
      <Link href="/knowledge" className="link whitespace-nowrap">
        {t('Open the pages', 'Voir les pages')}
      </Link>
    </p>
  );
}

const missing = (what: NonNullable<AssistantView['missing']>, t: T) =>
  ({
    off: t(
      'The program that talks with callers is not running. Tell whoever runs this server.',
      'Le programme qui parle avec les appelants est arrêté. Prévenez la personne qui gère ce serveur.',
    ),
    model: t(
      'It needs somebody to think. Add the key of Claude, OpenAI or Mistral, or repair the one you have.',
      'Il lui faut un service pour réfléchir. Ajoutez la clé de Claude, d’OpenAI ou de Mistral, ou réparez la vôtre.',
    ),
    hearing: t(
      'It cannot hear callers yet: only ElevenLabs listens live. Add its key and choose it for the transcription. Whoever runs this server can also start its own transcription.',
      'Il n’entend pas encore les appelants : seul ElevenLabs écoute en direct. Ajoutez sa clé et choisissez-le pour la transcription. La personne qui gère ce serveur peut aussi y lancer la transcription.',
    ),
    money: t('The spending limit of the month is reached.', 'La limite de dépense du mois est atteinte.'),
  })[what];

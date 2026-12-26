'use client';
import type { PrivacyView } from '@opencall/contracts';
import { useState } from 'react';
import { fullDate } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useNumbers } from '@/lib/queries';
import { Button, Check, Dialog, Switch } from '@/ui/kit';
import { CopyText, Refusal, Section } from '../parts';
import { useSavePrivacy } from './save';
import { staffText } from './staff-text';

type Use = 'transcription' | 'summaries' | 'sentiment' | 'coaching';

/** What is made of the recordings: four switches, all off until somebody says that the staff was told. */
export function Uses({ privacy }: { privacy: PrivacyView }) {
  const t = useT();
  const { language } = useLanguage();
  const [starting, setStarting] = useState<Use | null>(null);
  const save = useSavePrivacy(() => setStarting(null));
  const uses: { key: Use; label: string; hint: string }[] = [
    {
      key: 'transcription',
      label: t('Transcription', 'Transcription'),
      hint: t(
        'Recorded calls and voicemails become text that you can search. The notice then tells callers.',
        'Les appels enregistrés et les messages deviennent un texte où l’on peut chercher. L’annonce le dit alors aux appelants.',
      ),
    },
    {
      key: 'summaries',
      label: t('Summaries', 'Résumés'),
      hint: t(
        'A few lines per call, the reason, and what was promised. Anybody on the call can correct them.',
        'Quelques lignes par appel, le motif, et ce qui a été promis. La personne en ligne peut les corriger.',
      ),
    },
    {
      key: 'sentiment',
      label: t('Mood of the customer', 'Humeur du client'),
      hint: t(
        'From the customer’s words only, with the sentence that shows it. Never from the voice, never about your team.',
        'À partir des mots du client, avec la phrase qui le montre. Jamais à partir de la voix, jamais sur votre équipe.',
      ),
    },
    {
      key: 'coaching',
      label: t('Private advice', 'Conseils personnels'),
      hint: t(
        'For the person who took the call. In OpenCall, nobody else sees them, not even you.',
        'Pour la personne qui a pris l’appel. Dans OpenCall, personne d’autre ne les voit, pas même vous.',
      ),
    },
  ];
  const change = (key: Use, on: boolean) => {
    save.reset();
    // Transcription and advice change the most for the staff: say it again, with today's date.
    if (on && (key === 'transcription' || key === 'coaching' || !privacy.staffInformedAt)) setStarting(key);
    else save.mutate({ [key]: on });
  };
  return (
    <Section
      title={t('What is made of it', 'Ce qu’on en fait')}
      intro={t(
        'Everything is off until you decide. OpenCall works fully without it.',
        'Tout est coupé jusqu’à ce que vous décidiez. OpenCall fonctionne entièrement sans.',
      )}
    >
      {uses.map(({ key, label, hint }) => {
        // They all start from the words.
        const waiting = key !== 'transcription' && !privacy.transcription;
        return (
          <Switch
            key={key}
            label={label}
            hint={
              <>
                {waiting && (
                  <b className="block font-semibold text-wait">
                    {t('Switch transcription on first.', 'Activez d’abord la transcription.')}
                  </b>
                )}
                {hint}
              </>
            }
            checked={privacy[key]}
            disabled={save.isPending || waiting}
            onChange={(on) => change(key, on)}
          />
        );
      })}
      {!starting && <Refusal error={save.error} />}
      <p className="text-sm text-soft">
        {privacy.staffInformedAt
          ? t(
              `Team informed on ${fullDate(privacy.staffInformedAt, language)}${privacy.staffInformedBy ? `, says ${privacy.staffInformedBy}` : ''}.`,
              `Équipe informée le ${fullDate(privacy.staffInformedAt, language)}${privacy.staffInformedBy ? `, selon ${privacy.staffInformedBy}` : ''}.`,
            )
          : t(
              'Your team must be told in writing before the first switch.',
              'Votre équipe doit être prévenue par écrit avant la première activation.',
            )}
      </p>
      <Dialog
        open={!!starting}
        onClose={() => setStarting(null)}
        large
        title={t('Before switching it on', 'Avant d’activer')}
      >
        {starting && (
          <Before
            what={uses.find((u) => u.key === starting)!.label}
            next={{ ...privacy, [starting]: true }}
            busy={save.isPending}
            error={save.error}
            onReady={() => save.mutate({ [starting]: true, staffInformed: true })}
          />
        )}
      </Dialog>
    </Section>
  );
}

function Before({
  what,
  next,
  busy,
  error,
  onReady,
}: {
  what: string;
  next: PrivacyView;
  busy: boolean;
  error: Error | null;
  onReady: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const { data: numbers } = useNumbers();
  const [told, setTold] = useState(false);
  const steps = [
    t(
      'With 50 employees or more, consult the works council before deciding, even for a trial.',
      'À partir de 50 salariés, consultez le CSE avant de décider, même pour un essai.',
    ),
    t(
      'Write down the risks for people and how you limit them (impact assessment).',
      'Écrivez les risques pour les personnes et comment vous les limitez (analyse d’impact).',
    ),
    t('Add it to your register of data processing.', 'Ajoutez-le à votre registre des traitements.'),
    t(
      'Never decide on pay, a promotion or a dismissal from these texts: they can be wrong. Tell your managers.',
      'Ne décidez jamais d’un salaire, d’une promotion ou d’un départ à partir de ces textes : ils peuvent se tromper. Dites-le aux responsables.',
    ),
  ];
  return (
    <div className="grid gap-5">
      <section className="grid gap-2">
        <h3 className="font-semibold">
          {t('1. Tell your team in writing', '1. Prévenez votre équipe par écrit')}
        </h3>
        <p className="text-soft">
          {t(
            'This text follows your settings. Fill what is between brackets, then send it your way.',
            'Ce texte suit vos réglages. Complétez ce qui est entre crochets, puis envoyez-le comme vous voulez.',
          )}
        </p>
        {numbers && (
          <CopyText
            label={t('Text for your team', 'Texte pour votre équipe')}
            text={staffText(language, next, numbers)}
          />
        )}
      </section>
      <section className="grid gap-2">
        <h3 className="font-semibold">{t('2. Check these four points', '2. Vérifiez ces quatre points')}</h3>
        <ul className="grid list-disc gap-1.5 pl-5">
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ul>
      </section>
      <div className="grid gap-3 border-t border-ink pt-3">
        <div className="-mx-2">
          <Check checked={told} onChange={setTold}>
            {t('My team has been told in writing.', 'Mon équipe a été prévenue par écrit.')}
          </Check>
        </div>
        <Refusal error={error} />
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={!told} busy={busy} onClick={onReady}>
            {t(`Switch on: ${what}`, `Activer : ${what}`)}
          </Button>
          <span className="text-sm text-soft">
            {t('Your name and today’s date are kept.', 'Votre nom et la date du jour sont gardés.')}
          </span>
        </div>
      </div>
    </div>
  );
}

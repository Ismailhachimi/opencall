'use client';
import type { RecordMode } from '@opencall/contracts';
import Link from 'next/link';
import { useLanguage, useT } from '@/lib/i18n';
import { useCan, useMe, usePrivacy } from '@/lib/queries';
import { Field, Input, Switch, Textarea } from '@/ui/kit';
import { ModeRow, Section } from '../parts';
import { NoticeEditor, useNoticeTexts } from './notice-editor';
import type { Messages } from './prompts';

export interface RecordingForm {
  recordMode: RecordMode;
  recordPercent: number;
  recordReason: string | null;
  analyseCalls: boolean;
}

/** Callers are recorded without anybody deciding during the call: they must hear a notice. */
export const recordsByItself = (mode: RecordMode) => mode === 'sample' || mode === 'all';

/** Which calls of this number are recorded, and what people are told. */
export function Recording({
  messages,
  form,
  onChange,
}: {
  messages: Messages;
  form: RecordingForm;
  onChange: (change: Partial<RecordingForm>) => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const { number } = messages;
  const owner = useCan('owner');
  const french = useMe().data?.workspace?.country === 'FR';
  const { data: privacy } = usePrivacy();
  const { data: texts } = useNoticeTexts(number.id);
  const { recordMode: mode } = form;
  const byItself = recordsByItself(mode);
  const row = (value: RecordMode) => ({
    name: 'record-mode',
    checked: mode === value,
    onChange: () => {
      // The notice that was going to be removed is needed again.
      if (recordsByItself(value) && messages.drafts.notice === null) messages.change('notice', undefined);
      onChange({ recordMode: value });
    },
  });
  return (
    <>
      <Section
        title={t('Recording', 'Enregistrement')}
        intro={t(
          'Nobody is recorded before being told. A customer can refuse at any time.',
          'Personne n’est enregistré avant d’avoir été prévenu. Un client peut refuser à tout moment.',
        )}
      >
        <div
          role="radiogroup"
          className="-mt-2.5"
          aria-label={t('Which calls are recorded', 'Quels appels sont enregistrés')}
        >
          <ModeRow {...row('off')} title={t('None', 'Aucun appel')}>
            {t('No conversation is kept.', 'Aucune conversation n’est gardée.')}
          </ModeRow>
          <ModeRow {...row('manual')} title={t('I decide during the call', 'Je décide pendant l’appel')}>
            {t(
              'Whoever is on the call says a sentence, then presses “Told, record”.',
              'La personne en ligne dit une phrase, puis appuie sur « Prévenu, enregistrer ».',
            )}
          </ModeRow>
          <ModeRow {...row('sample')} title={t('A few, at random', 'Quelques-uns, au hasard')}>
            {t(
              'Enough to train the team, without keeping everything.',
              'Assez pour former l’équipe, sans tout garder.',
            )}
          </ModeRow>
          <ModeRow
            {...row('all')}
            disabled={!owner && mode !== 'all'}
            title={t('All of them', 'Tous les appels')}
          >
            {owner || mode === 'all'
              ? t(
                  'Only when somebody requires it from you, such as an insurer.',
                  'Seulement si on vous l’impose, comme un assureur.',
                )
              : t('Only an owner can choose this.', 'Seul un propriétaire peut faire ce choix.')}
          </ModeRow>
        </div>

        {mode === 'sample' && (
          <Field label={t('Share of calls', 'Part des appels')} hint={t('50 at most.', '50 au maximum.')}>
            {(id) => (
              <span className="flex items-center gap-2">
                <Input
                  id={id}
                  type="number"
                  required
                  min={1}
                  max={50}
                  className="num w-20!"
                  value={form.recordPercent || ''}
                  onChange={(e) => onChange({ recordPercent: Number(e.target.value) })}
                />
                {t('% of calls, drawn by the server', '% des appels, tirés au sort par le serveur')}
              </span>
            )}
          </Field>
        )}
        {mode === 'all' && (
          <Field
            label={t('Why every call?', 'Pourquoi tous les appels ?')}
            hint={
              french
                ? t(
                    'Your name and the date are kept with this reason. Training the team is not enough: the French authority has fined companies for it.',
                    'Votre nom et la date sont gardés avec cette raison. Former l’équipe ne suffit pas : la CNIL a sanctionné des entreprises pour cela.',
                  )
                : t(
                    'Your name and the date are kept with this reason. Training the team is rarely a good enough reason to record everybody.',
                    'Votre nom et la date sont gardés avec cette raison. Former l’équipe est rarement une raison suffisante pour enregistrer tout le monde.',
                  )
            }
          >
            {(id) => (
              <Textarea
                id={id}
                required
                rows={2}
                maxLength={400}
                disabled={!owner}
                placeholder={t(
                  'Our insurer requires it, contract of…',
                  'Notre assureur l’exige, contrat du…',
                )}
                value={form.recordReason ?? ''}
                onChange={(e) => onChange({ recordReason: e.target.value })}
              />
            )}
          </Field>
        )}

        {(byItself || number.prompts.some((p) => p.kind === 'notice')) && (
          <NoticeEditor messages={messages} needed={byItself} />
        )}
        {mode !== 'off' && texts && (
          <div>
            <h3 className="font-semibold">
              {byItself
                ? t('When you are the one calling, say', 'Quand c’est vous qui appelez, dites')
                : t('The sentence to say', 'La phrase à dire')}
            </h3>
            <p className="mt-1 bg-sheet px-3 py-2">{texts.spoken[language]}</p>
          </div>
        )}
      </Section>

      <Section title={t('Analysis', 'Analyse')}>
        <Switch
          label={t('Analyse the calls of this number', 'Analyser les appels de ce numéro')}
          hint={
            privacy && !privacy.transcription
              ? t(
                  'Nothing is analysed for now: transcription is off for the whole organization.',
                  'Rien n’est analysé pour l’instant : la transcription est coupée pour toute l’organisation.',
                )
              : mode === 'off'
                ? t(
                    'Only voicemails, as long as conversations are not recorded.',
                    'Seulement les messages vocaux, tant que les conversations ne sont pas enregistrées.',
                  )
                : t(
                    'Recorded calls are written down, then summed up.',
                    'Les appels enregistrés sont mis par écrit, puis résumés.',
                  )
          }
          checked={form.analyseCalls}
          onChange={(analyseCalls) => onChange({ analyseCalls })}
        />
        {privacy && !privacy.transcription && (
          <Link href="/settings/privacy" className="link justify-self-start">
            {t('Open recording and privacy', 'Ouvrir enregistrement et vie privée')}
          </Link>
        )}
      </Section>
    </>
  );
}

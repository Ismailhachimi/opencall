'use client';
import type { PublicNoticeView } from '@opencall/contracts';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { ApiError, api } from '@/lib/api';
import { useLanguage, useT } from '@/lib/i18n';
import { AuthPage } from '@/ui/auth-page';
import { Choice, Failure, Loading } from '@/ui/kit';

/** Read by customers, without an account: what is kept of their calls, and what they can ask. */
export default function PublicNotice() {
  const t = useT();
  const { language, setLanguage } = useLanguage();
  const { id } = useParams<{ id: string }>();
  const {
    data: n,
    error,
    refetch,
  } = useQuery({
    queryKey: ['notice', id],
    queryFn: () => api<PublicNoticeView>(`/notices/${encodeURIComponent(id)}`),
    retry: (count, e) => count < 2 && !(e instanceof ApiError && [400, 404].includes(e.status)),
  });
  if (error instanceof ApiError && [400, 404].includes(error.status)) {
    return (
      <AuthPage title={t('This page does not exist', 'Cette page n’existe pas')}>
        <p>
          {t('Check the address with the company you called.', 'Vérifiez l’adresse auprès de l’entreprise.')}
        </p>
      </AuthPage>
    );
  }
  if (error) return <Failure onRetry={() => void refetch()} />;
  if (!n) return <Loading />;
  const parts: [string, string[]][] = [
    [
      t('What is recorded', 'Ce qui est enregistré'),
      [
        n.recording
          ? n.systematic
            ? t(
                `${n.company} records its calls, on one line at least. You are told before.`,
                `${n.company} enregistre ses appels, sur une ligne au moins. Vous êtes prévenu avant.`,
              )
            : t(
                `${n.company} records some of its calls, to train its team and improve its service. You are told before.`,
                `${n.company} enregistre une partie de ses appels, pour former son équipe et améliorer son service. Vous êtes prévenu avant.`,
              )
          : t(
              `${n.company} does not record conversations. If you leave a voicemail, it is kept.`,
              `${n.company} n’enregistre pas les conversations. Si vous laissez un message vocal, il est gardé.`,
            ),
        n.recording &&
          t('The legal basis is our legitimate interest.', 'La base légale est notre intérêt légitime.'),
      ],
    ],
    [
      n.transcription ? t('What is made of it', 'Ce qu’on en fait') : t('Who has access', 'Qui y a accès'),
      [
        n.transcription && t('Software may transcribe the call.', 'Un logiciel peut transcrire l’appel.'),
        n.summaries && t('It may write a summary.', 'Il peut en écrire un résumé.'),
        n.sentiment &&
          t(
            'It may estimate whether you are satisfied, from your words only, never from your voice.',
            'Il peut estimer si vous êtes satisfait, à partir de vos mots seulement, jamais de votre voix.',
          ),
        n.helpers.length > 0 &&
          t(
            `This software belongs to: ${n.helpers.join(', ')}.`,
            `Ce logiciel appartient à : ${n.helpers.join(', ')}.`,
          ),
        t(
          'The person who spoke to you and their managers can hear and read this.',
          'La personne qui vous a parlé et ses responsables peuvent l’écouter et le lire.',
        ),
      ],
    ],
    [
      t('When nobody can answer', 'Quand personne ne peut répondre'),
      n.assistant
        ? [
            t(
              'An automatic assistant may talk with you. It says so first. What you say is written down, the sound is not kept.',
              'Un assistant automatique peut vous parler. Il le dit d’abord. Vos paroles sont écrites, le son n’est pas gardé.',
            ),
            t(
              'Press the star key to leave an ordinary voicemail instead.',
              'Tapez étoile pour laisser plutôt un message vocal ordinaire.',
            ),
            n.assistant.helpers.length > 0 &&
              t(
                `It uses the services of: ${n.assistant.helpers.join(', ')}.`,
                `Il utilise les services de : ${n.assistant.helpers.join(', ')}.`,
              ),
            t(
              `The text of the conversation: ${n.voicemailDays} days.`,
              `Le texte de la conversation : ${n.voicemailDays} jours.`,
            ),
          ]
        : [],
    ],
    [
      t('How long it is kept', 'Combien de temps on garde'),
      [
        n.recording &&
          t(
            `Recordings${n.transcription ? ' and their text' : ''}: ${n.recordingDays} days.`,
            `Enregistrements${n.transcription ? ' et leur texte' : ''} : ${n.recordingDays} jours.`,
          ),
        n.summaries && t(`Summaries: ${n.insightDays} days.`, `Résumés : ${n.insightDays} jours.`),
        t(`Voicemails: ${n.voicemailDays} days.`, `Messages vocaux : ${n.voicemailDays} jours.`),
        t(
          `The list of calls, with the numbers: ${n.callDays} days.`,
          `La liste des appels, avec les numéros : ${n.callDays} jours.`,
        ),
      ],
    ],
    [
      t('What you can ask', 'Ce que vous pouvez demander'),
      [
        n.recording &&
          t(
            'Refuse the recording: press the star key during the message, or tell the person at any time.',
            'Refuser l’enregistrement : tapez étoile pendant l’annonce, ou dites-le à la personne à tout moment.',
          ),
        t(
          'Get a copy, correct or erase what is kept about you, or know which companies help us.',
          'Obtenir une copie, faire corriger ou effacer ce qui vous concerne, ou savoir quels prestataires nous aident.',
        ),
        n.contact
          ? t(`Write to: ${n.contact}`, `Écrivez à : ${n.contact}`)
          : t('Ask the person on the phone.', 'Demandez à la personne au téléphone.'),
        t(
          'You can also complain to your data protection authority.',
          'Vous pouvez aussi saisir la CNIL (cnil.fr).',
        ),
      ],
    ],
  ]
    .map(([title, lines]): [string, string[]] => [
      title as string,
      (lines as (string | false)[]).filter((l) => l !== false),
    ])
    .filter(([, lines]) => lines.length > 0);
  return (
    <AuthPage
      title={t(`Your calls with ${n.company}`, `Vos appels avec ${n.company}`)}
      intro={
        <span className="mt-1 inline-block">
          <Choice
            label={t('Language', 'Langue')}
            value={language}
            onChange={setLanguage}
            items={[
              { key: 'fr', label: 'Français' },
              { key: 'en', label: 'English' },
            ]}
          />
        </span>
      }
    >
      <div className="grid gap-8">
        {parts.map(([title, lines]) => (
          <section key={title}>
            <h2 className="text-lg">{title}</h2>
            <div className="mt-2 grid gap-2">
              {lines.map((line) => (
                <p key={line} className="break-words">
                  {line}
                </p>
              ))}
            </div>
          </section>
        ))}
      </div>
    </AuthPage>
  );
}

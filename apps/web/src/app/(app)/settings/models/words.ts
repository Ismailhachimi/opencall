import {
  knownModel,
  type ModelPrice,
  type ModelService,
  type ModelTask,
  SERVICES,
  type TaskService,
} from '@opencall/contracts';
import { useMoney, useT } from '@/lib/i18n';

export function useServiceName() {
  const t = useT();
  return (service: TaskService) =>
    service === 'local'
      ? t('This server', 'Ce serveur')
      : service === 'custom'
        ? t('Another address', 'Une autre adresse')
        : SERVICES[service].name;
}
/** `ElevenLabs Scribe v3`, but not `Claude Claude Haiku`. The name that was typed, when we do not know the model. */
export function modelLabel(service: TaskService, model: string, task: ModelTask) {
  const label = knownModel(service, task, model)?.label ?? model;
  const maker = service === 'local' || service === 'custom' ? '' : SERVICES[service].name.split(' ')[0]!;
  return label.startsWith(maker) ? label : `${maker} ${label}`;
}

/** What the service gets, and where it is. Read in their own pages on 2026-12-26: see docs/runbooks/analysis.md */
export function useWhere(): Record<ModelService, string> {
  const t = useT();
  return {
    anthropic: t(
      'Gets the words of your calls, never the sound. In the United States, deleted within 30 days.',
      'Reçoit les mots de vos appels, jamais le son. Aux États-Unis, effacés sous 30 jours.',
    ),
    openai: t(
      'Gets the sound and the words of your calls. Outside Europe, words kept up to 30 days.',
      'Reçoit le son et les mots de vos appels. Hors d’Europe, mots gardés 30 jours au plus.',
    ),
    mistral: t(
      'Gets the sound and the words of your calls, and your messages. A French company, kept 30 days. It may learn from them: switch that off there, under Privacy. For the sound, a preview for now, it cannot be switched off.',
      'Reçoit le son et les mots de vos appels, et vos messages. Entreprise française, gardés 30 jours. Elle peut s’en servir pour améliorer ses modèles : coupez-le chez elle, sous Privacy. Pour le son, encore en préversion, cela ne se coupe pas.',
    ),
    elevenlabs: t(
      'Gets the sound of your calls and your messages. Outside Europe, and it keeps them. It may learn from them: switch that off there, under Data use.',
      'Reçoit le son de vos appels et vos messages. Hors d’Europe, et il les garde. Il peut s’en servir pour améliorer ses modèles : coupez-le chez lui, sous Data use.',
    ),
    custom: t('Goes to the address that you typed.', 'Va à l’adresse que vous avez saisie.'),
    ollama: t(
      'A model on your own machine. Draft summaries only, and slower.',
      'Un modèle sur votre propre machine. Des brouillons de résumés seulement, et plus lentement.',
    ),
  };
}

/** A call of five minutes, as measured in docs/runbooks/analysis.md, in tokens. */
const RECORD = { input: 5000, output: 1600 };
const ADVICE = { input: 5000, output: 2400 };
const MESSAGE_CHARACTERS = 250;

/** What a price means for somebody who counts calls and not tokens. */
export function useCost() {
  const t = useT();
  const money = useMoney();
  return (task: ModelTask, service: TaskService, model: string, price: ModelPrice | null): string => {
    if (!price) return t('free', 'gratuit');
    if ('minute' in price) {
      // Both sides are sent, each with its silences, unless the service gets sentences only.
      const alone = service !== 'local' && knownModel(service, task, model)?.times === 'none';
      const hour = money((price.minute * 60 * (alone ? 1 : 2)).toFixed(2), 'USD');
      return t(`about ${hour} per hour of call`, `environ ${hour} par heure d’appel`);
    }
    if ('thousand' in price) {
      const dollars = (price.thousand * MESSAGE_CHARACTERS) / 1000;
      if (dollars < 0.01) return t('less than a cent per message', 'moins d’un centime par message');
      const one = money(dollars.toFixed(2), 'USD');
      return t(`about ${one} per message`, `environ ${one} par message`);
    }
    const size = task === 'advice' ? ADVICE : RECORD;
    const hundred = money(
      ((size.input * price.input + size.output * price.output) / 10_000).toFixed(2),
      'USD',
    );
    return t(`about ${hundred} per 100 calls`, `environ ${hundred} pour 100 appels`);
  };
}

export function useTaskNames(): Record<ModelTask, { name: string; about: string }> {
  const t = useT();
  return {
    speech: {
      name: t('Transcription', 'Transcription'),
      about: t(
        'Writes down recorded calls and voicemails.',
        'Écrit les appels enregistrés et les messages vocaux.',
      ),
    },
    summary: {
      name: t('Summaries', 'Résumés'),
      about: t(
        'Sums up each call, answers questions about your knowledge pages, and thinks for the assistant of your numbers.',
        'Résume chaque appel, répond aux questions sur vos pages de savoir, et réfléchit pour l’assistant de vos numéros.',
      ),
    },
    advice: {
      name: t('Private advice', 'Conseils personnels'),
      about: t(
        'For the person who took the call, and nobody else.',
        'Pour la personne qui a pris l’appel, et personne d’autre.',
      ),
    },
    voice: {
      name: t('Voice of your messages', 'Voix de vos messages'),
      about: t('Reads to callers the texts that you type.', 'Lit aux appelants les textes que vous tapez.'),
    },
  };
}

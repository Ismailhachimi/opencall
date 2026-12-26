import type { Role } from '@opencall/contracts';
import { atLeast } from '@opencall/contracts';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';

/** The parts of the settings that this person may open. The API decides: this only hides links. */
export function useSections() {
  const t = useT();
  const role = useMe().data?.member?.role;
  const all: { href: string; label: string; about: string; needs: Role }[] = [
    {
      href: '/settings/numbers',
      label: t('Numbers', 'Numéros'),
      about: t('Who answers, when, and what callers hear', 'Qui répond, quand, et ce qu’on entend'),
      needs: 'admin',
    },
    {
      href: '/settings/team',
      label: t('Team', 'Équipe'),
      about: t('People, roles and teams', 'Personnes, rôles et équipes'),
      needs: 'admin',
    },
    {
      href: '/settings/privacy',
      label: t('Recording and privacy', 'Enregistrement et vie privée'),
      about: t(
        'What is kept, for how long, who listened',
        'Ce qui est gardé, combien de temps, qui a écouté',
      ),
      needs: 'supervisor',
    },
    {
      href: '/settings/analysis',
      label: t('Call analysis', 'Analyse des appels'),
      about: t('Summaries, reasons for calling', 'Résumés, motifs d’appel'),
      needs: 'supervisor',
    },
    {
      href: '/settings/models',
      label: t('Models and keys', 'Modèles et clés'),
      about: t(
        'Who transcribes, sums up and speaks, and the cost',
        'Qui transcrit, résume et parle, et la dépense',
      ),
      needs: 'admin',
    },
    {
      href: '/settings/tags',
      label: t('Tags', 'Étiquettes'),
      about: t('The words your team puts on calls', 'Les mots que l’équipe met sur les appels'),
      needs: 'supervisor',
    },
    {
      href: '/settings/integrations',
      label: t('Integrations', 'Intégrations'),
      about: t('Webhooks and API keys', 'Webhooks et clés d’API'),
      needs: 'admin',
    },
    {
      href: '/settings/organization',
      label: t('Organization', 'Organisation'),
      about: t('Name, country, time zone', 'Nom, pays, fuseau horaire'),
      needs: 'admin',
    },
  ];
  return { mine: all.filter((s) => atLeast(role, s.needs)), all };
}

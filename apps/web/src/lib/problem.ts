import { useT } from './i18n';

/** Why a service does not work for us, and what to do. */
export function useProblem() {
  const t = useT();
  return (reason: string | null): string => {
    switch (reason) {
      case 'key':
        return t(
          'This key is refused. Copy it again, whole.',
          'Cette clé est refusée. Recopiez-la en entier.',
        );
      case 'permission':
        return t(
          'This key is right, but it may not do this. Give it the missing right at the service, then try again.',
          'Cette clé est bonne, mais elle n’a pas le droit de le faire. Ajoutez ce droit chez le service, puis réessayez.',
        );
      case 'plan':
        return t(
          'Your subscription at this service does not include this. Choose another voice or model, or change plan.',
          'Votre abonnement chez ce service ne le comprend pas. Choisissez une autre voix ou un autre modèle, ou changez d’offre.',
        );
      case 'model':
        return t(
          'The service does not know this model, or your account may not use it. Choose another one.',
          'Le service ne connaît pas ce modèle, ou votre compte n’y a pas droit. Choisissez-en un autre.',
        );
      case 'credit':
        return t(
          'Your account at this service has no money left. Add some there, then try again.',
          'Votre compte chez ce service n’a plus de crédit. Ajoutez-en là-bas, puis réessayez.',
        );
      case 'retention':
        return t(
          'This model needs the service to keep texts for 30 days, and your contract forbids it. Choose another model.',
          'Ce modèle demande que le service garde les textes 30 jours, et votre contrat l’interdit. Choisissez-en un autre.',
        );
      case 'address':
        return t('Nothing answers at this address.', 'Rien ne répond à cette adresse.');
      case 'limit':
        return t(
          'The spending limit of the month is reached. It is in the settings, under Models and keys.',
          'La limite de dépense du mois est atteinte. Elle est dans les réglages, sous Modèles et clés.',
        );
      case 'refused':
        return t('The service refused the test.', 'Le service a refusé l’essai.');
      case 'no_provider':
        return t('Nobody can do it yet.', 'Personne ne peut encore le faire.');
      default:
        return t(
          'The service does not answer. Try again in a moment.',
          'Le service ne répond pas. Réessayez dans un instant.',
        );
    }
  };
}

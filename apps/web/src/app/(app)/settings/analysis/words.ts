import type { T } from '@/lib/i18n';

/** Why the provider does not answer us, and what to do. */
export function problem(reason: string | null, t: T): string {
  switch (reason) {
    case 'key':
      return t('The key is refused. Type it again.', 'La clé est refusée. Saisissez-la à nouveau.');
    case 'model':
      return t(
        'The provider does not know this model, or your account may not use it.',
        'Le fournisseur ne connaît pas ce modèle, ou votre compte n’y a pas droit.',
      );
    case 'credit':
      return t(
        'Your account at the provider has no money left.',
        'Votre compte chez le fournisseur n’a plus de crédit.',
      );
    case 'retention':
      return t(
        'This model needs your provider to keep texts for 30 days, and your contract forbids it. Choose another model.',
        'Ce modèle demande que le fournisseur garde les textes 30 jours, et votre contrat l’interdit. Choisissez-en un autre.',
      );
    case 'address':
      return t('Nothing answers at this address.', 'Rien ne répond à cette adresse.');
    case 'limit':
      return t(
        'The limit of the month is reached. Raise it to go on.',
        'La limite du mois est atteinte. Augmentez-la pour continuer.',
      );
    case 'server_limit':
      return t(
        'The limit of the month is reached. The person who runs this server sets it. With your own key, you choose your own limit.',
        'La limite du mois est atteinte. Elle est fixée par la personne qui gère ce serveur. Avec votre propre clé, vous choisissez la vôtre.',
      );
    case 'no_provider':
      return t('Choose a provider first.', 'Choisissez d’abord un fournisseur.');
    default:
      return t(
        'The provider did not give a usable answer. Try again in a moment.',
        'Le fournisseur n’a pas donné de réponse utilisable. Réessayez dans un instant.',
      );
  }
}

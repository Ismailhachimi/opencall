import type { ApiError } from './api';
import { french } from './french';
import { useLanguage } from './i18n';
import { useProblem } from './problem';

const NO_VOICE = 'The voice service is not available';

/** The API answers in English. What a person can meet on a screen has its French here. */
const FRENCH: Record<string, string> = {
  'The server cannot be reached': 'Le serveur ne répond pas. Vérifiez votre connexion.',
  'Internal server error': 'Le serveur a rencontré un problème. Réessayez.',

  // Signing in
  'Invalid email or password': 'E-mail ou mot de passe incorrect.',
  'Invalid password': 'Ce n’est pas votre mot de passe actuel.',
  'Invalid email': 'Cette adresse e-mail n’est pas valide.',
  'Invalid token': 'Ce lien a expiré. Demandez-en un nouveau.',
  'Password too short': 'Ce mot de passe est trop court.',
  'Password too long': 'Ce mot de passe est trop long.',
  'User already exists.': 'Un compte existe déjà avec cette adresse.',
  'User already exists. Use another email.': 'Un compte existe déjà avec cette adresse.',
  'Too many requests. Please try again later.': 'Trop d’essais. Attendez une minute.',
  'You need an invitation to join this server': 'Il faut une invitation pour entrer sur ce serveur.',
  'The email did not leave: the mail server of OpenCall does not answer. Try again later':
    'L’e-mail n’est pas parti : le serveur d’e-mails d’OpenCall ne répond pas. Réessayez plus tard.',
  'Sign in first': 'Connectez-vous d’abord.',
  'Confirm your email address first: open the link we sent you':
    'Confirmez d’abord votre adresse : ouvrez le lien que nous vous avons envoyé.',

  // Organization and people
  'Ask an owner of this server to invite you': 'Demandez à un propriétaire de ce serveur de vous inviter.',
  'Ask somebody else to change your access': 'Demandez à quelqu’un d’autre de changer vos droits.',
  'Only owners can do this': 'Seul un propriétaire peut faire cela.',
  'Only admins can do this': 'Seul un admin peut faire cela.',
  'Only supervisors can do this': 'Seul un superviseur peut faire cela.',
  'This person is already in the organization': 'Cette personne est déjà dans l’organisation.',
  'You are already in this organization': 'Vous êtes déjà dans cette organisation.',
  'You are not in this organization': 'Vous n’êtes pas dans cette organisation.',
  'This invitation has already been used': 'Cette invitation a déjà servi.',
  'This invitation is no longer valid': 'Cette invitation n’est plus valable.',
  'Too many invitations are waiting. Cancel some first':
    'Trop d’invitations attendent. Annulez-en quelques-unes.',
  'Type the exact name of the organization': 'Écrivez le nom exact de l’organisation.',
  'Remove its phone numbers first': 'Retirez d’abord ses numéros de téléphone.',
  'A call is in progress': 'Un appel est en cours.',
  'Finish your current call first': 'Terminez d’abord votre appel en cours.',
  'You are the only owner. Make somebody else an owner first':
    'Vous êtes le seul propriétaire. Donnez d’abord ce rôle à quelqu’un d’autre.',
  'This tag already exists': 'Cette étiquette existe déjà.',

  // Calls
  'This call is over': 'Cet appel est terminé.',
  'The assistant is not available at the moment': 'L’assistant n’est pas disponible pour le moment.',
  'This person is offline': 'Cette personne est hors ligne.',
  'This person is on a call': 'Cette personne est au téléphone.',
  'Pick someone else': 'Choisissez quelqu’un d’autre.',
  'A transfer is already in progress': 'Un transfert est déjà en cours.',
  'Finish the transfer first': 'Terminez d’abord le transfert.',
  'No transfer in progress': 'Aucun transfert en cours.',
  'This call cannot be transferred yet': 'Cet appel ne peut pas encore être transféré.',
  'This call is no longer ringing for you':
    'Cet appel ne sonne plus chez vous : quelqu’un l’a pris, ou la personne a raccroché.',
  'This call is not in progress': 'Cet appel n’est pas en cours.',
  'This is not your call': 'Ce n’est pas votre appel.',
  'You are not on this call': 'Vous n’êtes pas dans cet appel.',
  'Nobody picked up yet': 'Personne n’a encore décroché.',
  'Nobody to put on hold': 'Il n’y a personne à mettre en attente.',
  'This number asked not to be called any more': 'Cette personne a demandé à ne plus être appelée.',
  'This number cannot place calls yet': 'Ce numéro ne peut pas encore passer d’appels.',
  'Your organization has used all its outgoing minutes for this month':
    'Votre organisation a utilisé toutes ses minutes d’appels sortants du mois.',
  'This call is not being recorded': 'Cet appel n’est pas enregistré.',
  'This call is not to be recorded': 'Cet appel ne doit pas être enregistré.',
  'Your calls are never recorded': 'Vos appels ne sont jamais enregistrés.',
  'This call is kept for a dispute': 'Cet appel est conservé pour un litige.',
  'Write why this call must be kept': 'Écrivez pourquoi cet appel doit être conservé.',
  'The call is over: ask an admin to delete its recording':
    'L’appel est terminé : demandez à un admin de supprimer son enregistrement.',
  'The recorder did not answer. Try again': 'L’enregistreur n’a pas répondu. Réessayez.',
  'The storage of recordings does not answer, try again later':
    'Le stockage des enregistrements ne répond pas. Réessayez plus tard.',
  'Only the people on this call and supervisors can listen to it':
    'Seuls les participants de cet appel et les superviseurs peuvent l’écouter.',
  'Only the people on this call and supervisors can correct this':
    'Seuls les participants de cet appel et les superviseurs peuvent le corriger.',
  'Nobody took this call': 'Personne n’a pris cet appel.',
  'This is your own call': 'C’est votre propre appel.',
  'Write something first': 'Écrivez d’abord quelque chose.',
  'This person is not waiting': 'Cette personne n’attend plus.',
  'Unknown call': 'Cet appel n’existe plus.',
  'Unknown number': 'Ce numéro n’existe plus.',
  'Unknown member': 'Cette personne n’est plus dans l’organisation.',
  'Unknown team': 'Cette équipe n’existe plus.',
  'Unknown topic': 'Ce motif n’existe plus.',
  'Unknown connection': 'Cet opérateur n’est plus connecté.',
  'This is private: open it in your browser': 'C’est privé : ouvrez-le dans votre navigateur.',
  'Join or create an organization first': 'Rejoignez ou créez d’abord une organisation.',

  // Numbers and carriers
  'Your plan does not include calls to this number': 'Votre offre ne comprend pas les appels vers ce numéro.',
  'Twilio cannot be reached': 'Twilio ne répond pas. Réessayez dans un instant.',
  'Numbers can only be bought from a Twilio account':
    'Les numéros ne s’achètent que depuis un compte Twilio.',
  'Get this number from the list of offers': 'Choisissez ce numéro dans la liste des offres.',
  'This number was not bought here: give it back at your carrier':
    'Ce numéro n’a pas été acheté ici : rendez-le chez votre opérateur.',
  'The simulator is not enabled on this server': 'Les faux appels ne sont pas activés sur ce serveur.',
  'This is not a valid phone number': 'Ce numéro de téléphone n’est pas valide.',
  'Remove its numbers first': 'Retirez d’abord ses numéros.',
  'A call is in progress on this number': 'Un appel est en cours sur ce numéro.',
  'This number is already used on this server': 'Ce numéro est déjà utilisé sur ce serveur.',
  'This number is not in the Twilio account': 'Ce numéro n’est pas dans le compte Twilio.',
  'Twilio refused this account SID and token': 'Twilio refuse cet identifiant et ce jeton.',
  'Twilio gives no price for this number': 'Twilio ne donne pas le prix de ce numéro.',
  'The price has changed. Search again to see the new one':
    'Le prix a changé. Refaites la recherche pour voir le nouveau.',
  'Your plan does not include this kind of number': 'Votre offre ne comprend pas ce type de numéro.',
  'An included number can be changed once every 30 days':
    'Un numéro inclus peut être changé une fois tous les 30 jours.',
  'This server cannot provide more numbers for now':
    'Ce serveur ne peut pas donner plus de numéros pour l’instant.',
  'This server name does not exist': 'Ce nom de serveur n’existe pas.',
  'This server is on a private network': 'Ce serveur est sur un réseau privé.',
  'This server does not provide numbers. Connect a carrier first':
    'Ce serveur ne fournit pas de numéros. Connectez d’abord un opérateur.',
  'This server cannot register with a carrier yet. Start its registration service: add `register` to COMPOSE_PROFILES and set SIPGW_PASSWORD. See docs/runbooks/carriers.md':
    'Ce serveur ne peut pas encore s’inscrire chez un opérateur. Démarrez son service d’inscription : ajoutez `register` à COMPOSE_PROFILES et donnez une valeur à SIPGW_PASSWORD. Voir docs/runbooks/carriers.md',
  'Two menu choices use the same key': 'Deux choix du menu ont la même touche.',
  [NO_VOICE]: 'La voix qui lit les textes ne répond pas. Réessayez dans un instant.',
  'File too large': 'Ce fichier est trop lourd : 15 Mo au plus.',
  'Empty file': 'Ce fichier est vide.',
  'This file is not audio we can read': 'Ce fichier n’est pas un son que nous savons lire.',
  'The simulator did not answer': 'Le simulateur n’a pas répondu.',

  // Recording and privacy
  'Write why every call must be recorded': 'Écrivez pourquoi tous les appels doivent être enregistrés.',
  'Only owners can decide to record every call':
    'Seul un propriétaire peut décider d’enregistrer tous les appels.',
  'This number records calls: callers must be told':
    'Ce numéro enregistre des appels : l’annonce ne peut pas être retirée.',
  'Switch transcription on first': 'Activez d’abord la transcription.',
  'Tell your staff in writing first, then confirm it here':
    'Prévenez d’abord votre équipe par écrit, puis confirmez-le ici.',
  'Only supervisors can withdraw this': 'Seul un superviseur peut revenir sur cette demande.',
  'A call with this person is in progress': 'Un appel avec cette personne est en cours. Attendez sa fin.',
  'Some recordings could not be deleted. Try again':
    'Certains enregistrements n’ont pas pu être supprimés. Réessayez.',

  // Analysis
  'Connect this service first': 'Connectez d’abord ce service.',
  'This service cannot do it': 'Ce service ne sait pas le faire.',
  'This server cannot do it by itself': 'Ce serveur ne sait pas le faire lui-même.',
  'A key is needed': 'Il faut une clé.',
  'The address of the service is needed': 'Il faut l’adresse du service.',
  'The name of the model is needed': 'Il faut le nom du modèle.',
  'The price of this model is needed': 'Il faut le prix de ce modèle, pour respecter la limite du mois.',
  'The address must start with https://': 'L’adresse doit commencer par https://',
  'This address is on a private network': 'Cette adresse est sur un réseau privé.',
  'This topic already exists': 'Ce motif existe déjà.',
};
const PATTERNS: [RegExp, string][] = [
  [
    /^The carrier refused this username or password \((\d+)\)$/,
    'L’opérateur refuse cet identifiant ou ce mot de passe (réponse $1).',
  ],
  [/^The carrier refused the registration \((\w+)\)$/, 'L’opérateur refuse l’inscription (réponse $1).'],
  [/^username: .*$/, 'Identifiant : lettres, chiffres et . _ + - seulement.'],
  [/^host: .*$/, 'Serveur : écrivez un nom comme sip.exemple.fr, sans espace.'],
  [/^allowedAddresses.*$/, 'Adresses de l’opérateur : écrivez des adresses IP, comme 203.0.113.0/24.'],
  [
    /^(.+): its notice must say that the call is transcribed$/,
    '$1 : son annonce doit dire que l’appel est transcrit.',
  ],
  [/^(\d+) topics at most$/, '$1 motifs au plus.'],
  [
    /^Your plan includes (\d+) number\(s\)\. Connect your own carrier to add more$/,
    'Votre offre comprend $1 numéro(s). Connectez votre propre opérateur pour en ajouter.',
  ],
  [/^Choose a date within (\d+) years$/, 'Choisissez une date dans les $1 ans.'],
  [
    /^This country asks for identity documents\. Twilio must approve them before the purchase \((.+)\)$/,
    'Ce pays demande des pièces d’identité. Twilio doit les accepter avant l’achat ($1).',
  ],
  [/^(.+) already belongs to another contact$/, '$1 est déjà sur la fiche d’un autre contact.'],
  [/^This invitation is for (.+)$/, 'Cette invitation est pour $1.'],
  [/^(.+) is not a valid phone number$/, '$1 n’est pas un numéro valide.'],
];

/** The French of a message of the API. The message itself when we have none: better than hiding it. */
export function inFrench(message: string): string {
  const known = FRENCH[message];
  if (known) return french(known);
  for (const [pattern, text] of PATTERNS) {
    if (pattern.test(message)) return french(message.replace(pattern, text));
  }
  return message;
}

export function useSay() {
  const { language } = useLanguage();
  const problem = useProblem();
  return (error: Error) => {
    // A service that we pay for says more than "it did not work".
    const { reason } = ((error as Partial<ApiError>).data ?? {}) as { reason?: string };
    if (error.message === NO_VOICE && reason) return problem(reason);
    return language === 'fr' ? inFrench(error.message) : error.message;
  };
}

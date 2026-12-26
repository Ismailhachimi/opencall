import { ApiError } from '@/lib/api';
import type { T } from '@/lib/i18n';

/** What the server refuses, in both languages. The rest is shown as it comes. */
export function problem(error: unknown, t: T): string {
  if (error instanceof ApiError && error.status === 0)
    return t(
      'The server cannot be reached. Nothing was saved.',
      'Le serveur est injoignable. Rien n’a été enregistré.',
    );
  if (error instanceof ApiError && error.status === 403)
    return t('Only supervisors can do this.', 'Seul un superviseur peut faire cela.');
  return reason(error instanceof Error ? error.message : String(error), t);
}

/** One of the server's sentences, for a file or a refusal. */
export function reason(message: string, t: T): string {
  const known = SAYINGS.find(([start]) => message.startsWith(start));
  if (known) return t(known[1], known[2]);
  return / zip/.test(message) ? t('This zip cannot be read.', 'Ce zip ne peut pas être lu.') : message;
}

const SAYINGS: [start: string, en: string, fr: string][] = [
  [
    'A page already has this path',
    'A page with this name is already in this folder.',
    'Une page porte déjà ce nom dans ce dossier.',
  ],
  [
    'Somebody saved this page',
    'Somebody has just changed this page. Try again.',
    'Quelqu’un vient de modifier cette page. Recommencez.',
  ],
  ['This page does not exist', 'This page no longer exists.', 'Cette page n’existe plus.'],
  ['This folder does not exist', 'This folder no longer exists.', 'Ce dossier n’existe plus.'],
  [
    'A folder cannot go into itself',
    'A folder cannot go into itself.',
    'Un dossier ne peut pas aller dans lui-même.',
  ],
  ['This path is too long', 'This name is too long.', 'Ce nom est trop long.'],
  ['The knowledge base is not empty', 'There are pages already.', 'Il y a déjà des pages.'],
  [
    'We read .md',
    'We read Word, PDF, Markdown and text files, and zips of Markdown.',
    'Nous lisons les fichiers Word, PDF, Markdown et texte, et les zips de Markdown.',
  ],
  [
    'No text found. If it is a scan',
    'No text found. A scan holds pictures of pages, not their words.',
    'Aucun texte trouvé. Un document numérisé contient des images de pages, pas leurs mots.',
  ],
  ['No text found on this page', 'No text found at this address.', 'Aucun texte à cette adresse.'],
  ['File too large', 'This file is larger than 10 MB.', 'Ce fichier dépasse 10 Mo.'],
  ['Empty file', 'This file is empty.', 'Ce fichier est vide.'],
  ['This file takes too long', 'This file takes too long to read.', 'Ce fichier est trop long à lire.'],
  [
    'This file needs too much memory',
    'This file is too heavy to read once unpacked.',
    'Ce fichier est trop lourd à lire une fois décompressé.',
  ],
  ['This file cannot be read', 'This file cannot be read.', 'Ce fichier ne peut pas être lu.'],
  ['Not a Markdown or text file', 'neither Markdown nor text', 'ni Markdown ni texte'],
  ['This path cannot be used', 'this name cannot be used', 'ce nom ne peut pas servir'],
  ['Too long for one page', 'too long for one page', 'trop long pour une page'],
  ['This zip has a password', 'This zip has a password.', 'Ce zip a un mot de passe.'],
  ['This zip holds too much', 'This zip holds too much text.', 'Ce zip contient trop de texte.'],
  [
    'This address is on a private network',
    'This address is on a private network.',
    'Cette adresse est sur un réseau privé.',
  ],
  [
    'This page answered with an error',
    'This address answers with an error.',
    'Cette adresse répond par une erreur.',
  ],
  [
    'This address is not a page',
    'This address is not a page of text.',
    'Cette adresse n’est pas une page de texte.',
  ],
  ['This page redirects', 'This address leads nowhere.', 'Cette adresse ne mène nulle part.'],
  ['This page leads to', 'This address leads nowhere.', 'Cette adresse ne mène nulle part.'],
  [
    'This page takes too long',
    'This site takes too long to answer.',
    'Ce site met trop de temps à répondre.',
  ],
  ['This page cannot be reached', 'This site cannot be reached.', 'Ce site est injoignable.'],
  ['This page is too large', 'This page is too large.', 'Cette page est trop lourde.'],
  [
    'This site only sends',
    'This site sends pages we cannot read.',
    'Ce site envoie des pages que nous ne lisons pas.',
  ],
  ['Only http and https', 'Write a web address.', 'Écrivez une adresse web.'],
  [
    'Remove the password',
    'Remove the password from this address.',
    'Retirez le mot de passe de cette adresse.',
  ],
  ['Two pages have the same path', 'Two pages have the same name.', 'Deux pages portent le même nom.'],
];

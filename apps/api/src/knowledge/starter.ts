import type { kbDocumentInput } from '@opencall/contracts';
import type { z } from 'zod';

type Page = z.output<typeof kbDocumentInput>;
const page = (path: string, title: string, rest: Partial<Page>): Page => ({
  path,
  title,
  say: '',
  body: '',
  questions: '',
  kind: 'page',
  internal: false,
  ...rest,
});

/** Four pages to start from. What the team must fill in is between brackets, and no price or fact is invented. */
export const starter = (language: 'fr' | 'en') => (language === 'fr' ? french : english);

const french: Page[] = [
  page('mode-d-emploi.md', 'Comment utiliser cet espace', {
    questions: 'Comment ajouter une page ?\nOù chercher une réponse ?',
    body: `Cet espace réunit ce que l’équipe doit savoir pour répondre aux clients. Il sert pendant les appels : écrivez des pages courtes.

## Écrire une page

- **Une page, un sujet.** Mieux vaut dix pages courtes qu’une longue.
- **À dire au téléphone** : une ou deux phrases, telles que vous les diriez au client. Elles s’affichent en premier.
- **Questions des clients** : leurs mots à eux, une question par ligne. La recherche trouve mieux la page.
- **Interne** : cochez cette case pour ce qu’un client ne doit jamais entendre, comme une remise maximale.

## Par où commencer

1. Remplissez les pages « Nos prix » et « C’est trop cher ». Ce qui est entre crochets est à compléter.
2. Ajoutez une page pour chaque question qui revient souvent.
3. Supprimez cette page quand vous n’en avez plus besoin.`,
  }),
  page('prix/nos-prix.md', 'Nos prix', {
    questions: 'Combien ça coûte ?\nQuels sont vos tarifs ?\nQu’est-ce qui est compris ?',
    say: '[Notre offre la plus choisie] coûte [prix] par mois, et comprend [l’essentiel].',
    body: `Modèle à compléter.

| Offre | Prix hors taxes | Pour qui | Ce qui est compris |
| --- | --- | --- | --- |
| [Offre 1] | [prix] | [type de client] | [contenu] |
| [Offre 2] | [prix] | [type de client] | [contenu] |

## À préciser au client

- Engagement : [durée, ou sans engagement]
- Mise en service : [prix et délai]
- Paiement : [moyens acceptés]

## Non compris

- [ce que le client pourrait croire compris]`,
  }),
  page('objections/trop-cher.md', '« C’est trop cher »', {
    questions: 'C’est trop cher\nJe n’ai pas le budget\nJ’ai vu moins cher ailleurs',
    say: 'Je comprends. Trop cher par rapport à quoi : à votre budget, ou à une autre offre ?',
    body: `Modèle à compléter. Copiez cette page pour chaque objection fréquente.

## Ce que le client veut souvent dire

- Il compare avec [autre solution].
- Il ne voit pas encore ce que cela lui rapporte.

## Ce que nous répondons

- [un avantage concret, avec un chiffre que vous pouvez prouver]
- [un exemple de client, avec son accord]

## Quand il a raison

[Dans quels cas notre offre ne convient pas. Le dire donne confiance.]`,
  }),
  page('méthode/comment-nous-vendons.md', 'Comment nous voulons vendre', {
    kind: 'method',
    body: `Cette page décrit votre façon de vendre. Les conseils privés donnés à chaque commercial s’appuient sur elle. Gardez ce qui vous ressemble, changez le reste.

1. **Ouvrir.** Se présenter, dire pourquoi on appelle et demander si c’est le bon moment.
2. **Comprendre avant de proposer.** Poser des questions ouvertes : ce que le client fait aujourd’hui, ce qui le gêne, ce qu’il a déjà essayé.
3. **Reformuler** le besoin avec ses mots, et vérifier qu’on a bien compris.
4. **Ne présenter que ce qui répond à ce besoin.**
5. **Annoncer le prix simplement**, puis laisser le client répondre.
6. **Accueillir une objection** par une question, sans contredire.
7. **Finir par une prochaine étape datée** : qui fait quoi, et quand.

## Ce que nous ne faisons pas

- Promettre ce que nous ne sommes pas sûrs de tenir.
- Critiquer un concurrent.
- Insister après un refus clair.`,
  }),
];

const english: Page[] = [
  page('how-to.md', 'How to use this space', {
    questions: 'How do I add a page?\nWhere do I look for an answer?',
    body: `This space holds what the team needs to answer customers. It is read during calls: keep pages short.

## Writing a page

- **One page, one subject.** Ten short pages are better than a long one.
- **To say on the phone**: one or two sentences, as you would say them to the customer. They are shown first.
- **Customer questions**: in their own words, one per line. Search finds the page more easily.
- **Internal**: tick this for what a customer must never hear, such as the largest discount.

## Where to start

1. Fill in the pages "Our prices" and "It is too expensive". What is between brackets is for you to complete.
2. Add a page for each question that comes back often.
3. Delete this page when you no longer need it.`,
  }),
  page('prices/our-prices.md', 'Our prices', {
    questions: 'How much does it cost?\nWhat are your prices?\nWhat is included?',
    say: '[Our most popular plan] costs [price] a month, and includes [the essentials].',
    body: `Model to complete.

| Plan | Price before tax | For whom | What is included |
| --- | --- | --- | --- |
| [Plan 1] | [price] | [kind of customer] | [contents] |
| [Plan 2] | [price] | [kind of customer] | [contents] |

## To make clear to the customer

- Commitment: [length, or none]
- Setup: [price and delay]
- Payment: [accepted means]

## Not included

- [what the customer may think is included]`,
  }),
  page('objections/too-expensive.md', '"It is too expensive"', {
    questions: 'It is too expensive\nI do not have the budget\nI have seen cheaper elsewhere',
    say: 'I understand. Too expensive compared with what: your budget, or another offer?',
    body: `Model to complete. Copy this page for each frequent objection.

## What the customer often means

- They compare with [another solution].
- They do not see yet what it brings them.

## What we answer

- [a concrete benefit, with a figure you can prove]
- [an example of a customer, with their consent]

## When they are right

[When our offer is not the right one. Saying so builds trust.]`,
  }),
  page('method/how-we-sell.md', 'How we want to sell', {
    kind: 'method',
    body: `This page describes your way of selling. The private advice given to each salesperson follows it. Keep what is like you, change the rest.

1. **Open.** Say who you are, why you are calling, and ask if this is a good time.
2. **Understand before you propose.** Ask open questions: what the customer does today, what bothers them, what they have tried.
3. **Say the need again** in their words, and check that you understood.
4. **Present only what answers that need.**
5. **Say the price simply**, then let the customer answer.
6. **Welcome an objection** with a question, without contradicting.
7. **End with a next step and a date**: who does what, and when.

## What we do not do

- Promise what we are not sure to keep.
- Criticise a competitor.
- Insist after a clear no.`,
  }),
];

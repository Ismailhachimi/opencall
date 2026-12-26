import type { Texts } from './texts.js';

export const french: Texts = {
  language: 'fr',
  locale: 'fr-FR',
  country: 'FR',
  timezone: 'Europe/Paris',
  company: 'Atelier Lumen',
  people: [
    ['claire', 'Claire Fontaine'],
    ['hugo', 'Hugo Delorme'],
    ['emma', 'Emma Laurent'],
    ['malik', 'Malik Haddad'],
    ['sofia', 'Sofia Marchetti'],
    ['yanis', 'Yanis Belkacem'],
  ],
  lines: [
    { e164: '+33199004210', label: 'Ventes' },
    { e164: '+33199004211', label: 'Service clients' },
  ],
  privacyContact: 'donnees@demo.example',
  /** 06 39 98 is kept for fiction by the French regulator. */
  customer: (n) => `+3363998${String((n * 23 + 101) % 10_000).padStart(4, '0')}`,

  firstNames:
    'Marie Karim Sophie Thomas Inès Paul Lucie Hugo Nadia Julien Camille Antoine Leïla Marc Élodie Samir Chloé Victor Aminata Olivier Jeanne Rachid Manon Étienne'.split(
      ' ',
    ),
  lastNames:
    'Dupont Benali Lemaire Girard Moreau Bernard Garnier Perrin Amrani Faure Lefèvre Diallo Rousseau Colin Marchand Haddad Renard Caron Nguyen Fabre Roche Barbier Leroux Vidal Blanchard Cordier Delattre Estève Fontanel Guérin Humbert Jacquet Keller Mercier Ollivier Pasquier Rivière Sabatier Traoré Weber'.split(
      ' ',
    ),
  companies: [
    'Boulangerie {name}',
    'Cabinet {name}',
    'Hôtel {name}',
    'Atelier {name}',
    'Clinique {name}',
    'Librairie {name}',
    'Restaurant {name}',
    'Agence {name}',
    'Pharmacie {name}',
    'Menuiserie {name}',
  ],

  topics: [
    ['Demande de devis', 'La personne veut un prix pour un projet.'],
    ['Suivi de commande', 'Où en est une commande déjà passée.'],
    ['Retard de livraison', 'La date promise est dépassée.'],
    ['Facture', 'Une erreur, un duplicata, un délai de paiement.'],
    ['Question technique', 'Pose, puissance, compatibilité.'],
    ['Réclamation', 'Produit abîmé ou qui ne fonctionne pas.'],
  ],
  tags: [
    ['Devis', '#1762c4'],
    ['Urgent', '#b3261a'],
    ['À relancer', '#7d5300'],
    ['Technique', '#0b7440'],
  ],
  gaps: [
    'Louez-vous des luminaires pour un événement ?',
    'Vos suspensions sont-elles compatibles avec la domotique ?',
    'Reprenez-vous les anciens luminaires ?',
    'Livrez-vous en Corse ?',
    'Peut-on payer en trois fois ?',
  ],
  pages: [
    {
      path: 'tarifs/remises.md',
      title: 'Prix et remises',
      say: 'Le modèle Orme est à 129 € hors taxes. À partir de dix pièces, je peux vous faire 12 %.',
      body: `## Remises

| Quantité | Remise | Orme, pièce |
| --- | --- | --- |
| 1 à 9 | aucune | 129,00 € |
| 10 à 49 | 12 % | 113,52 € |
| 50 et plus | 18 %, après accord de Hugo | 105,78 € |

Tous les prix sont hors taxes.

## Ce que le prix comprend

- Le luminaire, son ampoule et deux mètres de câble
- La livraison en France métropolitaine
- Cinq ans de garantie

**La pose n’est pas comprise.** Nous pouvons recommander un électricien, qui facture à part.

## Si c’est trop cher

Demander le budget prévu avant de parler de remise. Souvent, c’est la quantité qu’il faut revoir, pas le prix.
`,
      questions: 'C’est trop cher\nQuel est le prix ?\nLa pose est-elle comprise ?',
      kind: 'page',
    },
    {
      path: 'livraison/delais.md',
      title: 'Délais de livraison',
      say: 'Comptez cinq jours ouvrés après la commande, et je vous envoie le numéro de suivi.',
      body: `## Délais

- En stock : 5 jours ouvrés
- Sur mesure, laiton compris : 4 semaines

Une grande commande peut partir en deux fois. Demander d’abord à l’atelier.

## En cas de retard

Rappeler le client avant qu’il n’appelle, avec une nouvelle date.
`,
      questions: 'Où en est ma commande ?\nQuand serai-je livré ?\nCombien de temps pour du sur mesure ?',
      kind: 'page',
    },
    {
      path: 'technique/variateurs.md',
      title: 'Variateurs',
      say: 'Tous nos modèles depuis 2024 acceptent un variateur à fin de phase.',
      body: `## Compatibilité

Les modèles d’avant 2024 grésillent avec un variateur : proposer le remplacement du pilote.
`,
      questions: 'Est-ce que je peux mettre un variateur ?',
      kind: 'page',
    },
    {
      path: 'technique/garantie.md',
      title: 'Garantie',
      say: 'Tout est garanti cinq ans, et les pièces se remplacent.',
      body: `## Garantie

Cinq ans, pièces et main d’œuvre à l’atelier. Un produit arrivé abîmé est remplacé sans frais, avec deux photos.
`,
      questions: 'C’est garanti combien de temps ?\nIl est arrivé cassé',
      kind: 'page',
    },
    {
      path: 'méthode/appel.md',
      title: 'Comment nous menons un appel',
      say: '',
      body: `- [ ] Laisser la personne finir
- [ ] Demander à quoi servira la pièce avant de donner un prix
- [ ] Demander le budget avant de proposer une remise
- [ ] Finir avec une date
`,
      questions: '',
      kind: 'method',
    },
  ],

  slots: {
    product: ['lampes de bureau', 'suspensions', 'appliques murales', 'lampes à poser', 'dalles lumineuses'],
    quantity: ['douze', 'quinze', 'vingt', 'trente', 'quarante'],
    places: [
      ['notre salle de réunion', 'une salle de réunion'],
      ['la boutique', 'une boutique'],
      ['l’accueil', 'un accueil'],
      ['nos nouveaux bureaux', 'de nouveaux bureaux'],
      ['le restaurant', 'un restaurant'],
    ],
  },
  callback: 'Bonjour, {me}, d’Atelier Lumen. Vous avez cherché à nous joindre, je vous écoute.',
  scripts: [
    {
      topic: 0,
      why: 'Veut un devis pour {quantity} {product}',
      summary:
        'La personne équipe {site} et demande un prix pour {quantity} {product}. Elle trouve le tarif élevé, puis accepte de recevoir un devis avec la remise de quantité.',
      lines: [
        ['us', 'Atelier Lumen, {me}, bonjour. Que puis-je faire pour vous ?'],
        ['them', 'Bonjour, je refais {place} et il me faudrait {quantity} {product}.'],
        ['us', 'Très bien. Est-ce que vous avez déjà un modèle en tête ?'],
        ['them', 'J’ai vu le modèle Orme sur votre site, en blanc mat.'],
        ['us', 'Le modèle Orme est à 129 euros hors taxes l’unité.'],
        ['them', 'Ah oui, c’est quand même plus cher que ce que j’avais prévu.'],
        ['us', 'Qu’aviez-vous prévu comme budget, à peu près ?'],
        ['them', 'Plutôt autour de cent euros pièce, installation comprise si possible.'],
        ['us', 'À partir de dix pièces, je peux appliquer la remise de quantité, soit douze pour cent.'],
        ['them', 'D’accord, là c’est déjà plus raisonnable. Vous pouvez m’envoyer ça par écrit ?'],
        ['us', 'Je vous envoie le devis {due}, et je vous rappelle deux jours après pour en parler.'],
        ['them', 'Parfait, merci beaucoup, bonne journée.'],
      ],
      outcome: ['Attend un devis écrit avec la remise', 9],
      decision: ['Modèle Orme en blanc mat', 3],
      next: {
        text: 'Envoyer le devis pour {quantity} {product}, avec 12 % de remise',
        written: 'Je vous envoie le devis pour {quantity} {product}, avec 12 % de remise.',
        line: 10,
        days: 2,
      },
      objection: { kind: 'price', line: 5, answer: 8 },
      sentiment: ['positive', 11],
      question: { text: 'L’installation est-elle comprise dans le prix ?', line: 7, page: 0 },
      chapters: [
        ['Besoin', 0],
        ['Prix', 4],
        ['Suite', 9],
      ],
      note: 'Budget 100 € pièce. Décide avec son associé.',
      tag: 0,
      advice: [
        {
          kind: 'again',
          skill: 'price',
          title: 'Demander le budget avant de baisser le prix',
          observation: 'Vous avez posé une question au lieu de défendre le tarif.',
          suggestion: 'Gardez cet ordre : la question d’abord, la remise ensuite.',
          line: 6,
          method: true,
        },
        {
          kind: 'try',
          skill: 'discovery',
          title: 'Faire parler du projet avant de donner un prix',
          observation: 'Le prix arrive avant de savoir à quoi serviront les lampes.',
          suggestion: 'Essayez : « Comment servira cette pièce, et à quel moment de la journée ? »',
          line: 4,
          method: true,
        },
      ],
    },
    {
      topic: 0,
      why: 'Compare avec un concurrent pour {site}',
      summary:
        'La personne a déjà une offre concurrente pour {quantity} {product}. Elle veut comprendre la différence. Aucun rendez-vous n’a été pris.',
      lines: [
        ['us', 'Atelier Lumen, {me}, bonjour.'],
        ['them', 'Bonjour, j’ai reçu une offre pour {quantity} {product}, et je compare.'],
        ['us', 'Bien sûr. C’est pour quel endroit ?'],
        ['them', 'C’est pour {place}, on ouvre dans deux mois.'],
        ['us', 'Nos produits sont garantis cinq ans, et les pièces sont remplaçables.'],
        ['them', 'L’autre fournisseur me propose la même chose vingt pour cent moins cher.'],
        ['us', 'Je comprends. Je peux vous envoyer notre documentation.'],
        ['them', 'Oui, envoyez toujours, je regarderai. Au fait, vous louez aussi pour un événement ?'],
        ['us', 'Je me renseigne pour la location, et je vous envoie la documentation. Bonne journée.'],
      ],
      outcome: ['Compare encore, sans date', 7],
      next: {
        text: 'Envoyer la documentation, et une réponse sur la location',
        written: 'Je vous envoie notre documentation, et je vous réponds au sujet de la location.',
        line: 8,
        days: null,
      },
      objection: { kind: 'competitor', line: 5, answer: null },
      sentiment: ['neutral', 7],
      question: { text: 'Louez-vous aussi pour un événement ?', line: 7, gap: 0 },
      chapters: [
        ['Projet', 0],
        ['Concurrent', 5],
      ],
      note: 'Offre concurrente 20 % moins chère, ouverture dans deux mois.',
      tag: 2,
      advice: [
        {
          kind: 'try',
          skill: 'next_step',
          title: 'Finir avec une date',
          observation: 'Le client regardera la documentation, sans moment convenu pour en reparler.',
          suggestion: 'Essayez : « Je vous appelle jeudi matin, quand vous l’aurez lue ? »',
          line: 7,
          method: true,
        },
        {
          kind: 'try',
          skill: 'discovery',
          title: 'Demander ce qui compte, à part le prix',
          observation: 'On vous a dit la date d’ouverture, et vous êtes passé à la garantie.',
          suggestion: 'Essayez : « Qu’est-ce qui vous aiderait pour l’ouverture ? »',
          line: 3,
        },
      ],
    },
    {
      topic: 0,
      why: 'Veut {quantity} {product} de plus, comme l’an dernier',
      summary:
        'Une personne déjà cliente veut {quantity} {product} de plus, en laiton. Quatre semaines, c’est trop long pour elle. Elle prendrait la moitié d’abord, si l’atelier le peut.',
      lines: [
        ['us', 'Atelier Lumen, {me}, bonjour. Que puis-je faire pour vous ?'],
        [
          'them',
          'Bonjour, vous avez éclairé {place} l’an dernier. Il nous faudrait {quantity} {product} de plus.',
        ],
        ['us', 'Cela me fait plaisir. Dans la même finition ?'],
        ['them', 'Oui, exactement la même, en laiton.'],
        ['us', 'Le laiton se fait sur mesure, il faut compter quatre semaines.'],
        ['them', 'Quatre semaines ? C’est juste, nous pensions avoir fini avant.'],
        ['us', 'Je peux demander à l’atelier d’en livrer la moitié d’abord. Cela vous aiderait ?'],
        ['them', 'Oui, cela nous aiderait beaucoup.'],
        ['us', 'Je vois avec eux et je vous rappelle {due}.'],
        ['them', 'Parfait, j’attends votre appel.'],
      ],
      outcome: ['Prendrait la moitié d’abord', 7],
      decision: ['La même finition en laiton', 3],
      next: {
        text: 'Demander à l’atelier une livraison en deux fois, et rappeler',
        written: 'Je demande à l’atelier une livraison en deux fois, puis je vous rappelle.',
        line: 8,
        days: 2,
      },
      objection: { kind: 'timing', line: 5, answer: 6 },
      sentiment: ['positive', 7],
      question: { text: 'Combien de temps pour du sur mesure ?', line: 5, page: 1 },
      chapters: [
        ['Commande', 0],
        ['Quatre semaines', 4],
        ['Suite', 8],
      ],
      note: 'Déjà cliente. La moitié d’abord suffirait.',
      tag: 0,
      advice: [
        {
          kind: 'again',
          skill: 'objection',
          title: 'Chercher un arrangement',
          observation: 'Vous n’avez pas défendu les quatre semaines, vous avez trouvé comment faire avec.',
          suggestion: 'Refaites-le quand la date pose problème : de quoi a-t-on besoin en premier ?',
          line: 6,
        },
        {
          kind: 'try',
          skill: 'discovery',
          title: 'Demander la date qui compte',
          observation: 'On ne sait toujours pas pour quand il lui faut les lampes.',
          suggestion: 'Essayez : « Quelle est la date à ne pas manquer ? »',
          line: 5,
        },
      ],
    },
    {
      topic: 1,
      why: 'Où en est la commande {order}',
      summary:
        'La commande {order} est prête et part {due}. La personne voulait la date, car son électricien est déjà réservé.',
      lines: [
        ['us', 'Atelier Lumen, {me}, bonjour, je vous écoute.'],
        ['them', 'Bonjour, je voudrais savoir où en est ma commande, numéro {order}.'],
        ['us', 'Je regarde tout de suite. C’est à quel nom ?'],
        ['them', 'C’est au nom de la société, pour {place}.'],
        ['us', 'Je la vois. Elle est prête, elle part de l’atelier {due}.'],
        ['them', 'Très bien, parce que l’électricien est déjà réservé pour la pose.'],
        ['us', 'Je vous envoie le numéro de suivi dès que le transporteur nous le donne.'],
        ['them', 'C’est parfait, merci pour votre rapidité.'],
        ['us', 'Avec plaisir. Bonne journée.'],
      ],
      outcome: ['Rassuré sur la date', 7],
      next: {
        text: 'Envoyer le numéro de suivi de la commande {order}',
        written: 'Je vous envoie le numéro de suivi de votre commande {order}.',
        line: 6,
        days: 1,
      },
      sentiment: ['positive', 7],
      question: { text: 'Quel est le délai de livraison ?', line: 1, page: 1 },
      chapters: [
        ['Commande', 0],
        ['Livraison', 4],
      ],
      note: 'Électricien déjà réservé : ne pas décaler.',
      advice: [
        {
          kind: 'again',
          skill: 'next_step',
          title: 'Annoncer ce que vous allez faire',
          observation: 'Vous avez promis le numéro de suivi sans qu’on vous le demande.',
          suggestion: 'Refaites-le à chaque suivi de commande.',
          line: 6,
        },
      ],
    },
    {
      topic: 2,
      why: 'Livraison en retard, commande {order}',
      summary:
        'La commande {order} devait arriver {past}. La personne a perdu une demi-journée à l’attendre. Elle demande une nouvelle date ferme.',
      lines: [
        ['us', 'Atelier Lumen, {me}, bonjour.'],
        ['them', 'Bonjour, j’attends la commande {order} depuis {past} et je n’ai rien reçu.'],
        ['us', 'Toutes mes excuses. Je regarde ce qui s’est passé.'],
        ['them', 'J’ai bloqué une demi-journée pour rien, ce n’est pas sérieux.'],
        ['us', 'Vous avez raison, vous auriez dû être prévenu.'],
        ['them', 'Et maintenant, elle arrive quand ? C’est pour la Corse, vous livrez bien là-bas ?'],
        ['us', 'Le transporteur la garde à son dépôt. Je l’appelle et je vous donne une nouvelle date.'],
        ['them', 'Sans faute, parce que le chantier est arrêté.'],
        ['us', 'C’est noté, je vous rappelle {due} avant dix heures.'],
        ['them', 'Bon. J’attends votre appel.'],
      ],
      outcome: ['Attend une nouvelle date', 9],
      next: {
        text: 'Rappeler avec une nouvelle date pour la commande {order}',
        written: 'Je vous rappelle avec une nouvelle date pour votre commande {order}.',
        line: 8,
        days: 1,
      },
      sentiment: ['negative', 3],
      question: { text: 'Livrez-vous en Corse ?', line: 5, gap: 3 },
      chapters: [
        ['Retard', 0],
        ['Nouvelle date', 5],
      ],
      note: 'Chantier arrêté. A perdu une demi-journée.',
      tag: 1,
      advice: [
        {
          kind: 'again',
          skill: 'listening',
          title: 'Reconnaître le tort sans se justifier',
          observation: 'Juste après cette phrase, le client a demandé une date.',
          suggestion: 'Gardez cette phrase courte, puis passez à la solution.',
          line: 4,
        },
      ],
    },
    {
      topic: 3,
      why: 'Commande {order} facturée deux fois',
      summary: 'La personne a reçu deux fois la facture de la commande {order}. Un avoir lui sera envoyé.',
      lines: [
        ['us', 'Atelier Lumen, {me}, bonjour. Que puis-je faire pour vous ?'],
        ['them', 'Bonjour, j’ai reçu deux factures pour la commande {order}.'],
        ['us', 'Je vérifie. Les deux ont le même montant ?'],
        ['them', 'Oui, le même montant et la même date.'],
        ['us', 'C’est une erreur de notre part. Je fais annuler la seconde.'],
        [
          'them',
          'Il me faudrait un document pour ma comptable. Et la prochaine fois, on peut payer en trois fois ?',
        ],
        ['us', 'Je me renseigne. Et vous recevrez l’avoir par e-mail {due}.'],
        ['them', 'Très bien, je vous remercie.'],
      ],
      outcome: ['Recevra un avoir', 7],
      decision: ['Annuler la seconde facture', 4],
      next: {
        text: 'Envoyer l’avoir de la commande {order}',
        written: 'Je vous envoie l’avoir de votre commande {order}.',
        line: 6,
        days: 3,
      },
      sentiment: ['neutral', 7],
      question: { text: 'Peut-on payer en trois fois ?', line: 5, gap: 4 },
      chapters: [
        ['Erreur', 0],
        ['Avoir', 5],
      ],
      note: 'Avoir à envoyer à la comptable, pas au magasin.',
      advice: [
        {
          kind: 'again',
          skill: 'opening',
          title: 'Vérifier avant de conclure',
          observation: 'Votre question sur le montant a confirmé l’erreur en dix secondes.',
          suggestion: 'Une question courte, puis la décision.',
          line: 2,
        },
      ],
    },
    {
      topic: 4,
      why: 'Compatibilité des {product} avec un variateur',
      summary:
        'La personne fait poser nos {product} dans {site}. Elle demande si elles acceptent un variateur, puis si elles fonctionnent avec la domotique. La seconde question est restée ouverte.',
      lines: [
        ['us', 'Atelier Lumen, {me}, bonjour.'],
        ['them', 'Bonjour, l’électricien est chez nous, il pose vos {product} dans {place}.'],
        ['us', 'Je vous écoute.'],
        ['them', 'Est-ce qu’elles acceptent un variateur classique ?'],
        ['us', 'Oui, tous les modèles depuis 2024, avec un variateur à fin de phase.'],
        ['them', 'D’accord. Et avec la domotique ? Nous aimerions tout commander depuis un téléphone.'],
        ['us', 'Là, je préfère demander à l’atelier plutôt que de vous dire une bêtise.'],
        ['them', 'Je comprends. Il est là jusqu’à {later}.'],
        ['us', 'Je vous rappelle {due}. À quel numéro ?'],
        ['them', 'Celui-ci, il y a toujours quelqu’un.'],
      ],
      outcome: ['Attend la réponse de l’atelier', 7],
      next: {
        text: 'Demander à l’atelier pour la domotique et rappeler',
        written: 'Je demande à l’atelier pour la domotique, puis je vous rappelle.',
        line: 8,
        days: 2,
      },
      sentiment: ['unclear', 7],
      question: { text: 'Est-ce compatible avec la domotique ?', line: 5, gap: 1 },
      chapters: [
        ['Variateur', 0],
        ['Domotique', 5],
      ],
      note: 'Leur électricien est là jusqu’à {later}.',
      tag: 3,
      advice: [
        {
          kind: 'again',
          skill: 'listening',
          title: 'Dire que vous ne savez pas',
          observation: 'Vous avez promis une réponse au lieu d’en inventer une.',
          suggestion: 'Donnez aussi le moment de votre rappel, comme ici.',
          line: 6,
        },
      ],
    },
    {
      topic: 5,
      why: 'Deux {product} arrivées fendues',
      summary:
        'Deux {product} de la commande {order} sont arrivées fendues. La personne enverra des photos, et elles seront remplacées sans frais.',
      lines: [
        ['us', 'Atelier Lumen, {me}, bonjour, je vous écoute.'],
        ['them', 'Bonjour, on vient d’ouvrir la commande {order}, et deux {product} sont fendues.'],
        ['us', 'Toutes mes excuses. Est-ce que les cartons étaient abîmés aussi ?'],
        ['them', 'Oui, un côté est complètement enfoncé.'],
        ['us', 'Pouvez-vous m’envoyer deux photos, du carton et des pièces ?'],
        ['them', 'Oui, je le fais dans la journée. Et vous reprenez les anciens luminaires, au fait ?'],
        ['us', 'Je me renseigne et je vous le dirai en même temps.'],
        ['them', 'Très bien. Il me les faut vraiment avant {later}.'],
        ['us', 'Dès que j’ai les photos, je lance le remplacement, sans frais pour vous.'],
        ['them', 'D’accord, merci, c’est rassurant.'],
      ],
      outcome: ['Enverra des photos', 5],
      decision: ['Remplacement sans frais', 8],
      next: {
        text: 'Renvoyer deux {product} pour la commande {order}',
        written: 'Nous vous renvoyons deux {product} pour votre commande {order}.',
        line: 8,
        days: 1,
      },
      sentiment: ['positive', 9],
      question: { text: 'Reprenez-vous les anciens luminaires ?', line: 5, gap: 2 },
      chapters: [
        ['Problème', 0],
        ['Photos', 4],
        ['Remplacement', 7],
      ],
      note: 'Deux pièces fendues, carton enfoncé. Photos attendues.',
      tag: 1,
      advice: [
        {
          kind: 'again',
          skill: 'next_step',
          title: 'Rassurer avec une action précise',
          observation: 'La personne a dit « c’est rassurant » juste après votre phrase.',
          suggestion: 'Dites toujours ce que vous lancez, et ce que cela coûte.',
          line: 8,
        },
      ],
    },
  ],

  asides: {
    any: [
      [
        ['them', 'Attendez, je cherche le papier, je l’avais sous les yeux.'],
        ['us', 'Prenez votre temps.'],
        ['them', 'Voilà, je l’ai retrouvé, excusez-moi.'],
      ],
      [
        ['us', 'Je note votre adresse e-mail pour vous écrire au bon endroit.'],
        ['them', 'C’est contact, arobase, puis le nom de la société.'],
        ['us', 'Merci, c’est bien celle que j’ai dans votre fiche.'],
      ],
      [
        ['them', 'Une seconde, on me demande quelque chose. Oui, posez-le là, merci.'],
        ['us', 'Je vous en prie.'],
        ['them', 'Excusez-moi, je suis à vous.'],
      ],
      [
        ['them', 'Je ne vous entends pas très bien, vous pouvez répéter ?'],
        ['us', 'Bien sûr. Est-ce que c’est mieux comme cela ?'],
        ['them', 'Oui, beaucoup mieux, merci.'],
      ],
      [
        ['us', 'Vous êtes toujours à la même adresse ?'],
        ['them', 'Oui, la même. Par contre, la porte de côté est plus pratique pour les livraisons.'],
        ['us', 'C’est bon à savoir, je le note dans votre fiche.'],
      ],
      [
        ['them', 'Je peux vous mettre sur haut-parleur ? Ma collègue vient d’arriver.'],
        ['us', 'Bien sûr. Bonjour à vous deux.'],
        ['them', 'Voilà, nous vous entendons tous les deux.'],
      ],
    ],
    project: [
      [
        ['them', 'Il y a aussi un escalier un peu sombre, mais on verra cela plus tard.'],
        ['us', 'Je le note quand même, nous avons des modèles prévus pour les escaliers.'],
        ['them', 'Pourquoi pas, si le budget le permet.'],
      ],
      [
        ['us', 'Les travaux sont-ils déjà commencés ?'],
        ['them', 'Oui, la peinture est finie, il ne reste que l’électricité.'],
        ['us', 'Très bien, cela nous laisse un peu de marge.'],
      ],
      [
        ['them', 'Et pour la couleur, vous avez autre chose que du blanc ?'],
        ['us', 'Oui, blanc mat, noir, laiton, et un vert foncé depuis cet automne.'],
        ['them', 'Le vert foncé, tiens, je vais regarder les photos.'],
      ],
      [
        ['us', 'Quelle est la hauteur sous plafond, à peu près ?'],
        ['them', 'Deux mètres soixante-dix, je crois, je mesurerai pour être tranquille.'],
        ['us', 'Merci. À cette hauteur, il faut compter un point lumineux tous les deux mètres.'],
      ],
      [
        ['them', 'On m’a parlé d’ampoules qui fatiguent moins les yeux, c’est vrai ?'],
        ['us', 'Oui, une lumière plus chaude et sans scintillement, c’est ce que nous montons partout.'],
        ['them', 'Très bien, parce que mes collègues se plaignent beaucoup.'],
      ],
      [
        ['them', 'Vous avez un endroit où les voir allumées ?'],
        ['us', 'Oui, à côté de l’atelier. C’est ouvert en semaine.'],
        ['them', 'Très bien, je passerai peut-être la semaine prochaine.'],
      ],
    ],
  },
  voicemails: [
    [
      'Bonjour, je vous appelle pour un devis, il me faudrait {quantity} {product} pour {place}. Rappelez-moi dès que possible, merci.',
      'Veut un devis pour {quantity} {product}',
      'Rappeler pour le devis',
    ],
    [
      'Oui bonjour, c’est au sujet de la commande {order}. Je n’ai toujours pas de nouvelles et je commence à m’inquiéter. Merci de me rappeler.',
      'Sans nouvelles de la commande {order}',
      'Rappeler au sujet de la commande {order}',
    ],
    [
      'Bonjour, j’ai une question sur la pose des {product}. Je suis joignable jusqu’à dix-huit heures. Merci, au revoir.',
      'Question sur la pose des {product}',
      'Rappeler avant 18 h',
    ],
    [
      'Bonjour, je rappelle suite à votre message. Je suis disponible {later} matin. Au revoir.',
      'Vous rappelle, libre {later} matin',
      null,
    ],
    [
      'Bonjour, la facture de la commande {order} ne correspond pas au devis. Pouvez-vous vérifier et me rappeler ? Merci.',
      'La facture {order} ne correspond pas au devis',
      'Vérifier la facture {order}',
    ],
  ],
  reviews: [
    ['Ton calme, et la suite est annoncée clairement.', 'Reformuler la demande avant de répondre.'],
    ['Bonne question sur le budget, au bon moment.', 'Laisser un court silence après le prix.'],
    ['Les détails sont notés, personne n’a eu à les redemander.', 'Convenir d’un jour avant de raccrocher.'],
  ],
};

import type { Texts } from './texts.js';

/** Kept for drama by Ofcom, a thousand numbers in each city. */
const CITIES = [
  '207946',
  '117496',
  '161496',
  '121496',
  '131496',
  '113496',
  '191498',
  '141496',
  '151496',
  '114496',
];

export const english: Texts = {
  language: 'en',
  locale: 'en-GB',
  country: 'GB',
  timezone: 'Europe/London',
  company: 'Penhallow Lighting',
  people: [
    ['grace', 'Grace Holloway'],
    ['tom', 'Tom Ridley'],
    ['priya', 'Priya Nair'],
    ['daniel', 'Daniel Osei'],
    ['megan', 'Megan Pryce'],
    ['callum', 'Callum Reid'],
  ],
  lines: [
    { e164: '+442079460010', label: 'Sales' },
    { e164: '+442079460011', label: 'Customer service' },
  ],
  privacyContact: 'privacy@demo.example',
  customer: (n) => `+44${CITIES[n % CITIES.length]}0${100 + ((n * 37) % 900)}`,

  firstNames:
    'Alison Ben Charlotte Declan Ella Farah George Hannah Imran James Katie Liam Maya Neil Olivia Peter Rosie Sanjay Tessa Will Zoe Kwame Siobhan Owen'.split(
      ' ',
    ),
  lastNames:
    'Ashworth Bennett Coombes Doyle Ellison Farrow Gallagher Hussain Ingram Jarvis Kaur Lowe Mensah Nolan Okoro Patel Quigley Rowe Sharma Thornton Underhill Vaughan Whitaker Yates Barlow Chowdhury Dunmore Fenwick Goddard Hartley Iqbal Kendall Langley Marsden Norwood Pemberton Radcliffe Stanhope Tanner Winslow'.split(
      ' ',
    ),
  companies: [
    '{name} Bakery',
    '{name} & Sons',
    'The {name} Hotel',
    '{name} Interiors',
    '{name} Dental Care',
    '{name} Books',
    '{name} Architects',
    '{name} Joinery',
    '{name} Pharmacy',
    '{name} Catering',
  ],

  topics: [
    ['Quote', 'Somebody wants a price for a project.'],
    ['Order status', 'Where an order has got to.'],
    ['Late delivery', 'The date we promised has gone by.'],
    ['Invoice', 'A mistake, a copy, more time to pay.'],
    ['Technical question', 'Fitting, brightness, what works with what.'],
    ['Complaint', 'Something arrived damaged or does not work.'],
  ],
  tags: [
    ['Quote', '#1762c4'],
    ['Urgent', '#b3261a'],
    ['Follow up', '#7d5300'],
    ['Technical', '#0b7440'],
  ],
  gaps: [
    'Do you hire out lights for events?',
    'Do your lights work with smart home systems?',
    'Do you take old lights away?',
    'Do you deliver on Saturdays?',
    'Can we pay in instalments?',
  ],
  pages: [
    {
      path: 'prices/discounts.md',
      title: 'Prices and discounts',
      say: 'The Alder is £129 each, plus VAT. On ten or more, I can take 12% off.',
      body: `## Discounts

| Quantity | Discount | Alder, each |
| --- | --- | --- |
| 1 to 9 | none | £129.00 |
| 10 to 49 | 12% | £113.52 |
| 50 or more | 18%, once Tom has agreed | £105.78 |

All prices are before VAT.

## What the price covers

- The light, its bulb and two metres of cable
- Delivery anywhere on the mainland
- Five years of guarantee

**Fitting is not included.** We can recommend an electrician, who sends a separate bill.

## If it is too expensive

Ask what figure they had in mind before you mention a discount. Often the quantity is what needs to change, not the price.
`,
      questions: 'That is too expensive\nHow much is it?\nIs fitting included?\nDo you do trade prices?',
      kind: 'page',
    },
    {
      path: 'delivery/delivery-times.md',
      title: 'Delivery times',
      say: 'Allow five working days from the order, and I’ll send you the tracking number.',
      body: `## How long it takes

- In stock: 5 working days
- Made to order, brass included: 4 weeks

A large order can go out in two halves. Ask the workshop first.

## When we are late

Ring the customer before they ring us, with a new date.
`,
      questions: 'Where is my order?\nWhen will it arrive?\nHow long does made to order take?',
      kind: 'page',
    },
    {
      path: 'technical/dimmers.md',
      title: 'Dimmers',
      say: 'Everything we’ve made since 2024 works with a trailing-edge dimmer.',
      body: `## What works

Lights made before 2024 buzz on a dimmer: offer to replace the driver.
`,
      questions: 'Can I put it on a dimmer?\nWhy does it buzz?',
      kind: 'page',
    },
    {
      path: 'technical/guarantee.md',
      title: 'Guarantee',
      say: 'Everything is guaranteed for five years, and you can get spare parts for all of it.',
      body: `## Guarantee

Five years, parts and labour, at the workshop. Anything that arrives damaged is replaced free of charge: we only need two photos.
`,
      questions: 'How long is it guaranteed for?\nIt arrived broken',
      kind: 'page',
    },
    {
      path: 'method/calls.md',
      title: 'How we run a call',
      say: '',
      body: `- [ ] Let them finish
- [ ] Ask what the room is for before you give a price
- [ ] Ask about the budget before you offer a discount
- [ ] Finish with a date
`,
      questions: '',
      kind: 'method',
    },
  ],

  slots: {
    product: ['desk lamps', 'pendant lights', 'wall lights', 'table lamps', 'light panels'],
    quantity: ['twelve', 'fifteen', 'twenty', 'thirty', 'forty'],
    places: [
      ['our meeting rooms', 'some meeting rooms'],
      ['the shop', 'a shop'],
      ['our reception', 'a reception area'],
      ['the new office', 'a new office'],
      ['the restaurant', 'a restaurant'],
    ],
  },
  callback: 'Hello, it’s {me} from Penhallow Lighting. I’m just returning your call. How can I help?',
  scripts: [
    {
      topic: 0,
      why: 'Wants a quote for {quantity} {product}',
      summary:
        'The customer is doing up {site} and wants a price for {quantity} {product}. They found it expensive at first, then asked for a written quote with the quantity discount.',
      lines: [
        ['us', 'Penhallow Lighting, {me} speaking. How can I help?'],
        ['them', 'Oh, hi. We’re doing up {place} and I’m after {quantity} {product}.'],
        ['us', 'Lovely. Have you got anything particular in mind?'],
        ['them', 'I saw the Alder range on your website, the matt white one.'],
        ['us', 'The Alder is £129 each, plus VAT.'],
        ['them', 'Right. That’s a fair bit more than I was expecting.'],
        ['us', 'What sort of figure did you have in mind?'],
        ['them', 'More like a hundred pounds each, ideally with the fitting included.'],
        ['us', 'On ten or more I can take 12% off, which brings it down to just under £114.'],
        ['them', 'OK, that’s more like it. Could you put that in writing for me?'],
        ['us', 'I’ll send the quote over on {due}, and ring you a couple of days later to talk it through.'],
        ['them', 'Perfect, thanks ever so much.'],
      ],
      outcome: ['Wants a written quote with the discount', 9],
      decision: ['The Alder range, in matt white', 3],
      next: {
        text: 'Send the quote for {quantity} {product}, with 12% off',
        written: 'I will send you the quote for {quantity} {product}, with 12% off.',
        line: 10,
        days: 2,
      },
      objection: { kind: 'price', line: 5, answer: 8 },
      sentiment: ['positive', 11],
      question: { text: 'Is fitting included in the price?', line: 7, page: 0 },
      chapters: [
        ['What they need', 0],
        ['Price', 4],
        ['Next', 9],
      ],
      note: 'Budget is £100 each. Has to run it past a business partner.',
      tag: 0,
      advice: [
        {
          kind: 'again',
          skill: 'price',
          title: 'Ask about the budget before you lower the price',
          observation: 'You asked a question instead of defending the price.',
          suggestion: 'Keep that order: the question first, then the discount.',
          line: 6,
          method: true,
        },
        {
          kind: 'try',
          skill: 'discovery',
          title: 'Talk about the project before the price',
          observation: 'You gave the price without knowing what the lights are for.',
          suggestion: 'Try: “What’s the room used for, and at what time of day?”',
          line: 4,
          method: true,
        },
      ],
    },
    {
      topic: 0,
      why: 'Has a cheaper quote for {quantity} {product}',
      summary:
        'The customer already has a quote for {quantity} {product} from somebody else, 20% cheaper, and wants to know what makes ours different. No date was agreed to talk again.',
      lines: [
        ['us', 'Penhallow Lighting, {me} speaking.'],
        ['them', 'Hello, I’ve had a quote for {quantity} {product}, and I’m shopping around.'],
        ['us', 'Of course. Where are they going?'],
        ['them', 'They’re for {place}. We open in two months.'],
        ['us', 'Well, everything we make is guaranteed for five years, and you can always get spare parts.'],
        ['them', 'The other people are offering me the same thing for 20% less.'],
        ['us', 'I see. I can send you our brochure, if that helps.'],
        ['them', 'Yes, do, I’ll have a look. Do you hire out lights for events, by the way?'],
        ['us', 'I’ll find out about that, and I’ll get the brochure over to you.'],
      ],
      outcome: ['Still comparing, no date agreed', 7],
      next: {
        text: 'Send the brochure, and an answer about hire',
        written: 'I will send you our brochure, and an answer about hire.',
        line: 8,
        days: null,
      },
      objection: { kind: 'competitor', line: 5, answer: null },
      sentiment: ['neutral', 7],
      question: { text: 'Do you hire out lights for events?', line: 7, gap: 0 },
      chapters: [
        ['The project', 0],
        ['The other quote', 5],
      ],
      note: 'The other quote is 20% cheaper. They open in two months.',
      tag: 2,
      advice: [
        {
          kind: 'try',
          skill: 'next_step',
          title: 'Finish with a date',
          observation: 'They will read the brochure, but you did not agree when to talk again.',
          suggestion: 'Try: “Shall I ring you on Thursday morning, once you’ve had a look?”',
          line: 7,
          method: true,
        },
        {
          kind: 'try',
          skill: 'discovery',
          title: 'Ask what matters besides the price',
          observation: 'They told you when they open, and you moved on to the guarantee.',
          suggestion: 'Try: “What would make the opening easier for you?”',
          line: 3,
        },
      ],
    },
    {
      topic: 0,
      why: 'Wants {quantity} more {product}, same as last year',
      summary:
        'A returning customer needs {quantity} more {product} in brass. Four weeks is too long for them. They would take half of the order first, if the workshop can do it.',
      lines: [
        ['us', 'Penhallow Lighting, {me} speaking. How can I help?'],
        ['them', 'Hi, you did the lights for {place} last year. We need {quantity} more {product}.'],
        ['us', 'That’s good to hear. The same finish as last time?'],
        ['them', 'Yes, exactly the same, the brass.'],
        ['us', 'The brass is made to order, so you’re looking at four weeks.'],
        ['them', 'Four weeks? That’s tight. We were hoping to be finished by then.'],
        ['us', 'I could ask the workshop to send you half of them first. Would that help?'],
        ['them', 'That would help a lot, yes.'],
        ['us', 'Let me check with them, and I’ll call you back on {due}.'],
        ['them', 'Brilliant. Speak to you then.'],
      ],
      outcome: ['Would take half of the order first', 7],
      decision: ['The same brass finish as last time', 3],
      next: {
        text: 'Ask the workshop to send half first, and call back',
        written: 'I will ask the workshop to send half first, and call you back.',
        line: 8,
        days: 2,
      },
      objection: { kind: 'timing', line: 5, answer: 6 },
      sentiment: ['positive', 7],
      question: { text: 'How long does made to order take?', line: 5, page: 1 },
      chapters: [
        ['The order', 0],
        ['Four weeks', 4],
        ['Next', 8],
      ],
      note: 'Regular customer. Half of the order first would do.',
      tag: 0,
      advice: [
        {
          kind: 'again',
          skill: 'objection',
          title: 'Look for a way round',
          observation: 'You did not defend the four weeks. You found a way to make them work.',
          suggestion: 'Do it again whenever the date is the problem: what do they need first?',
          line: 6,
        },
        {
          kind: 'try',
          skill: 'discovery',
          title: 'Ask for the date that matters',
          observation: 'We still do not know when they need the lights.',
          suggestion: 'Try: “Which date can’t you miss?”',
          line: 5,
        },
      ],
    },
    {
      topic: 1,
      why: 'Where is order {order}?',
      summary:
        'Order {order} is packed and leaves on {due}. The customer wanted the date because their electrician is booked.',
      lines: [
        ['us', 'Penhallow Lighting, {me} speaking. How can I help?'],
        ['them', 'Hi, I’m just ringing to see where my order’s got to. It’s {order}.'],
        ['us', 'Let me have a look. What name is it under?'],
        ['them', 'It’ll be under the company name. It’s for {place}.'],
        ['us', 'Here we are. It’s all packed, and it leaves the workshop on {due}.'],
        ['them', 'Oh good, because I’ve got an electrician booked to fit them.'],
        ['us', 'I’ll send you the tracking number as soon as the courier gives it to me.'],
        ['them', 'That’s great, thanks for being so quick.'],
        ['us', 'No problem at all. Have a good day.'],
      ],
      outcome: ['Happy with the date', 7],
      next: {
        text: 'Send the tracking number for order {order}',
        written: 'I will send you the tracking number for your order {order}.',
        line: 6,
        days: 1,
      },
      sentiment: ['positive', 7],
      question: { text: 'When will my order arrive?', line: 1, page: 1 },
      chapters: [
        ['The order', 0],
        ['Delivery', 4],
      ],
      note: 'Electrician already booked: this date cannot move.',
      advice: [
        {
          kind: 'again',
          skill: 'next_step',
          title: 'Say what you will do next',
          observation: 'You offered the tracking number before anybody asked for it.',
          suggestion: 'Do the same every time somebody asks about an order.',
          line: 6,
        },
      ],
    },
    {
      topic: 2,
      why: 'Order {order} is late',
      summary:
        'Order {order} should have arrived on {past}. The customer took half a day off for nothing, and wants a new date that we can keep.',
      lines: [
        ['us', 'Penhallow Lighting, {me} speaking.'],
        ['them', 'Hello. I’ve been waiting for order {order} since {past}, and nothing’s turned up.'],
        ['us', 'I’m so sorry. Let me find out what’s happened.'],
        ['them', 'I took half a day off for this. It’s really not good enough.'],
        ['us', 'You’re right, somebody should have told you.'],
        ['them', 'So when is it actually coming? Do you deliver on Saturdays?'],
        ['us', 'The courier’s still got it at the depot. I’ll ring them, and get you a new date.'],
        ['them', 'Please do, because the builders can’t carry on without it.'],
        ['us', 'You’ll hear from me on {due}, before ten.'],
        ['them', 'All right. I’ll wait for your call.'],
      ],
      outcome: ['Waiting for a new date', 9],
      next: {
        text: 'Call back with a new date for order {order}',
        written: 'I will call you back with a new date for your order {order}.',
        line: 8,
        days: 1,
      },
      sentiment: ['negative', 3],
      question: { text: 'Do you deliver on Saturdays?', line: 5, gap: 3 },
      chapters: [
        ['The delay', 0],
        ['A new date', 5],
      ],
      note: 'The builders are held up. Lost half a day waiting in.',
      tag: 1,
      advice: [
        {
          kind: 'again',
          skill: 'listening',
          title: 'Say sorry without explaining',
          observation: 'They stopped complaining and asked for a date right after this sentence.',
          suggestion: 'Keep it this short, then go straight to what you will do.',
          line: 4,
        },
      ],
    },
    {
      topic: 3,
      why: 'Invoiced twice for order {order}',
      summary:
        'The customer was sent the same invoice twice for order {order}. The second one is cancelled, and a credit note will follow.',
      lines: [
        ['us', 'Penhallow Lighting, {me} speaking. How can I help?'],
        ['them', 'Hi there. I’ve had two invoices for order {order}.'],
        ['us', 'Let me check. Are they both for the same amount?'],
        ['them', 'Yes, same amount, same date.'],
        ['us', 'That’s our mistake, sorry. I’ll cancel the second one.'],
        [
          'them',
          'Could I have something in writing for my bookkeeper? And can we pay in instalments next time?',
        ],
        ['us', 'I’ll ask about that. And you’ll have a credit note by email on {due}.'],
        ['them', 'Great, thank you.'],
      ],
      outcome: ['Will get a credit note', 7],
      decision: ['Cancel the second invoice', 4],
      next: {
        text: 'Email the credit note for order {order}',
        written: 'I will email you the credit note for your order {order}.',
        line: 6,
        days: 3,
      },
      sentiment: ['neutral', 7],
      question: { text: 'Can we pay in instalments?', line: 5, gap: 4 },
      chapters: [
        ['Two invoices', 0],
        ['Credit note', 5],
      ],
      note: 'The credit note goes to the bookkeeper, not to the shop.',
      advice: [
        {
          kind: 'again',
          skill: 'opening',
          title: 'Check first, then answer',
          observation: 'One question about the amount was enough to see the mistake.',
          suggestion: 'One short question, then the decision.',
          line: 2,
        },
      ],
    },
    {
      topic: 4,
      why: 'Will the {product} work with a dimmer?',
      summary:
        'The customer is having our {product} fitted in {site}, and asked about dimmers, then about smart home systems. We could not answer the second question yet.',
      lines: [
        ['us', 'Penhallow Lighting, {me} speaking.'],
        ['them', 'Hello. I’ve got the electrician here, he’s fitting your {product} in {place}.'],
        ['us', 'Right, go ahead.'],
        ['them', 'Will they work with an ordinary dimmer?'],
        ['us', 'Yes, everything we’ve made since 2024 does, as long as it’s a trailing-edge one.'],
        ['them', 'OK. What about smart home systems? We’d love to run it all from a phone.'],
        ['us', 'I’d rather ask the workshop than tell you something wrong.'],
        ['them', 'Fair enough. He’s here until {later}.'],
        ['us', 'I’ll ring you back on {due}. Which number’s best?'],
        ['them', 'This one’s fine, there’s always somebody in.'],
      ],
      outcome: ['Waiting for an answer from the workshop', 7],
      next: {
        text: 'Ask the workshop about smart home systems, and call back',
        written: 'I will ask the workshop about smart home systems, and call you back.',
        line: 8,
        days: 2,
      },
      sentiment: ['unclear', 7],
      question: { text: 'Do your lights work with smart home systems?', line: 5, gap: 1 },
      chapters: [
        ['Dimmers', 0],
        ['Smart home', 5],
      ],
      note: 'Their electrician is there until {later}.',
      tag: 3,
      advice: [
        {
          kind: 'again',
          skill: 'listening',
          title: 'Say so when you do not know',
          observation: 'You promised an answer instead of making one up.',
          suggestion: 'Always give the day of your call back, as you did here.',
          line: 6,
        },
      ],
    },
    {
      topic: 5,
      why: 'Two {product} arrived cracked',
      summary:
        'Two of the {product} in order {order} arrived cracked. The customer is sending photos, and we will replace them free of charge.',
      lines: [
        ['us', 'Penhallow Lighting, {me} speaking. How can I help?'],
        ['them', 'Hi, we’ve just opened order {order}, and two of the {product} are cracked.'],
        ['us', 'Oh no, I’m sorry. Was the box damaged as well?'],
        ['them', 'Yes, one side’s completely crushed.'],
        ['us', 'Could you send me two photos, one of the box and one of the lights?'],
        ['them', 'Yes, I’ll do that today. Do you take old lights away, by the way?'],
        ['us', 'I’ll find out, and let you know at the same time.'],
        ['them', 'OK. I really do need them by {later}.'],
        ['us', 'As soon as I have the photos I’ll send the new ones out, at no cost to you.'],
        ['them', 'OK, thank you. That’s a relief.'],
      ],
      outcome: ['Sending two photos today', 5],
      decision: ['Replaced free of charge', 8],
      next: {
        text: 'Send two new {product} for order {order}',
        written: 'We will send you two new {product} for your order {order}.',
        line: 8,
        days: 1,
      },
      sentiment: ['positive', 9],
      question: { text: 'Do you take old lights away?', line: 5, gap: 2 },
      chapters: [
        ['What is broken', 0],
        ['Photos', 4],
        ['Replacement', 7],
      ],
      note: 'Two cracked, box crushed on one side. Photos on their way.',
      tag: 1,
      advice: [
        {
          kind: 'again',
          skill: 'next_step',
          title: 'Reassure with something precise',
          observation: 'The customer said “That’s a relief” right after this sentence.',
          suggestion: 'Always say what happens next, and what it costs them.',
          line: 8,
        },
      ],
    },
  ],

  asides: {
    any: [
      [
        ['them', 'Hang on, let me find the bit of paper. I had it a minute ago.'],
        ['us', 'Take your time.'],
        ['them', 'Here it is. Sorry about that.'],
      ],
      [
        ['us', 'Can I check your email address while I’ve got you?'],
        ['them', 'It’s hello at, and then the name of the company.'],
        ['us', 'Thanks, that’s the one I’ve got here.'],
      ],
      [
        ['them', 'One second, somebody’s asking me something. Yes, just put it down there, thanks.'],
        ['us', 'Of course.'],
        ['them', 'Sorry, I’m back with you.'],
      ],
      [
        ['them', 'Sorry, you’re breaking up a bit. Could you say that again?'],
        ['us', 'Of course. Is that any better?'],
        ['them', 'Much better, thanks.'],
      ],
      [
        ['us', 'Are you still at the same address?'],
        ['them', 'Yes, same place. The side door’s easier for deliveries, though.'],
        ['us', 'Good to know. I’ll put that on your file.'],
      ],
      [
        ['them', 'Do you mind if I put you on speaker? My colleague’s just come in.'],
        ['us', 'Not at all. Hello to you both.'],
        ['them', 'There we go, we can both hear you now.'],
      ],
    ],
    project: [
      [
        ['them', 'There’s a staircase that’s a bit dark as well, but we’ll come to that later.'],
        ['us', 'I’ll make a note of it. We do a few lights that are meant for stairs.'],
        ['them', 'Maybe, if there’s any money left.'],
      ],
      [
        ['us', 'Has the work started yet?'],
        ['them', 'Yes, the painting’s finished. It’s only the electrics now.'],
        ['us', 'Good, that gives us a bit of time.'],
      ],
      [
        ['them', 'What colours do they come in, apart from white?'],
        ['us', 'Matt white, black, brass, and a dark green we brought out in the autumn.'],
        ['them', 'Ooh, dark green. I’ll have a look at the photos.'],
      ],
      [
        ['us', 'How high are the ceilings, roughly?'],
        ['them', 'About two metres seventy, I think. I’ll measure them to be sure.'],
        ['us', 'Thanks. At that height you want a light every two metres or so.'],
      ],
      [
        ['them', 'Somebody told me some bulbs are easier on the eyes. Is that true?'],
        ['us', 'It is. A warmer light that doesn’t flicker, and that’s what we fit in everything.'],
        ['them', 'Good, because I’ve had a few complaints at work.'],
      ],
      [
        ['them', 'Have you got somewhere we could come and see them lit?'],
        ['us', 'We do, next to the workshop. It’s open on weekdays.'],
        ['them', 'Good. I might pop in next week.'],
      ],
    ],
  },
  voicemails: [
    [
      'Hi, I’m after a quote for {quantity} {product} for {place}. Could you give me a ring when you get a minute? Thanks, bye.',
      'Wants a quote for {quantity} {product}',
      'Call back about the quote',
    ],
    [
      'Hello, it’s about order {order}. I still haven’t heard anything and I’m starting to worry. Could somebody call me back, please?',
      'No news of order {order}',
      'Call back about order {order}',
    ],
    [
      'Hi, I’ve got a question about fitting the {product}. You can get hold of me until six. Thanks, bye.',
      'Question about fitting the {product}',
      'Call back before 6 pm',
    ],
    [
      'Hello, I’m just returning your call. I’m free on {later} morning. Speak soon, bye.',
      'Returning our call, free on {later} morning',
      null,
    ],
    [
      'Hello, the invoice for order {order} doesn’t match the quote. Could you check it and ring me back? Thank you.',
      'Invoice {order} does not match the quote',
      'Check the invoice for order {order}',
    ],
  ],
  reviews: [
    [
      'You stayed calm, and the customer knew what would happen next.',
      'Say back what they asked for before you answer.',
    ],
    ['Good question about the budget, at the right moment.', 'Leave a little silence after the price.'],
    ['You wrote down the details, so nobody had to ask twice.', 'Agree on a day before you hang up.'],
  ],
};

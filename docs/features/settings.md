# Settings

`apps/web/src/app/(app)/settings/`. The API decides who may do what. `sections.ts` only hides what would be refused.

| Page                  | Who opens it      | Holds                                                                                 |
| --------------------- | ----------------- | ------------------------------------------------------------------------------------- |
| Numbers               | admin             | Who answers, hours, menu, messages, recording, carriers                               |
| Team                  | admin             | People, roles, invitations, teams                                                     |
| Recording and privacy | admin, supervisor | What is recorded, made of it and kept. Requests from people. Who listened             |
| Call analysis         | admin, supervisor | What it needs, language, advice per week, what leaves the server, reasons for calling |
| Models and keys       | admin             | Keys of the services, who transcribes, sums up, advises and speaks, spending          |
| Tags                  | admin, supervisor | The words put on calls: name, colour, number of calls                                 |
| Integrations          | admin             | Webhooks, API keys                                                                    |
| Organization          | admin             | Name, country, time zone, length of a conversation. Deletion: owner                   |

A supervisor sees only the requests from people, the reasons for calling and the tags.

## Rules

- A page starts with where things stand, in one sentence.
- A choice says its consequence in one short sentence, without legal words.
- What cannot be taken back is asked twice, with `Confirm`. Never `window.confirm`.
- A switch that waits for another one says so on itself, before its explanation.
- A refusal is said next to the button: `meta: { shown: true }` on the mutation, then `<Refusal error />`. Without it, a message appears at the bottom.
- The API answers in English. The French is in `lib/errors.ts`: add yours there when you add an error.
- The editor of a number is saved whole, by one button: settings, typed messages, uploaded sounds, removals. Until then, callers hear what they heard before. Order: messages, settings, removals.
- A number says what callers get now (`numbers/callers.ts`). It repeats the rules of `receive` and `ringNext` in the engine: change both.
- What we write or say for an organization is in the language of its country, `companyLanguage` in `contracts`, until somebody chooses another. This holds for greetings, notices, summaries and ready-made reasons.
- On the page of a number, French says "Valider" for saving: "enregistrer" also means recording.

## Models and keys

`settings/models/`. Made for somebody who never used an API: paste one key, and everything it can do is on. How it is decided: [models](../architecture/models.md).

- **Your keys**: one row per service, with what it does, where the data goes, and its state. A key is checked when it is saved, and nothing is kept if it is refused. It is never shown again.
- **Before your calls are written down**: the switches that are still off, with links. We never switch them on: staff and callers must know first ([0009](../decisions/0009-recording-and-privacy.md)).
- **Who does what**: transcription, summaries, advice, voice. The recommended one first, its cost in words that people understand, and which key to add when nobody can.
- **Voice**: listen to a sample, then to your own sentence, then choose. "Read them all again" gives the voice to the messages of before. If the service fails, a message keeps its old sound.
- **Spending**: by task, this month. Your keys and those of the server are counted apart.

## Who rings

- Somebody who joins is added to every number that rang **everybody** at that moment: no team, and each active member by name. A number with a team, or with only some people, is a choice: it does not change. `Memberships.join` does it in the transaction of the joining.
- The Team page says who rings on no number: not by name, not through a team, not through a key of a menu.
- "New link" invites the same address again. The former link stops working.

## First steps

`inbox/first-steps.tsx`, on the Calls page, for owners and admins of a new organization. Each step ticks from real data: numbers, hours, messages, members, calls. The microphone ticks once this browser has heard a voice. The list goes away when all is done (the team is optional), after 20 calls, or when hidden, in that browser only.

## One's own account

`account.tsx` and `sound.tsx`: name, password, language, microphone, headset, ring, shortcuts. Devices are chosen per browser (`phone/preferences.ts`) and a call in progress takes them at once. The recording made to hear oneself never leaves the page.

The email address cannot be changed yet: see [security](../architecture/security.md).

## Words that must stay true

These texts say what the code does. Change both together.

| Text                              | File                       | Must match                                          |
| --------------------------------- | -------------------------- | --------------------------------------------------- |
| Text for the staff                | `privacy/staff-text.ts`    | [privacy.md](../architecture/privacy.md)            |
| Page for customers `/notice/<id>` | `app/notice/[id]/page.tsx` | `GET /api/notices/:id`                              |
| What leaves this server           | `analysis/leaves.tsx`      | [analysis.md](../architecture/analysis.md)          |
| "The notice is missing"           | `privacy/recorded.tsx`     | `planCapture`: no notice, no incoming call recorded |
| Where each service keeps data     | `models/words.ts`          | [analysis.md](../runbooks/analysis.md)              |
| Notices played to callers         | `contracts/src/notice.ts`  | The API builds them again when the settings change  |

Tests: `tests/e2e/settings.spec.ts`, and `models.spec.ts` for the keys, the voice and the limit.

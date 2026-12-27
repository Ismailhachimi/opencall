# Changelog

What changes for people who use or host OpenCall. The format follows [Keep a Changelog](https://keepachangelog.com).

## 0.2.2, 2026-12-27

### Fixed

- A click could be lost, with an error 502, when it came about six seconds after the last one: the gateway used a connection that the API was closing
- With Dokploy, browsers and the carrier can reach the server at two addresses, `PUBLIC_IP` and `SIP_PUBLIC_IP`: the site and the sound of browsers can stay behind a VPN

### New

- A guide to keep OpenCall behind a VPN, with the script that closes its ports: `docs/runbooks/vpn.md`

## 0.2.1, 2026-12-27

### Fixed

- During a recorded call, a red lamp blinks beside the voices, and a red line runs under all that is recorded
- A recorded call put on hold said "Paused" and offered to record again, though its recording goes on
- Mute pressed at the very moment when a hold ends is no longer lost
- When the recorder does not start, the bar says so, and one click tries again
- A call that was on hold sometimes stayed in two recordings when it was also transcribed
- Somebody who has just accepted an invitation no longer appears twice in the team for a moment

## 0.2.0, 2026-12-27

New interface, conversations turned into text, a knowledge base, a weekly report, your own models and keys, and an assistant for the hours when nobody can answer. Not tried yet on the public phone network, nor with a real language model: [what is checked](docs/progress/STATUS.md).

### Read this before updating

- **Old data now gets deleted.** The first version kept everything. Recordings now live 30 days, voicemails 90, calls 365. After the update nothing is deleted for its age during 30 days: choose your periods in Settings, Recording and privacy.
- **Callers now hear a notice before they are recorded.** Numbers that recorded calls go on, with a ready-made notice that you can change in Settings, Numbers. On the calls that you make, say the sentence on the screen, then press "Told, record".
- `GET /api/calls?view=todo` no longer lists calls of ours that nobody picked up, nor missed calls of people we have spoken with since. They are in `view=all`. `waitSec` of a voicemail stops when the message begins.
- The page and the route of analytics are gone: `GET /api/reports/weekly` replaces `GET /api/analytics`.
- Recordings that a hold had cut in several files become one when the server starts, except those already transcribed.
- Webhooks: the new event `contact.erased` is added to those you have. It carries `numbers` and no `call`.
- With one key for every organization of the server, all of them together stop at 100 dollars a month: `AI_SERVER_MONTHLY_LIMIT_USD`. Raise it if one organization alone may spend more.
- **An organization with a key of OpenAI or Mistral can now have its calls transcribed there too**, if this server has no transcription of its own and the organization had switched it on. Look at Settings, Models and keys.
- `GET /api/ai/settings` only holds the language and the number of advices. Keys, choices and spending moved to `/api/ai/models`, `/api/ai/keys` and `/api/ai/tasks`. Your key, models and limit are kept.
- `.env` has new, optional lines. Compare yours with `.env.example`.

### New

- New interface: a phone bar that never moves, a key for every action, new colours and typefaces, light and dark
- Missed calls are people to call back, taken by a colleague or planned for a day. Done can be undone, one by one or together
- Transcripts made on your own server, optional, both voices apart
- With a language model of your choice, optional: summary, promises, reason of the call, mood of the customer, each with the words that prove it. The spending is counted and limited
- Models and keys: connect Claude, OpenAI, Mistral or ElevenLabs by pasting a key. One is enough: it transcribes, sums up, advises and speaks, as far as it can, with the models we recommend. Several can share the work
- Your messages read by a voice of ElevenLabs or Mistral, that you listen to before choosing. All the messages can be read again at once
- A pause after each conversation before the next call rings, if you want one: Settings, Organization. Callers wait with music, and anybody can end their own pause
- The public page about calls names the companies whose software gets them
- Every message of the server is now in French too
- Before any number, one click makes a made-up customer call you. A pretend number says that nobody can dial it
- After a call, the message to the customer is already written: one sentence for each promise, each with its second to listen to. It opens in your own email or as a text, and never leaves by itself
- Private advice after a call, and a progress page, for the salesperson alone
- Reviews of a call, written by a manager and read by the person
- Knowledge base: Markdown pages in folders, import of files and web pages, search, the page of a number opens during its calls, questions that no page answers
- When nobody can answer, an assistant can talk with the caller, optional and off by default: it says that it is a machine, answers from your public pages only, and writes down the request, which waits in the list to call back. It never confirms anything. If something is wrong, the caller gets the voicemail. Listen to it before you switch it on: `docs/runbooks/assistant.md`
- Weekly report on two pages, with lists, export and print. Live page redone
- Recording: told first, by hand, a share, or all calls. Pause, refuse with the star key, people never recorded
- Privacy: ages, erasure and copy of a person, do not call, hold for a dispute, log of who listened, public page for customers
- Carriers that ask for a registration, such as flat-rate French trunks
- Recordings on any S3 storage, or on the included Garage
- A new organization starts with a short list of first steps. A pretend number tries everything in one click, without a carrier
- Everyone chooses and tries their microphone and headset, changes their name and password, and can leave an organization
- Settings: a page for the tags. The country gives the language of the messages and of the summaries, and proposes the time zone
- A dialer behind "New call": the last people, the contacts and a whole number each call in one click. On a phone it has the whole screen, with keys
- Contacts come from a file: CSV of any program, or the cards of a phone. You check the columns first, and nobody is added twice
- A device can ring while OpenCall is closed, once its owner says so: a phone in a pocket, a computer with no OpenCall page open. It needs https. On an iPhone, OpenCall is first added to the home screen
- `make demo`: an invented company to look around

### Fixed

- A number that cannot record no longer hides it: during the call, the key says why and opens the right setting. Admins also see it above the list of calls
- Recorded calls are easy to find: they have their own list, and a sign in the others
- A call put on hold gives one recording, no longer several. The hold is drawn at its place, and the player jumps over it
- The recording holds the music that the customer heard on hold, never what was said then. Click on a hold to listen to it
- The report says how many hung up while they waited, and lists them
- The voice drawn during a call stays there after a hold, which is marked in yellow
- The time on hold is counted: during the call, on its page, in the report, in the CSV file and in the webhooks. Past calls too
- A call that arrived at the very moment of the regular check, every 20 seconds, was hung up at once. Rare, but in every version so far
- Two people who bought an included number at the same moment could both get an error
- A page closed at the very moment it connected left its person available for ever, and callers rang for nobody. A call that came while a page reloaded went to voicemail
- The sound of a call erased in the very second when it ended could stay on the disk
- Known flaws in the libraries that read web pages and archives: `domutils` and `adm-zip` updated

## 0.1.0, 2026-12-26

The first version.

- Calls in the browser, shared numbers, opening hours, phone menu, greetings, voicemail, recording, transfers, silent listening
- Team inbox, contacts, live view, analytics, webhooks and API
- Several organizations per person, four roles, invitations and password reset by email
- Twilio, with numbers bought from the app, and any SIP trunk
- Docker Compose files for a laptop, a server, and Dokploy
- A simulated phone network, for trying and testing without a carrier
- Fixed: after hanging up, the next waiting call could ring without showing on screen

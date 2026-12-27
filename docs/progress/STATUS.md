# Status

Updated 2026-12-27. **The second version works on one machine, against a simulated phone network. It has never carried a call on the real phone network, and no real language model has read a call yet.**

## How it was checked

| Check                                                          | Result                                                                                                      |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Unit tests (`make check`), database tests included             | 645 pass                                                                                                    |
| End-to-end scenarios (`make e2e`), real SIP calls              | 183 pass, on 2026-12-27, in 9 minutes                                                                       |
| Real speech to text, French and English (`@speech`, on demand) | 12 of 12 calls written on the right side                                                                    |
| Update of a first version that holds calls and a recording     | starts with the old settings file, nothing lost, 15 scenarios pass on it                                    |
| Review by other eyes: server (24 faults), screens (32 faults)  | all corrected, with tests where possible                                                                    |
| Every page read again as an agent, a supervisor and an owner   | wrong numbers, dead buttons, words that differ: corrected, with tests where possible                        |
| Five people erased by number, in the demonstration             | no trace of the number in any table                                                                         |
| Private advice                                                 | no route, export, webhook or key gives it                                                                   |
| 20,000 contacts                                                | found in 3 to 37 ms                                                                                         |
| 200,000 invented calls, on a laptop, without summaries         | report in 62 ms; 95,577 old calls deleted in 8.6 s, without blocking the server                             |
| Dokploy file, first version, started behind a real Traefik     | site and API answer. Not repeated since                                                                     |
| Behind a VPN: two addresses, and the firewall script           | 11 simulated calls with two addresses; the script against an imitated carrier and stranger. No real VPN yet |

**The [assistant](../architecture/assistant.md) was tried with an imitated language model**: its answers are written in advance, and come at the speed of a small real one. The rest was real: SIP calls from the simulator, LiveKit, Piper, and Parakeet for the measures below. The end-to-end scenarios imitate the hearing too. From the end of the caller's voice to the first sound of the answer: 1.26 s in the middle, 1.41 s for the slow turns, over 24 turns and 4 calls at once ([details](../decisions/0015-assistant.md)). Real calls check the request in the morning list, the star key, an interruption, a hang-up, two callers at once, and the voicemail after a refused key, a slow model, no money left and a worker that dies.

## Not checked

- **The assistant with a real model, a real voice service or a real phone line.** What it understands and how well it answers are unknown. The live requests to ElevenLabs, Mistral and OpenAI only met imitations written from their documentation, in unit tests and not in a call. Try it first with **Call it now** ([steps](../runbooks/assistant.md)). To look at first: the delay, and callers with an accent or in a noisy place.
- A real Twilio account, a real SIP trunk, a real flat-rate line (OVH). The registration gateway only met Asterisk.
- **Real keys of Claude, OpenAI, Mistral and ElevenLabs**: texts, transcription, voices. Only this was seen for real: each of the four refuses a wrong key, and we say so. The answers in the tests are imitations, written from their documentation. To look at first: whether Mistral takes FLAC sound, and how OpenAI and ElevenLabs name a missing right.
- **The quality of a real language model.** Quality and cost: run `apps/api/scripts/quality-gate.mjs` with your key first ([steps](../runbooks/analysis.md)).
- Transcription of real telephone calls, with noise and accents. Its speed on a small server.
- A real Dokploy, a public server, a real mail server.
- A device that rings while OpenCall is closed, through the real service of Google, Apple or Mozilla. Tested on both sides of it: what our server sends, and what the browser shows.
- Safari, Firefox, screen readers. Real microphones and headsets.
- More than 50 calls at once. Calls lasting hours.
- The texts about privacy follow the public guidance of the CNIL. No lawyer has read them.

## Known limits

- Recordings miss the first 0.7 to 0.9 seconds. So does what follows a pause, a hold or a transfer. The parts become one recording when the call ends.
- Card numbers are removed from texts, not from the sound: pause the recording.
- **On a trunk over UDP, and through the registration gateway, a very busy server can lose an arriving call.** The carrier repeats its request, and LiveKit SIP 1.30.0, the latest, drops both. Seen about once in 140 calls with test calls in parallel. Twilio is connected over TCP, which does not repeat. To report to LiveKit.
- With 28 voicemails starting at once on a laptop, recorders started up to 15 seconds late and the beginning of messages was lost.
- The tone does not wait for the recorder. After a greeting of two seconds, a very busy server loses the first words of the message. The greeting that we propose lasts long enough.
- After the database is restored from a backup, refusals and do-not-call requests made since are lost. Erasures are applied again.
- Recordings are not encrypted by OpenCall: encrypt the disk.
- No payment: a plan has limits, nobody is charged.
- On your own carrier, no spending limit on outgoing calls: set one at the carrier.
- French numbers: the company documents are filed in the Twilio console.
- A person cannot change their email address ([why](../architecture/security.md)).
- Organizations that set up call analysis before migration 0006 keep French for their summaries: nothing says whether it was chosen. Change it in Settings, Call analysis.

## Next, in this order

1. The VPS with Dokploy ([steps](../runbooks/dokploy.md)), one real number, one real call. Fix what the simulator could not show.
2. The quality gate with a real model, on 30 calls: under 6 dollars.
3. HubSpot, then Pipedrive: the call, its summary and its promises in the CRM.
4. Transfer to an outside number.
5. Payment, optional, for people who host OpenCall for others ([0005](../decisions/0005-organizations-and-numbers.md)).
6. The assistant with real keys: twenty conversations by hand, then one number at night.

# Status

Updated 2026-12-26. **The second version works on one machine, against a simulated phone network. It has never carried a call on the real phone network, and no real language model has read a call yet.**

## How it was checked

| Check                                                          | Result                                                                               |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Unit tests (`make check`), database tests included             | 574 pass                                                                             |
| End-to-end scenarios (`make e2e`), real SIP calls              | 163 pass, not yet in one run: the test machine ran out of memory (see below)         |
| Real speech to text, French and English (`@speech`, on demand) | 12 of 12 calls written on the right side                                             |
| Update of a first version that holds calls and a recording     | starts with the old settings file, nothing lost, 15 scenarios pass on it             |
| Review by other eyes: server (24 faults), screens (32 faults)  | all corrected, with tests where possible                                             |
| Every page read again as an agent, a supervisor and an owner   | wrong numbers, dead buttons, words that differ: corrected, with tests where possible |
| Five people erased by number, in the demonstration             | no trace of the number in any table                                                  |
| Private advice                                                 | no route, export, webhook or key gives it                                            |
| 20,000 contacts                                                | found in 3 to 37 ms                                                                  |
| 200,000 invented calls, on a laptop, without summaries         | report in 62 ms; 95,577 old calls deleted in 8.6 s, without blocking the server      |
| Dokploy file, first version, started behind a real Traefik     | site and API answer. Not repeated since                                              |

## Not checked

- **All the end-to-end scenarios in one run, since the models were added.** Each passed at least once, over several runs. Other stacks shared the 8 GB of Docker, which killed programs: 1 to 14 scenarios failed in each run, rarely the same ones. The two of `transcripts.spec.ts` that wait for a real recording (lines 31 and 202) failed twice. Run `make e2e` again on a quiet machine.
- A real Twilio account, a real SIP trunk, a real flat-rate line (OVH). The registration gateway only met Asterisk.
- **Real keys of Claude, OpenAI, Mistral and ElevenLabs**: texts, transcription, voices, and the free check of a key. The answers in the tests are imitations, written from their documentation. To look at first: whether Mistral takes FLAC sound, and how OpenAI and ElevenLabs name a missing right.
- **The quality of a real language model.** Quality and cost: run `apps/api/scripts/quality-gate.mjs` with your key first ([steps](../runbooks/analysis.md)).
- Transcription of real telephone calls, with noise and accents. Its speed on a small server.
- A real Dokploy, a public server, a real mail server.
- A device that rings while OpenCall is closed, through the real service of Google, Apple or Mozilla. Tested on both sides of it: what our server sends, and what the browser shows.
- Safari, Firefox, screen readers. Real microphones and headsets.
- More than 50 calls at once. Calls lasting hours.
- The texts about privacy follow the public guidance of the CNIL. No lawyer has read them.

## Known limits

- Recordings miss the first 0.7 to 0.9 seconds. A pause, a hold or a transfer starts a new file, so each loses as much.
- Card numbers are removed from texts, not from the sound: pause the recording.
- **On a trunk over UDP, and through the registration gateway, a very busy server can lose an arriving call.** The carrier repeats its request, and LiveKit SIP 1.30.0, the latest, drops both. Seen about once in 140 calls with test calls in parallel. Twilio is connected over TCP, which does not repeat. To report to LiveKit.
- With 28 voicemails starting at once on a laptop, recorders started up to 15 seconds late and the beginning of messages was lost.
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
6. The first voice agent: a participant in the room, like the media worker.

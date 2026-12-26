# Status

Updated 2026-12-26. **V1 works on one machine, against a simulated phone network. It has never carried a call on the real phone network.**

## How it was checked

| Check                                                  | Result               |
| ------------------------------------------------------ | -------------------- |
| Unit tests (`make check`)                              | 43 pass              |
| End-to-end scenarios (`make e2e`), real SIP calls      | 46 pass              |
| Dokploy file, started locally behind a real Traefik    | site and API answer  |
| 25 callers hearing a message at once, one media worker | no hole in the sound |
| 20 voicemails recorded at once                         | 20 of 20             |
| API restarted during a call                            | the call goes on     |
| Media worker killed during hold music                  | the music comes back |

## Not checked

- A real Twilio account. Connecting, buying, releasing and subaccounts were tested against a copy of their API that we wrote. Least certain: trunks and French identity files inside a subaccount.
- A real Dokploy, and calls through that setup.
- A real mail server.
- A public server: HTTPS, firewalls, a carrier on the internet.
- Browsers other than Chromium. Real microphones and headsets.
- More than 50 calls at once. Calls lasting hours.

## Known limits

- Recordings miss the first 0.7 to 0.9 seconds of a conversation.
- Two agents talking during a transfer are in the recording.
- No payment: a plan has limits, nobody is charged.
- French numbers: the company documents are filed in the Twilio console.
- Old recordings are never deleted by themselves.
- On your own carrier, no spending limit on outgoing calls: set one at the carrier. On numbers paid by the server, received minutes are not capped.

## Next, in this order

1. The VPS with Dokploy ([steps](../runbooks/dokploy.md)), one real number, one real call. Fix what the simulator could not show.
2. Payment, optional, for people who host OpenCall for others ([0005](../decisions/0005-organizations-and-numbers.md)). Needed before opening a server with included numbers to the public.
3. Automatic deletion of old recordings.
4. Transfer to an outside number.
5. HubSpot.
6. Transcription and summaries, then the first AI agent: a participant in the room, like the media worker.

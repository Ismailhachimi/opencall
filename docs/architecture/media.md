# Audio, network and ports

## Who hears whom

Every participant publishes one track. Hearing someone means being subscribed to their track.

| Situation               | Caller hears | Agent hears                                           |
| ----------------------- | ------------ | ----------------------------------------------------- |
| Conversation            | the agent    | the caller                                            |
| On hold                 | music only   | nothing                                               |
| Consultation (transfer) | music only   | the other agent                                       |
| A supervisor listens    | the agent    | the caller. The supervisor is hidden and cannot speak |

The API sets this with `updateSubscriptions` (`apps/api/src/calls/media.ts`). A browser stays muted until the API has confirmed the hold state, so nothing leaks during a change.

## Media worker

The engine writes a **script** in Redis (play this file, beep, wait for a key, loop the music) and rings a bell. One worker locks the room, joins it, plays, and reports. A new script replaces the old one at once.

One worker serves 25 callers without a single hole in the sound. For more, start others: `docker compose up -d --scale media=2`. Measurements: [decision 0002](../decisions/0002-no-rust-service.md).

## Recording

LiveKit Egress joins the room and writes an MP3 on the shared volume. With S3, the API sends it there once it is finished: [0013](../decisions/0013-storage.md).

|                                                    | Left channel            | Right channel |
| -------------------------------------------------- | ----------------------- | ------------- |
| Conversation (`separated`)                         | the person on the phone | our side      |
| Voicemail, and conversations before separate sides | everything              | the same      |

- The rules (`apps/api/src/calls/recorder.ts`) follow kinds of participants, not people: after a transfer, the second agent is on the right too.
- Nothing is recorded on hold, nor while two agents talk before a transfer: the file ends, and another one starts afterwards. A pause does the same. When and whether: [privacy.md](privacy.md).
- **One call, one recording.** When the call is over, `whole-recording.ts` makes one file of these parts (`recordings.gaps` says where they were cut). Where the customer waited, it puts the music they heard, from the same place, on our side and down to the moment when they hung up. Where somebody paused the recording, silence. So the music is there, and what anybody said during a hold is not: nobody wrote it down. A time in the file is then a time of the call. The page draws the interruptions in grey and the player jumps over them. If joining fails, the parts stay and play one after the other. When the API starts, it joins what was left, calls of earlier versions included, except those already transcribed or kept for a dispute. The transcription joins the parts first: one that is being written down can no longer be joined.
- Why not mute the recorder instead: with egress 1.16, a track that comes back stays silent until the end of the file. Why not record the hold and erase it: a card number would lie on the disk until the end of the call.
- `calls.on_hold_ms` and `on_hold_count` say how long the person waited on hold, transfers included, recorded or not; `left_on_hold`, that they hung up meanwhile. The call, the report, the CSV file and the webhooks give them.
- Recording starts 0.7 to 0.9 seconds after the answer, a resume or the end of a hold. The very first word may be missing. `started_at` places the events of the call on the file.
- A file is finished when LiveKit says so (`egress_ended`). It repeats this while we have not answered after 10 seconds, so `finish` works once per file. It gives up after about 15 seconds if the API is down, so `finishLost` asks about the files we never heard of again. What LiveKit has forgotten is marked failed.
- If the answer to an order to record is lost, the name of the file tells which recorder it is. Pausing and refusing look for it too.
- Voicemail is recorded from the greeting on, then the greeting is cut out.
- `peaks` is the loudness of both sides, four values a second, in decibels: 0 is silence, 100 the loudest possible.
- One recording uses about 0.06 core and 25 MB. Egress believes it needs a full core and refuses calls beyond that, so `compose.yaml` tells it 0.1. Without this setting, 6 of 20 simultaneous recordings were refused on an 18-core machine.

## From sound to words

`apps/api/src/conversation/transcripts`. Off by default: [how to switch it on](../runbooks/speech.md), [why this engine](../decisions/0011-speech-to-text.md).

1. A recording is ready: a `pending` row is saved with it in `transcripts`.
2. The call is over: the sound is cut in pieces of 5 minutes at quiet moments, one side at a time, and quiet voices are made louder.
3. The speech service answers with words and their times. Text written over silence is dropped.
4. Card numbers are removed, first from the recording, then from the text. Only then is the text saved.
5. When every recording of the call is done, the next step is called: [analysis](analysis.md).

What was said on hold, or between two agents before a transfer, is **never sent nor written**. New recordings hold none of it, except the second it takes to stop.

The rows are the truth, the queue in Redis only makes it quick. Every minute, and when the API starts, forgotten rows are found again. When the service does not answer, the next try comes after 1 minute, then 2, 4... up to 1 hour, for a day.

Who speaks how long goes in `call_metrics`, only when private advice is on for the organization and for the person who took the call. It stays empty after a transfer: the figures would mix two colleagues.

## Ports

| Port             | For                                                                          | Open to           |
| ---------------- | ---------------------------------------------------------------------------- | ----------------- |
| 80, 443 tcp      | Web, API, LiveKit signalling                                                 | everyone          |
| 7882 udp         | Audio with browsers                                                          | everyone          |
| 7881 tcp         | Same, when UDP is blocked                                                    | everyone          |
| 5060 udp and tcp | SIP signalling (`compose.prod.yaml`)                                         | your carrier only |
| 10000-10200 udp  | Audio with the carrier                                                       | your carrier      |
| 5070 udp         | SIP with carriers that want a registration, only with the profile `register` | your carrier only |
| 10300-10500 udp  | Audio with them                                                              | your carrier      |

200 RTP ports are enough for about 100 simultaneous phone calls. Behind a VPN, only the last four are open, and to the carrier alone: [vpn.md](../runbooks/vpn.md).

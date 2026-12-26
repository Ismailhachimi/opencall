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

- Recording starts 0.7 to 0.9 seconds after the answer, a resume or the end of a hold. The very first word may be missing.
- A pause ends the file and resuming starts another. A call can have several.
- Voicemail is recorded from the greeting on, then the greeting is cut out.
- Nothing is recorded on hold, nor while two agents talk before a transfer.
- One recording uses about 0.06 core and 25 MB. Egress believes it needs a full core and refuses calls beyond that, so `compose.yaml` tells it 0.1. Without this setting, 6 of 20 simultaneous recordings were refused on an 18-core machine.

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

200 RTP ports are enough for about 100 simultaneous phone calls.

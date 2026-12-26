# Overview

```mermaid
flowchart LR
  phone([Phone network]) <-->|SIP + RTP| sip[LiveKit SIP]
  browser([Browser]) <-->|HTTPS| gateway[Caddy]
  browser <-->|WebRTC audio| livekit[LiveKit]
  gateway --> web[web, Next.js]
  gateway --> api[api, NestJS]
  gateway -->|signalling| livekit
  sip <--> livekit
  phone <-->|registration| sipgw[sipgw, optional] <--> sip
  egress[LiveKit Egress] --> livekit
  media[media worker] --> livekit
  voice[voice worker, optional] --> livekit
  voice <-->|"pages, requests"| api
  livekit -->|webhooks| api
  api -->|scripts| redis[(Redis)]
  redis --> media
  api --> postgres[(Postgres)]
  api --> tts[Piper TTS]
  egress -->|MP3| disk[(Disk)]
  disk -->|"api, if configured"| s3[(S3 or Garage)]
```

| Part                 | Job                                                                                   | If it stops                                            |
| -------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `apps/api`           | The brain: accounts, routing, call state, webhooks                                    | Conversations go on, nothing new starts. It catches up |
| `apps/web`           | The screens                                                                           | Open pages keep working                                |
| `apps/media`         | Hold music, greetings, menus, beep                                                    | Callers hear silence until another worker takes over   |
| `apps/voice`         | Talks with callers when nobody can, [if switched on](assistant.md)                    | Callers get the voicemail                              |
| `packages/contracts` | Types and validation shared by the apps                                               |                                                        |
| `packages/db`        | Database schema and migrations                                                        |                                                        |
| LiveKit              | Carries the audio                                                                     | Calls drop                                             |
| LiveKit SIP          | Phone network on one side, LiveKit on the other                                       | Calls drop                                             |
| sipgw (Asterisk)     | Registers with the carriers that want it, passes their calls                          | Those calls drop. It gets its accounts back            |
| LiveKit Egress       | Records to MP3                                                                        | Calls go on without recording                          |
| Postgres             | The truth                                                                             | Nothing works                                          |
| Redis                | Timers, queues, presence, LiveKit's own state                                         | Same                                                   |
| S3 or Garage         | Keeps recordings, if you choose it. Otherwise the disk does                           | New ones wait on the disk, older ones do not play      |
| Piper                | Reads greetings aloud when an admin types them. During a call, only for the assistant | Typed greetings cannot be changed                      |

## Three ideas that explain the rest

1. **One call is one LiveKit room.** The caller, the agents, the music and the recorder are participants. Holding, transferring and listening are changes to who hears whom.
2. **One writer.** Only the [call engine](call-engine.md) changes a call, one change at a time.
3. **Browsers draw, they do not decide.** The API pushes the complete softphone state after each change. A page that reloads or misses a message is right again at the next one.

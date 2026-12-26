# 0002. No Rust service in V1

**Status:** accepted, 2026-12-26. Revisit when a trigger below is hit.

## Context

We considered a Rust service behind the NestJS API to get the best performance.

## Decision

None for now. TypeScript for the API and for the media worker.

## Why

The work that needs performance is already native code:

- Mixing and forwarding audio: LiveKit, in Go.
- Encoding audio and WebRTC in our media worker: `@livekit/rtc-node`, whose core is the LiveKit **Rust** SDK.

What is left in TypeScript is call state: a few database transactions per call. A Rust rewrite would not make a call sound better or ring sooner, and would add a second language to every contribution.

## How we keep the door open

`apps/media` is a separate process with a tiny contract (`packages/contracts/src/media.ts`): read a script from Redis, play it, report events. It can be rewritten in Rust without touching the API.

## Triggers to revisit

- One customer needs more than 4 media workers on one server.
- We run speech processing on raw audio ourselves.

## Measured

2026-12-26, 18-core Apple Silicon machine, Docker. Each caller hears a steady tone; we count the silent 20 ms blocks in what the carrier recorded.

| Callers hearing a prompt or music at once | Media workers | Calls without any hole | CPU of the workers   |
| ----------------------------------------- | ------------- | ---------------------- | -------------------- |
| 25                                        | 1             | 25 of 25               | 0.6 core             |
| 35                                        | 2             | 35 of 35               | 0.9 core             |
| 50                                        | 1             | 3 of 50                | 1.1 core (its limit) |
| 50                                        | 2             | 50 of 50               | 1.3 core             |

Our first trigger was "one worker cannot hold 50 prompts". It was hit. We kept TypeScript anyway, because a second worker solves it with one setting (`--scale media=2`), and only callers who wait or listen to a message count: two people talking never use the media worker. The trigger above replaces it.

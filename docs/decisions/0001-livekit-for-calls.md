# 0001. LiveKit carries the calls

**Status:** accepted, 2026-12-26

## Context

We need phone calls in the browser, team ringing, transfer, supervision and recording, with room for AI voice agents later. Options: LiveKit (rooms + SIP bridge), Asterisk or FreeSWITCH (classic PBX), or a carrier's own voice SDK such as Twilio Voice.

## Decision

LiveKit server, its SIP bridge and its egress recorder, all self-hosted. One call is one room. The caller, the agent, a supervisor, the hold music and later an AI agent are participants of that room.

## Why

- Transfer, listening in and AI agents all become "one more participant joins". No second architecture for AI.
- A carrier SDK would tie the product and its per-minute price to one carrier. Any SIP trunk works here.
- A PBX gives queues for free, but its configuration becomes a second source of truth beside Postgres.

## Cost

We write ringing, queues, menus and voicemail ourselves (`apps/api/src/calls`).

## Evidence

Prototype on 2026-12-26 with a simulated carrier: audio both ways, keypad tones, busy, no answer and invalid number told apart. The caller keeps hearing ringback, unanswered, until somebody publishes audio.

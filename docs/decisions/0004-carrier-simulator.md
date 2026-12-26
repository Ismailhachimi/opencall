# 0004. A carrier simulator ships with the project

**Status:** accepted, 2026-12-26

An Asterisk container (`infra/carrier-sim`) plays the phone network. It answers, is busy, never picks up or rejects depending on the last two digits dialled, places inbound calls on request, and records what it hears.

- Anybody can try the whole product in minutes, with no carrier account and no cost.
- End-to-end tests use real SIP and real audio, not mocks.

It only runs with the Compose profile `sim`. Production does not start it.

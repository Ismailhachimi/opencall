# 0012. Asterisk registers with the carriers that want it

**Status:** accepted, 2026-12-26. Remove it when LiveKit SIP can register by itself.

## Context

Flat-rate French trunks want a client that registers (SIP `REGISTER`), as a desk phone does. LiveKit SIP 1.30.0 cannot: [issue 524](https://github.com/livekit/sip/issues/524), and pull request 774 has been open since August 2026. Without this, a team that calls a lot pays by the minute.

## Decision

An optional container, `infra/sipgw`: Asterisk, started by the Compose profile `register`. It stands between those carriers and LiveKit SIP. The others stay connected directly.

```
carrier  <-- REGISTER, calls, sound -->  sipgw  <-->  sip (LiveKit)  <-->  livekit
```

- **Postgres stays the truth.** The API sends each account over HTTP. Asterisk keeps it in memory and forgets it when it restarts. Every 5 seconds the API compares and sends what is missing. Adding or removing an account touches no call in progress.
- **One password per connection between the gateway and LiveKit**, derived from `APP_SECRET`. A connection can only ring its own numbers, and nobody else can call through it.
- **The gateway does not know about number formats.** It passes what is written. `number-format.ts` reads and writes them, for direct trunks as well.
- **A refusal is told in the carrier's own code** (401, 403...). Asterisk only writes it in its log, so a few lines of awk keep the last one where the API can read it.
- **Leaving is said to the carrier before we forget the password**, because it asks for it once more. Otherwise it would send us the calls of a removed number for up to five minutes. A carrier that is down is not waited for longer than 4 seconds.
- After a refusal we wait 10 minutes. Carriers ban addresses that insist.

## Rejected

- **Waiting for LiveKit**: no date.
- **Our own build of LiveKit SIP** with that pull request: a Go fork to maintain, and a file to edit and a restart for each account.
- **Kamailio**: lighter, but formats, headers and passwords would be rewritten by hand in its language. Better above some hundreds of calls.
- **A script that only registers**: carriers call back the port that registered, which would not be LiveKit.

## Consequences

- One more program on the path of the sound, for those carriers only. Measured during research: 20 calls use 7 to 10% of a core and 23 MB (Apple silicon).
- Asterisk is GPL version 2. It runs as a separate program, which we believe leaves our MIT code as it is.
- UDP only for now. TLS and TCP are refused with a clear message.
- Only `apps/api/src/telephony` knows about it. The day LiveKit registers, delete `sip-gateway.ts` and the container.
- Not known yet: how a real OVHcloud line behaves. We rely on the carrier calling the exact address we registered, as the SIP standard asks. One that does not is refused.

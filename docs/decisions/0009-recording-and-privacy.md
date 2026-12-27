# 0009. Recording is told, chosen, and temporary

**Status:** accepted, 2026-12-26. Not legal advice: have your own lawyer read the notices before you rely on them.

## Context

Until now a number recorded every call or none. Phones rang while the welcome message played, so a fast answer cut it and the caller was recorded without knowing. Outgoing calls were recorded with no notice at all. Nothing was ever deleted. The [CNIL](https://www.cnil.fr/fr/lecoute-et-lenregistrement-des-appels-sur-le-lieu-de-travail) asks for the opposite on each point, and [sanctioned](https://cnil.fr/fr/onze-nouvelles-sanctions-procedure-simplifiee) recording every call to train a team.

## Decision

1. **Told first.** On a call that may be recorded, nobody rings before the end of the notice. The star key refuses. On an outgoing call our side says it, then presses "Told, record".
2. **Off by default**, then four modes: off, by hand, a random share (10 % proposed, 50 % at most), all. "All" needs an owner, who may write why (required until 2026-12-27, see below). We chose 10 %: no text gives a figure.
3. **A refusal deletes** what was recorded and is remembered for that phone number.
4. **Everything has an age.** "Forever" is not offered.

| Kept                                                        | Default  | Longest    |
| ----------------------------------------------------------- | -------- | ---------- |
| Recordings of conversations, and their transcripts          | 30 days  | 180 days   |
| Summaries, sentiment, reviews, quotes in the knowledge base | 180 days | 365 days   |
| Private advice                                              | 90 days  | 180 days   |
| Voicemails                                                  | 90 days  | 365 days   |
| Calls                                                       | 365 days | 1,095 days |
| Who listened                                                | 365 days | fixed      |

The 180 days for recordings and 365 for analyses come from the CNIL. The others are our choice.

## Why ring after the notice

The other way is to ring at once and connect only when the notice ends. The person who answered would then sit in front of a silent call for up to ten seconds. The cost of our choice: a caller waits about 10 more seconds, but only when the call was drawn to be recorded.

## Consequences

- A number set to record before this version has no notice: a ready-made one is added when the server starts, and it goes on recording. At first it also needed a written reason, and silently stopped without one. The first person who updated thought that recording was gone. The choice belongs to whoever hosts OpenCall: we inform, and only the notice is required.
- An organization that used an earlier version, which deleted nothing, gets 30 days after the update before the first deletion. The settings page says the date. Waiting for somebody to confirm would have kept everything for ever where nobody does.
- The recorder cannot pause a file. A pause ends one and resuming starts another, and the first 0.7 to 0.9 seconds after each start are missing. The parts become one file when the call ends, with the music that the customer heard, or silence for a pause: [media.md](../architecture/media.md).
- Holds and the talk between colleagues before a transfer are no longer recorded.
- **Wrong choice** for a business that must prove every word by law: the start of each part is missing.

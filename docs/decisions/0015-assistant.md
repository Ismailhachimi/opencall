# 0015. An assistant that talks with callers, in our own small loop

**Status:** accepted, 2026-12-26. Never tried with a real language model, a real voice service or a real phone line.

## Decision

1. When nobody can answer, a worker of ours, `apps/voice`, talks with the caller. **Off by default**, switched on number by number. The voicemail stays behind it, unchanged: every failure ends there.
2. It joins the room of the call directly with `@livekit/rtc-node`, as the media worker does. **No `@livekit/agents`.**
3. Three steps, each behind a small interface: hearing, thinking, speaking. `ModelRouter` ([0014](0014-model-router.md)) says who does each: thinking is the task `summary`, speaking is `voice`, hearing is `speech` when that service listens live, else the program of this server. If neither can, the screen says which key to add.
4. The model never speaks freely. It writes orders, one per line, and **our code decides what the caller hears**: a fact needs a quote found in a public page, a promise is replaced by a fixed sentence.
5. A call taken by the assistant is **not** answered. Its outcome stays `voicemail`, with a request attached, so the person stays in the list to call back.
6. The caller hears first, from a file, that a machine answers, that the words are written down, and that the star key gives an ordinary voicemail.

## Measured

A real SIP call from the simulator, our own LiveKit, Parakeet and Piper in their containers, on an Apple M5 Max. **The model was imitated**: first word after 500 ms, then about 90 tokens a second. The time runs from the end of the caller's voice to the first sound of the answer, both read on the recordings of the simulated carrier. 24 turns, 4 calls at once.

|                                      | Directly (chosen) | `@livekit/agents` 1.12.1 |
| ------------------------------------ | ----------------- | ------------------------ |
| Middle (p50)                         | **1.26 s**        | 1.61 s                   |
| Slow turns (p95)                     | **1.41 s**        | 1.73 s                   |
| Memory, 4 calls                      | 270 MB            | 590 to 670 MB            |
| Processor, 4 calls                   | 0.3 core          | 0.15 to 0.55 core        |
| Caller speaks over it: silence after | 0.35 s            | not measured             |

Our limit was 1.5 s. Where the time goes: the end of the sentence is written after 0.27 to 0.43 s, the first sentence of the model comes at 0.8 to 1.1 s, its sound at 0.8 to 1.2 s, and the phone network takes the last 0.2 s.

The answer is prepared at the first pause of 0.2 s and said only if the silence lasts 0.7 s. If the caller goes on, it is thrown away. Without this, the middle was 1.59 s.

## Why

- `@livekit/agents` was slower here, weighs 570 MB on the disk, and brings a model under a licence of LiveKit's own. We would have had to put our checks around it anyway.
- Orders in lines rather than the tools of each provider: the first sentence can be spoken before the answer is over, and every provider can do it.
- `voicemail` rather than a new outcome: every list, figure and webhook that knows how to ask for a call back keeps working. Reports count the requests apart (`missed.requests`).

## What it costs

- With Claude Haiku and ElevenLabs, about 4 cents for a call of 90 seconds, nearly all for the voice, **computed from the published prices, not measured**. With the voice and the ear of this server, a tenth of a cent. The worst possible call is set aside for each service before it starts, then counted for what it used.
- 80 MB of memory for the worker when nobody calls, and no processor. It starts by default: one switch fewer for whoever runs the server. Parakeet, if you use it, takes 1 GB.

## Wrong choice if

- Callers must be able to book, pay or be transferred by it. It only takes requests.
- The pages are longer than about 20,000 tokens: the rest is not used, and the screen says how many pages.

## Not chosen

- **Hearing with Mistral or OpenAI**: we only know how to send them recordings. Sending the caller to ElevenLabs instead would be a company that nobody chose for this.
- **Ollama**: too slow for a phone call, and it forgets the beginning of long pages.
- **The model chosen for the messages, at ElevenLabs**: it starts too late. Flash v2.5 has the same voices.
- **Speech-to-speech models**: nothing to check before the caller hears it.
- **Ringing the team once more, or two voices to choose from**: more settings, for later if somebody asks.
- **Keeping the sound of the conversation**: the text is enough to call back, and there is less to protect.

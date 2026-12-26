# 0014. Our own router for models, no gateway

**Status:** accepted, 2026-12-26. Replaces point 3 of [0010](0010-call-analysis.md) and adds to point 3 of [0011](0011-speech-to-text.md).

## Decision

1. A module of ours, `apps/api/src/ai/`, decides who does each of four tasks: `speech`, `summary`, `advice`, `voice`. No gateway, neither rented nor hosted beside us.
2. An organization connects as many keys as it wants. **One key is enough**: it does everything it can, with the models we recommend. Every choice can be changed.
3. Four services are known by name: Claude, OpenAI, Mistral, ElevenLabs. Any address with the requests of OpenAI, and Ollama, stay possible.
4. The list of models and prices is one file, `packages/contracts/src/models.ts`, read by the API and the screens.

## Why no gateway

- A rented one sees every word of every customer: one more company in the contract, and its margin on each request.
- One that we host is a program more to run and update on a small server, to translate between requests that we already write in 60 lines each.
- None does what costs us most: times for the words, voices to choose, a monthly limit per organization, and a stop that says in plain words what to repair.

## Why these four

|            | Summaries | Advice | Transcription            | Voice |
| ---------- | --------- | ------ | ------------------------ | ----- |
| Claude     | yes       | best   |                          |       |
| OpenAI     | yes       | yes    | yes, without any time    | no    |
| Mistral    | yes       | yes    | yes, a time per sentence | yes   |
| ElevenLabs |           |        | yes, a time per word     | best  |

- Mistral does all four with one key, and is a European company. But its transcription and voice are previews: one month of notice before they stop, and no way to refuse that it learns from what it gets. The screen says so.
- OpenAI has no voice here: its models that read a text aloud stop on 2027-01-06.
- OpenAI writes words without times. We cut each side into phrases of 20 seconds at most, at its silences, so that a card number silences one phrase and not a whole call.

## Rules that follow

- **What people say never goes to a company that nobody chose.** A service that is down is waited for, not replaced. When the choice of a task loses its key, nobody does the task until somebody chooses again. Only the voice of the messages falls back to the free one of this server: a greeting is no secret.
- An organization with its own key for texts never has its texts sent with the keys of the server.
- A wrong key stops its service, a wrong model stops its task, and the rest goes on.
- Speech and voice count in the same monthly limit as texts. The worst case is reserved before, the real cost is written after. A model without a price is refused.
- The transcription of this server comes first when it is there: free, private, and a time per word.

## What it costs

- Prices and models change: the list must be read again at each release. It says the day it was read.
- Each new service is an adapter to write and to test, not a line of settings.

## Not chosen

- **LiteLLM, OpenRouter, Portkey**: see above.
- **Deepgram, Gladia, AssemblyAI**: good at speech only. ElevenLabs and Mistral already cover it with a key that does more.
- **Trying the next service when one fails**: it would send a conversation where nobody decided.

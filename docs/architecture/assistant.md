# The assistant

Talks with a caller when nobody can answer. Why it is built this way: [decision 0015](../decisions/0015-assistant.md). How to switch it on: [runbook](../runbooks/assistant.md).

| Code                                  | Job                                                                                                  |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `apps/api/src/calls/engine.ts`        | Starts it, stops it, files the request. The only one that changes the call                           |
| `apps/api/src/assistant`              | Who may use it, what it may know, money, the greeting, "Call it now"                                 |
| `apps/api/src/assistant/stages.ts`    | Turns the answer of [`ModelRouter`](models.md) into the service, model, key and address of each step |
| `apps/voice/src/call.ts`              | One conversation: when to answer, when to stop, the limits                                           |
| `apps/voice/src/talk`                 | What the model is told, what it answers, and what we accept to say                                   |
| `apps/voice/src/stages`               | The services that hear, think and speak                                                              |
| `packages/contracts/src/assistant.ts` | The order, the report, the limits                                                                    |

## A call

```mermaid
sequenceDiagram
  participant E as Engine
  participant M as Media worker
  participant V as Voice worker
  E->>E: nobody can answer. Allowed? Money set aside?
  E->>M: play the greeting, wait for the star key
  E->>V: order in Redis: join, do not speak yet
  V->>E: asks the API for the pages and the keys, then "ready"
  M->>E: the greeting was heard
  E->>V: talk
  loop each turn
    V->>E: what was said, the request so far
  end
  V->>E: done
  E->>E: outcome "voicemail", with the request. Hang up
```

The order holds no name, no page and no key: only the room and a version. The worker proves who it is with the LiveKit secret, and asks the API once. A report that carries another version, or an older number, is ignored.

## When something is wrong

The caller hears the ordinary voicemail, never an error.

| What                                                                         | Then                                                                                            |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| No worker, no model, no money, too many calls at once, sixth call of the day | Voicemail at once, without the greeting of the assistant                                        |
| The person refused to be recorded, before or now                             | Same                                                                                            |
| Star key                                                                     | Voicemail                                                                                       |
| Service down, no answer in 4 s                                               | Voicemail                                                                                       |
| A service refuses the key, or has no money left                              | Voicemail. The service is paused as for the other tasks, so the next callers do not wait for it |
| The greeting is over and the worker is not in the room                       | Voicemail after 4 s                                                                             |
| The worker dies                                                              | Its lock expires in 4 s, a timer looks every 2 s: voicemail                                     |
| Silence of 6 s, twice, or two sentences we could not hear                    | Voicemail, or goodbye if there is already a request                                             |
| 2 min 30                                                                     | It repeats the request and says goodbye. 3 min: it is cut                                       |
| The caller hangs up                                                          | What was said is kept, even if the report comes afterwards                                      |

What was already written down stays with the call when the voicemail takes over.

## What it may say

The model answers with orders. Nothing else is heard.

| Order                            | The caller hears                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------ |
| `SAY sentence`                   | The sentence, unless it holds a promise, a price, a date or a number that the caller did not say |
| `FACT page \| quote \| sentence` | The sentence, if the quote is in the page and the figures of the sentence are in the quote       |
| `UNKNOWN question`               | "I do not have this information." The question goes to the knowledge base                        |
| `NOTE {...}`                     | Nothing. A name, a date or an address stays only if the caller said it                           |
| `END`                            | Our own words: the request, read back, and "Nothing is confirmed yet. Is that right?"            |
| `MESSAGE`                        | The voicemail                                                                                    |

Words of danger (gas, fire, somebody unconscious...) never reach the model: the caller is told to call the emergency number, and the request goes to the top of the list.

It knows the public pages, not the internal ones nor the sales methods, the name of the company, the time, and the last four digits of the number that calls, to say them back. It never says that we know somebody: a number can be forged.

## What is kept

The text of the conversation and the request (`call_requests`), as long as a voicemail. Erased with the person, given with a copy of their data. No sound is kept. A webhook does not carry the text.

## Limits known

- French and English. It changes language when the caller does.
- One voice for both languages with ElevenLabs and Mistral.
- The words of danger are a list. Some will be missed.
- If the worker dies, the money set aside for that call stays counted.

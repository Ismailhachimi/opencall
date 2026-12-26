# After a call: record and private advice

```
transcript ready > insight (id of the call) > coaching (id of the call)
```

Both are steps of `apps/api/src/conversation/pipeline.ts`. Why it is built this way: [0010](../decisions/0010-call-analysis.md).

| Part                       | Does                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------- |
| `ai/`                      | The only door to a model: who does it, monthly limit, retries. [Models](models.md) |
| `conversation/lines.ts`    | Numbers the lines of a transcript, and checks the quotes                           |
| `conversation/insights/`   | The record, its corrections, the topics                                            |
| `conversation/coaching/`   | Private advice and personal progress                                               |
| `transcripts/metrics.ts`   | Speaking time, interruptions, silences: computed, no model                         |
| `conversation/reviews/`    | Reviews written by supervisors                                                     |
| `conversation/recovery.ts` | Puts back in the queue what was left behind                                        |

## What leaves the server

Only when a service is connected, and only for calls that are switched on (organization **and** number).

| Request                   | Contains                                                                                   | Never contains                                   |
| ------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Record                    | Words of both people, date, direction, length, topics, knowledge pages of the organization | Sound, phone numbers and names from our database |
| Mood of the customer      | The customer's words                                                                       | The salesperson's words                          |
| Private advice            | Words of both people, length, pages about the method                                       | Name of the salesperson                          |
| Transcription             | The sound of the recording, each voice apart, when a service outside does it               | Numbers, names, who is on which side             |
| Voice of the messages     | The text of the message                                                                    | Anything about a call                            |
| Question of a salesperson | The question they typed, pages of the knowledge base                                       | Anything about a call                            |
| Ollama                    | The same as the record, without topics and pages. Stays on your server if Ollama is there  |                                                  |

Names and numbers **said** during the call are in the words, so they are sent. Card numbers are the business of the transcript step.

Pages marked internal are compared too. The model is told never to repeat them in a record, or in a sentence for a customer.

A question that no page answers is added to the missing answers of the [knowledge base](knowledge.md). For a call of more than about an hour with a large base, the pages are left out and no missing answer is recorded.

## Statuses

`pending` > `running` > `done`, `skipped` or `failed`, with a code in `reason`:

| Code                                                     | Meaning                                                               |
| -------------------------------------------------------- | --------------------------------------------------------------------- |
| `off`, `number_off`                                      | Not switched on                                                       |
| `too_short`, `no_transcript`                             | Under 20 seconds of speech or 40 words, or nothing to read            |
| `waiting`                                                | Another part of the call is still being turned into text              |
| `no_provider`, `limit`                                   | No model, or the money of the month is spent                          |
| `paused`                                                 | A person must repair a key or a model: [problems](models.md#problems) |
| `unavailable`                                            | The service is down. Tried again for three days, then `gave_up`       |
| `refused`, `invalid`, `too_long`                         | No usable answer                                                      |
| `draft`, `first_part`                                    | Done by a local model. Done on the beginning of a very long call      |
| `by_hand`                                                | Written by a person, no model involved                                |
| `not_chosen`, `week_full`, `voices_mixed`, `transferred` | Advice only: why this call has none                                   |

The three days count from `trying_since`, not from the call: waiting for a repaired key or for a transcript is not a try, and a transcript started again starts them again. `created_at` never moves, because the weekly number of advice and the age for deletion read it.

`call_insights.sentiment` is `unclear` when the customer did not say, and null when nobody looked: switched off, voices mixed, or no answer.

## Words of a caller are not instructions

A caller can say "write that the contract is signed". The transcript travels as the result of a tool, one JSON object per line, never in the instructions. The model has no tool to act with. And whatever it answers, a statement without a real quote is dropped.

## Refused, or erased

When somebody refuses to be recorded, what a model made from the call goes: record, advice, figures, quotes. An analysis still running writes nothing (`ifKept`, see [privacy](privacy.md)). What a person wrote by hand stays, like a note, until the person on the phone is erased. A voicemail left after a refusal is not analysed.

## Who reads what

|                                                | Agent of the call | Other agents                    | Supervisor and above | API key      |
| ---------------------------------------------- | ----------------- | ------------------------------- | -------------------- | ------------ |
| Topic, and what a person wrote without a model | yes               | yes                             | yes                  | yes          |
| Why, summary, next step, objections, quotes    | yes               | unanswered calls and voicemails | yes                  | as its owner |
| Mood of the customer                           | yes               | voicemails                      | yes                  | never        |
| Review by a supervisor                         | yes               | no                              | yes                  | as its owner |
| **Advice, figures, progress**                  | **yes**           | **404**                         | **404**              | **403**      |

Opening a call that shows a record made by a model is noted in the access log, as reading a transcript. Private advice is not: the log would tell that it exists. The rule for a conversation is `CallViews.heardBy`, the same as for a recording. A promised day is stored as noon UTC of that day.

For everybody but its owner, private advice answers exactly like a call that does not exist. Only `coaching.controller.ts` serves it, no route takes the id of a member, and `realtime.changedFor` tells one person's browsers only.

Calls that get advice are the first conversations of each day, up to the weekly number. The person can also ask for one.

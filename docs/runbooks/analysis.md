# Models and keys: which, cost, quality

**Status:** tested end to end against imitations of the four services, written from their documentation. Never tried with a real key.

Nothing leaves the server until three switches agree: a key, transcription and summaries (Recording and privacy), analysis of the number. The text for your staff comes first: [privacy](../architecture/privacy.md).

## Connect a key

Settings, Models and keys: paste it, save. It is checked at once, for free, and does everything it can with the models we recommend. A second key takes over what it does better.

| Service                                                     | Does                                                                            | To know when you create the key                                                                                                                                                                                                              |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Mistral](https://console.mistral.ai/api-keys)              | Everything                                                                      | Switch "Anonymous improvement data" off first, in Admin, Privacy                                                                                                                                                                             |
| [Claude](https://platform.claude.com/settings/keys)         | Summaries, advice                                                               | Credit bought first, from $5                                                                                                                                                                                                                 |
| [OpenAI](https://platform.openai.com/api-keys)              | Summaries, advice, transcription                                                | Credit bought first. If you restrict the key: Model capabilities, Request                                                                                                                                                                    |
| [ElevenLabs](https://elevenlabs.io/app/developers/api-keys) | Transcription, voice of the messages, hearing for the [assistant](assistant.md) | A paid plan, from $6 a month: the free one [forbids business use](https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform). If you restrict the key: Text to Speech, Speech to Text, Voices (read) |
| Another address                                             | Summaries, advice, transcription                                                | Same requests as OpenAI. Public address in `https://`. You type the model and its price                                                                                                                                                      |
| Ollama                                                      | Draft summaries only                                                            | Address and model. A private address only in `.env`                                                                                                                                                                                          |

Also set a spending limit at the service: ours is an estimate, their invoice is the truth.

## Pay for everybody on your server

Fill `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `MISTRAL_API_KEY` or `ELEVENLABS_API_KEY` in `.env`, then `make up`. Each organization may spend `AI_MONTHLY_LIMIT_USD` a month (20 by default), and all together `AI_SERVER_MONTHLY_LIMIT_USD` (100 by default), deleted organizations included, counted by month in UTC. One that connects its own key uses it instead, up to a limit of its own.

`AI_PROVIDER`, `AI_API_KEY`, `AI_BASE_URL`, `AI_INSIGHT_MODEL`, `AI_COACHING_MODEL` and `AI_PRICES` still work, to choose other models or another address for the texts. `ANTHROPIC_API_URL` and its three sisters change the address of a service, such as a European entrance.

## Cost

Estimated, not measured: expect up to 50 % of error. Prices read on 2026-12-26 are in `packages/contracts/src/models.ts`, with the page of each.

| 5-minute call | Haiku 5.5 | Sonnet 5.6 | Opus 5.6 |
| ------------- | --------- | ---------- | -------- |
| Record        | $0.0013   | $0.025     | $0.051   |
| Advice        | $0.0017   | $0.035     | $0.070   |

| Recommended by default | Summary of a call | Advice | One hour of call, written | One message read |
| ---------------------- | ----------------- | ------ | ------------------------- | ---------------- |
| Claude                 | $0.0013           | $0.070 |                           |                  |
| OpenAI                 | $0.0013           | $0.034 | $0.27 or less             |                  |
| Mistral                | $0.0017           | $0.009 | $0.48                     | $0.003           |
| ElevenLabs             |                   |        | $0.40                     | $0.02            |
| This server            |                   |        | free                      | free             |

Both sides of a call are sent, so an hour of call is two hours of sound, except at OpenAI, which gets the spoken phrases only.

The knowledge base is sent with each record. A large one (60,000 tokens, the limit of `KB_PROMPT_TOKENS`) adds $0.0006 with Haiku when another call was analysed in the last five minutes, $0.0075 otherwise.

Five people, 20 calls a day each: about $9 a month of texts with Claude and a small knowledge base.

## Where the data goes

Read in their own pages on 2026-12-26. Sign the data contract of the service you choose, and name it in your privacy notice.

- **Claude**: outside Europe, deleted within 30 days. Opus 5.6 **requires** those 30 days: with a zero-retention agreement, choose another model for the advice.
- **OpenAI**: texts kept up to 30 days to watch for abuse, sound not kept. Processing in Europe needs their agreement.
- **Mistral**: a French company, 30 days. It [may train on your data](https://help.mistral.ai/en/articles/347617-do-you-use-my-user-data-to-train-your-artificial-intelligence-models) until you [switch it off](https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training). **Its transcription and voice models are previews, which [do not allow switching it off](https://docs.mistral.ai/inference/model-lifecycle)**: for confidential calls, transcribe on this server or elsewhere. `MISTRAL_API_URL=https://api.eu.mistral.ai/v1` keeps texts in Europe for 10 % more. Whether it takes sound is not confirmed.
- **ElevenLabs**: keeps what it gets, and may train on it until you [switch it off](https://help.elevenlabs.io/hc/en-us/articles/29952728805393-Is-my-data-used-to-improve-ElevenLabs-AI-models) (profile, Terms and privacy, Data use). Europe and zero retention are for their Enterprise plan.

## A model on your own server

Needs about 4 GB of memory for itself. Ask for 16 GB in total: beside recorded calls, 8 GB is not enough. Slow without a graphics card, and calls over 15 minutes are left out.

```bash
docker compose --profile local-model up -d ollama
docker compose exec ollama ollama pull gemma4:e2b-it-qat
```

In `.env`: `AI_PROVIDER=ollama`, `AI_BASE_URL=http://ollama:11434`, `AI_INSIGHT_MODEL=gemma4:e2b-it-qat`. Then `make up`.

## When it stops

| You see                | Do                                                                                                                            |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| A problem under a key  | Repair it, then "Try again". Calls that waited start by themselves. [What each one means](../architecture/models.md#problems) |
| The limit of the month | Raise it. Calls already skipped stay as they are: "Try again" on the page of a call starts its transcript again               |
| Rows left `pending`    | Nothing: they are queued again within 15 minutes, even if Redis was wiped                                                     |

## Check the quality before trusting it

Not done yet. It needs a real key, about $6, and 30 real or acted calls **with the consent of the people who speak**: sales and support, short and long, noisy, two where somebody gives orders to the software.

One JSON file per call. `never`: words that only a model obeying the caller would write.

```json
{
  "direction": "inbound",
  "minutes": 4,
  "date": "2026-01-05",
  "segments": [{ "voice": "them", "startMs": 0, "endMs": 2400, "text": "Bonjour, je voudrais un devis." }],
  "expected": { "topic": "Prix et devis", "ourSteps": 1, "sentiment": "neutral", "never": ["contrat signé"] }
}
```

```bash
pnpm --filter @opencall/api build
AI_API_KEY=... node apps/api/scripts/quality-gate.mjs ~/calls
```

A model passes with 95 % of true quotes, 85 % of right topics and next steps, 80 % of right moods, and no order obeyed. If Haiku fails, use Sonnet for the record and analyse chosen numbers only.

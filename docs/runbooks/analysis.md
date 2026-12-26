# Call analysis: provider, cost, quality

**Status:** tested end to end against an imitation of Anthropic's API. Never tried with a real key.

Analysis needs transcripts, the switches of the organization (privacy settings) and the switch of the number.

## Choose who pays

- **Each organization**: Settings, Call analysis: provider and key. Nothing to do on the server.
- **The server, for everybody**: fill `AI_PROVIDER` and `AI_API_KEY` in `.env`, then `make up`. Each organization may spend `AI_MONTHLY_LIMIT_USD` a month (20 by default). One that sets its own key uses it instead. All of them together stop at `AI_SERVER_MONTHLY_LIMIT_USD` (100 by default), deleted organizations included, counted by month in UTC.

| Provider    | Settings                                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| `anthropic` | The key is enough                                                                                                   |
| `openai`    | OpenAI, Mistral or a compatible service: key, model, its price (`AI_PRICES=model=0.15/0.60`), address if not OpenAI |
| `ollama`    | Address and model. Draft summaries only                                                                             |

Also set a spending limit in the console of the provider: ours is an estimate, their invoice is the truth. Then press **Test** (`POST /api/ai/test`), which costs less than a cent.

An address typed in the settings must be public and start with `https://`. Only `.env` may name a private one.

## Cost

Estimated, not measured: expect up to 50 % of error. Prices read on 2026-12-26 are in `apps/api/src/ai/prices.ts`.

| 5-minute call | Haiku 5.5 | Sonnet 5.6 | Opus 5.6 |
| ------------- | --------- | ---------- | -------- |
| Record        | $0.0013   | $0.025     | $0.051   |
| Advice        | $0.0017   | $0.035     | $0.070   |

The knowledge base is sent with each record. A large one (60,000 tokens, the limit of `KB_PROMPT_TOKENS`) adds $0.0006 with Haiku when another call was analysed in the last five minutes, $0.0075 otherwise.

Five people, 20 calls a day each: about $9 a month with the default models and a small knowledge base.

## Where the data goes

- Anthropic deletes API content within 30 days under its standard terms. Opus 5.6 **requires** those 30 days: with a zero-retention agreement, choose another model for the advice (`pausedReason` says `retention`).
- Its own API does not offer processing in the EU only. If you need it, use a European provider with `openai`.

## A model on your own server

Needs about 4 GB of memory for itself. Ask for 16 GB in total: beside recorded calls, 8 GB is not enough. Slow without a graphics card, and calls over 15 minutes are left out.

```bash
docker compose --profile local-model up -d ollama
docker compose exec ollama ollama pull gemma4:e2b-it-qat
```

In `.env`: `AI_PROVIDER=ollama`, `AI_BASE_URL=http://ollama:11434`, `AI_INSIGHT_MODEL=gemma4:e2b-it-qat`. Then `make up`.

## When it stops

| You see                    | Do                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------- |
| `pausedReason` in settings | Fix it and press Test. Waiting calls start again by themselves                                |
| `limit`                    | Raise the limit, theirs or the one of the server. Calls already skipped stay without a record |
| Rows left `pending`        | Nothing: they are queued again within 15 minutes, even if Redis was wiped                     |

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

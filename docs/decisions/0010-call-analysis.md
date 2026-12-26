# 0010. What a language model may say about a call

**Status:** accepted, 2026-12-26

## Decision

1. **Two separate jobs.** The _record_ of a call (summary, topic, next steps, questions) is for the team. The _advice_ is for the salesperson who took the call, and nobody else: no manager, no owner, no API key, no webhook, no export.
2. **Nothing without a proof.** The model gives the number of a line and the words it copies. Our code looks for them in the transcript, checks who said them, and drops what it does not find. The text shown is the one of the transcript.
3. **The provider is chosen by the organization, or by the server for everybody.** Anthropic, a service compatible with OpenAI, or Ollama. Without one, the product works as before and people write the record by hand.
4. **`claude-haiku-5-5` for the record, `claude-opus-5-6` for the advice.** There are thousands of records, and our code can check part of them. There are few pieces of advice, and a bad one costs trust. About $9 a month for 5 people with 20 calls a day each (estimated from the length of the texts, not measured).
5. **A local model only writes a draft summary.** We tried two small ones on a French call: every quote was right and the conclusions were wrong. So no topic, no mood and no advice from Ollama.
6. **A monthly limit, $20 by default.** The worst case is reserved before each request. The key of the server has a second limit for all organizations together, $100 by default: anybody may be allowed to create organizations.

## Why the law decides here

- A system that monitors or evaluates workers is "high-risk" under the EU AI Act (annex III, 4b), from 2 December 2027. A tool that informs the worker only is described as outside of it by the draft guidelines of the Commission. Hence point 1, and no figure per person computed by a model.
- Reading the emotions of a person at work from their voice is prohibited (article 5). Hence the mood is the customer's, read from words, in a request that never contains what the salesperson said. When the two voices could not be separated, it is not computed. It never leaves by an API key, where a program could tie it to a salesperson.
- Somebody can switch their advice off (GDPR, article 21). What was written is then deleted.

This is our reading of the texts, not the advice of a lawyer.

## Consequences

- A manager who wants to comment on a call writes a review, by hand and signed. The person always reads it.
- The month's cost includes the advice, as a total. It does not say for whom.
- The advice is private **in OpenCall**. Whoever runs the server can read the database, and whoever controls the account or the address of the provider could read the requests and the answers. The person should know it: the text for the staff says so.
- A refusal of the provider is recorded and not worked around with another model.
- **Not proven:** no paid model was called while building this. Run the [quality gate](../runbooks/analysis.md#check-the-quality-before-trusting-it) first.

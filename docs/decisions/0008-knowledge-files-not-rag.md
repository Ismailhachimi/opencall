# 0008. The knowledge base is pages in Postgres, without embeddings

**Status:** accepted, 2026-12-26

## Decision

People see folders and Markdown pages. They are stored in Postgres. The language model receives **the whole base while it fits in 60,000 tokens**, and beyond that the closest pages found by Postgres full text search. No embeddings, no vector database, no new container.

## Why

- A small team's base fits: 41 test pages weigh about 6,300 tokens, so 60,000 is about 75 full pages (estimate). With everything in front of it, the model cannot be let down by a search.
- Pages in a volume would lose transactions, the single backup and the `workspaceId` rule. The export gives a zip of real files, and imports back identical.
- Embeddings would cost a second image or a new Postgres image, and 400 to 550 MB of memory.

## Measured

41 French pages and 50 spoken questions, 40 of which have an answer (`tests/knowledge/`). Share of the answers found in the first results:

| Search                                          | 1   | 3   | 5   | 10  |
| ----------------------------------------------- | --- | --- | --- | --- |
| Postgres, every word required (the usual query) | 2%  | 2%  | 2%  | 2%  |
| **What we built**, through the API code         | 68% | 70% | 73% | 85% |
| Best embeddings tried (Bekko a25m)              | 60% | 85% | 88% | 92% |

Embeddings are better on paraphrases and on other languages. On so few questions the gap is not proven (p = 0.11), and they still miss one answer in six at 3.

One search takes 4 ms with 41 pages, about 16 ms with 300 and 70 to 90 ms with 2,000. A save takes 30 ms with 300 pages and about 100 ms with 2,000. On an Apple laptop that was doing other work: expect several times more on a small server.

**Not measured: the answers of a real model.** Before trusting them, run the 50 questions on the chosen one. Target: the right page quoted for 38 of 40, and "not in the base" for 9 of the 10 without an answer.

## Consequences

- An answer needs a quote, and the server looks for it in the page. No true quote, no answer.
- Without a language model, only search is left: good for keywords and typing mistakes, weak on paraphrases.
- **When to change our mind:** if more than 20% of the missing answers closed in a month are "already there", the search or the model misses what is written. Then add embeddings, kept in a plain array and compared in the API.
- An import accepts 2,000 pages, not 200 as first planned: a base that can leave must be able to come back.

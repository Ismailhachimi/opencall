# Knowledge base

Pages the team reads during calls, and that the language model answers from. Code: `apps/api/src/knowledge`. Why it is built this way: [decision 0008](../decisions/0008-knowledge-files-not-rag.md).

## Pages

- A page has a path such as `tarifs/abonnements.md`. A folder is only the beginning of a path.
- `say` is what to say on the phone, `questions` are the customers' own words, `internal` marks what a customer must never hear, `kind: method` is how the team wants to sell.
- Each save adds a row to `kb_versions` and refreshes `kb_words` in the same transaction. Writers of one organization take turns, so paths stay unique. A save made from an old version is refused (409).
- Deleting puts a page in the bin. Restoring any version takes it out.
- When a page moves, `numbers.guidePath` follows.

Everybody reads, asks and reports a missing answer. Supervisors write, import and handle missing answers. Admins export and empty the bin.

## Search

`search.ts`, one query: any word counts, ranked with BM25 (title 3, questions and `say` 2, body 1). A word nobody wrote is replaced by the closest known ones, which repairs typing mistakes. The last word matches by its beginning, for a search box that answers at each key.

What a result shows is chosen by `passage.ts`: whole sentences, the ones where most of the words are, up to three lines. A sentence that is too long says where it is cut.

## What the language model gets

- `Knowledge.context` gives all pages while they fit in `KB_PROMPT_TOKENS` (60000), else the closest ones, always in the order of their paths so that the provider can cache them. A model running on the server's own processor needs about 4000.
- `Knowledge.ask` checks every quote against the page. It first asks with the public pages only. Internal pages are sent only if that gives nothing, and the answer is then marked internal: an answer without the mark was written without seeing them.
- `Knowledge.recordGap` keeps a question that no page answers. Two questions are the same when all the words of one are in the other: "deliver to Belgium" and "deliver to Spain" stay apart.

## Import and export

| From                         | How                                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------------- |
| Zip, `.md`, `.txt`           | As they are. Title, `say`, questions and marks are in a header at the top of the file    |
| `.docx`, `.pdf`              | Turned into Markdown. Long ones are cut at their headings. A scan has no text: we say so |
| One web page, by its address | Main text only. The same address again proposes a new version of the same page           |

An import only gives drafts. A person confirms, then they are saved together.

Files are not trusted: 10 MB each, 20 MB of text once unzipped, 50 MB for a Word file (counted while it opens, not as the zip claims), nothing written to the disk. Conversions run one at a time in a thread, stopped after 30 seconds or when the API has grown by 500 MB. It can briefly take twice that before it stops. A web address must be public, at each redirection too, and the connection goes to the address that was checked. `WEBHOOKS_ALLOW_PRIVATE=true` lifts this.

## Tests

`pnpm test` skips the tests that need a database, the 50 questions among them. To run them, on a database that has the migrations:

```bash
TEST_DATABASE_URL=postgres://... pnpm --filter @opencall/api test
```

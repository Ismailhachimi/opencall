# The knowledge pages

What a person sees at `/knowledge`. How the server keeps and searches the pages: [architecture/knowledge.md](../architecture/knowledge.md). Code: `apps/web/src/app/(app)/knowledge`.

## Who does what

| Role                 | On the screen                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------- |
| Agent                | Reads, searches, asks, reports a question that no page answers                              |
| Supervisor and above | Also writes, moves, deletes, imports, brings an old text back, handles unanswered questions |
| Admin and above      | Also exports everything as a zip and empties the bin                                        |

The screen only hides buttons. The API decides.

## Addresses

One screen, chosen by the address, so that Back and shared links work:

| Address                                 | Shows                                                              |
| --------------------------------------- | ------------------------------------------------------------------ |
| `/knowledge`                            | The pages changed lately, or the first steps when there is no page |
| `?page=<id>`                            | A page. With `&view=edit` or `&view=versions`, its text or history |
| `?view=new`, with `&folder=` or `&gap=` | A new page, in a folder or for a customer's question               |
| `?view=import`, `questions`, `bin`      | As they say                                                        |

## Keyboard

`S` goes to the search. In the folders: arrows, Home and End move, Space opens a folder, F2 renames, Delete deletes, Shift and a letter jumps to a name. In the editor, Ctrl or Cmd and `S` saves.

## Nothing written is lost

- Leaving with unsaved text asks first: by a link, by Back, or by closing the tab (`lib/unsaved.tsx`).
- When somebody saved the same page meanwhile, their version is read again and compared with the text we both started from (`merge.ts`). What only one side changed is kept. For what both changed, the two texts are shown and the person chooses.
- Import never saves by itself. Each draft is confirmed, one by one or all together.

## Showing Markdown safely

`ui/markdown.tsx` uses [marked](https://github.com/markedjs/marked) (MIT, no dependency) only to cut the text into pieces, and draws them with React. No HTML is ever produced from a page, so there is nothing to clean:

- a tag written in a page appears as text,
- only `http`, `https` and `mailto` addresses become links,
- a picture becomes a link, because loading it would tell another site who reads the page,
- a link to `other-page.md` opens that page here.

## Asking a question

The box appears when the organization has a language model that answers (`GET /api/knowledge/ask`). The answer says that it is automatic and quotes the sentences it comes from, each with its page.

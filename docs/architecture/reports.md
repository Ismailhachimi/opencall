# Reports and people to call back

Code: `apps/api/src/reports`. Types: `packages/contracts/src/reports.ts`.

## A figure and its list cannot disagree

Every group of calls has a name (`CallSet`) and **one SQL definition**, in `sets.ts`. The weekly report counts it, `GET /api/reports/calls?set=...` reads it, `GET /api/reports/calls/count` says how many there are in all, the file export writes it. To change what "missed" means, change it there, once.

| Source, one row per...                  | Sets                                                                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| call                                    | `calls.received`, `calls.placed`, `open.answered`, `open.missed`, `missed.hidden`, `missed.requests`, `conversations`, `hold.left` |
| person we missed                        | `missed.same_day`, `missed.later`, `missed.tried`, `missed.untried`                                                                |
| person we dialled                       | `reach.dialled`, `reach.reached`, `reach.never`                                                                                    |
| conversation with a summary             | `topic`, `next_step.dated`, `next_step.none` (no next step, or one without a date)                                                 |
| promise not kept yet, whatever the week | `promises.late`                                                                                                                    |

When a row is a person, the call in the list is the one to open: the first unanswered call, or the last conversation.

`reports.test.ts` draws six months of calls and checks that each figure is the length of its list, in four time zones, across a change of clock. It needs a database: `TEST_DATABASE_URL=postgres://... pnpm test`. Without it, it is skipped.

## Words

- **Week**: ISO week, Monday to Sunday, in the time zone of the organization. A running week is compared with the week before **up to the same moment**.
- **Conversation**: an answered call of `workspaces.conversation_sec` or more, 60 seconds by default. Many shorter outgoing ones are voicemail boxes.
- **Missed**: nobody answered, message or not. A caller who hangs up in under 5 seconds is not counted. A caller who talked with the [assistant](assistant.md) is missed too: nobody spoke with them yet. `missed.requests` counts those whose request it wrote down.
- **Received**: answered or missed, open or closed. So a wrong number is not in it either.
- **Average wait, average conversation**: over the calls answered, and over the conversations. An average opens no list.
- **Average time on hold**: over the conversations that had a hold, with their number. Waiting during a transfer counts, a talk between two colleagues included. Beside it, `hold.left`: the calls where the customer hung up meanwhile, however short. The time comes from `calls.on_hold_ms`, which the engine adds up by the clock of the database.
- **Never reached**: called that week, without a conversation. The page gives the minimum length, because it is a setting.
- **Missed while open**: the engine writes why a call was missed when it happens (`missed_reason`). Changing the opening hours does not change the past.
- **Story**: from the first unanswered call of a person until somebody speaks with them, all their calls are one story. They called again and were answered, or we had a conversation with them. We look 30 days back. A person counts once a week, with their last story.
- **Call of a team**: its members took it, even if they handed it over to another team. If nobody did: the menu chose this team, or the number rings it. A number that rings two teams counts for both, and the page says so when a team is chosen.
- **Call of a person**: they held the line, even if they handed it over. So a transferred call counts for both, and the column does not add up to the total.

## The page

Code: `apps/web/src/app/(app)/report`. It draws what `GET /api/reports/weekly` gives and counts nothing itself, except the busiest two hours of the grid (`peak.ts`).

- The one or two sentences at the top come from fixed templates (`answer.ts`), never from a model. `answer.test.ts` holds one case for each kind of week, in both languages. No percentage is written under 20 calls.
- Under the answer, five figures against the week before: received, placed, wait, length of a conversation, time on hold.
- A bar of people we called opens all of them, and each row says who was never reached.
- `Call` beside a missed person dials at once, from the number they had called.
- The table of people has a last row for the people to call back that nobody took. Its links open the page of calls on one person: `/inbox?who=<memberId>`, or `who=none`.
- Without a number, or before the first call, there is one sentence, and neither a week to choose nor a Print button.
- The week, the team, the number and the open list are in the address. `/analytics`, the page before this one, leads here.
- Printed, it fits on two A4 pages, in light colours, with ten people never called back instead of five. Charts are measured again when the page takes the width of the paper (`measureCharts`).

## To call back

`GET /api/callbacks` is computed from the calls, there is no table to keep in line. A person leaves by themselves once we have spoken. `done` archives their unanswered calls: if they call again, they come back. The wait counts only the opening hours of the number they called.

A call back under a minute may be a voicemail box: the person stays, and the row says "Emma had a call of 0:55". Only whoever made it knows if it was enough: "Mark done" on that call, or on theirs, ends the matter. On a call that nobody answered, it only files that call.

The reason next to a name is the most recent of a note, a voicemail and a summary (`latest` in `calls/views.ts`). A voicemail or a summary has the time of its call, a note the time when it was written.

The report says two things about them, with two different words. **Never called back** (`missed.untried`): missed that week, and nobody tried. **To call back** (`lost.toCallBack`): everybody we owe a call today, whatever the week. It is the count of `/api/callbacks` itself, so the report and the page of calls always agree.

Everybody sees the people. An agent sees their own promises, supervisors see all of them.

## What stays hidden

- What a model found (topics, next steps, sentiment) is for the team. Under 4 people or 20 analysed conversations, neither the figure nor the list is given. With a team chosen, only its own members count as people.
- It is never cut by person. Next steps and sentiment are not cut by team or number either: two cuts that differ by one person would describe that person. These lists and files carry no name of the staff. Late promises are the exception on screen: the panel takes them from `/api/callbacks`, with who made each one, because somebody has to keep it. It is the same list as on the page of calls.
- The summary's line in the list of calls (`why`) and the search in what was said follow the rule of recordings: for those who had the conversation, and supervisors.
- The mood of customers opens no list, and the page says why: it would lead to the calls of one person.
- Calls to hear are drawn at random, one for each past day of the week, among the calls of other people than the reader.
- The export holds facts only, and is written in `access_log`. Texts that a spreadsheet would run as a formula get a quote in front.

## Speed

Measured on 116,857 calls of one organization in a database of 233,711, on a laptop: weekly report 74 ms (136 ms at worst for an older week), people to call back 43 ms, a list 7 to 40 ms. An index on the start of calls would gain about 15 ms on the report, and cost a little on every call: there is none.

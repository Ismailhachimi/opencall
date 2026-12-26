# The list of calls and the sheet of a person

`/inbox`. On the left what is left to do, on the right the person. Code: `apps/web/src/app/(app)/inbox/`.

## The list

"To handle" has three groups, in this order:

| Group               | Who is there                                                            | Leaves when                                          |
| ------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------- |
| To call back        | One line per person we missed: [reports.md](../architecture/reports.md) | We have spoken with them, or somebody marks it done  |
| Promised or planned | What we said we would do, and people to call on a chosen day            | "It is done"                                         |
| To file             | The conversations of the day, and withheld numbers that got no answer   | Somebody marks them done, one by one or all together |

- A call of ours that nobody picked up is not there: there is nothing to file. Nor is a missed call once we have spoken with the person (`leftToFile` in `calls.controller.ts`). Both stay in "All".
- Red is for people who have waited more than two hours of opening time. The column says when they called.
- The menu shows everybody, mine, one colleague, or what has nobody in charge. The report links to it: `/inbox?who=<member>` or `?who=none`. The search adds one of our numbers.
- One sign in every list says who called whom (`ui/call-sign.tsx`); a message has its own.

## After a call

One question, "Why this call?", and one button that files the call. "Call back on..." chooses a day: the person moves to "Promised or planned". A day can be set or moved on any call that has ended, so also for somebody we missed; whoever sets it takes charge.

When the call ends on another page, a line under the bar asks the question and leads back to the sheet (`phone/last-call.ts`).

"Mark done" opens the next person at once. The message that says so offers to undo, and puts back every call it had filed (`POST /api/calls/done`).

### The message to the customer

When the salesperson promised something, the sheet shows them a message to the customer, already written (`inbox/message-card.tsx`).

- The model writes one sentence for each promise, together with the record of the call: no other request, no other cost. A promise whose words were not said on the call takes its sentence with it.
- Everything around these sentences is ours (`inbox/message.ts`). Each promise has a link to its second.
- It opens in the person's own email or text program, so the answer comes back to them. Nothing leaves by itself. Then the sheet asks whether it was sent.
- Only the person who had the conversation sees it, and never for somebody who asked not to be called.

## Calling somebody

"New call" opens the dialer (`phone/new-call.tsx`): under the button on a large screen, a whole screen with keys on a phone, where the button is in the menu at the bottom.

- **Nothing says "Call" before it can.** The last people, the contacts that match and a whole number each have their own "Call", which calls at once. A number that is not whole says so. One that looks a digit short asks "Call anyway".
- Enter calls the person who is highlighted. It never calls while the answer to other words is still on screen, and digits alone choose nobody.
- The number of ours that the other person will see is always shown whole. A long name gives way.

## Rules

- The main button is the next thing to do: Call back for somebody who waits, "It is done" for a promise. Reopen is never the main one.
- "Call" and "Call back" call at once, from the number that the person knows, else from the one chosen in the bar. During a call, or for a number that must not be called, the button is not there and the sheet says why.

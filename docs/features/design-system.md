# Design system

A **precision instrument**, for people who are on the phone all day: controls stay where the hand left them, the screen is dense and quiet, and the bar at the top gives the state of the line from across the room. Why: [decision 0007](../decisions/0007-art-direction.md).

![A known customer calls: the bar is yellow and says who, and why they called last time](../images/ringing.webp)

## The bar

| It is                  | Meaning                     |
| ---------------------- | --------------------------- |
| the colour of the page | nothing is happening        |
| yellow, whole          | it rings and you can answer |
| dark                   | you are on a call           |

- **Nothing on screen that cannot serve now.** At rest there is "New call" and the line. Mute, Keys and Hang up come with the call, Hold, Transfer and the recording key with the answer, Decline with the ringing.
- **What stays keeps its place.** The green slot is Answer, then the timer. "New call" is elsewhere: a call can start to ring under the finger. The red slot is Decline, then Hang up. The recording key comes first in its row, so that the others do not move.
- **A button says what it does now.** "Call" is only written where a click calls: on a person, or under a whole number. Before that the button says "New call", and opens the dialer. No main button is dimmed without its reason.
- A number always has a country: `PhoneInput` to write one, `phonePlace` next to one.
- One row under the bar, for the one thing that needs an answer. The order is in `context-row.tsx`.
- Ringing never takes the focus. Single keys work outside fields only, and each person can turn them off.

## Rules

0. **No dimmed main button without its reason.** Let people press, then say what is missing.
1. **Yellow means now:** the ringing bar, a 4 px edge on the call in progress, the "on a call" dot, the logo. Nothing else.
2. **One colour, one meaning.** Teal is the customer's voice. Green answers or is available. Red is missed or hangs up. Amber is due or on hold. Everything else is ink and grey, buttons and links included.
3. **The reason before the facts.** A row says why the person called, then when.
4. **No claim without its sentence.** What a summary says opens the second it comes from.
5. **Help the person, never grade them.** No score, no ranking.
6. **It works with nothing recorded.** Recording is off by default: look at every screen that way too.
7. Flat areas touch and share a 1 px line. An `ink` line opens a section, a `rule` line separates rows. No card, shadow, gradient or transparency.
8. Nothing moves except the live trace, the red lamp of a recording, the timer and the playhead.

## Tokens

All in `apps/web/src/app/globals.css`, light and dark. Tailwind's own colours, sizes, radii and shadows are removed: a class that is not in the file does nothing.

| Token                               | Only use                                                               |
| ----------------------------------- | ---------------------------------------------------------------------- |
| `paper`, `sheet`, `well`, `select`  | reading surface; menu and idle bar; hover and tracks; selected row     |
| `ink`, `soft`, `faint`              | text and main button; second lines; dimmed controls, never on `select` |
| `rule`, `field`                     | separators; borders of controls                                        |
| `live`, `stop`, `wait`, and `-tint` | text and icons: available; missed or error; due or on hold             |
| `go`, `end`                         | filled Answer and Call; filled Hang up and Decline                     |
| `them`, `us`                        | marks for the customer's voice and ours. Never text                    |
| `chart-*`, `heat-0` to `heat-4`     | charts. `heat` is for missed calls only                                |
| `bar*`, `on-bar*`, `signal*`        | the bar during a call; the ringing bar                                 |

- **Source Sans 3** for everything, 400 and 600. **B612** (`timer`) for the call timer and the player only. Both are served by us.
- 12 px labels, 13 second lines, 14 default, 15 section titles, 16 pages to read, 20 page title, 28 the answer of a report. Nothing under 12.
- `num` for columns, times and phone numbers.
- A dark surface sets `--focus` for what it contains, and `focus-inset` when its controls touch.
- A new pair of colours needs 4.5:1 for text, 3:1 for marks and borders of controls.

## Where things are

| What                                                     | Where                                 |
| -------------------------------------------------------- | ------------------------------------- |
| Buttons, fields, tabs, dialogs, panels, tables, tooltips | `apps/web/src/ui/kit.tsx`             |
| Charts and the voice trace                               | `apps/web/src/ui/charts/`             |
| The bar and everything around it                         | `apps/web/src/phone/`, from `bar.tsx` |
| Menu, account, layout                                    | `apps/web/src/app/(app)/`             |
| Durations, waits, days, percentages                      | `apps/web/src/lib/format.ts`          |

**The sheet follows the phone.** When a call of ours begins, the sheet becomes that person's, and stays after hanging up. A choice made during the call holds. What was typed and not saved waits under its own call (`inbox/drafts.ts`), and its row says so.

**Widths.** From 1280 px, list and sheet side by side. From 1024, one or the other. Below, one column, the menu at the bottom, targets of 44 px, and ringing fills the screen. Use CSS; `lib/media.ts` is for when the structure changes, so that nothing exists twice in the page.

## Charts

Plain SVG and HTML that measure their container. The title is the question. The same values come by hover, by keyboard focus and in "Table". Missed calls stand on the baseline. Under 20 cases, write "3 of 8" and not a percentage (`shareOf`). No pie, gauge, double scale or animation.

## Writing

- Text goes through `t('English', 'Français')`. `t` puts the French thin spaces before `; : ? ! %` and inside « ».
- Polite form, no exclamation mark. Say what happens, in few words: "Mark done", "Talk first".
- Never "AI", "insight", "score" or "intelligent". A sentence says who wrote a text.
- An empty screen says what will appear there. Test each control with the French text: it is usually the longer one.

## Screenshots

`make screenshots` takes the [pictures of the docs](../runbooks/development.md#pictures-of-the-docs) again.

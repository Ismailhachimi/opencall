# Design system

The idea: a **phone directory**. Yellow cover, black ink, white paper, names joined to numbers by a line of dots. The phone itself is a black handset that never moves, on the right of every screen.

![Inbox](../images/inbox.png)

## Rules

- **Yellow is the cover, not a decoration.** Navigation, the current tab, and a ringing call. Nothing else.
- **Green answers, red hangs up or was missed.** Never used for anything else.
- **Lists use dots, not boxes.** The `leader` utility between a label and its value.
- Figures use `num` (condensed, all the same width). Titles use the wide cut of Archivo. One font file for all.
- The handset stays black in light and dark mode.

## Where things are

| What                                   | Where                            |
| -------------------------------------- | -------------------------------- |
| Colours, fonts, utilities              | `apps/web/src/app/globals.css`   |
| Buttons, fields, dialogs, empty states | `apps/web/src/ui/kit.tsx`        |
| The phone                              | `apps/web/src/phone/handset.tsx` |

## Writing

- Text goes through `t('English', 'Français')`. Both languages are written together, side by side in the code.
- Say what happens, in few words: "Mark done", "Send now", "Talk first".
- An empty screen says what will appear there.

## Screenshots

```bash
SCREENSHOTS=../../docs/images pnpm --filter @opencall/e2e exec playwright test screenshots --project calls
```

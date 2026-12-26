# 0007. The interface is a precision instrument

**Status:** accepted, 2026-12-26. Replaces the first look, a phone directory with a black handset on the right.

Several directions were drawn as full screens and compared. The winner treats the application as a desk instrument: a bar on top holds the phone, and everything else is a dense, quiet page.

- **The bar replaces the handset.** The handset took 336 px of width on every screen, all day. A bar takes 64 px of height, 108 with its second row, and each control keeps its place for as long as it is there. On a laptop 768 px high, that leaves 660.
- **Yellow means "now"** and nothing else. It was the colour of the menu: it no longer said anything when a call rang.
- **The list shows people and reasons,** not a log of calls. A person who called three times is one line, with the longest wait first.
- **Source Sans 3 and B612,** both under the SIL Open Font License, installed from npm (`@fontsource-variable/source-sans-3` 5.3.2, `@fontsource/b612` 5.3.1) and served by us: no request leaves for a font service. Version 6.0.0 was less than a day old, and our package rules refuse anything that recent.
- **No chart library.** Our charts are few and simple, and each must give the same values by mouse, keyboard and table.
- **Single-key shortcuts** act outside fields only and can be turned off (WCAG 2.1.4). Escape never ends a call. Hang up is Shift X: Shift Escape is believed to open Chrome's task manager on Windows.

**Corrected the same day.** The first version kept every key on screen at all times, dimmed when nobody was on the phone, so that no control would ever move. The first person to use it saw a broken phone: buttons that do nothing, and a Call button that looks out of order. Keys now come with the call.

**Accepted cost.** This suits people who are on the phone all day. Somebody who takes a few calls a day, or works mainly on a mobile, would prefer a simpler screen.

**Not verified:** Safari, Firefox, screen readers, and people who did not build it. The live trace relies on the sound levels that LiveKit sends a few times a second: it shows who speaks, not how a voice sounds.

The rules for contributors are in [features/design-system.md](../features/design-system.md).

# One call, and Progress

`/calls/[id]` is where a call is heard, read, corrected and learned from. `/progress` is where one person works on their own calls. What is computed, and who may read it: [analysis.md](../architecture/analysis.md).

## The page of a call

| Part         | What it does                                                                                                   |
| ------------ | -------------------------------------------------------------------------------------------------------------- |
| Trace        | The whole call in one line: customer above, us below. Chapters, markers, and a grey band for a hold or a pause |
| Player       | Space plays, the arrows move by 10 seconds. Speed and "skip silences" are remembered on this browser           |
| Transcript   | Follows the sound until somebody scrolls. A click on a sentence plays it. Unsure words have a dotted line      |
| Summary      | Every statement opens its second. A person can correct it, and the page says who did                           |
| Third column | Private advice, or the review of a supervisor. Then notes, tags, other calls, history, dispute                 |

- **One call is one recording.** A hold or a pause is a grey band as long as it was, and the player jumps over it. The server joins the parts when the call ends: [media.md](../architecture/media.md). If it could not, `lib/timeline.ts` puts them end to end: every time on the page counts from there, and notes keep the time of the call.
- **Nothing is asked before Play.** The server writes down who listened, so opening the page must not count.
- **A line without bars is silence.** The API measures loudness in decibels, where the noise of a phone line is a third as high as a voice. `speech()` in `ui/charts/trace.ts` removes it. "Skip silences" uses the same definition: what looks bare is what is skipped.
- **Without sound** (not recorded, refused, failed, deleted at its age, reserved), one sentence says why and the notes take the place of the transcript. The list is in `lib/silence.ts`.
- `?at=4000&in=<recording>` opens the page at a second. Without `in`, the first recording.

## What each person sees

| Person                        | Third column                                                                  |
| ----------------------------- | ----------------------------------------------------------------------------- |
| Who took the call             | Private advice, own share of talk, reviews received                           |
| Supervisor, on another's call | The review they write. **No sign that advice exists**                         |
| Any other colleague           | Neither. Without the right to hear the call: the reason of the call, no words |

Advice has numbers on the trace and notes have letters. A missing number would tell a supervisor that something is hidden.

## Progress

One skill to work on, never two. Up to five calls are lined up on the instant when it came up, 10 seconds before and 25 after, including up to two where the person already did it well. Under six calls, the page says that this is few.

Usual figures have no target. "I disagree" removes one piece of advice for good. Switching the advice off deletes everything written, and nobody is told.

## Long calls

An hour is 1,500 sentences. Rows out of sight are not drawn (`content-visibility`), a row is drawn again only when it changes, and the words are not asked again when something else happens in the organization: they have their own key in `lib/conversation.ts`.

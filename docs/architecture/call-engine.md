# Call engine

`apps/api/src/calls/engine.ts`. The only code that changes the state of a call.

## States

```mermaid
stateDiagram-v2
  [*] --> ringing
  ringing --> in_progress: someone answers
  ringing --> voicemail: nobody answers, closed
  ringing --> ended: hang-up, busy, invalid number
  voicemail --> ended
  in_progress --> ended
  ended --> [*]
```

Hold and transfer are not states: they are `calls.on_hold` and an open row in `call_transfers`. Recording is not one either: see [privacy.md](privacy.md).

## How a change happens

`change(callId, fn)` does the same thing every time:

1. Open a transaction and lock the call row (`FOR UPDATE`).
2. `fn` checks the state it expects, writes, and lists side effects.
3. Commit.
4. Run the side effects: LiveKit, Redis, timers, webhooks.
5. Push the new `LiveState` to everyone concerned.

So two agents who press Answer together are served one after the other. The first wins, the second gets a 409. Every handler may run twice or late without harm.

## An incoming call

1. LiveKit SIP puts the caller in a room and sends `participant_joined`. The caller hears ringing, and is not billed, until someone publishes audio.
2. Opening hours first. Then, if this call may be recorded, the welcome message and the [notice](privacy.md), to the end: nobody rings before. Then the menu if there is one, then the queue.
3. The queue rings everyone, or the person idle for longest (15 seconds each, then the next).
   Can be rung: whoever is "Available" and has OpenCall open, or has a [device that rings while it is closed](security.md#edges).
   Somebody who reloads the page stays online for 4 seconds (`realtime.ts`): the call waits for the page.
4. Everyone busy: the caller waits with music. When someone becomes free, `offerWaitingCalls` rings them.
   The pause after a call (`workspaces.pause_sec`, `members.paused_until`) counts as busy for the queue, not for a colleague who transfers. It starts only after a real conversation. The person can end it, otherwise a timer does.
5. Nobody can be rung, or time is up: the [assistant](assistant.md) if this number has it, else voicemail if enabled, otherwise the call ends as missed.

A test call of the simulator can ring one person whatever the hours (**Ring me anyway**): `TestCalls` remembers who asked for 20 seconds, and `receive` rings that person only, without notice or recording. Nothing of this exists with `SIMULATOR=false`.

## When things break

| Event                              | What happens                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------- |
| Agent reloads the page             | 12 seconds to come back. The page rejoins by itself                                               |
| Agent's browser dies               | LiveKit notices after about 15 seconds, we check 3 seconds later. The call ends if nobody is left |
| API restarts                       | Timers are in Redis. `reconcile` compares open calls with real rooms every 20 seconds             |
| API dies between commit and effect | A timer or an order to the media worker is never sent. `reconcile` finds what is late and does it |
| Media worker dies                  | Its lock expires within 15 seconds and another worker takes the room                              |
| The assistant fails in any way     | The caller gets the voicemail, 6 seconds late at most                                             |
| The recorder is full or down       | The call goes on. The recording is marked failed                                                  |
| The notice cannot be played        | The call goes on, 15 seconds late at most, and is not recorded                                    |
| An order to stop recording is lost | `reconcile` gives it again within 20 seconds                                                      |
| The end of a recording is lost     | We ask LiveKit about files open for more than 30 seconds, every 20 seconds                        |

## Adding a behaviour

Change the engine inside `change`, add the step to `describe` in `apps/web/src/app/(app)/calls/[id]/history.tsx`, and write a scenario in `tests/e2e`.

# Development

Needs Docker, Node 24 or later, pnpm 11.

| Need                             | Command         |
| -------------------------------- | --------------- |
| Start everything on port 8080    | `make up`       |
| Same, rebuilds when code changes | `make dev`      |
| Types, lint, unit tests          | `make check`    |
| End-to-end tests with real calls | `make e2e`      |
| Delete the test stack            | `make e2e-down` |
| Logs                             | `make logs`     |

First time: `pnpm install`, and `pnpm --filter @opencall/e2e exec playwright install chromium` for the end-to-end tests.

## Screens with data

`make demo` fills an invented organization: 6 people, 12 weeks of calls, notes, transcripts, summaries and pages. It prints how to sign in. Choose the password with `DEMO_PASSWORD=... make demo`. Run it again to start afresh, `make demo-remove` to delete it.

It speaks English (Penhallow Lighting, London). `DEMO_LANGUAGE=fr make demo` replaces it with a French one (Atelier Lumen, Paris). Each language has its own text file in `apps/api/src/demo/`, of the same shape.

It refuses to run unless `SIMULATOR=true` and `APP_URL` is this machine. Two runs on the same day give the same calls. The recordings are a hum, and only the 150 latest have one.

Some tests need Postgres and are skipped without it: `TEST_DATABASE_URL=postgres://... pnpm test`. Each test file gets a new database on that server, deleted at the end.

## Pictures of the docs

`make screenshots` takes them all again, into `docs/images/`: it starts the test stack, fills it with the English demonstration, and makes one real call. Look at every picture before you commit it. `make e2e-down` deletes the stack.

## Making test calls

In Settings, Numbers, press **Try it with a pretend call**, then **Test call**. The pretend customer has a number of the same country. When the number is closed or nobody is available, **Ring me anyway** rings you alone. To call out, the last two digits decide what happens:

| Ends with | The other phone                   |
| --------- | --------------------------------- |
| 00        | Answers and hums                  |
| 01        | Busy                              |
| 02        | Rings for ever                    |
| 03        | Does not exist                    |
| 04        | Answers, hangs up after 5 seconds |

## How the end-to-end tests work

They run on their own stack (`opencall-e2e`, port 8180): your data on port 8080 is never touched. Each test creates its own workspace and number, so 8 run at once.

The simulated customer speaks at 440 Hz and the browser's microphone at 1000 Hz. The simulator records what the customer hears. So a test does not ask the app whether the call works: it listens to both ends.

Twilio and the mail server are played by `fake-twilio.ts` (port 8190) and `fake-mail.ts` (port 8191), started by the tests that need them.

`assistant.spec.ts` talks with the [assistant](../architecture/assistant.md). The callers speak with the voice of Piper, wait and interrupt (`converse` in `infra/carrier-sim`). `fake-model.ts` (port 8195) plays the language model, at the speed of a real one: its answers are written in advance.

Speech to text is played by `fake-speech.ts`, a container of the test stack that writes words where it hears those tones. `speech.spec.ts` uses the real `stt` instead, with sentences read by the voice service. It runs **on demand, not on GitHub**: 650 MB to download at each run and 1.4 GB of memory, for an engine that only changes when we change it. Run it after touching `infra/stt`, the recorder or the transcripts:

```bash
export SPEECH=1 COMPOSE_PROFILES=sim,garage,speech SPEECH_URL=http://stt:8000/v1
make e2e-up && pnpm e2e speech.spec.ts
```

A test that passes here and fails on GitHub is often a question of speed: `SLOW=8 CI=1 pnpm e2e` slows the browser down 8 times, with GitHub's settings.

`resilience.spec.ts` restarts services in the middle of calls. It runs last, alone.

## When something fails

| Symptom                                 | Cause                                                                        |
| --------------------------------------- | ---------------------------------------------------------------------------- |
| No sound in the browser, call connected | UDP port 7882 blocked, or `PUBLIC_IP` is wrong                               |
| Simulated calls never arrive            | The simulator remembers an old address: `docker compose restart carrier-sim` |
| Calls fail after `redis-cli flushall`   | LiveKit lost its registration: restart everything                            |
| Recording marked failed                 | `docker compose logs egress`                                                 |

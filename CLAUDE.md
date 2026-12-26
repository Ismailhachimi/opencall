# OpenCall

Self-hosted, open source business phone system (Aircall alternative). MIT.
Browser softphone, shared numbers, routing, voicemail, recording, inbox, analytics. Bring your own Twilio or SIP trunk.

## Read this first

- `docs/README.md` is the map. Open only the page you need: each one is short and covers one subject.
- `docs/progress/STATUS.md` says what works, what was verified and how, and what is next. Update it when you finish something.

## Commands

| Need                       | Command                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------- |
| Run everything             | `make up` then http://localhost:8080                                                          |
| Hot reload                 | `make dev`                                                                                    |
| Unit tests, types, lint    | `pnpm test`, `pnpm typecheck`, `pnpm lint`                                                    |
| End-to-end, real SIP calls | `make e2e` (own stack on port 8180, never touches the data of `make up`)                      |
| Change `compose.yaml`      | then `make dokploy`                                                                           |
| Change the database        | edit `packages/db/src/schema.ts`, then `pnpm --filter @opencall/db build && pnpm db:generate` |

## Rules

1. Only `apps/api/src/calls/engine.ts` changes the state of a call, inside a transaction that locks the call row. Side effects (LiveKit, Redis) run after commit.
2. Postgres is the truth. LiveKit and Redis can be wiped: the API rebuilds what it needs.
3. The browser never computes call state. It draws the `LiveState` that the API pushes whole.
4. Types shared by two apps live in `packages/contracts`.
5. Every query is scoped by `workspaceId`.
6. UI text goes through `t('English', 'Français')`. Colours come from the tokens in `apps/web/src/app/globals.css`.
7. A new call scenario needs an end-to-end test against the carrier simulator.
8. A choice that would be costly to reverse gets a record in `docs/decisions/`.

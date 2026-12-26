# Contributing

Thank you for helping. Small, focused changes are the easiest to accept. For anything big, open an issue first so that we agree before you spend time.

## Useful without writing code

- **Say how your carrier behaves.** The simulator cannot show everything: a report of a real call, good or bad, is precious.
- Correct a translation. Both languages sit side by side in the code: `t('English', 'Français')`.
- Report a bug, with the steps to see it.

## Set up

You need Docker, `make`, Node 24 or later and pnpm 11.

```bash
pnpm install
pnpm --filter @opencall/e2e exec playwright install chromium
make up
```

`make help` lists the commands. More in [docs/runbooks/development.md](docs/runbooks/development.md).

## Before opening a pull request

```bash
make check
make e2e
```

`make check` runs types, style and unit tests. `make e2e` places real calls on a separate stack and never touches your data. `pnpm format` fixes the style.

## Rules of the code

1. Only `apps/api/src/calls/engine.ts` changes the state of a call.
2. Every query filters on `workspaceId`.
3. Types used by two apps live in `packages/contracts`.
4. Text on screen exists in English and French. Colours come from `globals.css`.
5. A new call scenario comes with an end-to-end test.
6. Documentation changes with the code. One page, one subject. A choice that would be hard to undo gets a record in [docs/decisions](docs/decisions).

After editing `packages/db/src/schema.ts`, create the migration: `pnpm --filter @opencall/db build && pnpm db:generate`. After editing `compose.yaml`: `make dokploy`.

## License of your work

By contributing, you agree that your work is published under the license of the project, [MIT](LICENSE). You keep your copyright.

Everybody here follows the [code of conduct](CODE_OF_CONDUCT.md).

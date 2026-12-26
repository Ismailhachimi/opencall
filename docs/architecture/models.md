# Models: who does what

`apps/api/src/ai/`. Why it is ours: [0014](../decisions/0014-model-router.md). The screen: Settings, Models and keys.

| File                                        | Does                                                                            |
| ------------------------------------------- | ------------------------------------------------------------------------------- |
| `packages/contracts/src/models.ts`          | Services, what each can do, models, prices, automatic order                     |
| `router.ts`                                 | `ModelRouter.route(workspaceId, task)`: the one answer to "who does it"         |
| `server-models.ts`                          | The keys of the server, from `.env`                                             |
| `ai.ts`                                     | Text: `Ai.ask`. Adapters: `anthropic.ts`, `openai.ts` (and copies), `ollama.ts` |
| `speech.ts`, `speech-services.ts`           | Recording to text: `Speech.hear`                                                |
| `voices.ts`, `voice-services.ts`            | Text to sound: `Voices.say`                                                     |
| `budget.ts`                                 | Reserves, settles, monthly limits                                               |
| `settings.ts`                               | Choices, and pauses until a person repairs something                            |
| `models.ts`, `check.ts`, `ai.controller.ts` | The page: keys, free check of a key, choices, tests                             |

## Who does a task

1. The choice of the organization, if its key is there.
2. For speech, the service of this server (`SPEECH_URL`).
3. The first of its own keys that can, in the order of `AUTOMATIC`.
4. The keys of the server, unless it is a text and the organization has a key for texts.
5. For voice, Piper, on this server.
6. Nobody: the screens say which key to add.

## Use it from other code

```ts
const route = await router.route(workspaceId, 'summary');
if (!route || route.problem) return; // nobody, or a person must repair something first
route.service; // 'anthropic', 'openai', ... or 'local'
route.model;
route.key;
route.baseUrl; // always filled
const fetch = fetchFor(route); // refuses private addresses when an organization typed the address
```

- Always go out through `fetchFor(route)`, with a timeout.
- Reserve before, settle after: `budget.reserve(route, { workspaceId, callId, purpose, costMicros })`, then `budget.settle` or `budget.release`.
- When the service says that the key or the model is wrong, `settings.pause(workspaceId, route, problem, detail)`. When a person repairs it, `settings.onResume` tells whoever waits.

- During a call, the [assistant](assistant.md) asks the services itself, from another program: `assistant/stages.ts` gives it the routes, `voice/src/stages` holds the live requests.

## Problems

Kept in `ai_settings.pauses`, under the name of the service or of the task that stops.

| Problem      | Stops       | Means                                                     |
| ------------ | ----------- | --------------------------------------------------------- |
| `key`        | the service | Refused, or `APP_SECRET` has changed                      |
| `credit`     | the service | No money left there                                       |
| `address`    | the service | Private, or nothing there                                 |
| `permission` | the task    | The key is good, without this right                       |
| `plan`       | the task    | The subscription does not include it                      |
| `model`      | the task    | Unknown for this key                                      |
| `retention`  | the task    | The model keeps data 30 days, and the contract forbids it |

A sound that the service does not accept is not a problem of settings: that transcript is `failed`, and nothing stops.

## Add a service

Its line in `SERVICES` with its prices and the address of its price page, its place in `AUTOMATIC`, an adapter in `speech-services.ts`, `voice-services.ts` or `ai.ts`, its free check in `check.ts`, its sentence in `useWhere` (`settings/models/words.ts`), and a test with an answer copied from its documentation (`services.test.ts`).

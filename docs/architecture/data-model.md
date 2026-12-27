# Data model

Source: `packages/db/src/schema.ts`. Primary keys are UUIDv7, so sorting by id is sorting by time.

```mermaid
erDiagram
  workspaces ||--o{ members : has
  workspaces ||--o{ connections : "carrier accounts"
  workspaces ||--o{ number_purchases : "bought from our screens"
  connections ||--o{ numbers : provides
  numbers ||--o{ prompts : plays
  numbers ||--o{ number_assignees : "rings members and teams"
  teams ||--o{ team_members : groups
  workspaces ||--o{ calls : has
  calls ||--o{ call_rings : "one per person rung"
  calls ||--o{ call_transfers : ""
  calls ||--o{ call_events : "history shown in the inbox"
  calls ||--o{ recordings : "parts, one when it ends"
  calls ||--o{ notes : ""
  calls ||--o| call_requests : "what the assistant was told"
  calls }o--o{ tags : ""
  contacts ||--o{ contact_phones : ""
  calls }o--o| contacts : ""
```

`ai_keys` holds one sealed key per organization and service, `ai_settings` who does what, `ai_usage` one line per paid request.

Not drawn: `user`, `session`, `account`, `verification` (owned by better-auth), `invitations`, `webhooks`, `api_keys`.

## Rules

- A workspace is what the screens call an organization. A person (`user`) has one `members` row in each of theirs.
- `number_purchases` is written before asking Twilio, so an answer lost on the way is found again. `managed` marks what the server pays for.
- Everything belongs to a workspace and every query filters on it.
- A phone number (`numbers.e164`) is unique on the whole server: LiveKit routes incoming calls by number.
- Members are never deleted, `removed_at` is set: old calls keep their names. Contacts and numbers can go, calls stay.
- Phone numbers are stored in E.164 (`+33612345678`) and formatted by the browser.

## Where the rest lives

| Data                                | Place            | If lost                                   |
| ----------------------------------- | ---------------- | ----------------------------------------- |
| Greetings, recordings               | `storage` volume | Gone. [Back it up](../runbooks/backup.md) |
| Recordings, if S3 is configured     | S3 or Garage     | Same                                      |
| Timers, queues, presence            | Redis            | `reconcile` repairs open calls            |
| Trunks and dispatch rule of LiveKit | Redis            | Rebuilt from Postgres when the API starts |

## Changing the schema

```bash
pnpm --filter @opencall/db build && pnpm db:generate
```

Commit the new file in `packages/db/migrations`. The `migrate` container applies it before the API starts.

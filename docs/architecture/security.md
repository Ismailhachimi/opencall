# Security

## Who can do what

| Role       | Can                                                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Agent      | Calls, inbox, contacts, voicemails, recordings of their own conversations                                                                 |
| Supervisor | Also every recording, the weekly report, silent listening, withdrawing "do not call"                                                      |
| Admin      | Also numbers (buying included), people, teams, integrations, organization settings, privacy: who listened, export and erasure of a person |
| Owner      | Also carriers, other owners, recording every call, deleting the organization                                                              |

- One person can belong to several organizations. The current one is a cookie, only a preference: membership is checked on every request.
- Anybody can leave by themselves, except the last owner.
- Nobody changes their own role. An admin cannot touch an owner. One owner always remains.
- Being put in charge of a call does not open its recording.
- The first account is free. After it, an invitation is needed, unless `OPEN_SIGNUP=true`.
- A guard (`apps/api/src/auth/context.ts`) protects every route by default. Public routes say so with `@Public()`.
- A removed member loses access at once: their open pages stop ringing and every request is refused.
- An API key acts as the admin who created it. Only its hash is stored.
- Private advice on a call is for the person who took it, whatever the role of the others, and never for an API key. See [analysis](analysis.md).
- A password reset closes every open session of that person. Changing the password asks for the current one and closes every other session. A page still open there can do nothing more, but it sees who calls until it asks again who is signed in (when somebody comes back to it, or when a setting changes).
- When the mail server does not answer, "forgotten password" says so before it looks for the account: the answer never tells who has one.
- An email address cannot be changed: the confirmation we have goes to the new address only, without the password and without telling the old one.

## Secrets

- Carrier credentials and the keys of the models are encrypted with AES-256-GCM, using a key derived from `APP_SECRET`. The API never returns them.
- `.env` holds the server secrets, readable by its owner only. **Losing `APP_SECRET` means connecting carriers again.**

- The voice worker gets the keys of the services it uses, and the public pages, from the API, once per call and in memory only. It signs its request with the LiveKit secret. Neither passes through Redis, a room or a log.
- The registration gateway gets the passwords of its carriers from the API, over the Docker network, and keeps them in memory only: not in a file, an image, a log or a variable. Whoever knows `SIPGW_PASSWORD` and is on that network can read them, so its ports 8088 and 5038 are never published.

## Edges

| Entry                 | Protection                                                                                                                                                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Passwords             | 30 attempts a minute per address, sign-in form cannot be sent before the page is ready                                                                                                                                              |
| WebSocket             | Session cookie and origin check                                                                                                                                                                                                     |
| LiveKit events        | Signed, and not reachable from outside: the gateway does not route `/internal`                                                                                                                                                      |
| Webhooks we send      | Private addresses refused at the connection itself, no redirects. Signed with HMAC-SHA256                                                                                                                                           |
| Devices that ring     | A wake-up carries nothing about the call: Google, Apple or Mozilla learn that something happens, never who calls. The device then asks this server, with the session of its owner. Private addresses refused, as for webhooks       |
| SIP port              | Allowed addresses per carrier. Also close it in the firewall                                                                                                                                                                        |
| Registration gateway  | Port 5070 answers only calls that carry the secret word of our registration. Each connection has its own password with LiveKit, so it can only ring its own numbers                                                                 |
| Carrier addresses     | Private, loopback and link-local addresses refused, SRV records included: when connecting, at each outgoing call and each time an account is sent to the gateway. A name that changes between our check and the call can still pass |
| Models and their keys | A key only goes to the address it came with: a new address asks for the key again. An address typed by an organization must be public, checked at each connection. Sound from a service is always converted by FFmpeg               |
| Uploaded audio        | Always converted by FFmpeg, never served as received                                                                                                                                                                                |

## Toll fraud

Whoever can place calls can cost you money.

- **Your own carrier**: OpenCall sets no limit. Set a spending limit and allowed countries at the carrier.
- **Numbers included in the plan**, paid by the server: a number of minutes per organization and per month, chosen countries only, no premium numbers. A call in progress is cut at the limit. `MANAGED_MAX_WORKSPACES` bounds the total. Received minutes are not capped. See [0005](../decisions/0005-organizations-and-numbers.md).

## Recording and the law

Recording is off by default, never starts before the other person has been told, and expires. See [privacy.md](privacy.md).

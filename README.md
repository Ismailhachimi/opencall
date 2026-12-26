# OpenCall

[![CI](https://github.com/Ismailhachimi/opencall/actions/workflows/ci.yml/badge.svg)](https://github.com/Ismailhachimi/opencall/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-14130f)](LICENSE)

**The open source business phone system.** Your team answers and makes calls in the browser, on shared numbers, on your own server. You plug in Twilio or any SIP trunk and pay the carrier directly.

![A customer calls: the phone on the right rings and shows who it is](docs/images/ringing.png)

> [!IMPORTANT]
> **Early version.** Everything below works and is tested with real SIP calls against a simulated phone network. It has not carried a call on the public phone network yet. [What is checked, and what is not](docs/progress/STATUS.md).

## Try it in five minutes

You need Docker (with Compose 2.24 or later), `make` and `openssl`. No phone account: a simulated phone network is included.

```bash
git clone https://github.com/Ismailhachimi/opencall.git
cd opencall
make up
```

Open http://localhost:8080 and create your account. In Settings, connect the **Simulator**, add a number, and press **Test call**: your browser rings.

The first start builds everything and takes several minutes.

## What you get

|                          |                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| **Calls in the browser** | Answer, call, mute, hold with music, keypad, transfer with or without talking first         |
| **Shared numbers**       | Ring everyone or one by one, opening hours, phone menu, greetings typed as text or uploaded |
| **Team inbox**           | Voicemails, recordings, notes, tags, person in charge, contacts recognised when they call   |
| **Supervision**          | Live view, silent listening, analytics by day, hour and person                              |
| **Organizations**        | Several per person, with owners, admins, supervisors and agents                             |
| **Carriers**             | Twilio, with numbers bought from the app, or any SIP trunk                                  |
| **Integrations**         | Signed webhooks and an API                                                                  |

In English and French, light and dark. Not there yet: mobile apps, ready-made CRM links, text messages, AI agents. See the [full comparison with Aircall](docs/features/README.md).

<table>
  <tr>
    <td><img src="docs/images/inbox.png" alt="Inbox with the recording, notes and history of a call"></td>
    <td><img src="docs/images/analytics.png" alt="Analytics of the last 30 days"></td>
  </tr>
  <tr>
    <td><img src="docs/images/settings.png" alt="Settings of a phone number"></td>
    <td><img src="docs/images/inbox-dark.png" alt="Inbox in dark mode"></td>
  </tr>
</table>

## Put it online

- On a VPS with Dokploy: [step by step](docs/runbooks/dokploy.md)
- On any Linux server: [step by step](docs/runbooks/deployment.md)
- Then [connect your carrier](docs/runbooks/carriers.md)

OpenCall does not support emergency calls. Your team needs another phone for them.

## How it is built

TypeScript, NestJS, Next.js, Postgres and Redis. [LiveKit](https://livekit.io) carries the audio: one call is one room. Everything runs in Docker.

```text
apps/api        accounts, routing, state of the calls
apps/web        the screens and the phone
apps/media      hold music, greetings, menus
packages/       database schema, types shared by the apps
infra/          gateway, voice for greetings, simulated carrier
tests/e2e/      real calls through the simulated carrier
docs/           start with the map: docs/README.md
```

Start with the [five-minute overview](docs/architecture/overview.md).

## Contributing

Bug reports, translations, carrier reports and code are welcome: [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, follow [SECURITY.md](SECURITY.md), not a public issue.

## License

[MIT](LICENSE). Use it, change it, host it, sell it. Keep the copyright notice.

The Docker images also use, as separate programs, [LiveKit](https://github.com/livekit) (Apache-2.0), [Piper](https://github.com/OHF-Voice/piper1-gpl) (GPL-3.0) with the voices LJSpeech (public domain) and [SIWIS](https://datashare.ed.ac.uk/handle/10283/2353) (CC BY 4.0), [Asterisk](https://www.asterisk.org) (GPL-2.0, simulator only) and FFmpeg. The typeface is [Archivo](https://github.com/Omnibus-Type/Archivo) (OFL-1.1).

OpenCall is an independent project, not affiliated with Aircall, Twilio or the other companies named here. Their names belong to them.

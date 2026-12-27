<p align="center">
  <img src="docs/images/logo.svg" width="128" alt="OpenCall logo: two people on one line">
</p>

<h1 align="center">OpenCall</h1>

<p align="center">
  <b>The open source business phone system.</b><br>
  Your team answers and makes calls in the browser, on shared numbers, on your own server.<br>
  Plug in Twilio or any SIP trunk, and pay the carrier directly.
</p>

<p align="center">
  <a href="https://github.com/Ismailhachimi/opencall/actions/workflows/ci.yml"><img src="https://github.com/Ismailhachimi/opencall/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/Ismailhachimi/opencall/releases/latest"><img src="https://img.shields.io/github/v/release/Ismailhachimi/opencall?label=version&color=ffd500" alt="Latest version"></a>
  <img src="https://img.shields.io/badge/Docker-self--hosted-0b8293" alt="Self-hosted with Docker">
  <img src="https://img.shields.io/badge/languages-English%20%C2%B7%20Fran%C3%A7ais-141a18" alt="In English and French">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0b7440" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#try-it-in-five-minutes">Try it</a> ·
  <a href="#what-you-get">What you get</a> ·
  <a href="#put-it-online">Put it online</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="docs/features/README.md">Compared with Aircall</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img src="docs/images/ringing.webp" alt="A known customer calls: the bar says who, and why they called last time">
</p>

> [!IMPORTANT]
> **Early version.** Everything below works and is tested with real SIP calls against a simulated phone network. It has not carried a call on the public phone network yet. [What is checked, and what is not](docs/progress/STATUS.md).

## Try it in five minutes

You need Docker (with Compose 2.24 or later), `make` and `openssl`. No phone account: a simulated phone network is included.

```bash
git clone https://github.com/Ismailhachimi/opencall.git
cd opencall
make up
```

Open http://localhost:8080 and create your account. In Settings, Numbers, press **Try it with a pretend call**, then **Test call**: your browser rings.

To look around with data, `make demo` fills an invented company, 6 people and 12 weeks of calls, and prints how to sign in. `make demo-remove` deletes it.

The first start builds everything and takes several minutes.

## What you get

|                         |                                                                                                                                                                       |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Calls**               | In the browser: answer, call, mute, hold with music, keypad, transfer with or without talking first. Every action has a key on the keyboard                           |
| **Shared numbers**      | Ring everyone or one by one, opening hours, phone menu, greetings typed as text or uploaded                                                                           |
| **Nobody forgotten**    | Missed calls are people to call back: who, how often, since when, and which colleague takes them                                                                      |
| **When you are closed** | Optional: an assistant says that it is a machine, answers from your public pages only, writes down the request and confirms nothing. The voicemail stays one key away |
| **Knowledge**           | Your prices, answers and rules as plain Markdown files in folders. The right page opens during the call, and questions that no page answers are listed                |
| **What was said**       | Transcripts made on your own server, both voices apart. With the model you choose: summary, promises with their date, reason of the call. Each links to its second    |
| **Getting better**      | Private advice after a call, for the salesperson alone. No manager, export or API key can read it. Managers write their own reviews                                   |
| **One weekly report**   | Two pages with an answer first: whom did we lose, when, why do people call, who has too much to do. Prints on A4                                                      |
| **Privacy**             | Recording is off until callers are told. They refuse with one key. Ages, erasure of a person, copy of their data, and a log of who listened                           |
| **Carriers**            | Twilio, with numbers bought from the app, any SIP trunk, and flat-rate lines that ask for a registration                                                              |
| **The rest**            | Live view, silent listening, several organizations, four roles, webhooks, API, recordings on disk or on S3                                                            |

In English and French, light and dark. Everything works without a language model: summaries, advice and the assistant are optional. Paste a key of Claude, OpenAI, Mistral or ElevenLabs, or use Ollama on your machine for the summaries.

Not there yet: mobile apps, ready-made CRM links, text messages. See the [full comparison with Aircall](docs/features/README.md).

<table>
  <tr>
    <td><img src="docs/images/call.webp" alt="One call: both voices drawn, the transcript, the summary, and private advice"></td>
    <td><img src="docs/images/report.webp" alt="The weekly report of a manager"></td>
  </tr>
  <tr>
    <td><img src="docs/images/progress.webp" alt="Progress, a page that only the salesperson can open"></td>
    <td><img src="docs/images/calls-dark.webp" alt="The list of calls in dark mode"></td>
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
apps/api        accounts, routing, state of the calls, reports, analysis
apps/web        the screens and the phone
apps/media      hold music, greetings, menus
apps/voice      talks with callers when nobody can, optional
packages/       database schema, types shared by the apps
infra/          gateway, voice for greetings, speech to text, registration with carriers, simulated carrier
tests/e2e/      real calls through the simulated carrier
docs/           start with the map: docs/README.md
```

Start with the [five-minute overview](docs/architecture/overview.md).

## Contributing

Bug reports, translations, carrier reports and code are welcome: [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, follow [SECURITY.md](SECURITY.md), not a public issue.

## License

[MIT](LICENSE). Use it, change it, host it, sell it. Keep the copyright notice.

The Docker images also use, as separate programs, [LiveKit](https://github.com/livekit) (Apache-2.0), [Piper](https://github.com/OHF-Voice/piper1-gpl) (GPL-3.0) with the voices LJSpeech (public domain) and [SIWIS](https://datashare.ed.ac.uk/handle/10283/2353) (CC BY 4.0), [Asterisk](https://www.asterisk.org) (GPL-2.0, for the simulator and for the registration with carriers) and FFmpeg. The typefaces are [Source Sans 3](https://github.com/adobe-fonts/source-sans) and [B612](https://github.com/polarsys/b612) (OFL-1.1). Optional parts have their own licenses: see [NOTICE.md](NOTICE.md).

OpenCall is an independent project, not affiliated with Aircall, Twilio or the other companies named here. Their names belong to them.

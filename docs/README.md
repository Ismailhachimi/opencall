# Documentation map

One page, one subject, short enough to read whole. If a page grows past about 150 lines, split it.

| I want to...                                                 | Read                                                       |
| ------------------------------------------------------------ | ---------------------------------------------------------- |
| Understand the system in five minutes                        | [architecture/overview.md](architecture/overview.md)       |
| Follow a call from ring to hang-up                           | [architecture/call-engine.md](architecture/call-engine.md) |
| Understand audio, networking and ports                       | [architecture/media.md](architecture/media.md)             |
| Know what is computed after a call, and who reads it         | [architecture/analysis.md](architecture/analysis.md)       |
| Know how the assistant talks with callers, and what stops it | [architecture/assistant.md](architecture/assistant.md)     |
| Know which service does what, or use a model in code         | [architecture/models.md](architecture/models.md)           |
| Know where data lives                                        | [architecture/data-model.md](architecture/data-model.md)   |
| Know what a figure counts                                    | [architecture/reports.md](architecture/reports.md)         |
| Know how access and secrets work                             | [architecture/security.md](architecture/security.md)       |
| Know what is recorded, and for how long                      | [architecture/privacy.md](architecture/privacy.md)         |
| Understand the knowledge base                                | [architecture/knowledge.md](architecture/knowledge.md)     |
| Know what the knowledge pages do                             | [features/knowledge.md](features/knowledge.md)             |
| Know why X was chosen                                        | [decisions/](decisions/)                                   |
| See what the product does, against Aircall                   | [features/README.md](features/README.md)                   |
| Change the list of calls or the sheet of a person            | [features/calls.md](features/calls.md)                     |
| Change the page of a call, or Progress                       | [features/one-call.md](features/one-call.md)               |
| Design a screen                                              | [features/design-system.md](features/design-system.md)     |
| Change a page of the settings                                | [features/settings.md](features/settings.md)               |
| Run, test or debug locally                                   | [runbooks/development.md](runbooks/development.md)         |
| Put it in production                                         | [runbooks/deployment.md](runbooks/deployment.md)           |
| Put it on a VPS with Dokploy                                 | [runbooks/dokploy.md](runbooks/dokploy.md)                 |
| Keep it behind a VPN                                         | [runbooks/vpn.md](runbooks/vpn.md)                         |
| Choose where recordings are kept                             | [runbooks/storage.md](runbooks/storage.md)                 |
| Back up, and restore                                         | [runbooks/backup.md](runbooks/backup.md)                   |
| Connect Twilio or another carrier                            | [runbooks/carriers.md](runbooks/carriers.md)               |
| Turn calls and voicemails into text                          | [runbooks/speech.md](runbooks/speech.md)                   |
| Let the assistant talk with callers                          | [runbooks/assistant.md](runbooks/assistant.md)             |
| Connect keys, choose models, and know their cost             | [runbooks/analysis.md](runbooks/analysis.md)               |
| Publish a version                                            | [runbooks/release.md](runbooks/release.md)                 |
| Know what is done and what is next                           | [progress/STATUS.md](progress/STATUS.md)                   |

## Where new documentation goes

- **architecture/**: how it works today. Edit in place, no history.
- **decisions/**: why, one numbered file per decision. Never rewritten: a new record supersedes an old one.
- **features/**: what the user gets.
- **runbooks/**: steps to follow, commands included.
- **progress/STATUS.md**: the only page about the present moment.

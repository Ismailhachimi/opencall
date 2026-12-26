# Turning calls into text

Off until somebody decides: a service to do it, on this server or outside, then each organization switches transcription on.

## 1. Choose the service

|                | On this server                                         | Outside                                                                   |
| -------------- | ------------------------------------------------------ | ------------------------------------------------------------------------- |
| Where calls go | Nowhere                                                | To the company you choose. Tell your contacts, and sign its data contract |
| Memory         | 1 GB more, 1.5 GB while it works. **Have 8 GB in all** | Nothing                                                                   |
| Disk           | 1.6 GB                                                 | Nothing                                                                   |
| Cost           | None                                                   | $0.27 to $0.48 per hour of call: [prices](analysis.md#cost)               |

### On this server

In `.env`, then `make up`:

```ini
COMPOSE_PROFILES=speech
SPEECH_URL=http://stt:8000/v1
SPEECH_MODEL=parakeet-ultra
```

Keep the other profiles, separated by commas (`garage,speech`). The first start downloads 650 MB. With Dokploy, put the same lines in the environment of the application.

`STT_THREADS` is the number of processor cores it may use, 2 by default. Calls come first: it gets what they leave.

### Outside

Each organization connects ElevenLabs, Mistral or OpenAI in Settings, [Models and keys](analysis.md). Nothing to do on the server. When this server has its own service, it comes first: choose another one on that page.

|                        | ElevenLabs   | Mistral          | OpenAI                                |
| ---------------------- | ------------ | ---------------- | ------------------------------------- |
| Times                  | of each word | of each sentence | none: we send phrases of 20 s at most |
| A card number silences | itself       | its sentence     | its phrase                            |

For everybody on the server, fill `ELEVENLABS_API_KEY`, `MISTRAL_API_KEY` or `OPENAI_API_KEY` in `.env`. Or any other service with the transcription request of OpenAI and the times of the words, without the profile `speech`:

```ini
SPEECH_URL=https://api.example.com/v1
SPEECH_KEY=...
SPEECH_MODEL=name-of-the-model
```

That one is not counted in the limits: OpenCall does not know its price.

**None was tried with a real key**, only with imitations.

## 2. Switch it on

1. The organization switches transcription on in its privacy settings. Voicemails are now written down.
2. For conversations, also switch analysis on for each number. Only recorded calls can be written down.

## 3. Check

Leave a voicemail. Its text comes a few seconds after the call. If it does not, look at the table `transcripts`:

| `status`  | `reason`      | Meaning                                                                                   |
| --------- | ------------- | ----------------------------------------------------------------------------------------- |
| `skipped` | `off`         | Transcription is off for the organization                                                 |
| `skipped` | `number_off`  | Analysis is off for this number                                                           |
| `skipped` | `no_service`  | Nobody can do it: no key, and `SPEECH_URL` is empty                                       |
| `skipped` | `limit`       | The spending limit of the month was reached                                               |
| `pending` | `paused`      | A key or a model must be repaired: see Settings, Models and keys. Starts again by itself  |
| `pending` | `unavailable` | The service does not answer. Tried again for a day. Look at `docker compose logs api stt` |
| `failed`  | `refused`     | The service does not accept this sound                                                    |
| `failed`  | `gave_up`     | A day of trying was not enough                                                            |

A supervisor can start a failed or skipped one again.

## Good to know

- A call is written down once it is over. Several calls wait in line.
- Card numbers are removed from the text before it is saved, and then become silence in the recording. Until the call is written down, they can be heard. Some will be missed.
- Names and numbers are often wrong. Check before you copy them somewhere.
- Deleting a recording deletes its text.

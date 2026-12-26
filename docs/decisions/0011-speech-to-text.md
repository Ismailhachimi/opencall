# 0011. Speech to text on the server, both voices apart

**Status:** accepted, 2026-12-26. Look at the engine again in spring 2027.

## Decision

1. **Conversations are recorded on two channels**: the person on the phone on the left, our side on the right. Voicemails keep one mixed track.
2. **Parakeet Ultra** (8-bit), run by sherpa-onnx in our own small container `stt`, turns each side into text. It is off by default.
3. An outside service with the requests of OpenAI can take its place. Same code, another address.

## Why

- Two channels tell who speaks with certainty. Guessing it from a mixed sound does not, and a figure about how much somebody spoke must be right.
- Calls stay on the server unless its owner decides otherwise.
- Parakeet was as accurate as Whisper large-v3-turbo here, and 27 times faster. Whisper also writes sentences that nobody said when it hears silence.

## Measured

Docker on an Apple M5 Max. **A rented server is slower: not measured.**

Engines, 4 cores, 20 read sentences per language through a telephone filter:

| Words wrong            | French | English | Work for 1 minute of sound |
| ---------------------- | ------ | ------- | -------------------------- |
| **Parakeet Ultra**     | 9.0 %  | 8.2 %   | 1.2 s                      |
| Whisper large-v3-turbo | 11.1 % | 8.6 %   | 32 s                       |
| Whisper small          | 22.3 % | -       | 11 s                       |

What we ship, 2 cores:

|                                                                                                          |                                                  |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| One hour of call, both sides, everything included                                                        | 136 s, 24 requests                               |
| Memory of `stt`                                                                                          | 0.9 GB at rest, 1.44 GB at most during that hour |
| Memory of the API during that hour                                                                       | about 120 MB                                     |
| Two calls of 34 s at once, French and English, over SIP: text 1 s and 2 s after the recording was ready. |
                                         |

No real sales call was tried: only read sentences. Try ten real calls, with consent, before promising anything.

## What it costs

- 650 MB to download once, 1.6 GB of disk, 1 GB of memory at rest.
- Text comes after the call, not during it.
- 25 European languages only. The model chooses the language by itself: very short answers sometimes come out in another one.
- Voicemails need the old recording request of LiveKit: the new one loses their last 0.8 second.

## Wrong choice if

The server has 4 GB of memory (use an outside service), or text is needed while people speak.

## Not chosen

- **Whisper**: slower, and invents text.
- **Cohere Transcribe 2.0 nano**: best published figures, but three weeks old.
- **Separating voices by software from a mixed track**: it guesses.

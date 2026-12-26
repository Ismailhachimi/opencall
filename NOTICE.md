# Work of others inside OpenCall

OpenCall is under the [MIT licence](LICENSE). Its images also contain models that ask to be credited.

| What                                                                                                                                                    | Used for                                                               | By                | Licence                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------------- |
| [Parakeet Ultra](https://huggingface.co/moondream/parakeet-ultra), made from [Parakeet TDT 0.6b v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) | Speech to text (`infra/stt`)                                           | Moondream, NVIDIA | [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/)         |
| Voice `fr_FR-siwis-medium`                                                                                                                              | Reading French greetings (`infra/tts`), and the voice of the assistant | SIWIS             | [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/)         |
| [Silero VAD](https://github.com/snakers4/silero-vad) 6.2                                                                                                | Telling speech from silence (`apps/voice`)                             | Silero Team       | [MIT](https://github.com/snakers4/silero-vad/blob/master/LICENSE) |

The voice worker also runs [ONNX Runtime](https://github.com/microsoft/onnxruntime) (Microsoft, MIT).

Changes: Parakeet Ultra is used in the reduced form (8-bit numbers) published by the [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) project. We changed nothing else.

If you offer OpenCall to other people, keep this page where they can find it.

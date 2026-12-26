import { fileURLToPath } from 'node:url';
import { InferenceSession, Tensor } from 'onnxruntime-node';
import { EAR_FRAME, EAR_RATE } from './sound.js';

/** Silero, MIT. Put there by the Dockerfile. */
const MODEL = process.env.VAD_MODEL ?? fileURLToPath(new URL('../../silero_vad.onnx', import.meta.url));
const CONTEXT = 64;

/** One for all the calls: it remembers nothing between two of them. */
export const loadDetector = () =>
  InferenceSession.create(MODEL, { interOpNumThreads: 1, intraOpNumThreads: 1 });

/** Says how likely it is that somebody speaks, 0 to 1, for each frame of one call. */
export class SpeechDetector {
  private memory = new Float32Array(2 * 128);
  private readonly input = new Float32Array(CONTEXT + EAR_FRAME);

  constructor(private readonly model: InferenceSession) {}

  async listen(frame: Int16Array): Promise<number> {
    // It wants the end of the previous frame first.
    this.input.copyWithin(0, EAR_FRAME);
    for (let i = 0; i < EAR_FRAME; i++) this.input[CONTEXT + i] = frame[i]! / 32_768;
    const out = await this.model.run({
      input: new Tensor('float32', this.input, [1, this.input.length]),
      state: new Tensor('float32', this.memory, [2, 1, 128]),
      sr: new Tensor('int64', BigInt64Array.of(BigInt(EAR_RATE))),
    });
    this.memory = Float32Array.from(out.stateN!.data as Float32Array);
    return (out.output!.data as Float32Array)[0]!;
  }
}

import { describe, expect, it } from 'vitest';
import { AUTOMATIC, canDo, MODEL_SERVICES, MODEL_TASKS, modelsFor } from './models.js';

const UNIT = { summary: 'input', advice: 'input', speech: 'minute', voice: 'thousand' };

describe('the list of models', () => {
  it('has a price in the unit of the task for each model, and each name once', () => {
    for (const service of MODEL_SERVICES) {
      for (const task of MODEL_TASKS) {
        const models = modelsFor(service, task);
        expect(new Set(models.map((m) => m.id)).size).toBe(models.length);
        for (const { id, price } of models) expect(Object.keys(price), id).toContain(UNIT[task]);
        if (task === 'speech') for (const { id, times } of models) expect(times, id).toBeTruthy();
      }
    }
  });
  it('only takes by itself services that can do the task', () => {
    for (const task of MODEL_TASKS)
      for (const s of AUTOMATIC[task]) expect(canDo(s, task), `${s} ${task}`).toBe(true);
  });
  it('offers no model whose maker has announced its end', () => {
    const all = MODEL_SERVICES.flatMap((s) => MODEL_TASKS.flatMap((t) => modelsFor(s, t).map((m) => m.id)));
    const ending =
      /^(whisper|tts-1|gpt-4|gpt-5|voxtral-mini-2602|voxtral-mini-latest|mistral-medium|scribe_v1|eleven_turbo)/;
    expect(all.filter((id) => ending.test(id))).toEqual([]);
    expect(canDo('openai', 'voice')).toBe(false);
  });
});

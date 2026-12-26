import type { TranscriptSegment } from '@opencall/contracts';
import { describe, expect, it } from 'vitest';
import type { Side } from '../../common/sound.js';
import { believable, bodyOf, gainFor, languageCode, merge, piecesOf, read, sentencesOf } from './merge.js';

const MINUTE = 240; // quarters of a second
const speech = (steps: number) => Array.from({ length: steps }, () => 0.1);

describe('sentences, for a service that gives no times', () => {
  const cut = (steps: number[]) => sentencesOf({ loud: 1, steps }, steps.length * 250);
  const quiet = (steps: number) => Array<number>(steps).fill(0.001);

  it('sends each run of voice alone, with a little silence around it', () => {
    const steps = [
      ...quiet(8),
      ...speech(8),
      ...quiet(2),
      ...speech(4),
      ...quiet(20),
      ...speech(4),
      ...quiet(8),
    ];
    expect(cut(steps)).toEqual([
      [1750, 5750],
      [10_250, 11_750],
    ]);
    expect(cut(quiet(40)), 'nobody speaks').toEqual([]);
  });

  it('cuts a long run where it is the most quiet, and loses nothing', () => {
    const steps = speech(5 * MINUTE);
    for (let i = 0; i < steps.length; i += 70) steps[i] = 0.05;
    const sentences = cut(steps);
    expect(sentences[0]).toEqual([0, 70 * 250]);
    expect(sentences.at(-1)![1]).toBe(5 * 60_000);
    for (const [i, [from, to]] of sentences.entries()) {
      if (i) expect(from).toBe(sentences[i - 1]![1]);
      expect(to - from).toBeLessThanOrEqual(20_000);
    }
  });
});

describe('pieces', () => {
  it('keeps a short recording whole, up to its real end', () => {
    expect(piecesOf(speech(41), 10_100)).toEqual([[0, 10_100]]);
  });

  it('cuts an hour in pieces of 4 to 5 minutes, at the most quiet moments', () => {
    const steps = speech(60 * MINUTE);
    for (let i = 0; i < steps.length; i += 1100) steps[i] = 0.001;
    const pieces = piecesOf(steps, 3_600_000);
    expect(pieces[0]![0]).toBe(0);
    expect(pieces.at(-1)![1]).toBe(3_600_000);
    for (const [i, [from, to]] of pieces.entries()) {
      if (i) expect(from).toBe(pieces[i - 1]![1]);
      expect(to - from).toBeLessThanOrEqual(5 * 60_000);
    }
    expect(pieces[0]![1]).toBe(1100 * 250);
  });

  it('does not send pieces without any sound', () => {
    expect(piecesOf(Array(40).fill(0), 10_000)).toEqual([]);
    const late = [...Array(10 * MINUTE).fill(0), ...speech(MINUTE)];
    expect(piecesOf(late, 660_000).at(-1)![1]).toBe(660_000);
    expect(piecesOf(late, 660_000).length).toBeLessThan(3);
  });
});

it('brings quiet voices to half scale, by 36 dB at most', () => {
  expect(gainFor({ loud: 0.05, steps: [] })).toBeCloseTo(10);
  expect(gainFor({ loud: 1, steps: [] })).toBe(0.5);
  expect(gainFor({ loud: 0.0001, steps: [] })).toBe(64);
  expect(gainFor({ loud: 0, steps: [] })).toBe(1);
});

describe('answers', () => {
  const words = [
    { word: 'Bonjour', start: 1, end: 1.5 },
    { word: 'madame', start: 1.6, end: 2, unsure: true },
    { word: 'Oui', start: 4, end: 4.2 },
  ];

  it('of our own service: words inside the segments, shifted to the place of the piece', () => {
    const segments = [{ start: 1, end: 2, text: 'Bonjour madame', words: words.slice(0, 2) }];
    expect(read({ segments }, [60_000, 90_000])).toEqual([
      {
        startMs: 61_000,
        endMs: 62_000,
        text: 'Bonjour madame',
        words: [
          [61_000, 61_500, 'Bonjour', 0],
          [61_600, 62_000, 'madame', 1],
        ],
      },
    ]);
  });

  it('like OpenAI: words next to the segments', () => {
    const segments = [
      { start: 1, end: 2.1, text: ' Bonjour, madame.' },
      { start: 3.9, end: 4.3, text: ' Oui.' },
    ];
    const heard = read({ segments, words }, [0, 5000]);
    expect(heard.map((h) => h.text)).toEqual(['Bonjour, madame.', 'Oui.']);
    expect(heard.map((h) => h.words!.map((w) => w[2]))).toEqual([['Bonjour', 'madame'], ['Oui']]);
  });

  it('cuts a sentence written over a long pause', () => {
    const segments = [{ start: 1, end: 7, text: 'Bonjour, madame. Oui.' }];
    const late = [...words.slice(0, 2), { word: 'Oui', start: 6, end: 7 }];
    const heard = read({ segments, words: late }, [0, 9000]);
    expect(heard.map((h) => [h.startMs, h.endMs, h.text])).toEqual([
      [1000, 2000, 'Bonjour, madame.'],
      [6000, 7000, 'Oui.'],
    ]);
  });

  it('with words only, or text only', () => {
    expect(merge([{ voice: 'us', heard: read({ words }, [0, 5000]) }]).map((s) => s.text)).toEqual([
      'Bonjour madame',
      'Oui',
    ]);
    expect(read({ text: 'Bonjour' }, [1000, 5000])).toEqual([
      { startMs: 1000, endMs: 5000, text: 'Bonjour' },
    ]);
    expect(read({ text: ' ' }, [0, 5000])).toEqual([]);
  });

  it('never goes past the end of the piece', () => {
    expect(read({ segments: [{ start: 4, end: 9, text: 'Oui' }] }, [0, 5000])[0]!.endMs).toBe(5000);
  });

  it.each([
    ['french', 'fr'],
    ['en-US', 'en'],
    ['fr', 'fr'],
    ['klingon', null],
    [null, null],
    ['fra', 'fr'],
    ['eng', 'en'],
    ['yue', null],
    ['?', null],
  ])('language %s', (name, code) => expect(languageCode(name)).toBe(code));
});

describe('inventions', () => {
  const side: Side = { loud: 0.4, steps: [...Array(8).fill(0.0001), ...speech(8)] };
  const heard = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs });

  it('drops what was written over silence, keeps speech', () => {
    expect(believable(heard('Merci beaucoup', 0, 1500), side)).toBe(false);
    expect(believable(heard('Merci beaucoup', 2000, 3500), side)).toBe(true);
  });
  it.each(["Sous-titrage ST' 501", '...', 'Thanks for watching!', 'Merci d’avoir regardé cette vidéo'])(
    'drops %s',
    (text) => expect(believable(heard(text, 2000, 3500), side)).toBe(false),
  );
});

describe('merge', () => {
  const say = (startMs: number, endMs: number, text: string) => ({ startMs, endMs, text });

  it('puts both voices in the order of speech and joins sentences cut by a breath', () => {
    const merged = merge([
      {
        voice: 'them',
        heard: [say(0, 1000, 'Bonjour'), say(1500, 2500, 'je voudrais'), say(9000, 9500, 'merci')],
      },
      { voice: 'us', heard: [say(3000, 4000, 'Bien sûr')] },
    ]);
    expect(merged.map((s) => [s.voice, s.startMs, s.endMs, s.text])).toEqual([
      ['them', 0, 2500, 'Bonjour je voudrais'],
      ['us', 3000, 4000, 'Bien sûr'],
      ['them', 9000, 9500, 'merci'],
    ]);
  });

  it('does not join over the words of the other person, nor for ever', () => {
    const them = Array.from({ length: 10 }, (_, i) => say(i * 5000, i * 5000 + 4800, `phrase${i}`));
    const merged = merge([
      { voice: 'them', heard: them },
      { voice: 'us', heard: [say(4900, 5100, 'oui')] },
    ]);
    expect(merged.slice(0, 2).map((s) => s.text)).toEqual(['phrase0', 'oui']);
    for (const s of merged) expect(s.endMs - s.startMs).toBeLessThanOrEqual(30_000);
  });
});

it('keeps card marks out of the search', () => {
  const segments: TranscriptSegment[] = [{ voice: 'them', startMs: 0, endMs: 1, text: 'ma carte ••••' }];
  expect(bodyOf(segments)).toBe('ma carte ');
});

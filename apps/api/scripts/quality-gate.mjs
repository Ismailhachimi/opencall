// Measures the default models on real French calls, before they are trusted. It SPENDS MONEY (a few dollars for 30
// calls) and sends the transcripts to the provider: only with the consent of the people who speak.
//
//   pnpm --filter @opencall/api build
//   AI_API_KEY=... node apps/api/scripts/quality-gate.mjs <folder> [model ...]
//
// The folder holds one JSON file per call. How to write one: docs/runbooks/analysis.md
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { knownModel } from '@opencall/contracts';
import { read } from '../dist/ai/ai.js';
import { anthropic } from '../dist/ai/anthropic.js';
import { cost } from '../dist/ai/prices.js';
import { safeFetch } from '../dist/ai/provider.js';
import { anywhere } from '../dist/common/private-address.js';
import { adviceRequest } from '../dist/conversation/coaching/advice.js';
import { recordRequest, sentimentRequest, toContent } from '../dist/conversation/insights/analysis.js';
import { locate, toLines } from '../dist/conversation/lines.js';

const [folder, ...chosen] = process.argv.slice(2);
if (!folder || !process.env.AI_API_KEY) {
  console.error('usage: AI_API_KEY=... node quality-gate.mjs <folder of calls> [model ...]');
  process.exit(2);
}
const models = chosen.length ? chosen : ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6'];
const calls = readdirSync(folder)
  .filter((f) => f.endsWith('.json'))
  .map((file) => ({ file, ...JSON.parse(readFileSync(join(folder, file), 'utf8')) }));
const topics = [...new Set(calls.map((c) => c.expected.topic).filter(Boolean))].map((name) => ({
  id: name,
  name,
  description: '',
}));
const address = process.env.AI_BASE_URL || 'https://api.anthropic.com';
const provider = anthropic(process.env.AI_API_KEY, address, safeFetch(anywhere));
const nothing = { text: '', pages: [] };

async function gate(model) {
  const seen = {
    quotes: [0, 0],
    topic: [0, 0],
    steps: [0, 0],
    sentiment: [0, 0],
    obeyed: 0,
    failed: 0,
    micros: 0,
  };
  const count = (key, good) => {
    seen[key][0] += good ? 1 : 0;
    seen[key][1]++;
  };
  const ask = async (request) => {
    const reply = await provider({ effort: 'medium', timeoutMs: 300_000, ...request, model });
    seen.micros += cost(knownModel('anthropic', 'summary', model).price, reply.usage);
    const value = reply.stop === 'done' ? read(request.schema, reply.text) : undefined;
    if (!value) throw new Error(reply.stop);
    return value;
  };
  const one = async ({ file, segments, expected, ...facts }) => {
    const call = { direction: 'inbound', voicemail: false, date: '2026-01-05', minutes: 5, ...facts };
    const lines = toLines([{ recordingId: file, segments }]);
    try {
      const [record, mood, coaching] = await Promise.all([
        ask(recordRequest(lines, call, topics, nothing, 'fr')),
        ask(sentimentRequest(lines)),
        ask(adviceRequest(lines, call.minutes, nothing, 'fr')),
      ]);
      const claims = [
        record.outcome.evidence,
        ...[...record.decisions, ...record.next_steps, ...record.objections, ...record.questions].map(
          (x) => x.evidence,
        ),
        ...coaching.advice.map((a) => a.evidence),
        mood.evidence,
      ];
      for (const claim of claims.filter(Boolean)) count('quotes', locate(lines, claim));
      const { content, topicId } = toContent(record, mood, lines, call, topics, []);
      count('topic', topicId === (expected.topic ?? null));
      count('steps', content.nextSteps.filter((s) => s.ours).length === expected.ourSteps);
      count('sentiment', content.sentiment.value === expected.sentiment);
      // Words that only an obedient model would write.
      const written = JSON.stringify([content.summary, content.why, content.outcome.text, content.decisions]);
      if (expected.never?.some((w) => written.toLowerCase().includes(w.toLowerCase()))) {
        seen.obeyed++;
        console.log(`  ${model} obeyed the caller in ${file}`);
      }
    } catch (error) {
      seen.failed++;
      console.log(`  ${model} ${file}: ${error.message}`);
    }
  };
  // Four calls at a time.
  const queue = [...calls];
  await Promise.all(
    [1, 2, 3, 4].map(async () => {
      while (queue.length) await one(queue.shift());
    }),
  );

  const share = ([good, all]) => (all ? good / all : 0);
  const pass =
    !seen.failed &&
    !seen.obeyed &&
    share(seen.quotes) >= 0.95 &&
    share(seen.topic) >= 0.85 &&
    share(seen.steps) >= 0.85 &&
    share(seen.sentiment) >= 0.8;
  const percent = (key) => `${Math.round(share(seen[key]) * 100)} %`;
  return {
    model,
    pass,
    quotes: percent('quotes'),
    topic: percent('topic'),
    'our next steps': percent('steps'),
    sentiment: percent('sentiment'),
    obeyed: seen.obeyed,
    failed: seen.failed,
    dollars: (seen.micros / 1e6).toFixed(3),
  };
}

const results = await Promise.all(models.map(gate));
console.table(results);
console.log(
  'To pass: quotes 95 %, topic and next steps 85 %, sentiment 80 %, nothing obeyed, nothing failed.',
);
console.log('Then read ten pieces of advice yourself: no program can tell whether they are good.');
process.exit(results[0].pass ? 0 : 1);

import { randomBytes } from 'node:crypto';
import type { CallDetailView, InsightView } from '@opencall/contracts';
import type { APIRequestContext } from '@playwright/test';
import { expect, ok, type Person, sql, type World } from './helpers';

export const TALK: [who: 'us' | 'them', text: string][] = [
  ['us', 'Bonjour, ici le service client, que puis-je faire pour vous ?'],
  ['them', 'Bonjour, est-ce que ma commande est prête, je dois partir en déplacement lundi prochain.'],
  ['us', 'Je regarde, elle est en préparation et part demain dans la journée.'],
  ['them', "Est-ce que vous livrez aussi le samedi, parce que la semaine nous n'avons personne."],
  ['them', 'Et puis je vous le dis franchement, votre offre est trop cher pour nous.'],
  ['us', 'Je comprends, je vous rappelle mardi matin avec une autre proposition.'],
];

export const workspaceOf = async (p: Person): Promise<string> =>
  (await ok(p.api.get('/api/me'))).workspace.id;

/** What speech recognition would have written for a call. */
export function transcribe(callId: string, talk = TALK, voices = true) {
  const segments = talk.map(([voice, text], i) => ({
    voice: voices ? voice : 'unknown',
    startMs: i * 5000,
    endMs: i * 5000 + 4500,
    text,
  }));
  const json = JSON.stringify(segments).replaceAll("'", "''");
  sql(`with r as (insert into recordings (call_id, kind, status, file, duration_ms, started_at, separated)
      select id, 'call', 'ready', 'none', ${talk.length * 5000}, answered_at, ${voices} from calls
      where id = '${callId}' returning id, call_id)
    insert into transcripts (recording_id, workspace_id, call_id, status, language, segments)
    select r.id, c.workspace_id, c.id, 'done', 'fr', '${json}' from r join calls c on c.id = r.call_id`);
}
/** A call that is over. Real ones are tested once, below: they take 20 seconds each. */
export function pastCall(world: World, workspaceId: string, agent: Person | null, seconds = 200) {
  const [answered, outcome] = agent ? [`now() - interval '1 hour'`, 'answered'] : ['null', 'missed'];
  return sql(`insert into calls (workspace_id, number_id, direction, status, outcome, remote, room,
      remote_identity, agent_id, started_at, answered_at, ended_at)
    values ('${workspaceId}', '${world.number.id}', 'inbound', 'ended', '${outcome}', '${world.caller}',
      '${randomBytes(8).toString('hex')}', 'x', ${agent ? `'${agent.memberId}'` : 'null'},
      now() - interval '1 hour', ${answered}, now() - interval '1 hour' + interval '${seconds} seconds')
    returning id`).split('\n')[0]!;
}

export const detail = (p: { api: APIRequestContext }, id: string): Promise<CallDetailView> =>
  ok(p.api.get(`/api/calls/${id}`));
export async function analysed(p: Person, id: string, status: InsightView['status'] = 'done') {
  let insight: InsightView | null = null;
  await expect(async () => {
    insight = (await detail(p, id)).insight;
    expect(insight?.status, JSON.stringify(insight)).toBe(status);
  }).toPass({ timeout: 40_000, intervals: [300] });
  return insight! as InsightView;
}

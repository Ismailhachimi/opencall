import type { KbSearchHit } from '@opencall/contracts';
import type { Db } from '@opencall/db';
import { type SQL, sql } from 'drizzle-orm';

const [OPEN, CLOSE] = ['\u0001', '\u0002'];
/** Longer texts, such as a transcript, are cut: their last words matter most. */
const MAX_TEXT = 12_000;

/**
 * The words to look for, with a weight. A word nobody wrote in this base is replaced by the three closest known
 * ones: this repairs typing mistakes. `last` is the word being typed: words that start like it count too.
 */
const terms = (workspaceId: string, text: string, last: string) => sql`
  asked as materialized (
    select distinct l from unnest(tsvector_to_array(
      to_tsvector('public.kb_fr', ${text}) || to_tsvector('public.kb_en', ${text}))) l
  ), known as materialized (
    select k.word, 1.0::float w, k.documents from asked
    join kb_words k on k.workspace_id = ${workspaceId} and k.word = l
  ), terms as materialized (
    select word, max(w) w, max(documents) documents from (
      select * from known
      union all
      select v.* from asked, lateral (
        select word, similarity(word, l) s, documents from kb_words
        where workspace_id = ${workspaceId} and word % l order by s desc, word limit 3) v
      where length(l) > 3 and l not in (select word from known)
      union all
      select v.* from (select public.unaccent(lower(${last})) p) t, lateral (
        select word, 0.6, documents from kb_words
        where workspace_id = ${workspaceId} and length(p) > 1
          and word like replace(replace(replace(p, '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%'
        order by documents desc, word limit 8) v
    ) x group by word
  ), query as materialized (
    select string_agg('''' || replace(replace(word, '\\', '\\\\'), '''', '''''') || '''', ' | ')::tsquery q from terms
  )`;

/** BM25: a word counts more when few pages have it, three times in a title, twice in the questions and "say". */
const ranked = (workspaceId: string, only: SQL, limit: number) => sql`
  n as materialized (
    select count(*)::float n, avg(length(tsv))::float avgl from kb_documents
    where workspace_id = ${workspaceId} and deleted_at is null
  ), ranked as (
    select d.id, d.path, sum(t.w * ln(1 + (n.n - t.documents + .5) / (t.documents + .5))
      * tf.tf * 2.2 / (tf.tf + 1.2 * (.25 + .75 * length(d.tsv) / n.avgl))) rank
    from n, kb_documents d, unnest(d.tsv) u join terms t on t.word = u.lexeme,
    lateral (select sum(case x when 'A' then 3 when 'B' then 2 else 1 end)::float tf from unnest(u.weights) x) tf
    where d.workspace_id = ${workspaceId} and d.deleted_at is null and d.tsv @@ (select q from query) and ${only}
    group by d.id, d.path order by rank desc, d.path limit ${limit}
  )`;

/** For the search box: called at each key. */
export async function searchPages(db: Db, workspaceId: string, text: string): Promise<KbSearchHit[]> {
  const asked = text.slice(0, 300);
  const last = asked.match(/[\p{L}\p{N}]+$/u)?.[0] ?? '';
  const { rows } = await db.execute<KbSearchHit & Record<string, unknown>>(sql`
    with ${terms(workspaceId, asked, last)}, ${ranked(workspaceId, sql`true`, 12)}
    select d.id, d.path, d.title, d.say, d.internal,
      ts_headline(case d.language when 'en' then 'public.kb_en' else 'public.kb_fr' end::regconfig,
        left(d.body, 20000), (select q from query),
        ${`StartSel=${OPEN}, StopSel=${CLOSE}, MinWords=12, MaxWords=28`}) excerpt
    from ranked r join kb_documents d on d.id = r.id
    order by r.rank desc, r.path`);
  return rows.map((r) => ({
    ...r,
    excerpt: r.excerpt
      .replace(/[*_`#|>]+|-{3,}/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  }));
}

/** The pages closest to a text, best first. */
export async function closestPages(
  db: Db,
  workspaceId: string,
  text: string,
  only: SQL,
  limit: number,
): Promise<string[]> {
  const { rows } = await db.execute<{ id: string }>(sql`
    with ${terms(workspaceId, text.slice(-MAX_TEXT), '')}, ${ranked(workspaceId, only, limit)}
    select id from ranked order by rank desc, path`);
  return rows.map((r) => r.id);
}

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import {
  atLeast,
  companyLanguage,
  incomingNotice,
  type NoticeFacts,
  type NoticeTextsView,
  type PublicNoticeView,
  readyMadeNotice,
  SERVICES,
  spokenNotice,
  tellsTranscription,
  type UpdateNumberInput,
  voicemailNotice,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, inArray, ne, notInArray } from 'drizzle-orm';
import { ModelRouter, type Route } from '../ai/router.js';
import { AssistantStages } from '../assistant/stages.js';
import type { Context } from '../auth/context.js';
import { DB } from '../common/infra.module.js';
import { Telephony } from '../telephony/telephony.service.js';
import { type PrivacyRow, PrivacySettings } from './settings.js';

const { numbers, prompts, workspaces } = schema;
type Number_ = typeof numbers.$inferSelect;
type Workspace = typeof workspaces.$inferSelect;
type Prompt = typeof prompts.$inferSelect;

/** Keeps what callers are told in line with what is really done to their call. */
@Injectable()
export class Notices implements OnApplicationBootstrap {
  private readonly log = new Logger(Notices.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly privacy: PrivacySettings,
    private readonly telephony: Telephony,
    private readonly router: ModelRouter,
    private readonly stages: AssistantStages,
  ) {}

  /**
   * Before the settings of a number change. A number that records callers by itself needs a notice: the ready-made
   * one is spoken now if there is none. Recording every call needs an owner, who may write why.
   * Returns what else to write.
   */
  async beforeUpdate(ctx: Context, id: string, input: UpdateNumberInput) {
    const [number] = await this.numbers(ctx.workspaceId, id);
    if (!number) throw new NotFoundException('Unknown number');
    const mode = input.recordMode ?? number.recordMode;
    const reason = (input.recordReason === undefined ? number.recordReason : input.recordReason) || null;
    const all = mode === 'all';
    const changed = all && (number.recordMode !== 'all' || reason !== number.recordReason);
    if (changed && !atLeast(ctx.role, 'owner')) {
      throw new ForbiddenException('Only owners can decide to record every call');
    }
    await this.align(ctx.workspaceId, [
      { ...number, recordMode: mode, analyseCalls: input.analyseCalls ?? number.analyseCalls },
    ]);
    if (!all) return { recordReason: null, recordReasonBy: null, recordReasonAt: null };
    return changed ? { recordReason: reason, recordReasonBy: ctx.memberId, recordReasonAt: new Date() } : {};
  }

  /**
   * Numbers that recorded with a version that had no notice go on recording, now that callers are told. The voice may
   * start after us.
   */
  onApplicationBootstrap() {
    void this.addMissing(10).catch((error) => this.log.warn(error.message));
  }
  async addMissing(tries: number): Promise<void> {
    const notice = this.db.select({ id: prompts.numberId }).from(prompts).where(eq(prompts.kind, 'notice'));
    const rows = await this.db
      .select({ id: numbers.id, workspaceId: numbers.workspaceId, label: numbers.label })
      .from(numbers)
      .where(and(inArray(numbers.recordMode, ['sample', 'all']), notInArray(numbers.id, notice)));
    let left = 0;
    for (const { id, workspaceId, label } of rows) {
      await this.refresh(workspaceId, { numberId: id }).catch((error) => {
        left++;
        this.log.warn(`${label} records nobody until its notice is read: ${error.message}`);
      });
    }
    if (left && tries > 1)
      setTimeout(() => void this.addMissing(tries - 1).catch(() => undefined), 15_000).unref();
  }

  /** Something in the sentences changed: the name of the company, the site, transcription, the welcome message. */
  async refresh(
    workspaceId: string,
    { settings, numberId }: { settings?: PrivacyRow; numberId?: string } = {},
  ) {
    await this.align(workspaceId, await this.numbers(workspaceId, numberId), settings);
  }

  /** Our own texts follow the settings. A text written by somebody is theirs: it is checked, never changed. */
  private async align(workspaceId: string, rows: Number_[], settings?: PrivacyRow) {
    if (!rows.length) return;
    const privacy = settings ?? (await this.privacy.settings(workspaceId));
    const workspace = await this.workspace(workspaceId);
    const played = await this.db
      .select()
      .from(prompts)
      .where(
        inArray(
          prompts.numberId,
          rows.map((r) => r.id),
        ),
      );
    const toSay: { id: string; text: string; language: 'fr' | 'en' }[] = [];
    for (const number of rows) {
      const mine = played.filter((p) => p.numberId === number.id);
      const notice = mine.find((p) => p.kind === 'notice');
      const facts = this.facts(workspace, privacy, number, mine);
      const language = notice ? readyMadeNotice(notice.text) : companyLanguage(workspace.country);
      if (!language) {
        if (facts.transcribed) this.assertTold(number.label, notice!.text);
        continue;
      }
      if (!notice && !['sample', 'all'].includes(number.recordMode)) continue;
      const text = incomingNotice(language, facts);
      if (text !== notice?.text) toSay.push({ id: number.id, text, language });
    }
    for (const { id, text, language } of toSay) {
      await this.telephony.setPromptText(workspaceId, id, 'notice', text, language, true);
    }
  }

  /** An uploaded file has no text: we trust whoever recorded it. */
  private assertTold(label: string, text: string | null) {
    if (text && !tellsTranscription(text)) {
      throw new BadRequestException(`${label}: its notice must say that the call is transcribed`);
    }
  }

  /** Somebody writes their own notice. */
  async assertText(workspaceId: string, id: string, text: string) {
    const [number] = await this.numbers(workspaceId, id);
    if (!number) throw new NotFoundException('Unknown number');
    const { transcription } = await this.privacy.settings(workspaceId);
    if (transcription && number.analyseCalls) this.assertTold(number.label, text);
  }

  async assertRemovable(workspaceId: string, id: string) {
    const [number] = await this.numbers(workspaceId, id);
    if (number && ['sample', 'all'].includes(number.recordMode)) {
      throw new ConflictException('This number records calls: callers must be told');
    }
  }

  /** The ready-made sentences, to read on the phone or to start from. */
  async texts(workspaceId: string, id: string): Promise<NoticeTextsView> {
    const [number] = await this.numbers(workspaceId, id);
    if (!number) throw new NotFoundException('Unknown number');
    const privacy = await this.privacy.settings(workspaceId);
    const played = await this.db.select().from(prompts).where(eq(prompts.numberId, id));
    const facts = this.facts(await this.workspace(workspaceId), privacy, number, played);
    const both = (say: (language: 'fr' | 'en') => string) => ({ fr: say('fr'), en: say('en') });
    return {
      incoming: both((l) => incomingNotice(l, facts)),
      spoken: both((l) => spokenNotice(l, facts.transcribed)),
      voicemail: both((l) => voicemailNotice(l, privacy.voicemailDays)),
    };
  }

  /** For the page anybody can read. Null: no such organization. */
  async publicView(workspaceId: string): Promise<PublicNoticeView | null> {
    const [workspace] = await this.db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
    if (!workspace) return null;
    const recorded = await this.db
      .select({ mode: numbers.recordMode, analysed: numbers.analyseCalls })
      .from(numbers)
      .where(and(eq(numbers.workspaceId, workspaceId), ne(numbers.recordMode, 'off')));
    const talks = await this.db.$count(
      numbers,
      and(eq(numbers.workspaceId, workspaceId), ne(numbers.assistant, 'off')),
    );
    const s = await this.privacy.settings(workspaceId);
    const transcription = s.transcription && recorded.some((n) => n.analysed);
    return {
      company: workspace.name,
      recording: recorded.length > 0,
      systematic: recorded.some((n) => n.mode === 'all'),
      transcription,
      summaries: transcription && s.summaries,
      sentiment: transcription && s.sentiment,
      helpers: transcription ? await this.helpers(workspaceId, s.summaries) : [],
      assistant: talks ? { helpers: await this.talkers(workspaceId) } : null,
      recordingDays: s.recordingDays,
      insightDays: s.insightDays,
      voicemailDays: s.voicemailDays,
      callDays: s.callDays,
      contact: s.privacyContact,
    };
  }

  private async helpers(workspaceId: string, summaries: boolean) {
    const state = await this.router.state(workspaceId);
    const tasks = summaries ? (['speech', 'summary', 'advice'] as const) : (['speech'] as const);
    return companies(tasks.map((task) => state.route(task)));
  }
  /** Nobody, while something is missing: callers get the voicemail. */
  private async talkers(workspaceId: string) {
    const equipment = await this.stages.of(workspaceId);
    return typeof equipment === 'string' ? [] : companies(Object.values(equipment.routes));
  }

  private facts(workspace: Workspace, privacy: PrivacyRow, number: Number_, played: Prompt[]): NoticeFacts {
    return {
      company: workspace.name,
      transcribed: privacy.transcription && number.analyseCalls,
      site: privacy.noticeUrl ? new URL(privacy.noticeUrl).hostname.replace(/^www\./, '') : null,
      greeting: !played.some((p) => p.kind === 'welcome'),
    };
  }

  private async workspace(id: string): Promise<Workspace> {
    const [row] = await this.db.select().from(workspaces).where(eq(workspaces.id, id));
    return row!;
  }

  private numbers(workspaceId: string, id?: string): Promise<Number_[]> {
    return this.db
      .select()
      .from(numbers)
      .where(and(eq(numbers.workspaceId, workspaceId), id ? eq(numbers.id, id) : undefined))
      .execute();
  }
}

/** Those outside this server, once each. */
function companies(routes: (Route | null)[]): string[] {
  const names = routes.map((route) => {
    if (!route || route.service === 'local' || route.service === 'ollama') return null;
    return route.service === 'custom' ? new URL(route.baseUrl).hostname : SERVICES[route.service].name;
  });
  return [...new Set(names.filter((n) => n !== null))];
}

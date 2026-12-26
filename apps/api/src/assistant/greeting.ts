import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { assistantNotice, companyLanguage, type NoticeLanguage, phoneCountry } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, ne } from 'drizzle-orm';
import { ModelRouter } from '../ai/router.js';
import { Voices } from '../ai/voices.js';
import { DB } from '../common/infra.module.js';
import { Telephony } from '../telephony/telephony.service.js';

const { numbers, prompts, workspaces } = schema;

/** The language of the people who call this number, until they speak another. */
export const languageOfNumber = (e164: string): NoticeLanguage => companyLanguage(phoneCountry(e164) ?? '');

/**
 * What callers hear before the assistant listens: who we are, that a machine answers, that it is written down, and
 * how to refuse. A file, so that it is always said, word for word, whatever else fails.
 */
@Injectable()
export class Greeting implements OnApplicationBootstrap {
  private readonly log = new Logger(Greeting.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly router: ModelRouter,
    private readonly voices: Voices,
    private readonly telephony: Telephony,
  ) {}

  /** The voice of the server may just have changed. */
  onApplicationBootstrap() {
    void this.refresh(ne(numbers.assistant, 'off')).catch((error) => this.log.warn(error.message));
  }

  /** The name of the company changed. */
  ofWorkspace(workspaceId: string) {
    return this.refresh(and(eq(numbers.workspaceId, workspaceId), ne(numbers.assistant, 'off')));
  }
  /** This number is about to use it. */
  ofNumber(workspaceId: string, id: string) {
    return this.refresh(and(eq(numbers.workspaceId, workspaceId), eq(numbers.id, id)));
  }

  /** Read again only when the words or the voice are others. */
  private async refresh(which: ReturnType<typeof and>) {
    const rows = await this.db
      .select({
        id: numbers.id,
        workspaceId: numbers.workspaceId,
        e164: numbers.e164,
        company: workspaces.name,
        text: prompts.text,
        voice: prompts.voice,
      })
      .from(numbers)
      .innerJoin(workspaces, eq(workspaces.id, numbers.workspaceId))
      .leftJoin(prompts, and(eq(prompts.numberId, numbers.id), eq(prompts.kind, 'assistant')))
      .where(which);
    for (const { id, workspaceId, e164, company, ...now } of rows) {
      const language = languageOfNumber(e164);
      const text = assistantNotice(language, company);
      if (now.text === text && now.voice === (await this.voiceOf(workspaceId))) continue;
      // Our own sentence, that must be there: the voice of this server says it when the other cannot.
      await this.telephony.setPromptText(workspaceId, id, 'assistant', text, language, true);
    }
  }

  /** The person who talks with callers after it, written as `prompts` does. Undefined: nobody was chosen yet. */
  private async voiceOf(workspaceId: string): Promise<string | null | undefined> {
    const [route, voice] = await Promise.all([
      this.router.route(workspaceId, 'voice'),
      this.voices.current(workspaceId),
    ]);
    if (!route || route.service === 'local' || route.problem) return null;
    return voice ? `${route.service}:${voice.id}` : undefined;
  }
}

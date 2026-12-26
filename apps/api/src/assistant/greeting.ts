import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { assistantNotice, companyLanguage, type NoticeLanguage, phoneCountry } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, ne } from 'drizzle-orm';
import { DB } from '../common/infra.module.js';
import { Telephony } from '../telephony/telephony.service.js';
import { AssistantStages } from './stages.js';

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
    private readonly stages: AssistantStages,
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
    const speaking = this.stages.speaking();
    for (const { id, workspaceId, e164, company, ...now } of rows) {
      const language = languageOfNumber(e164);
      const text = assistantNotice(language, company);
      const voice = `${speaking.service} ${speaking.voices[language]}`;
      if (now.text === text && now.voice === voice) continue;
      const spoken = await this.read(text, language);
      await this.telephony.setPrompt(workspaceId, id, 'assistant', spoken.audio, text, spoken.voice);
    }
  }

  /** The same voice as the one that talks afterwards. Without it, the one of this server says the same thing. */
  private async read(text: string, language: NoticeLanguage) {
    const { service, url, key, model, voices } = this.stages.speaking();
    const voice = `${service} ${voices[language]}`;
    if (service === 'elevenlabs') {
      const answer = await fetch(`${url}/v1/text-to-speech/${voices[language]}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'xi-api-key': key ?? '' },
        body: JSON.stringify({ text, model_id: model, language_code: language }),
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      }).catch(() => null);
      if (answer?.ok) return { audio: Buffer.from(await answer.arrayBuffer()), voice };
      this.log.warn(`ElevenLabs did not read the greeting: ${answer?.status ?? 'no answer'}`);
      // Not its voice: it is asked again the next time.
      return { audio: await this.telephony.speak(text, language), voice: null };
    }
    return { audio: await this.telephony.speak(text, language), voice };
  }
}

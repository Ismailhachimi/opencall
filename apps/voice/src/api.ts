import { ASSISTANT_IDENTITY, type AssistantContext, type AssistantReport } from '@opencall/contracts';
import { AccessToken } from 'livekit-server-sdk';

/** The door of the API that only this worker opens. It is not reachable from outside. */
export class Api {
  constructor(private readonly options: { url: string; key: string; secret: string }) {}

  /** Asked once for each call. It holds the keys of the providers: never write it anywhere. */
  async context(callId: string, version: string): Promise<AssistantContext> {
    const answer = await this.send(`${callId}?version=${version}`, { method: 'GET' });
    if (!answer.ok) throw new Error(`No context: ${answer.status}`);
    return (await answer.json()) as AssistantContext;
  }

  async report(callId: string, report: AssistantReport): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      const answer = await this.send(callId, { method: 'POST', body: JSON.stringify(report) }).catch(
        () => null,
      );
      // Refused is final: this call is over, or in other hands.
      if (answer && answer.status < 500) return;
      if (attempt === 5) throw new Error('The API does not take the reports');
      await new Promise((resolve) => setTimeout(resolve, 300 * 2 ** attempt));
    }
  }

  private async send(path: string, init: RequestInit): Promise<Response> {
    const token = new AccessToken(this.options.key, this.options.secret, {
      identity: ASSISTANT_IDENTITY,
      ttl: '1m',
    });
    return fetch(`${this.options.url}/internal/assistant/${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${await token.toJwt()}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(5_000),
    });
  }
}

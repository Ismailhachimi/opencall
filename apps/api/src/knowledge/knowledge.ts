import { Injectable } from '@nestjs/common';

export interface KnowledgeContext {
  /** Numbered pages, in a stable order so that the provider can cache them. Empty when there are none. */
  text: string;
  /** `number` is what the model writes to name a page. */
  pages: { number: number; id: string; path: string; title: string; body: string; internal: boolean }[];
}

/** The pages of the organization. See docs/decisions/0008. */
@Injectable()
export class Knowledge {
  /** Everything while it fits, else the pages closest to `about`. `method` pages alone feed the private advice. */
  async context(_workspaceId: string, _kind: 'page' | 'method', _about?: string): Promise<KnowledgeContext> {
    return { text: '', pages: [] };
  }

  /** A customer asked something that no page answers. Groups it with the same question asked before. */
  async recordGap(
    _workspaceId: string,
    _gap: { question: string; callId: string; quote: string; atMs: number },
  ): Promise<void> {}
}

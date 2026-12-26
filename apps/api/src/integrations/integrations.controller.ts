import { Body, Controller, Delete, Get, Inject, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { type ApiKeyView, apiKeyInput, type WebhookView, webhookInput } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { AdminOnly, type Context, Ctx } from '../auth/context.js';
import { randomToken, sha256 } from '../common/crypto.js';
import { DB } from '../common/infra.module.js';
import { valid } from '../common/zod.pipe.js';

const { webhooks, apiKeys } = schema;
const iso = (d: Date | null) => d?.toISOString() ?? null;

@Controller('api')
@AdminOnly()
export class IntegrationsController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get('webhooks')
  async webhooks(@Ctx() ctx: Context): Promise<WebhookView[]> {
    const rows = await this.db.select().from(webhooks).where(eq(webhooks.workspaceId, ctx.workspaceId));
    return rows.map(({ id, url, events, lastStatus, lastError, lastAt }) => ({
      id,
      url,
      events,
      lastStatus,
      lastError,
      lastAt: iso(lastAt),
    }));
  }

  /** The signing secret is shown once. */
  @Post('webhooks')
  async addWebhook(@Ctx() ctx: Context, @Body(valid(webhookInput)) input: z.infer<typeof webhookInput>) {
    const secret = `whsec_${randomToken(24)}`;
    await this.db.insert(webhooks).values({ ...input, secret, workspaceId: ctx.workspaceId });
    return { secret };
  }

  @Delete('webhooks/:id')
  async removeWebhook(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    await this.db.delete(webhooks).where(and(eq(webhooks.id, id), eq(webhooks.workspaceId, ctx.workspaceId)));
  }

  @Get('api-keys')
  async keys(@Ctx() ctx: Context): Promise<ApiKeyView[]> {
    const rows = await this.db.select().from(apiKeys).where(eq(apiKeys.workspaceId, ctx.workspaceId));
    return rows.map(({ id, name, prefix, lastUsedAt, createdAt }) => ({
      id,
      name,
      prefix,
      lastUsedAt: iso(lastUsedAt),
      createdAt: createdAt.toISOString(),
    }));
  }

  /** A key acts as the admin who created it. Only its hash is stored. */
  @Post('api-keys')
  async addKey(@Ctx() ctx: Context, @Body(valid(apiKeyInput)) input: z.infer<typeof apiKeyInput>) {
    const key = `oc_${randomToken(32)}`;
    const { workspaceId, memberId } = ctx;
    await this.db
      .insert(apiKeys)
      .values({ workspaceId, memberId, name: input.name, prefix: key.slice(0, 9), hash: sha256(key) });
    return { key };
  }

  @Delete('api-keys/:id')
  async removeKey(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    await this.db.delete(apiKeys).where(and(eq(apiKeys.id, id), eq(apiKeys.workspaceId, ctx.workspaceId)));
  }
}

import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Inject,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  addNumberInput,
  type BuyNumberInput,
  buyNumberInput,
  type ConnectInput,
  connectInput,
  examplePhone,
  type PlanView,
  PROMPT_KINDS,
  type PromptKind,
  phoneCountry,
  promptTextInput,
  type RereadView,
  removeNumberInput,
  type SearchNumbersInput,
  searchNumbersInput,
  simulateCallInput,
  type UpdateNumberInput,
  updateNumberInput,
} from '@opencall/contracts';
import express, { type Request, type Response } from 'express';
import type { z } from 'zod';
import { Greeting } from '../assistant/greeting.js';
import { AdminOnly, type Context, Ctx, OwnerOnly } from '../auth/context.js';
import { CONFIG, type Config } from '../common/config.js';
import { valid } from '../common/zod.pipe.js';
import { Notices } from '../privacy/notices.js';
import { Allowance } from './allowance.js';
import { NumberShop } from './number-shop.js';
import { Telephony } from './telephony.service.js';
import { TestCalls } from './test-calls.js';

const Kind = new ParseEnumPipe(Object.fromEntries(PROMPT_KINDS.map((k) => [k, k])));
const readAudio = express.raw({ type: () => true, limit: '15mb' });

@Controller('api')
export class TelephonyController {
  constructor(
    private readonly telephony: Telephony,
    private readonly shop: NumberShop,
    private readonly allowance: Allowance,
    private readonly notices: Notices,
    private readonly greeting: Greeting,
    private readonly testCalls: TestCalls,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  @Get('connections')
  @AdminOnly()
  connections(@Ctx() ctx: Context) {
    return this.telephony.connections(ctx.workspaceId);
  }

  @Post('connections')
  @OwnerOnly()
  connect(@Ctx() ctx: Context, @Body(valid(connectInput)) input: ConnectInput) {
    return this.telephony.connect(ctx.workspaceId, input);
  }

  @Delete('connections/:id')
  @OwnerOnly()
  disconnect(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    return this.telephony.disconnect(ctx.workspaceId, id);
  }

  @Get('connections/:id/available-numbers')
  @AdminOnly()
  available(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    return this.telephony.availableNumbers(ctx.workspaceId, id);
  }

  /** What this server includes. Null when organizations bring their own carrier. */
  @Get('plan')
  @AdminOnly()
  async plan(@Ctx() ctx: Context): Promise<{ plan: PlanView | null }> {
    return { plan: this.config.managedAccount ? await this.allowance.plan(ctx.workspaceId) : null };
  }

  @Get('number-offers')
  @AdminOnly()
  offers(@Ctx() ctx: Context, @Query(valid(searchNumbersInput)) input: SearchNumbersInput) {
    return this.shop.search(ctx, input);
  }

  /** Spends money: at the organization's Twilio account, or within its plan. */
  @Post('numbers/buy')
  @AdminOnly()
  buy(@Ctx() ctx: Context, @Body(valid(buyNumberInput)) input: BuyNumberInput) {
    return this.shop.buy(ctx, input);
  }

  @Get('numbers')
  numbers(@Ctx() ctx: Context) {
    return this.telephony.numbers(ctx.workspaceId);
  }

  @Post('numbers')
  @AdminOnly()
  add(@Ctx() ctx: Context, @Body(valid(addNumberInput)) input: z.infer<typeof addNumberInput>) {
    return this.telephony.addNumber(ctx.workspaceId, input.connectionId, input.e164, input.label);
  }

  @Patch('numbers/:id')
  @AdminOnly()
  async update(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(updateNumberInput)) input: UpdateNumberInput,
  ) {
    const more = await this.notices.beforeUpdate(ctx, id, input);
    if (input.assistant && input.assistant !== 'off') await this.greeting.ofNumber(ctx.workspaceId, id);
    await this.telephony.updateNumber(ctx.workspaceId, id, { ...input, ...more });
  }

  @Delete('numbers/:id')
  @AdminOnly()
  remove(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(valid(removeNumberInput)) { release }: z.infer<typeof removeNumberInput>,
  ) {
    return this.telephony.removeNumber(ctx.workspaceId, id, release);
  }

  @Get('numbers/:id/prompts/:kind')
  @Header('Cache-Control', 'private, no-store')
  async playPrompt(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind', Kind) kind: PromptKind,
    @Res() res: Response,
  ) {
    res.sendFile(await this.telephony.promptFile(ctx.workspaceId, id, kind), { cacheControl: false });
  }

  /** Every typed message of every number, with the voice chosen today. */
  @Post('prompts/reread')
  @AdminOnly()
  reread(@Ctx() ctx: Context): Promise<RereadView> {
    return this.telephony.rereadPrompts(ctx.workspaceId);
  }

  /** Typed text, read by the voice of the organization. */
  @Put('numbers/:id/prompts/:kind/text')
  @AdminOnly()
  async promptText(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind', Kind) kind: PromptKind,
    @Body(valid(promptTextInput)) input: z.infer<typeof promptTextInput>,
  ) {
    if (kind === 'notice') await this.notices.assertText(ctx.workspaceId, id, input.text);
    await this.telephony.setPromptText(ctx.workspaceId, id, kind, input.text, input.voice);
    if (kind === 'welcome') await this.notices.refresh(ctx.workspaceId, { numberId: id });
  }

  /** An audio file, sent as the raw request body. */
  @Put('numbers/:id/prompts/:kind/audio')
  @AdminOnly()
  async promptAudio(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind', Kind) kind: PromptKind,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await new Promise<void>((resolve, reject) => {
      readAudio(req, res, (error?: unknown) =>
        error ? reject(new BadRequestException('File too large')) : resolve(),
      );
    });
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new BadRequestException('Empty file');
    await this.telephony.setPrompt(ctx.workspaceId, id, kind, req.body);
    if (kind === 'welcome') await this.notices.refresh(ctx.workspaceId, { numberId: id });
  }

  @Delete('numbers/:id/prompts/:kind')
  @AdminOnly()
  async removePrompt(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind', Kind) kind: PromptKind,
  ) {
    if (kind === 'notice') await this.notices.assertRemovable(ctx.workspaceId, id);
    await this.telephony.removePrompt(ctx.workspaceId, id, kind);
    if (kind === 'welcome') await this.notices.refresh(ctx.workspaceId, { numberId: id });
  }

  /** Makes the carrier simulator call one of our numbers. */
  @Post('simulator/call')
  async simulate(
    @Ctx() ctx: Context,
    @Body(valid(simulateCallInput)) input: z.infer<typeof simulateCallInput>,
  ) {
    if (!this.config.SIMULATOR) throw new BadRequestException('The simulator is not enabled on this server');
    const number = (await this.telephony.numbers(ctx.workspaceId)).find((n) => n.id === input.numberId);
    if (!number) throw new BadRequestException('Unknown number');
    const from = input.from ?? examplePhone(phoneCountry(number.e164) ?? 'FR');
    await this.testCalls.expect(number.id, from, input.ringMe ? ctx.memberId : null);
    const query = new URLSearchParams({
      endpoint: `PJSIP/${number.e164}@to-opencall`,
      callerId: `<${from}>`,
      context: 'caller',
      extension: input.scenario,
      priority: '1',
      timeout: '120',
    });
    const response = await fetch(`${this.config.SIMULATOR_ARI_URL}/channels?${query}`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from('opencall:opencall-sim').toString('base64')}` },
    }).catch(() => null);
    if (!response?.ok) throw new BadRequestException('The simulator did not answer');
  }
}

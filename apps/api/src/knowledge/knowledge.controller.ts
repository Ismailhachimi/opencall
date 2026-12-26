import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  PayloadTooLargeException,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  atLeast,
  type GapStatus,
  type KbAnswer,
  type KbDocumentView,
  type KbGapView,
  type KbImportView,
  type KbSearchHit,
  type KbTreeItem,
  type KbVersionView,
  kbAskInput,
  kbDocumentInput,
  kbGapInput,
  kbImportInput,
  kbImportUrlInput,
  kbMoveFolderInput,
  kbRemoveFolderInput,
  kbRestoreInput,
  kbStarterInput,
  kbUpdateInput,
} from '@opencall/contracts';
import express, { type Request, type RequestHandler, type Response } from 'express';
import type { z } from 'zod';
import { AdminOnly, type Context, Ctx, SupervisorOnly } from '../auth/context.js';
import { valid } from '../common/zod.pipe.js';
import { Gaps } from './gaps.js';
import { Imports, MAX_FILE } from './imports.js';
import { Knowledge } from './knowledge.js';
import { clean } from './markdown.js';
import { Pages } from './pages.js';
import { starter } from './starter.js';

const Status = new ParseEnumPipe(
  { open: 'open', answered: 'answered', already_there: 'already_there', ignored: 'ignored' },
  { optional: true },
);
// Read here and not in main.ts: only somebody we let in may send something this large.
const readFile = express.raw({ type: () => true, limit: MAX_FILE });
const readDrafts = express.json({ type: () => true, limit: '25mb' });

/** Everybody reads and asks. Supervisors and above write. */
@Controller('api/knowledge')
export class KnowledgeController {
  constructor(
    private readonly pages: Pages,
    private readonly gaps: Gaps,
    private readonly imports: Imports,
    private readonly knowledge: Knowledge,
  ) {}

  @Get()
  tree(@Ctx() ctx: Context): Promise<KbTreeItem[]> {
    return this.pages.tree(ctx.workspaceId);
  }

  /** Called at each key of the search box. */
  @Get('search')
  find(@Ctx() ctx: Context, @Query('q') q?: string): Promise<KbSearchHit[]> {
    return this.pages.search(ctx.workspaceId, typeof q === 'string' ? clean(q) : '');
  }

  /** The page to show during a call: `numbers.guidePath`. */
  @Get('guide')
  guide(@Ctx() ctx: Context, @Query('path') path?: string): Promise<KbDocumentView> {
    if (typeof path !== 'string' || !path) throw new BadRequestException('Which page?');
    return this.pages.byPath(ctx.workspaceId, path);
  }

  @Get('ask')
  canAsk(@Ctx() ctx: Context): Promise<{ available: boolean }> {
    return this.knowledge.canAnswer(ctx.workspaceId);
  }

  @Post('ask')
  @HttpCode(200)
  ask(@Ctx() ctx: Context, @Body(valid(kbAskInput)) input: z.infer<typeof kbAskInput>): Promise<KbAnswer> {
    return this.knowledge.ask(ctx.workspaceId, clean(input.question));
  }

  // ---------------------------------------------------------------- Questions without an answer

  @Get('gaps')
  @SupervisorOnly()
  missing(@Ctx() ctx: Context, @Query('status', Status) status?: GapStatus): Promise<KbGapView[]> {
    return this.gaps.list(ctx.workspaceId, status);
  }

  /** Anybody can say that something is missing. */
  @Post('gaps')
  report(@Ctx() ctx: Context, @Body(valid(kbAskInput)) input: z.infer<typeof kbAskInput>) {
    return this.gaps.record(ctx.workspaceId, input.question);
  }

  @Put('gaps/:id')
  @SupervisorOnly()
  settle(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(kbGapInput)) input: z.infer<typeof kbGapInput>,
  ) {
    return this.gaps.update(ctx.workspaceId, id, input);
  }

  // ---------------------------------------------------------------- Import and export

  /** One file, sent as it is. Gives drafts: nothing is saved. */
  @Post('import')
  @HttpCode(200)
  @SupervisorOnly()
  async importFile(
    @Ctx() ctx: Context,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query('name') name?: string,
  ): Promise<KbImportView> {
    if (typeof name !== 'string' || !name || name.length > 240)
      throw new BadRequestException('Name the file');
    await read(readFile, req, res);
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new BadRequestException('Empty file');
    return this.imports.file(ctx.workspaceId, name, req.body);
  }

  @Post('import/web')
  @HttpCode(200)
  @SupervisorOnly()
  importPage(
    @Ctx() ctx: Context,
    @Body(valid(kbImportUrlInput)) input: z.infer<typeof kbImportUrlInput>,
  ): Promise<KbImportView> {
    return this.imports.web(ctx.workspaceId, input.url);
  }

  /** The drafts a person read and kept. */
  @Post('import/save')
  @SupervisorOnly()
  async importSave(@Ctx() ctx: Context, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await read(readDrafts, req, res);
    return this.pages.import(ctx, valid(kbImportInput).transform(req.body, { type: 'body' }));
  }

  @Get('export')
  @AdminOnly()
  async export(@Ctx() ctx: Context, @Res() res: Response) {
    const zip = await this.imports.export(ctx.workspaceId);
    res.type('application/zip').attachment('knowledge.zip').send(zip);
  }

  @Post('starter')
  @SupervisorOnly()
  async start(@Ctx() ctx: Context, @Body(valid(kbStarterInput)) input: z.infer<typeof kbStarterInput>) {
    await this.pages.start(ctx, starter(input.language));
    return this.pages.tree(ctx.workspaceId);
  }

  // ---------------------------------------------------------------- Folders and bin

  @Put('folders')
  @SupervisorOnly()
  moveFolder(
    @Ctx() ctx: Context,
    @Body(valid(kbMoveFolderInput)) input: z.infer<typeof kbMoveFolderInput>,
  ): Promise<{ moved: number }> {
    return this.pages.moveFolder(ctx, input.path, input.to);
  }

  @Delete('folders')
  @SupervisorOnly()
  removeFolder(
    @Ctx() ctx: Context,
    @Body(valid(kbRemoveFolderInput)) input: z.infer<typeof kbRemoveFolderInput>,
  ): Promise<{ removed: number }> {
    return this.pages.removeFolder(ctx.workspaceId, input.path);
  }

  @Get('bin')
  @SupervisorOnly()
  bin(@Ctx() ctx: Context): Promise<KbTreeItem[]> {
    return this.pages.tree(ctx.workspaceId, true);
  }

  @Delete('bin')
  @AdminOnly()
  emptyBin(@Ctx() ctx: Context) {
    return this.pages.emptyBin(ctx.workspaceId);
  }

  // ---------------------------------------------------------------- One page

  @Post()
  @SupervisorOnly()
  create(
    @Ctx() ctx: Context,
    @Body(valid(kbDocumentInput)) input: z.infer<typeof kbDocumentInput>,
  ): Promise<KbDocumentView> {
    return this.pages.create(ctx, input);
  }

  @Get(':id')
  one(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string): Promise<KbDocumentView> {
    return this.pages.one(ctx.workspaceId, id);
  }

  @Get(':id/versions')
  versions(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string): Promise<KbVersionView[]> {
    return this.pages.versions(ctx.workspaceId, id, atLeast(ctx.role, 'supervisor'));
  }

  /** Another path is a new name or another folder. */
  @Put(':id')
  @SupervisorOnly()
  update(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(kbUpdateInput)) input: z.infer<typeof kbUpdateInput>,
  ): Promise<KbDocumentView> {
    return this.pages.update(ctx, id, input);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @SupervisorOnly()
  restore(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(kbRestoreInput)) input: z.infer<typeof kbRestoreInput>,
  ): Promise<KbDocumentView> {
    return this.pages.restore(ctx, id, input.version);
  }

  @Delete(':id')
  @SupervisorOnly()
  remove(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    return this.pages.remove(ctx.workspaceId, id);
  }
}

const read = (parser: RequestHandler, req: Request, res: Response) =>
  new Promise<void>((resolve, reject) => {
    parser(req, res, (error?: unknown) => {
      if (!error) resolve();
      else if ((error as { type?: string }).type === 'entity.too.large')
        reject(new PayloadTooLargeException('File too large'));
      else reject(new BadRequestException('This cannot be read'));
    });
  });

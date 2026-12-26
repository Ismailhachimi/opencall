import 'reflect-metadata';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import express, { type NextFunction, type Request, type Response } from 'express';
import { AppModule } from './app.module.js';
import { AUTH, type Auth } from './auth/auth.js';
import { CONFIG, type Config } from './common/config.js';
import { Realtime } from './realtime/realtime.js';

// By default Node leaves an address after half a second for the next one of the same name. In a container without IPv6
// the next one never answers, so a slow line to a language model or to Twilio would fail for no reason.
setDefaultAutoSelectFamilyAttemptTimeout(5000);

const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
const config = app.get<Config>(CONFIG);
app.set('trust proxy', 1);
app.disable('x-powered-by');
// better-auth reads the raw request, so it goes before the body parsers.
app.use('/api/auth', toNodeHandler(app.get<Auth>(AUTH)));
app.use('/internal', express.text({ type: () => true, limit: '1mb' }));
const json = express.json({ limit: '1mb' });
// The drafts of an import are larger: their controller reads them, once it knows who sends them.
app.use('/api', (req: Request, res: Response, next: NextFunction) =>
  req.path === '/knowledge/import/save' ? next() : json(req, res, next),
);
app.enableShutdownHooks();
app.get(Realtime).attach(app.getHttpServer(), new URL(config.APP_URL).origin);
await app.listen(config.PORT, '0.0.0.0');

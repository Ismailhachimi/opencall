import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import express from 'express';
import { AppModule } from './app.module.js';
import { AUTH, type Auth } from './auth/auth.js';
import { CONFIG, type Config } from './common/config.js';
import { Realtime } from './realtime/realtime.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
const config = app.get<Config>(CONFIG);
app.set('trust proxy', 1);
app.disable('x-powered-by');
// better-auth reads the raw request, so it goes before the body parsers.
app.use('/api/auth', toNodeHandler(app.get<Auth>(AUTH)));
app.use('/internal', express.text({ type: () => true, limit: '1mb' }));
app.use('/api', express.json({ limit: '1mb' }));
app.enableShutdownHooks();
app.get(Realtime).attach(app.getHttpServer(), new URL(config.APP_URL).origin);
await app.listen(config.PORT, '0.0.0.0');

import {
  Controller,
  Get,
  Inject,
  Injectable,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { Db } from '@opencall/db';
import { sql } from 'drizzle-orm';
import { AiController } from './ai/ai.controller.js';
import { Ai } from './ai/ai.js';
import { Budget } from './ai/budget.js';
import { Models } from './ai/models.js';
import { ModelRouter } from './ai/router.js';
import { AiSettings } from './ai/settings.js';
import { Speech } from './ai/speech.js';
import { Voices } from './ai/voices.js';
import { AssistantController, AssistantWorkerController } from './assistant/assistant.controller.js';
import { Assistant } from './assistant/assistant.js';
import { Greeting } from './assistant/greeting.js';
import { AssistantStages } from './assistant/stages.js';
import { AssistantTries } from './assistant/tries.js';
import { AUTH, createAuth } from './auth/auth.js';
import { AccessGuard, Identity, Public } from './auth/context.js';
import { CallsController } from './calls/calls.controller.js';
import { CallEngine } from './calls/engine.js';
import { LiveKitController } from './calls/livekit.controller.js';
import { Media } from './calls/media.js';
import { Recorder } from './calls/recorder.js';
import { RecordingMover } from './calls/recording-mover.js';
import { RoomCalls } from './calls/room-calls.js';
import { Timers } from './calls/timers.js';
import { CallViews } from './calls/views.js';
import { WholeRecording } from './calls/whole-recording.js';
import { CONFIG } from './common/config.js';
import { DB, InfraModule } from './common/infra.module.js';
import { Mailer } from './common/mailer.js';
import { ContactsController } from './contacts/contacts.controller.js';
import { CoachingController } from './conversation/coaching/coaching.controller.js';
import { Coaching } from './conversation/coaching/coaching.js';
import { InsightsController } from './conversation/insights/insights.controller.js';
import { Insights } from './conversation/insights/insights.js';
import { Pipeline } from './conversation/pipeline.js';
import { Recovery } from './conversation/recovery.js';
import { ReviewsController } from './conversation/reviews/reviews.controller.js';
import { SpokenCalls } from './conversation/spoken.js';
import { TranscriptsController } from './conversation/transcripts/transcripts.controller.js';
import { Transcripts } from './conversation/transcripts/transcripts.js';
import { IntegrationsController } from './integrations/integrations.controller.js';
import { WebhookDispatcher } from './integrations/webhook-dispatcher.js';
import { Gaps } from './knowledge/gaps.js';
import { Imports } from './knowledge/imports.js';
import { KnowledgeController } from './knowledge/knowledge.controller.js';
import { Knowledge } from './knowledge/knowledge.js';
import { Pages } from './knowledge/pages.js';
import { AccessLog } from './privacy/access-log.js';
import { Eraser } from './privacy/eraser.js';
import { Erasure } from './privacy/erasure.js';
import { ErasureJournal } from './privacy/erasure-journal.js';
import { Notices } from './privacy/notices.js';
import { PrivacyController } from './privacy/privacy.controller.js';
import { Retention } from './privacy/retention.js';
import { PhoneRules } from './privacy/rules.js';
import { PrivacySettings } from './privacy/settings.js';
import { Devices, DevicesController } from './realtime/devices.js';
import { Presence } from './realtime/presence.js';
import { Realtime } from './realtime/realtime.js';
import { Callbacks } from './reports/callbacks.js';
import { Lists } from './reports/lists.js';
import { CallbacksController, ReportsController } from './reports/reports.controller.js';
import { Weekly } from './reports/weekly.js';
import { Allowance } from './telephony/allowance.js';
import { NumberShop } from './telephony/number-shop.js';
import { SipGateway } from './telephony/sip-gateway.js';
import { TelephonyController } from './telephony/telephony.controller.js';
import { Telephony } from './telephony/telephony.service.js';
import { TestCalls } from './telephony/test-calls.js';
import { Twilio } from './telephony/twilio.js';
import { Directory } from './workspace/directory.js';
import { InvitationsController } from './workspace/invitations.controller.js';
import { MembersController } from './workspace/members.controller.js';
import { Memberships } from './workspace/memberships.js';
import { TagsController } from './workspace/tags.controller.js';
import { TeamsController } from './workspace/teams.controller.js';
import { WorkspaceController } from './workspace/workspace.controller.js';

@Controller('api/health')
class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  @Public()
  async check() {
    await this.db.execute(sql`select 1`);
    return { ok: true };
  }
}

/** Repeats the jobs that keep us in line with LiveKit, and calls within the monthly allowance. */
@Injectable()
class Housekeeping implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Housekeeping');
  private timer?: NodeJS.Timeout;
  private registrationsTimer?: NodeJS.Timeout;
  private recordingsTimer?: NodeJS.Timeout;

  constructor(
    private readonly engine: CallEngine,
    private readonly telephony: Telephony,
  ) {}

  onApplicationBootstrap() {
    const tick = async () => {
      try {
        if (this.telephony.outOfSync) await this.telephony.syncTrunks();
        await this.engine.reconcile();
        await this.engine.stopCallsOverLimit();
      } catch (error) {
        this.log.warn(`LiveKit is not reachable: ${(error as Error).message}`);
      }
      this.timer = setTimeout(tick, this.telephony.outOfSync ? 2_000 : 20_000);
    };
    void tick();
    const follow = async () => {
      await this.telephony.followRegistrations().catch((e) => this.log.warn(`Registrations: ${e.message}`));
      this.registrationsTimer = setTimeout(follow, 5_000);
    };
    void follow();
    // Apart: finishing a long file takes seconds, and calls do not wait for it.
    const finish = async () => {
      await this.engine.finishLostRecordings().catch((e) => this.log.warn(`Recordings: ${e.message}`));
      this.recordingsTimer = setTimeout(finish, 20_000);
    };
    void finish();
  }

  onApplicationShutdown() {
    clearTimeout(this.timer);
    clearTimeout(this.registrationsTimer);
    clearTimeout(this.recordingsTimer);
  }
}

@Module({
  imports: [InfraModule],
  controllers: [
    HealthController,
    WorkspaceController,
    MembersController,
    InvitationsController,
    TeamsController,
    TagsController,
    TelephonyController,
    CallsController,
    TranscriptsController,
    LiveKitController,
    ContactsController,
    ReportsController,
    CallbacksController,
    IntegrationsController,
    AiController,
    InsightsController,
    CoachingController,
    ReviewsController,
    PrivacyController,
    KnowledgeController,
    AssistantController,
    AssistantWorkerController,
    DevicesController,
  ],
  providers: [
    { provide: AUTH, inject: [CONFIG, DB, Mailer], useFactory: createAuth },
    { provide: APP_GUARD, useClass: AccessGuard },
    Identity,
    Devices,
    Presence,
    Realtime,
    Directory,
    Memberships,
    Twilio,
    SipGateway,
    Telephony,
    TestCalls,
    Allowance,
    NumberShop,
    CallViews,
    Callbacks,
    Lists,
    Weekly,
    Timers,
    Media,
    Recorder,
    WholeRecording,
    RecordingMover,
    RoomCalls,
    WebhookDispatcher,
    Pipeline,
    Budget,
    ModelRouter,
    AiSettings,
    Voices,
    Models,
    Speech,
    Transcripts,
    AccessLog,
    Ai,
    Knowledge,
    SpokenCalls,
    Insights,
    Coaching,
    Recovery,
    Pages,
    Gaps,
    Imports,
    AssistantStages,
    Greeting,
    Assistant,
    AssistantTries,
    CallEngine,
    PrivacySettings,
    PhoneRules,
    Notices,
    Eraser,
    ErasureJournal,
    Erasure,
    Retention,
    Housekeeping,
  ],
})
export class AppModule {}

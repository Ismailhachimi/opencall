import { DisconnectReason } from '@livekit/protocol';
import { Body, Controller, Headers, HttpCode, Logger, Post, UnauthorizedException } from '@nestjs/common';
import { MEDIA_IDENTITY } from '@opencall/contracts';
import { Public } from '../auth/context.js';
import { LiveKit } from '../common/livekit.js';
import { CallEngine, INBOUND_PREFIX } from './engine.js';
import { Recorder } from './recorder.js';
import { RoomCalls } from './room-calls.js';

/** Signed events from LiveKit. Not routed by the gateway: only reachable inside the Docker network. */
@Controller('internal/livekit')
export class LiveKitController {
  private readonly log = new Logger(LiveKitController.name);

  constructor(
    private readonly livekit: LiveKit,
    private readonly engine: CallEngine,
    private readonly recorder: Recorder,
    private readonly roomCalls: RoomCalls,
  ) {}

  @Post('webhook')
  @Public()
  @HttpCode(200)
  async receive(@Body() body: string, @Headers('authorization') authorization: string) {
    const event = await this.livekit.webhooks.receive(body, authorization).catch(() => {
      throw new UnauthorizedException();
    });
    const room = event.room?.name ?? '';
    const person = event.participant;
    this.log.debug(`${event.event} ${room} ${person?.identity ?? ''}`);
    switch (event.event) {
      case 'participant_joined': {
        const to = person?.attributes['sip.trunkPhoneNumber'];
        if (to && room.startsWith(INBOUND_PREFIX)) {
          await this.engine.inboundArrived(
            room,
            person.identity,
            person.attributes['sip.phoneNumber'] ?? '',
            to,
          );
        }
        break;
      }
      case 'participant_left':
      case 'participant_connection_aborted':
        if (person) {
          const onPurpose = person.disconnectReason === DisconnectReason.CLIENT_INITIATED;
          await this.engine.participantLeft(room, person.identity, onPurpose);
        }
        break;
      case 'track_published':
        if (person?.identity === MEDIA_IDENTITY || person?.identity.startsWith('agent:')) {
          const id = await this.roomCalls.id(room);
          if (id) await this.engine.syncAudio(null, id);
        }
        break;
      case 'egress_ended': {
        const done = event.egressInfo && (await this.recorder.finish(event.egressInfo));
        if (done) await this.engine.recordingFinished(done.callId, done.kind, done.ready);
        break;
      }
    }
  }
}

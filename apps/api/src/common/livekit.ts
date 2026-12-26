import { Inject, Injectable } from '@nestjs/common';
import {
  AccessToken,
  EgressClient,
  RoomServiceClient,
  SipClient,
  TrackSource,
  WebhookReceiver,
} from 'livekit-server-sdk';
import { CONFIG, type Config } from './config.js';

/** Rooms opened by LiveKit for people who call us. */
export const INBOUND_PREFIX = 'in-';
export const agentIdentity = (memberId: string) => `agent:${memberId}`;
export const memberOf = (identity: string) => (identity.startsWith('agent:') ? identity.slice(6) : null);

@Injectable()
export class LiveKit {
  readonly rooms: RoomServiceClient;
  readonly sip: SipClient;
  readonly egress: EgressClient;
  readonly webhooks: WebhookReceiver;

  constructor(@Inject(CONFIG) private readonly config: Config) {
    const { LIVEKIT_URL: url, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = config;
    this.rooms = new RoomServiceClient(url, key, secret);
    this.sip = new SipClient(url, key, secret);
    this.egress = new EgressClient(url, key, secret);
    this.webhooks = new WebhookReceiver(key, secret);
  }

  /** Lets one member talk in one room. Data is needed to send keypad tones. */
  agentToken(room: string, memberId: string, name: string): Promise<string> {
    const token = this.token(agentIdentity(memberId), name);
    token.addGrant({
      roomJoin: true,
      room,
      canSubscribe: true,
      canPublish: true,
      canPublishSources: [TrackSource.MICROPHONE],
      canPublishData: true,
    });
    return token.toJwt();
  }

  /** Lets a supervisor hear a room without being seen or heard. */
  listenerToken(room: string, memberId: string, name: string): Promise<string> {
    const token = this.token(`listen:${memberId}`, name);
    token.addGrant({
      roomJoin: true,
      room,
      hidden: true,
      canSubscribe: true,
      canPublish: false,
      canPublishData: false,
    });
    return token.toJwt();
  }

  private token(identity: string, name: string) {
    return new AccessToken(this.config.LIVEKIT_API_KEY, this.config.LIVEKIT_API_SECRET, {
      identity,
      name,
      ttl: '5m',
    });
  }
}

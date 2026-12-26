import {
  AudioSource,
  AudioStream,
  LocalAudioTrack,
  type RemoteTrack,
  Room,
  RoomEvent,
  TrackKind,
  TrackPublishOptions,
  TrackSource,
} from '@livekit/rtc-node';
import { ASSISTANT_IDENTITY } from '@opencall/contracts';
import { AccessToken } from 'livekit-server-sdk';
import { MOUTH_AHEAD_MS } from './audio/mouth.js';
import { EAR_FRAME, EAR_FRAME_MS, EAR_RATE, MOUTH_RATE } from './audio/sound.js';

export interface LiveKitAccess {
  url: string;
  key: string;
  secret: string;
}
interface Events {
  /** 32 ms of the caller. */
  frame: (frame: Int16Array) => void;
  star: () => void;
  gone: () => void;
}

/** Joins the room of a call, hears one person and gives a mouth to speak with. */
export async function enter(name: string, caller: string, livekit: LiveKitAccess, on: Events) {
  const room = new Room();
  const source = new AudioSource(MOUTH_RATE, 1, MOUTH_AHEAD_MS);
  const token = new AccessToken(livekit.key, livekit.secret, { identity: ASSISTANT_IDENTITY, ttl: '5m' });
  token.addGrant({ roomJoin: true, room: name, canPublish: true, canSubscribe: true });

  const listen = async (track: RemoteTrack) => {
    const stream = new AudioStream(track, {
      sampleRate: EAR_RATE,
      numChannels: 1,
      frameSizeMs: EAR_FRAME_MS,
    });
    for await (const { data } of stream) if (data.length === EAR_FRAME) on.frame(Int16Array.from(data));
  };
  // The media worker is there too, while it reads the notice: it is not the caller.
  room.on(RoomEvent.TrackPublished, (publication, person) => {
    if (person.identity === caller) publication.setSubscribed(true);
  });
  room.on(RoomEvent.TrackSubscribed, (track, _, person) => {
    if (person.identity !== caller || track.kind !== TrackKind.KIND_AUDIO) return;
    listen(track).catch((error) => console.error(`[${name}]`, error));
  });
  room.on(RoomEvent.DtmfReceived, (_code, digit) => {
    if (digit === '*') on.star();
  });
  room.on(RoomEvent.Disconnected, on.gone);
  room.on(RoomEvent.ParticipantDisconnected, (person) => {
    if (person.identity === caller) on.gone();
  });
  await room.connect(livekit.url, await token.toJwt(), { autoSubscribe: false, dynacast: false });
  for (const person of room.remoteParticipants.values()) {
    if (person.identity !== caller) continue;
    for (const publication of person.trackPublications.values()) publication.setSubscribed(true);
  }
  await room.localParticipant!.publishTrack(
    LocalAudioTrack.createAudioTrack(ASSISTANT_IDENTITY, source),
    new TrackPublishOptions({ source: TrackSource.SOURCE_MICROPHONE }),
  );
  return {
    source,
    async leave() {
      await room.disconnect().catch(() => undefined);
      await source.close();
    },
  };
}

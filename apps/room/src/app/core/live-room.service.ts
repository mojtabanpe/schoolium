import { Injectable, inject, signal } from '@angular/core';
import { DevicesService, explain } from './devices.service';
import {
  ConnectionState,
  LocalParticipant,
  LocalVideoTrack,
  Participant,
  RemoteParticipant,
  Room,
  RoomEvent,
  ScreenSharePresets,
  Track,
  VideoPresets,
} from 'livekit-client';

export interface ChatMessage {
  key: string;
  /** the stored row's id — null only for a line the server never accepted */
  id: string | null;
  /** display name at the time it was sent — participants can leave */
  from: string;
  text: string;
  at: Date;
  mine: boolean;
}

export interface Reaction {
  key: string;
  emoji: string;
  from: string;
}

export interface Person {
  identity: string;
  name: string;
  isLocal: boolean;
  micOn: boolean;
  camOn: boolean;
  handRaised: boolean;
  /** what the media server lets this person send — the teacher's grant, live */
  canMic: boolean;
  canCam: boolean;
}

/** a change to our own grant, so the room can react to the teacher's answer */
export interface GrantChange {
  seq: number;
  source: 'mic' | 'cam';
  allowed: boolean;
}

/** what a teacher can do to one participant, resolved by the API */
export type ModerationAction = 'mute' | 'remove' | 'speak' | 'camera' | 'silence';

/** topics on the data channel — anything else on the wire is not ours */
const CHAT_TOPIC = 'chat';
const HAND_TOPIC = 'hand';
const REACTION_TOPIC = 'reaction';
const MOD_TOPIC = 'mod';

/** a reaction is a glance, not a message — it clears itself */
const REACTION_MS = 5000;

/** what the quality beacon reports about our own receive path */
interface ReceivedVideoSample {
  height?: number;
  fps?: number;
  inboundKbps?: number;
  packetLossPct?: number;
}

export interface QualitySample extends ReceivedVideoSample {
  /** LiveKit's verdict for our connection: excellent/good/poor/lost/unknown */
  quality: string;
  screenShare?: ReceivedVideoSample;
  rttMs?: number;
  /** whether our own camera is actually publishing right now */
  publishingCam: boolean;
}

export interface Tile {
  /** participant identity — the handle the API moderates by */
  identity: string;
  /** unique per rendered tile — a screen share gets its own tile alongside the camera */
  key: string;
  name: string;
  isLocal: boolean;
  isScreenShare: boolean;
  video: Track | null;
  audio: Track | null;
  micOn: boolean;
  camOn: boolean;
  speaking: boolean;
}

/**
 * Thin wrapper over a livekit `Room` that mirrors its state into signals.
 *
 * Rather than patching the tile list event by event (easy to drift out of sync),
 * every relevant event triggers one full rebuild from the room's own state.
 */
@Injectable()
export class LiveRoomService {
  readonly tiles = signal<Tile[]>([]);
  readonly micOn = signal(false);
  readonly camOn = signal(false);
  readonly sharing = signal(false);
  readonly connected = signal(false);
  /**
   * What the media server lets us send, read from our live permission rather
   * than from the token: the teacher can widen or narrow it mid-lesson and
   * LiveKit tells us at once, without a reconnect.
   */
  readonly canPublish = signal(true);
  readonly canMic = signal(true);
  readonly canCam = signal(true);
  readonly canShare = signal(true);
  /** the latest change to our own grant — null until the teacher changes one */
  readonly grantChange = signal<GrantChange | null>(null);
  /** set when the server drops us — the media server also ends calls when credit runs out */
  readonly disconnectReason = signal<string | null>(null);
  /** camera/mic refused or absent — the person is in the meeting, just not sending */
  readonly mediaError = signal<string | null>(null);
  /** live-only: messages travel over the data channel and are never stored */
  readonly messages = signal<ChatMessage[]>([]);
  /** set when the server refuses our data packet — a listener token may not carry `canPublishData` */
  readonly chatError = signal<string | null>(null);

  readonly people = signal<Person[]>([]);
  /** identities with a raised hand, oldest first — the queue is the turn order */
  readonly hands = signal<string[]>([]);
  readonly reactions = signal<Reaction[]>([]);
  /**
   * Set when the teacher changed what we are allowed to publish but the media
   * server could not apply it live (an older RoomKit). Only a new token carries
   * the change then, so the component has to rejoin.
   */
  readonly rejoinNeeded = signal(0);
  /** what to open once the rejoin a grant forced has landed us back in the room */
  openAfterJoin: 'mic' | 'cam' | null = null;
  /** the API's answer at the door — used only until LiveKit reports our permission */
  private joinGrant = true;
  /**
   * What the teacher allowed, as the API stores it — `null` when it sets no
   * limit. LiveKit's own report is not enough: an older RoomKit drops the
   * per-source list and lets a student holding the mic open the camera too. A
   * mic or camera opens only when both agree.
   */
  private allowed: { mic: boolean; cam: boolean } | null = null;
  /** asks the API for our grant again; set by the room once it knows the session */
  grantLookup: (() => Promise<string[] | null | undefined>) | null = null;

  private readonly devices = inject(DevicesService);
  private room: Room | null = null;
  private seq = 0;
  private localIdentity = '';
  private readonly handlers = new Map<
    string,
    ((data: Record<string, unknown>, from: Participant | undefined) => void)[]
  >();

  /**
   * What we may publish comes from the server's grant, read once connected. A
   * student in a class joins as a listener, so asking the browser for the
   * camera would only produce a permission prompt for a track the server would
   * refuse — don't ask. `startMuted` opens nothing at all: a student's devices
   * are opened by the student, on their first press of the button.
   */
  async connect(
    serverUrl: string,
    token: string,
    options: { publish?: boolean; startMuted?: boolean; sources?: string[] | null } = {},
  ) {
    const { publish = true, startMuted = false } = options;
    this.joinGrant = publish;
    this.allowed = limitOf(options.sources);
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: {
        resolution: VideoPresets.h720.resolution,
      },
      publishDefaults: {
        videoEncoding: {
          maxBitrate: 1_500_000,
          maxFramerate: 30,
        },
        videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
        screenShareEncoding: {
          maxBitrate: 2_500_000,
          maxFramerate: 15,
        },
        screenShareSimulcastLayers: [ScreenSharePresets.h720fps15],
      },
    });
    this.room = room;

    const rebuild = () => this.sync();
    room
      .on(RoomEvent.ParticipantConnected, rebuild)
      .on(RoomEvent.ParticipantDisconnected, rebuild)
      .on(RoomEvent.TrackSubscribed, rebuild)
      .on(RoomEvent.TrackUnsubscribed, rebuild)
      .on(RoomEvent.TrackMuted, rebuild)
      .on(RoomEvent.TrackUnmuted, rebuild)
      .on(RoomEvent.LocalTrackPublished, rebuild)
      .on(RoomEvent.LocalTrackUnpublished, rebuild)
      .on(RoomEvent.ActiveSpeakersChanged, rebuild)
      .on(RoomEvent.ParticipantPermissionsChanged, (_prev, participant) => {
        if (participant === room.localParticipant) this.onOwnGrant();
        rebuild();
      })
      .on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
        this.onData(topic, payload, participant);
      })
      .on(RoomEvent.ConnectionStateChanged, state => {
        this.connected.set(state === ConnectionState.Connected);
        rebuild();
      })
      .on(RoomEvent.Disconnected, reason => {
        this.connected.set(false);
        this.disconnectReason.set(
          reason === undefined ? null : 'ارتباط با سرور جلسه قطع شد.',
        );
        this.sync();
      });

    await room.connect(serverUrl, token);

    this.localIdentity = room.localParticipant.identity;
    this.readGrant();
    const open = this.openAfterJoin;
    this.openAfterJoin = null;
    const mic = this.canMic() && (!startMuted || open === 'mic');
    const cam = this.canCam() && (!startMuted || open === 'cam');

    // Being unable to publish is not a reason to keep someone out: a denied
    // permission, a laptop with no camera, or another app holding the device all
    // land here, and in every one of them the person can still watch and listen.
    if (mic || cam) {
      try {
        await this.applyChosenDevices();
        // one getUserMedia for both, so the browser asks once rather than twice
        if (mic && cam) await room.localParticipant.enableCameraAndMicrophone();
        else if (mic) await room.localParticipant.setMicrophoneEnabled(true);
        else await room.localParticipant.setCameraEnabled(true);
      } catch (error) {
        // the browser named the cause; passing it on is the difference between
        // "close the other app" and a shrug
        this.mediaError.set(
          `شما در جلسه هستید ولی تصویر و صدایتان فرستاده نمی‌شود. ${explain(error)}`,
        );
      }
    }

    await this.applySpeaker();

    this.sync();
  }

  /**
   * Switches a device mid-lesson. LiveKit republishes the track, so the class
   * sees the new camera without anyone rejoining.
   */
  async switchDevice(kind: MediaDeviceKind, id: string) {
    this.devices.choose(kind, id);
    if (!this.room) return;
    try {
      await this.room.switchActiveDevice(kind, id);
      this.mediaError.set(null);
    } catch (error) {
      this.mediaError.set(explain(error));
    }
  }

  /**
   * Switches between front (selfie) and rear camera on mobile, or cycles through
   * cameras on desktop. Uses `restartTrack({ facingMode })` first so mobile browsers
   * that hide rear camera labels still switch cleanly without dropping the call.
   */
  async flipFacingCamera() {
    if (!this.room) return;
    const nextFacing = this.devices.toggleFacingMode();
    const pub = this.room.localParticipant.getTrackPublication(Track.Source.Camera);
    const localTrack = pub?.track instanceof LocalVideoTrack ? pub.track : null;

    try {
      const nextId = this.devices.nextCameraId();
      if (localTrack) {
        try {
          await localTrack.restartTrack({ facingMode: nextFacing });
        } catch {
          if (nextId) {
            await this.room.switchActiveDevice('videoinput', nextId);
            this.devices.choose('videoinput', nextId);
          } else {
            throw new Error('switch-failed');
          }
        }
      } else if (nextId) {
        await this.room.switchActiveDevice('videoinput', nextId);
        this.devices.choose('videoinput', nextId);
      }
      await this.devices.refresh();
      this.mediaError.set(null);
      this.sync();
    } catch (error) {
      this.mediaError.set(explain(error));
    }
  }

  private async applyChosenDevices() {
    const mic = this.devices.micId();
    const cam = this.devices.camId();
    // Set before enabling, so the first track is opened on the right device
    // rather than opened on the wrong one and swapped a moment later.
    if (mic) await this.room?.switchActiveDevice('audioinput', mic);
    if (cam) await this.room?.switchActiveDevice('videoinput', cam);
  }

  private async applySpeaker() {
    const speaker = this.devices.speakerId();
    if (!speaker || !this.devices.canPickSpeaker) return;
    await this.room?.switchActiveDevice('audiooutput', speaker).catch(() => undefined);
  }

  async toggleMic() {
    const p = this.room?.localParticipant;
    if (!p) return;
    await p.setMicrophoneEnabled(!p.isMicrophoneEnabled);
    this.sync();
  }

  async toggleCam() {
    const p = this.room?.localParticipant;
    if (!p) return;
    await p.setCameraEnabled(!p.isCameraEnabled);
    this.sync();
  }

  /** for when the answer is decided elsewhere — the teacher's say on a camera */
  async setCam(on: boolean) {
    const p = this.room?.localParticipant;
    if (!p || p.isCameraEnabled === on) return;
    try {
      await p.setCameraEnabled(on);
      this.mediaError.set(null);
    } catch (error) {
      this.mediaError.set(explain(error));
    }
    this.sync();
  }

  /** the teacher's grant just arrived and the student had asked — open it for them */
  async setMic(on: boolean) {
    const p = this.room?.localParticipant;
    if (!p || p.isMicrophoneEnabled === on) return;
    try {
      await p.setMicrophoneEnabled(on);
      this.mediaError.set(null);
    } catch (error) {
      this.mediaError.set(explain(error));
    }
    this.sync();
  }

  async toggleShare() {
    const p = this.room?.localParticipant;
    if (!p) return;
    await p.setScreenShareEnabled(!p.isScreenShareEnabled);
    this.sync();
  }

  /**
   * Reliable rather than lossy: a dropped chat line is invisible to its sender,
   * who would go on believing the class had read it.
   *
   * The line is already stored by the time it gets here — `id` is the stored
   * row, and carrying it means everyone can name the same line later when the
   * teacher deletes it.
   */
  async sendChat(text: string, id: string | null): Promise<void> {
    const trimmed = text.trim();
    const p = this.room?.localParticipant;
    if (!trimmed || !p) return;

    try {
      await this.publish(CHAT_TOPIC, { text: trimmed, id });
    } catch {
      return;
    }

    // the sender is not among the recipients of its own packet
    this.push(p.name?.trim() || p.identity, trimmed, true, id);
  }

  /** Fills the panel from the stored transcript, replacing whatever is shown. */
  loadHistory(lines: { id: string; from: string; text: string; at: string }[], mine: string) {
    this.messages.set(
      lines.map((line) => ({
        key: `h-${line.id}`,
        id: line.id,
        from: line.from,
        text: line.text,
        at: new Date(line.at),
        mine: line.from === mine,
      })),
    );
  }

  async announceDeletion(id: string): Promise<void> {
    this.removeMessage(id);
    await this.publish(CHAT_TOPIC, { action: 'delete', id }).catch(() => undefined);
  }

  private removeMessage(id: string) {
    this.messages.update((list) => list.filter((m) => m.id !== id));
  }

  /** A raised hand is state, not an event: it stays up until it is lowered. */
  async raiseHand(raised: boolean): Promise<void> {
    await this.publish(HAND_TOPIC, { raised });
    this.setHand(this.localIdentity, raised);
    this.sync();
  }

  async react(emoji: string): Promise<void> {
    await this.publish(REACTION_TOPIC, { emoji });
    this.showReaction(emoji, 'شما');
  }

  /**
   * Tells one participant what the teacher just decided. The API has already
   * enforced it; this is only so the student's own browser reacts at once
   * instead of waiting to notice.
   */
  async announceModeration(
    identity: string,
    action: ModerationAction,
    reconnect: boolean,
  ): Promise<void> {
    await this.publish(MOD_TOPIC, { identity, action, reconnect });
  }

  async leave() {
    await this.room?.disconnect();
    this.room = null;
    this.localIdentity = '';
    this.tiles.set([]);
    this.people.set([]);
    this.messages.set([]);
    this.hands.set([]);
    this.reactions.set([]);
    this.grantChange.set(null);
    this.connected.set(false);
  }

  /** who we are in this room — the handle every packet and moderation call uses */
  identity(): string {
    return this.localIdentity;
  }

  /**
   * Sample one received camera and one received screen share independently.
   * Connection quality and presence are reported once per beacon.
   */
  async qualitySample(): Promise<QualitySample | null> {
    const room = this.room;
    if (!room || !this.connected()) return null;
    const local = room.localParticipant;
    const camPub = local.getTrackPublication(Track.Source.Camera);
    const sample: QualitySample = {
      quality: local.connectionQuality,
      publishingCam: !!camPub?.track && !camPub.isMuted,
    };
    const [camera, screenShare] = await Promise.all([
      this.readVideoSample(room, Track.Source.Camera),
      this.readVideoSample(room, Track.Source.ScreenShare),
    ]);
    return { ...sample, ...camera, screenShare };
  }

  private async readVideoSample(
    room: Room,
    source: Track.Source.Camera | Track.Source.ScreenShare,
  ): Promise<(ReceivedVideoSample & Pick<QualitySample, 'rttMs'>) | undefined> {
    for (const participant of room.remoteParticipants.values()) {
      const publication = participant.getTrackPublication(source);
      const track = publication?.videoTrack;
      if (!track || publication.isMuted || !('getReceiverStats' in track)) continue;
      const sample: ReceivedVideoSample & Pick<QualitySample, 'rttMs'> = {};
      try {
        const settings = track.mediaStreamTrack.getSettings();
        if (typeof settings.height === 'number') sample.height = settings.height;
        if (typeof settings.frameRate === 'number') sample.fps = Math.round(settings.frameRate);
      } catch {
        // some browsers refuse getSettings on a remote track
      }
      if (track.currentBitrate > 0) sample.inboundKbps = Math.round(track.currentBitrate / 1000);
      const stats = await track.getReceiverStats().catch(() => undefined);
      if (source === Track.Source.ScreenShare && stats?.frameHeight) sample.height = stats.frameHeight;
      const received = stats?.packetsReceived ?? 0;
      const lost = stats?.packetsLost ?? 0;
      if (received + lost > 0) sample.packetLossPct = (lost / (received + lost)) * 100;
      if (source === Track.Source.Camera) {
        const inbound = await track.receiver?.getStats().catch(() => undefined);
        inbound?.forEach((report: { type?: string; roundTripTime?: number }) => {
          if (report.type === 'remote-inbound-rtp' && typeof report.roundTripTime === 'number') {
            sample.rttMs = Math.round(report.roundTripTime * 1000);
          }
        });
      }
      return sample;
    }
    return undefined;
  }

  /**
   * Lets a feature service own its own topic instead of this class growing a
   * branch per feature. Handlers get the sender so they can decide whether to
   * believe the packet — nothing on this channel is authenticated.
   */
  subscribe(
    topic: string,
    handler: (data: Record<string, unknown>, from: Participant | undefined) => void,
  ): () => void {
    const list = this.handlers.get(topic) ?? [];
    this.handlers.set(topic, [...list, handler]);
    return () => {
      this.handlers.set(topic, (this.handlers.get(topic) ?? []).filter((h) => h !== handler));
    };
  }

  /**
   * `to` narrows the packet to named identities. That is what keeps a vote
   * between the student and the teacher — a broadcast ballot would let the whole
   * class watch each other vote.
   */
  async publish(topic: string, payload: unknown, to?: string[]): Promise<void> {
    const p = this.room?.localParticipant;
    if (!p) return;
    try {
      await p.publishData(new TextEncoder().encode(JSON.stringify(payload)), {
        reliable: true,
        topic,
        destinationIdentities: to,
      });
      this.chatError.set(null);
    } catch {
      this.chatError.set(
        topic === CHAT_TOPIC
          ? 'پیام فرستاده نشد — اجازهٔ نوشتن در گفتگو را ندارید.'
          : 'ارسال نشد — اجازهٔ لازم را ندارید.',
      );
      throw new Error('publishData refused');
    }
  }

  /**
   * Everything arriving here was written by another participant, so nothing may
   * be trusted to have the shape it claims. An unknown topic is someone else's
   * traffic and is left alone.
   */
  private onData(topic: string | undefined, payload: Uint8Array, from?: Participant) {
    const data = decodeJson(payload);
    if (!data) return;
    const name = from?.name?.trim() || from?.identity || 'ناشناس';

    if (topic === CHAT_TOPIC) {
      // A delete is only a hint to drop it from view; the API already refused
      // anyone but the teacher, and the stored row records what happened.
      if (data['action'] === 'delete') {
        const id = asText(data['id']);
        if (id) this.removeMessage(id);
        return;
      }
      const text = asText(data['text']);
      if (text) this.push(name, text, false, asText(data['id']));
      return;
    }

    if (topic === HAND_TOPIC) {
      if (from) this.setHand(from.identity, data['raised'] === true);
      this.sync();
      return;
    }

    if (topic === REACTION_TOPIC) {
      const emoji = asText(data['emoji']);
      // one grapheme's worth — a "reaction" is not a channel for prose
      if (emoji && [...emoji].length <= 2) this.showReaction(emoji, name);
      return;
    }

    if (topic === MOD_TOPIC) {
      this.applyModeration(data);
      return;
    }

    for (const handler of this.handlers.get(topic ?? '') ?? []) handler(data, from);
  }

  /**
   * A moderation packet is a claim by another participant, and the data channel
   * cannot prove who is the teacher. It is safe only because every action here
   * costs the recipient something they can undo — a closed mic, a rejoin — and
   * never grants anything: the grant lives with the media server, which the API
   * alone can change.
   *
   * A grant normally arrives on its own, as a permission change from LiveKit.
   * `reconnect` is the API saying it could not apply it live, so the only way to
   * pick it up is a fresh token.
   */
  private applyModeration(data: Record<string, unknown>) {
    if (asText(data['identity']) !== this.localIdentity) return;
    const action = asText(data['action']);
    // the teacher changed something about us — the API has the truth of it
    void this.refreshAllowed();

    if (action === 'mute' || action === 'silence') {
      void this.room?.localParticipant.setMicrophoneEnabled(false).then(() => this.sync());
    }
    if (action === 'silence') void this.raiseHand(false).catch(() => undefined);
    if (
      (action === 'speak' || action === 'camera' || action === 'silence') &&
      data['reconnect'] !== false
    ) {
      this.openAfterJoin = action === 'speak' ? 'mic' : action === 'camera' ? 'cam' : null;
      this.rejoinNeeded.update((n) => n + 1);
    }
  }

  /** Reads our own grant into the signals without announcing it as a change. */
  private readGrant() {
    const local = this.room?.localParticipant;
    if (!local) return;
    const allowed = this.allowed;
    this.canMic.set(mayPublish(local, Track.Source.Microphone, this.joinGrant) && (allowed?.mic ?? true));
    this.canCam.set(mayPublish(local, Track.Source.Camera, this.joinGrant) && (allowed?.cam ?? true));
    // sharing a screen is for those the API sets no limit on: the teacher
    this.canShare.set(mayPublish(local, Track.Source.ScreenShare, this.joinGrant) && !allowed);
    this.canPublish.set(this.canMic() || this.canCam() || this.canShare());
  }

  private onOwnGrant() {
    this.applyGrant();
    void this.refreshAllowed();
  }

  /** Asks the API what we may send; a failed ask keeps what we last knew. */
  private async refreshAllowed() {
    if (!this.grantLookup) return;
    try {
      this.allowed = limitOf(await this.grantLookup());
    } catch {
      return;
    }
    this.applyGrant();
  }

  /**
   * Re-reads our grant, announces what changed, and closes a mic or camera we
   * may no longer send — the media server does that itself only when it, too,
   * took the permission away.
   */
  private applyGrant() {
    const before = { mic: this.canMic(), cam: this.canCam() };
    this.readGrant();
    const local = this.room?.localParticipant;
    if (local?.isMicrophoneEnabled && !this.canMic()) void local.setMicrophoneEnabled(false).then(() => this.sync());
    if (local?.isCameraEnabled && !this.canCam()) void local.setCameraEnabled(false).then(() => this.sync());
    if (before.mic !== this.canMic()) {
      this.grantChange.set({ seq: this.seq++, source: 'mic', allowed: this.canMic() });
    }
    if (before.cam !== this.canCam()) {
      this.grantChange.set({ seq: this.seq++, source: 'cam', allowed: this.canCam() });
    }
  }

  private setHand(identity: string, raised: boolean) {
    this.hands.update((list) => {
      const without = list.filter((id) => id !== identity);
      return raised ? [...without, identity] : without;
    });
  }

  private showReaction(emoji: string, from: string) {
    const key = `r${this.seq++}`;
    this.reactions.update((list) => [...list, { key, emoji, from }]);
    setTimeout(
      () => this.reactions.update((list) => list.filter((r) => r.key !== key)),
      REACTION_MS,
    );
  }

  private push(from: string, text: string, mine: boolean, id: string | null = null) {
    this.messages.update(list => [
      ...list,
      { key: `m${this.seq++}`, id, from, text, at: new Date(), mine },
    ]);
  }

  private sync() {
    const room = this.room;
    if (!room) return;

    const local = room.localParticipant;
    const people: Participant[] = [
      local,
      ...Array.from(room.remoteParticipants.values()),
    ];

    const tiles: Tile[] = [];
    const roster: Person[] = [];
    const hands = this.hands();
    for (const p of people) {
      const isLocal = p === local;
      const name = p.name?.trim() || p.identity;

      roster.push({
        identity: p.identity,
        name,
        isLocal,
        micOn: p.isMicrophoneEnabled,
        camOn: p.isCameraEnabled,
        handRaised: hands.includes(p.identity),
        canMic: mayPublish(p, Track.Source.Microphone),
        canCam: mayPublish(p, Track.Source.Camera),
      });

      tiles.push({
        key: p.identity,
        identity: p.identity,
        name,
        isLocal,
        isScreenShare: false,
        video: trackOf(p, Track.Source.Camera),
        // local audio is never played back — it would echo
        audio: isLocal ? null : trackOf(p, Track.Source.Microphone),
        micOn: p.isMicrophoneEnabled,
        camOn: p.isCameraEnabled,
        speaking: p.isSpeaking,
      });

      const screen = trackOf(p, Track.Source.ScreenShare);
      if (screen) {
        tiles.push({
          key: `${p.identity}:screen`,
          identity: p.identity,
          name: `${name} — اشتراک صفحه`,
          isLocal,
          isScreenShare: true,
          video: screen,
          audio: isLocal ? null : trackOf(p, Track.Source.ScreenShareAudio),
          micOn: true,
          camOn: true,
          speaking: false,
        });
      }
    }

    // a shared screen is what everyone is there to look at — put it first
    tiles.sort((a, b) => Number(b.isScreenShare) - Number(a.isScreenShare));

    // a raised hand goes to the front of the roster — that is the whole point of it
    roster.sort((a, b) => Number(b.handRaised) - Number(a.handRaised));

    this.tiles.set(tiles);
    this.people.set(roster);
    this.micOn.set(local.isMicrophoneEnabled);
    this.camOn.set(local.isCameraEnabled);
    this.sharing.set(local.isScreenShareEnabled);
  }
}

/** The API's list of sources as a limit: `null` (or an older API that sends none) is no limit. */
function limitOf(sources: string[] | null | undefined): { mic: boolean; cam: boolean } | null {
  if (!Array.isArray(sources)) return null;
  return { mic: sources.includes('microphone'), cam: sources.includes('camera') };
}

function decodeJson(payload: Uint8Array): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(payload));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** A long line is cut rather than dropped — the sender still gets their point across. */
function asText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 2000) : null;
}

/**
 * LiveKit's own answer to "may this person send this": `canPublish`, narrowed by
 * `canPublishSources` when that list is not empty. `unknown` is the answer while
 * LiveKit has not reported a permission at all.
 */
function mayPublish(p: Participant, source: Track.Source, unknown = false): boolean {
  const permission = p.permissions;
  if (!permission) return unknown;
  if (!permission.canPublish) return false;
  const sources = permission.canPublishSources ?? [];
  return sources.length === 0 || sources.some((s) => Track.sourceFromProto(s) === source);
}

function trackOf(p: Participant, source: Track.Source): Track | null {
  const pub = p.getTrackPublication(source);
  if (!pub || pub.isMuted) return null;
  return pub.track ?? null;
}

export type { LocalParticipant, RemoteParticipant };

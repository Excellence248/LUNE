import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { holdAudio, onAppReturn, reviveTrack } from '@/lib/liveAudio';
import { showError, showSuccess } from '@/utils/toast';
import { recordSpace, type SpaceRecorder } from '@/lib/spaces/recorder';
import { createSpaceTransport, type SpaceMessage, type SpaceTransport } from '@/lib/spaces/transport';

/*
 * Audio spaces over the Cloudflare Realtime SFU: every member keeps one WebRTC connection to it. Speakers
 * send their mic there once and the SFU forwards it to each listener, so a host's upload stays the same
 * however big the audience is. The server brokers every SFU call (media.post.ts) and decides who may speak.
 * Presence, hands and host controls still travel over the polling transport (transport.ts).
 * Rooms are ephemeral – a space is "live" while its host is present.
 */

export type SpaceRole = 'host' | 'speaker' | 'listener';
export interface SpaceMember {
  id: string;
  /** Username and display name, both stamped by the server. */
  name: string; display?: string; avatar: string;
  role: SpaceRole; hand: boolean; muted: boolean;
  /** Helps the host run the space. */
  cohost?: boolean;
  /** Their phone paused the app in the background; they keep their place for a few minutes. */
  away?: boolean;
  /** When their hand went up, so the queue is first come, first served. */
  handAt?: number | null;
  /** Set by the server: the member's SFU session, and whether their mic is being sent. */
  media?: { session: string; mic: boolean } | null;
  /** This speaker agreed to be in the recording. */
  recOk?: boolean;
}
export type SpaceStatus = 'connecting' | 'live' | 'ended' | 'error';
export interface LobbySpace {
  id: string; title: string; topic?: string | null; hostId?: string; hostName: string; hostAvatar: string; startedAt: number; listeners: number;
  faces?: { name: string; avatar: string }[];
}
/** The space itself, as the server holds it. */
export interface SpaceInfo { id: string; title: string; topic: string | null; hostId: string; hostName: string; hostAvatar: string; startedAt: number; chat: boolean; requests: boolean; peak: number; recording?: boolean }
/** The host's own recording of this space. */
export type Replay = { state: 'off' | 'starting' | 'on' | 'saving' | 'failed' | 'short' } | { state: 'saved'; id: string };
export interface ChatLine { id: string; from: string; name: string; display?: string; avatar: string; text: string; sending?: boolean }
export interface Reaction { key: number; from: string; emoji: string }
export interface SpaceOptions { chat?: boolean; requests?: boolean }

interface TracksResponse {
  sessionDescription?: RTCSessionDescriptionInit; requiresImmediateRenegotiation?: boolean;
  tracks?: { mid?: string; errorCode?: string; errorDescription?: string }[];
}
/** A speaker's mic this member receives. `mid` is set once the SFU has added it to our connection. */
interface Pulled { session: string; mid?: string; audio?: HTMLAudioElement }
interface Me { id: string; name: string; avatar: string; }
interface Options extends SpaceOptions { host: boolean; title?: string; topic?: string | null; record?: boolean }
interface Controls {
  toggleMute: () => void; raiseHand: () => void; control: (type: string, to?: string) => void; leave: () => void; resume: () => void;
  answerInvite: (accept: boolean) => void; say: (text: string) => void; unsay: (id: string) => void; react: (emoji: string) => void; setOptions: (next: SpaceOptions) => void;
  record: (on: boolean) => void; agree: (yes: boolean) => void;
}

const MIC: MediaStreamConstraints = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };
const CHAT_KEPT = 200;
const REACTION_MS = 2600;
const reason = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);

/** The SFU takes no trickled candidates, so wait (briefly) until they are all in the local description. */
const gathered = (pc: RTCPeerConnection) => new Promise<void>(resolve => {
  if (pc.iceGatheringState === 'complete') return resolve();
  const finish = () => { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', check); resolve(); };
  const check = () => { if (pc.iceGatheringState === 'complete') finish(); };
  const timer = setTimeout(finish, 3000);
  pc.addEventListener('icegatheringstatechange', check);
});

export const useSpaceRoom = (spaceId: string, me: Me | null, { host, title = '', topic = null, chat: chatOn, requests: requestsOn, record: recordFirst }: Options, enabled: boolean) => {
  const [members, setMembers] = useState<SpaceMember[]>([]);
  const [status, setStatus] = useState<SpaceStatus>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<SpaceRole>(host ? 'host' : 'listener');
  const [muted, setMuted] = useState(false);
  const [hand, setHand] = useState(false);
  const [speaking, setSpeaking] = useState<string[]>([]);
  const [roomTitle, setRoomTitle] = useState(title);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const [info, setInfo] = useState<SpaceInfo | null>(null);
  const [offline, setOffline] = useState(false);
  const [invited, setInvited] = useState(false);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [endedAt, setEndedAt] = useState(0);
  const [replay, setReplay] = useState<Replay>({ state: 'off' });
  const [agreed, setAgreed] = useState<boolean | null>(null);

  const controls = useRef<Controls>();
  const meId = me?.id; const meName = me?.name; const meAvatar = me?.avatar;

  useEffect(() => {
    if (!enabled || !meId) return;
    let closed = false;
    let options: SpaceOptions = { chat: chatOn, requests: requestsOn };
    let reactionKey = 0;
    const fading = new Set<ReturnType<typeof setTimeout>>();
    let transport: SpaceTransport | undefined;
    let mic: MediaStream | null = null;
    let myRole: SpaceRole = host ? 'host' : 'listener';
    let myMuted = false, myHand = false, current: SpaceMember[] = [];
    let hostSeen = host;
    let ctx: AudioContext | null = null;
    let recorder: SpaceRecorder | null = null, recorderAsked = false;
    let triedFirst = false;
    let recOk: boolean | null = null; // may our voice be in the host's recording? null: not asked yet
    const levels = new Map<string, () => number>();
    let endTimer: ReturnType<typeof setTimeout> | undefined;

    let pc: RTCPeerConnection | null = null; // our one connection to the SFU
    let micTx: RTCRtpTransceiver | null = null; // our mic on it, while we speak
    const pulled = new Map<string, Pulled>(); // member id -> their mic
    let ops = Promise.resolve(); // the SFU accepts one change per session at a time

    // While a phone holds our microphone back in the background, others see us as muted.
    let micCut = false;
    const held = holdAudio({ title: title || 'Live space', subtitle: 'Lune Spaces', mic: host });
    let heldTitle = title || 'Live space';
    const describe = (name?: string) => { if (name) heldTitle = name; held.update({ title: heldTitle, subtitle: 'Lune Spaces', mic: canSend() }); };

    const canSend = () => myRole !== 'listener';
    // Only what we are doing. Who we are is filled in by the server.
    const meta = () => ({ role: myRole, hand: myHand, muted: myMuted || micCut, recOk: recOk === true });
    const lobbyMeta = () => ({ title, topic, ...options });
    const publish = () => { if (!closed) transport?.track(meta()); };
    const media = <T,>(op: string, body: object = {}) => api<T>(`/api/spaces/${encodeURIComponent(spaceId)}/media`, { method: 'POST', body: { op, ...body } });
    const queue = (job: () => Promise<void>) => { ops = ops.then(job).catch(e => console.warn('space audio', e)); };

    const watch = (id: string, stream: MediaStream) => {
      try {
        ctx ??= new AudioContext();
        const analyser = ctx.createAnalyser(); analyser.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Uint8Array(analyser.fftSize);
        levels.set(id, () => { analyser.getByteTimeDomainData(buf); let s = 0; for (const v of buf) s += (v - 128) ** 2; return Math.sqrt(s / buf.length) / 128; });
      } catch { /* the speaking indicator is cosmetic */ }
    };

    /** The host, and every speaker who said yes. Nobody else's voice is ever in the recording. */
    const mixVoices = () => {
      if (!recorder) return;
      const voices = new Map<string, MediaStream>();
      if (mic) voices.set(meId, mic);
      for (const m of current) {
        const stream = m.recOk && m.role !== 'listener' ? pulled.get(m.id)?.audio?.srcObject : null;
        if (stream) voices.set(m.id, stream as MediaStream);
      }
      recorder.voices(voices);
    };
    const startRecording = async () => {
      if (!host || recorderAsked || closed) return;
      recorderAsked = true;
      setReplay({ state: 'starting' });
      try {
        ctx ??= new AudioContext();
        const mine = await recordSpace(ctx, spaceId, why => { void stopRecording(); showError(why); });
        recorder = mine;
        // The space ended, or recording was switched off again, while it was starting.
        if (closed || !recorderAsked) { await stopRecording(); return; }
        mixVoices();
        setReplay({ state: 'on' });
      } catch (e) {
        recorderAsked = false;
        setReplay({ state: 'off' });
        showError(e instanceof Error ? e.message : 'The recording could not start.');
      }
    };
    const stopRecording = async () => {
      const mine = recorder;
      recorderAsked = false;
      if (!mine) return;
      recorder = null;
      setReplay({ state: 'saving' });
      try {
        const id = await mine.stop();
        setReplay(id ? { state: 'saved', id } : { state: 'short' });
        if (id) showSuccess('Your recording is ready on the Spaces page.'); else showError('The recording was too short to keep.');
      } catch { setReplay({ state: 'failed' }); showError('The end of your recording couldn’t be sent. What arrived will show up on the Spaces page within a few minutes.'); }
    };

    const followMic = (track?: MediaStreamTrack) => {
      if (!track) return;
      track.onmute = () => { micCut = true; publish(); };
      track.onunmute = () => { micCut = false; publish(); };
      // Taken away while we are on screen (a phone call, say): ask for it again.
      track.onended = () => { micCut = true; publish(); if (document.visibilityState === 'visible') void repair(); };
    };

    let repairing = false;
    /** After a spell in the background, puts back whatever the phone stopped: sound, microphone, connection. */
    const repair = async () => {
      if (closed || repairing) return;
      repairing = true;
      try {
        transport?.wake();
        void ctx?.resume().catch(() => undefined);
        pulled.forEach(p => { if (p.audio?.paused) void p.audio.play().then(() => setAudioBlocked(false)).catch(() => setAudioBlocked(true)); });
        const old = mic?.getAudioTracks()[0];
        if (old && canSend()) {
          const wasCut = micCut || old.readyState === 'ended';
          const fresh = await reviveTrack(old, MIC);
          if (closed || !mic) { fresh?.stop(); return; }
          if (fresh) {
            fresh.enabled = !myMuted;
            old.onmute = old.onunmute = old.onended = null;
            mic = new MediaStream([fresh]);
            followMic(fresh); watch(meId, mic); mixVoices();
            await micTx?.sender.replaceTrack(fresh).catch(() => undefined);
          }
          const back = fresh ?? old;
          micCut = back.readyState === 'ended' || back.muted;
          if (micCut) setError('Your microphone was taken by another app. Leave and rejoin to speak again.');
          else if (wasCut) { setError(null); if (!myMuted) showSuccess('Your phone paused your microphone while you were away. It’s back on.'); }
          publish();
        }
        // Give the connection a moment to come back by itself before starting over.
        const conn = pc;
        if (conn && ['disconnected', 'failed', 'closed'].includes(conn.connectionState)) {
          await new Promise(resolve => { setTimeout(resolve, 2500); });
          if (!closed && pc === conn && conn.connectionState !== 'connected') resetMedia();
        }
      } finally { repairing = false; }
    };
    const stopReturn = onAppReturn(() => void repair());

    const acquireMic = async () => {
      if (mic) return true;
      try {
        mic = await navigator.mediaDevices.getUserMedia(MIC);
        followMic(mic.getAudioTracks()[0]);
        mic.getAudioTracks().forEach(t => { t.enabled = !myMuted; });
        watch(meId, mic);
        return true;
      } catch {
        setError('Microphone access was blocked. Allow the microphone in your browser to speak.');
        return false;
      }
    };
    const releaseMic = () => { mic?.getTracks().forEach(t => { t.onended = null; t.stop(); }); micCut = false; mic = null; levels.delete(meId); };

    const silence = (p: Pulled) => { if (p.audio) { p.audio.pause(); p.audio.srcObject = null; } };

    /** Starts over with a new SFU session, e.g. after the network dropped. */
    const resetMedia = () => {
      const old = pc; pc = null; micTx = null;
      pulled.forEach((p, id) => { silence(p); levels.delete(id); });
      pulled.clear();
      old?.close();
      setTimeout(() => { if (!closed) reconcile(); }, 2000);
    };

    const connection = async () => {
      if (pc) return pc;
      const { iceServers } = await media<{ iceServers: RTCIceServer[] }>('connect').catch((e: unknown) => {
        setError(e instanceof ApiError ? e.message : 'Could not connect to the audio service. Check your connection.');
        throw e;
      });
      if (closed) throw new Error('left the space');
      const next = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle' });
      next.ontrack = ({ transceiver, track }) => {
        const entry = [...pulled.entries()].find(([, p]) => p.mid && p.mid === transceiver.mid);
        if (!entry) return;
        const [id, p] = entry;
        // Each renegotiation re-fires ontrack for tracks already playing; re-attaching would glitch the audio.
        if ((p.audio?.srcObject as MediaStream | null)?.getTracks().includes(track)) return;
        const stream = new MediaStream([track]);
        p.audio ??= new Audio();
        p.audio.autoplay = true; p.audio.srcObject = stream; watch(id, stream); mixVoices();
        p.audio.play().then(() => setAudioBlocked(false)).catch(() => setAudioBlocked(true));
      };
      next.onconnectionstatechange = () => { if (next.connectionState === 'failed' && pc === next) resetMedia(); };
      pc = next;
      return next;
    };

    const pushMic = () => queue(async () => {
      const track = mic?.getAudioTracks()[0];
      if (closed || !canSend() || !mic || !track || micTx) return;
      const conn = await connection();
      const tx = conn.addTransceiver(track, { direction: 'sendonly', streams: [mic] });
      micTx = tx;
      try {
        await conn.setLocalDescription(await conn.createOffer());
        await gathered(conn);
        const res = await media<TracksResponse>('push', { sdp: conn.localDescription?.sdp, mid: tx.mid });
        if (!res.sessionDescription || res.tracks?.some(t => t.errorCode)) throw new Error(res.tracks?.[0]?.errorDescription || 'mic not accepted');
        await conn.setRemoteDescription(res.sessionDescription);
      } catch (e) {
        if (micTx === tx) { micTx = null; tx.stop(); }
        setError('Your microphone could not be connected. Leave and rejoin to try again.');
        throw e;
      }
    });

    const stopMic = () => {
      const tx = micTx; micTx = null;
      if (!tx) return;
      const mid = tx.mid;
      queue(async () => { tx.stop(); await media('close', { mic: true, mids: mid ? [mid] : [] }); });
    };

    const pull = (id: string, session: string) => {
      const entry: Pulled = { session };
      pulled.set(id, entry);
      queue(async () => {
        if (closed || pulled.get(id) !== entry) return;
        try {
          const conn = await connection();
          const res = await media<TracksResponse>('pull', { sessions: [session] });
          const track = res.tracks?.[0];
          if (!track?.mid || track.errorCode || !res.sessionDescription) throw new Error(track?.errorDescription || 'speaker not available');
          entry.mid = track.mid; // before the offer is applied, so ontrack can find whose mic it is
          await conn.setRemoteDescription(res.sessionDescription);
          await conn.setLocalDescription(await conn.createAnswer());
          await gathered(conn);
          await media('answer', { sdp: conn.localDescription?.sdp });
          // They stopped speaking while this was in flight.
          if (pulled.get(id) !== entry) await media('close', { mids: [track.mid] });
        } catch (e) {
          if (pulled.get(id) === entry) { pulled.delete(id); setTimeout(reconcile, 3000); } // try again shortly
          throw e;
        }
      });
    };

    const dropPull = (id: string) => {
      const p = pulled.get(id); if (!p) return;
      pulled.delete(id); levels.delete(id); silence(p);
      const mid = p.mid;
      if (mid) queue(async () => { await media('close', { mids: [mid] }); });
    };

    /** Brings our connection in line with who is speaking: send our mic while we may, receive every live mic. */
    const reconcile = () => {
      if (closed) return;
      describe();
      const live = current.filter(m => m.id !== meId && m.role !== 'listener' && m.media?.mic && m.media.session);
      for (const [id, p] of [...pulled]) if (!live.some(m => m.id === id && m.media?.session === p.session)) dropPull(id);
      for (const m of live) if (!pulled.has(m.id) && m.media) pull(m.id, m.media.session);
      if (canSend() && mic && !micTx) pushMic();
    };

    const meter = setInterval(() => {
      const active: string[] = [];
      levels.forEach((read, id) => { if (read() > 0.04 && !(id === meId && myMuted)) active.push(id); });
      setSpeaking(prev => (prev.length === active.length && prev.every(x => active.includes(x)) ? prev : active));
    }, 200);

    const teardown = () => {
      closed = true;
      if (endTimer) clearTimeout(endTimer);
      clearInterval(meter);
      fading.forEach(clearTimeout);
      stopReturn(); held.release();
      pulled.forEach(silence); pulled.clear();
      pc?.close(); pc = null;
      const sound = ctx;
      // The recording's last seconds come out of the same sound system, so that closes after it.
      if (recorder) void stopRecording().finally(() => sound?.close()); else void sound?.close();
      releaseMic();
      transport?.close();
    };
    const endRoom = (message?: string) => {
      if (closed) return;
      teardown();
      if (message) setError(message);
      setEndedAt(Date.now()); setInvited(false); setReactions([]);
      setStatus('ended');
    };

    const onSync = (members: SpaceMember[]) => {
      current = members;
      setMembers(current);
      const h = current.find(m => m.role === 'host');
      if (h) {
        hostSeen = true;
        if (endTimer) { clearTimeout(endTimer); endTimer = undefined; }
        setStatus(s => (s === 'connecting' ? 'live' : s));
      } else if (hostSeen && !host && !endTimer) {
        endTimer = setTimeout(() => endRoom('The host left, so this space has ended.'), 8000);
      }
      reconcile();
      mixVoices();
    };

    const becomeListener = () => {
      myRole = 'listener'; myHand = false; setRole('listener'); setHand(false);
      stopMic(); releaseMic(); publish();
    };

    const becomeSpeaker = async () => {
      // Nobody is put on air without choosing it: a new speaker always starts muted.
      myMuted = true;
      if (!(await acquireMic()) || closed) return;
      mic?.getAudioTracks().forEach(t => { t.enabled = false; });
      myRole = 'speaker'; myHand = false; setRole('speaker'); setHand(false); setMuted(true); setInvited(false);
      publish(); reconcile();
      showSuccess('You’re a speaker. Unmute when you’re ready to talk.');
    };

    const showReaction = (from: string, emoji: string) => {
      const key = ++reactionKey;
      setReactions(list => [...list.slice(-39), { key, from, emoji }]);
      const timer = setTimeout(() => { fading.delete(timer); setReactions(list => list.filter(r => r.key !== key)); }, REACTION_MS);
      fading.add(timer);
    };

    // The server only passes on controls from the host and co-hosts, each limited to what they may do.
    const handleControl = async (p: { type: string; to?: string; id?: string }) => {
      if (closed) return;
      if (p.type === 'unchat') { setChat(list => list.filter(line => line.id !== p.id)); return; }
      if (p.type === 'end' && !host) { endRoom('The host ended this space.'); return; }
      if (p.to !== meId) return;
      if (p.type === 'promote' && myRole === 'listener') {
        // They asked to speak, so bring them up; otherwise it is an invitation they can turn down.
        if (myHand) await becomeSpeaker(); else setInvited(true);
      } else if (p.type === 'demote' && myRole === 'speaker') {
        becomeListener(); showSuccess('You’re back in the audience.');
      } else if (p.type === 'demote') {
        setInvited(false);
      } else if (p.type === 'mute' && myRole !== 'listener') {
        myMuted = true; setMuted(true); mic?.getAudioTracks().forEach(t => { t.enabled = false; }); publish();
      } else if (p.type === 'lower' && myHand) {
        myHand = false; setHand(false); publish();
      } else if (p.type === 'cohost') {
        showSuccess('You’re a co-host now. You can bring people up, mute and remove.');
      }
    };

    controls.current = {
      toggleMute: () => {
        if (myRole === 'listener') return;
        myMuted = !myMuted; setMuted(myMuted);
        mic?.getAudioTracks().forEach(t => { t.enabled = !myMuted; });
        publish();
      },
      raiseHand: () => { if (myRole !== 'listener') return; myHand = !myHand; setHand(myHand); publish(); },
      control: (type, to) => {
        const sent = transport?.send('control', { type }, to);
        // The broadcast leaves first; if it can't, closing the room ends it for everyone a few seconds later.
        if (type === 'end') void sent?.catch(() => undefined).finally(() => endRoom());
        else void sent?.catch(e => showError(reason(e, 'That didn’t go through. Try again.')));
      },
      answerInvite: accept => { setInvited(false); if (accept && myRole === 'listener') void becomeSpeaker(); },
      say: text => {
        const line: ChatLine = { id: crypto.randomUUID(), from: meId, name: meName || '', avatar: meAvatar || '', text, sending: true };
        setChat(list => [...list.slice(1 - CHAT_KEPT), line]);
        void transport?.send('chat', { id: line.id, text }).then(
          () => setChat(list => list.map(l => (l.id === line.id ? { ...l, sending: false } : l))),
          e => { setChat(list => list.filter(l => l.id !== line.id)); showError(reason(e, 'Your message wasn’t sent. Try again.')); });
      },
      unsay: id => {
        setChat(list => list.filter(l => l.id !== id));
        void transport?.send('control', { type: 'unchat', id }).catch(e => showError(reason(e, 'It’s still visible to others. Try again.')));
      },
      react: emoji => { showReaction(meId, emoji); void transport?.send('reaction', { emoji }).catch(() => undefined); },
      setOptions: next => { options = { ...options, ...next }; setInfo(i => i && { ...i, ...next }); publish(); },
      record: on => { if (on) void startRecording(); else void stopRecording(); },
      agree: yes => { recOk = yes; setAgreed(yes); publish(); },
      leave: () => endRoom(),
      resume: () => { pulled.forEach(p => { void p.audio?.play().then(() => setAudioBlocked(false)); }); void ctx?.resume(); },
    };

    (async () => {
      if (host && !(await acquireMic())) { if (!closed) setStatus('error'); return; }
      if (closed) { releaseMic(); return; }
      const onMessage = ({ from, to, event, payload }: SpaceMessage) => {
        if (event === 'control') void handleControl({ type: String(payload.type), to: to ?? undefined, id: payload.id ? String(payload.id) : undefined });
        else if (event === 'reaction') showReaction(from, String(payload.emoji));
        else if (event === 'chat') {
          const { id, text, name, display, avatar } = payload as Record<string, string>;
          setChat(list => (list.some(l => l.id === id) ? list : [...list.slice(1 - CHAT_KEPT), { id, from, name, display, avatar, text }]));
        }
      };
      transport = createSpaceTransport<SpaceMember, SpaceInfo>(spaceId, {
        lobby: host ? lobbyMeta : undefined,
        onRoom: next => { if (next?.title) { setInfo({ ...next, chat: next.chat !== false, requests: next.requests !== false }); setRoomTitle(next.title); describe(next.title); if (recordFirst && !triedFirst) { triedFirst = true; void startRecording(); } } },
        onOffline: setOffline,
        onMembers: onSync,
        onMessage,
        onReady: () => {
          if (!host) endTimer = setTimeout(() => { if (!hostSeen) endRoom('This space is not live right now.'); }, 7000);
        },
        onError: message => { if (!closed) { teardown(); setError(message); setStatus('error'); } },
      });
      publish();
    })();

    return () => { if (!closed) teardown(); controls.current = undefined; };
  // The name, picture and settings are read once: changing them must not drop the connection.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaceId, meId, host, enabled]);

  return {
    members, status, error, role, muted, hand, speaking, roomTitle, audioBlocked, info, offline, invited, chat, reactions, endedAt, replay, agreed,
    record: useCallback((on: boolean) => controls.current?.record(on), []),
    agreeToRecording: useCallback((yes: boolean) => controls.current?.agree(yes), []),
    toggleMute: useCallback(() => controls.current?.toggleMute(), []),
    raiseHand: useCallback(() => controls.current?.raiseHand(), []),
    promote: useCallback((id: string) => controls.current?.control('promote', id), []),
    demote: useCallback((id: string) => controls.current?.control('demote', id), []),
    forceMute: useCallback((id: string) => controls.current?.control('mute', id), []),
    lowerHand: useCallback((id: string) => controls.current?.control('lower', id), []),
    remove: useCallback((id: string) => controls.current?.control('remove', id), []),
    setCohost: useCallback((id: string, on: boolean) => controls.current?.control(on ? 'cohost' : 'uncohost', id), []),
    answerInvite: useCallback((accept: boolean) => controls.current?.answerInvite(accept), []),
    say: useCallback((text: string) => controls.current?.say(text), []),
    unsay: useCallback((id: string) => controls.current?.unsay(id), []),
    react: useCallback((emoji: string) => controls.current?.react(emoji), []),
    setOptions: useCallback((next: SpaceOptions) => controls.current?.setOptions(next), []),
    end: useCallback(() => controls.current?.control('end'), []),
    leave: useCallback(() => controls.current?.leave(), []),
    resumeAudio: useCallback(() => controls.current?.resume(), []),
  };
};

/** Live spaces: those whose host is still polling. Refreshed every few seconds. */
export const useSpacesLobby = () => {
  const [spaces, setSpaces] = useState<LobbySpace[]>([]);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () => api<LobbySpace[]>('/api/spaces').then(
      list => { if (active) { setSpaces(list); setConnected(true); } },
      () => { if (active) setConnected(false); },
    );
    void load();
    const timer = setInterval(load, 5000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  return { spaces, connected };
};

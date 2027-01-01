import { ApiError, api } from '@/lib/api';

/*
 * Records a space in the host's browser: the voices that may be recorded are mixed into one sound, which is sent to the
 * server in pieces while the space runs. Who may be recorded is decided in useSpaceRoom.ts; this only mixes and sends.
 */
const TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const PIECE_MS = 5000;
const PIECE_MAX = 900_000; // the server takes 1 MB at a time
const TRIES = 8;

export const recordingType = () => (typeof MediaRecorder === 'undefined' ? null : TYPES.find(type => MediaRecorder.isTypeSupported(type)) ?? null);

const wait = (ms: number) => new Promise(resolve => { setTimeout(resolve, ms); });
const sendPiece = async (id: string, seq: number, ms: number, body: Blob) => {
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetch(`/api/recordings/${id}/part?seq=${seq}&ms=${ms}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body }).catch(() => null);
    if (res?.ok) return;
    // No connection or a hiccup on the server: this piece waits and goes again. Anything else is a real no.
    if (attempt === TRIES || (res && res.status < 500 && res.status !== 429)) {
      const said = await res?.json().catch(() => null) as { message?: string } | null | undefined;
      throw new ApiError(said?.message || 'The recording could not be sent.', res?.status ?? 0);
    }
    await wait(Math.min(20_000, 1000 * 2 ** attempt));
  }
};

export interface SpaceRecorder {
  startedAt: number;
  /** The voices to mix from now on, by member. */
  voices: (next: Map<string, MediaStream>) => void;
  /** Ends it and sends the rest → the replay's id, or null if there was too little to keep. */
  stop: () => Promise<string | null>;
}

/** `onStopped` fires when it ends by itself: it reached the longest length, or the pieces no longer arrive. */
export const recordSpace = async (ctx: AudioContext, space: string, onStopped: (why: string) => void): Promise<SpaceRecorder> => {
  const type = recordingType();
  if (!type) throw new Error('This browser can’t record. Try Chrome or Safari on a newer phone or computer.');
  await ctx.resume().catch(() => undefined);
  const { id, maxMinutes } = await api<{ id: string; maxMinutes: number }>('/api/recordings', { method: 'POST', body: { space, mime: type.split(';')[0] } });

  const mix = ctx.createMediaStreamDestination();
  // Keeps several people talking at once from crackling.
  const limiter = ctx.createDynamicsCompressor();
  limiter.connect(mix);
  const joined = new Map<string, { stream: MediaStream; source: MediaStreamAudioSourceNode }>();
  const voices: SpaceRecorder['voices'] = next => {
    for (const [who, now] of [...joined]) if (next.get(who) !== now.stream) { now.source.disconnect(); joined.delete(who); }
    for (const [who, stream] of next) if (!joined.has(who)) { const source = ctx.createMediaStreamSource(stream); source.connect(limiter); joined.set(who, { stream, source }); }
  };

  const startedAt = Date.now();
  const recorder = new MediaRecorder(mix.stream, { mimeType: type, audioBitsPerSecond: 32_000 });
  const waiting: { data: Blob; ms: number }[] = [];
  let seq = 0, broken: Error | null = null, sending: Promise<void> | null = null, over = false;

  const drain = async () => {
    while (waiting.length && !broken) {
      // After a dropped connection several pieces may be waiting: send as many together as fit.
      let count = 1, size = waiting[0].data.size;
      while (count < waiting.length && size + waiting[count].data.size <= PIECE_MAX) { size += waiting[count].data.size; count += 1; }
      const batch = waiting.slice(0, count);
      try { await sendPiece(id, seq, batch[count - 1].ms, new Blob(batch.map(item => item.data))); } catch (error) { broken = error as Error; break; }
      waiting.splice(0, count);
      seq += 1;
    }
  };
  const push = () => { sending ??= drain().finally(() => { sending = null; if (broken && !over) onStopped(broken.message); else if (waiting.length && !broken) push(); }); };
  recorder.ondataavailable = event => { if (event.data.size) { waiting.push({ data: event.data, ms: Date.now() - startedAt }); push(); } };
  recorder.start(PIECE_MS);
  const limit = setTimeout(() => { if (!over) onStopped(`Recordings stop after ${maxMinutes} minutes. Your space is still live.`); }, maxMinutes * 60_000);

  const finish = async () => {
    over = true;
    clearTimeout(limit);
    if (recorder.state !== 'inactive') await new Promise<void>(resolve => { recorder.onstop = () => resolve(); recorder.stop(); });
    voices(new Map());
    mix.stream.getTracks().forEach(track => track.stop());
    while (sending) await sending;
    // Even if the last seconds never arrived, what did arrive is kept.
    return (await api<{ id: string | null }>(`/api/recordings/${id}/finish`, { method: 'POST', body: {} })).id;
  };
  let finishing: Promise<string | null> | null = null;
  return { startedAt, voices, stop: () => (finishing ??= finish()) };
};

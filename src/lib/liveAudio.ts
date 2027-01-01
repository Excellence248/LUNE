/*
 * Keeps a live conversation (a space or a call) going when you leave the app, mostly for iPhones, where a web
 * app on the home screen is paused soon after it leaves the screen unless the system sees it playing sound.
 *
 *  - holdAudio() tells the phone this is a live conversation: the right audio session, a title on the lock
 *    screen, and a barely-there sound that plays while nobody talks, so the app isn't paused in a quiet moment.
 *  - onAppReturn() runs when you come back, to repair whatever the phone stopped meanwhile.
 *  - reviveTrack() replaces a microphone or camera the phone took away.
 *
 * iOS has the last word and may still silence the microphone of a web app in the background.
 */

interface AudioSession { type: string }
type Session = MediaSession & { setMicrophoneActive?: (active: boolean) => unknown };
export interface LiveAudio { title: string; subtitle: string; mic: boolean }

const isApplePhone = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Two seconds of 8 kHz mono at the quietest level there is: not heard, but not nothing either. */
export const quietWav = () => {
  const samples = 16_000;
  const view = new DataView(new ArrayBuffer(44 + samples * 2));
  const text = (at: number, value: string) => [...value].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples * 2, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true); view.setUint32(28, 16_000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i += 1) view.setInt16(44 + i * 2, i % 2, true);
  return new Blob([view], { type: 'audio/wav' });
};

export const holdAudio = (first: LiveAudio) => {
  const audioSession = (navigator as Navigator & { audioSession?: AudioSession }).audioSession;
  const media = navigator.mediaSession as Session | undefined;
  let quiet: HTMLAudioElement | null = null;
  let released = false;
  let last = '';
  const play = () => { if (!released) void quiet?.play().catch(() => undefined); };

  const update = ({ title, subtitle, mic }: LiveAudio) => {
    const next = JSON.stringify([title, subtitle, mic]);
    if (released || next === last) return;
    last = next;
    try { if (audioSession) audioSession.type = mic ? 'play-and-record' : 'playback'; } catch { /* not allowed right now */ }
    if (!media) return;
    try {
      media.metadata = new MediaMetadata({ title, artist: subtitle, album: 'Lune', artwork: [{ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }] });
      media.playbackState = 'playing';
    } catch { /* only decoration */ }
  };

  // A live conversation can't be paused, so the lock screen's pause button just keeps it playing.
  const actions: MediaSessionAction[] = ['play', 'pause'];
  for (const action of actions) { try { media?.setActionHandler(action, play); } catch { /* not supported */ } }
  update(first);
  if (isApplePhone()) {
    quiet = new Audio(URL.createObjectURL(quietWav()));
    quiet.loop = true;
    play();
    // Refused without a tap: the next tap starts it.
    document.addEventListener('pointerup', play);
  }
  const stopListening = onAppReturn(play);

  return {
    update,
    release: () => {
      if (released) return;
      released = true;
      stopListening();
      document.removeEventListener('pointerup', play);
      if (quiet) { quiet.pause(); URL.revokeObjectURL(quiet.src); quiet = null; }
      for (const action of actions) { try { media?.setActionHandler(action, null); } catch { /* not supported */ } }
      if (media) { media.metadata = null; media.playbackState = 'none'; }
      try { if (audioSession) audioSession.type = 'auto'; } catch { /* leave it */ }
    },
  };
};

/** Runs when the app is on screen again or the network is back. Returns how to stop. */
export const onAppReturn = (run: () => void) => {
  const visible = () => { if (document.visibilityState === 'visible') run(); };
  document.addEventListener('visibilitychange', visible);
  window.addEventListener('pageshow', visible);
  window.addEventListener('online', visible);
  return () => {
    document.removeEventListener('visibilitychange', visible);
    window.removeEventListener('pageshow', visible);
    window.removeEventListener('online', visible);
  };
};

/**
 * Checks a microphone or camera after a spell away. If the phone ended it, or still hasn't given it back after a
 * moment, asks for a new one. Returns the replacement, or null when the old one is fine (or none could be had).
 */
export const reviveTrack = async (track: MediaStreamTrack, constraints: MediaStreamConstraints): Promise<MediaStreamTrack | null> => {
  if (track.readyState === 'live' && track.muted) await new Promise(resolve => { setTimeout(resolve, 1500); });
  if (track.readyState === 'live' && !track.muted) return null;
  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    const fresh = stream.getTracks().find(t => t.kind === track.kind) ?? null;
    if (fresh) { fresh.enabled = track.enabled; track.stop(); }
    return fresh;
  } catch { return null; }
};

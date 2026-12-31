import { useSyncExternalStore } from 'react';

// The sounds of the conversation: one when a message of the user's is
// accepted, one when the team answers. They are drawn here, as two short
// tones each, so there is no file to load. How loud they are is the
// system's own setting: the conversation only has them on or off.

// Kept in this page's localStorage: a choice for the terminal, not data the
// wallet needs.
const STORAGE_KEY = 'rabby:terminal:support-sound';

const listeners = new Set<() => void>();
/** The choice where storage is blocked: it then lasts until reload. */
let memory: boolean | null = null;

/** On until the user turns them off. */
export const supportSoundOn = () => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return saved !== 'off';
  } catch {
    // Storage is blocked.
  }
  return memory ?? true;
};

export const setSupportSound = (on: boolean) => {
  memory = on;
  try {
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  } catch {
    // The choice still applies until reload.
  }
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  // Another terminal tab turned them on or off.
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
};

export const useSupportSound = () =>
  useSyncExternalStore(subscribe, supportSoundOn);

/** A tone: its pitch in Hz, when it starts and how long it rings, in seconds. */
type Tone = [frequency: number, at: number, length: number];

const TONES: Record<'sent' | 'received', Tone[]> = {
  // A short step up.
  sent: [
    [660, 0, 0.09],
    [880, 0.06, 0.1],
  ],
  // Two notes, the second left to ring.
  received: [
    [880, 0, 0.14],
    [1318.5, 0.12, 0.24],
  ],
};
/** Well under the system's volume: a sign, not an alarm. */
const PEAK = 0.12;
const SILENT = 0.0001;
/** A sound that could only be heard later than this is not played. */
const LATEST_MS = 500;

let context: AudioContext | undefined;

const ring = (audio: AudioContext, tones: Tone[]) => {
  const now = audio.currentTime;
  for (const [frequency, at, length] of tones) {
    const start = now + at;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(SILENT, start);
    gain.gain.exponentialRampToValueAtTime(PEAK, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(SILENT, start + length);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + length + 0.02);
  }
};

/** Plays nothing while the sounds are off, or where the browser has none. */
export const playSupportSound = (kind: keyof typeof TONES) => {
  if (!supportSoundOn()) return;
  try {
    if (!context) context = new AudioContext();
    const audio = context;
    if (audio.state === 'running') {
      ring(audio, TONES[kind]);
      return;
    }
    // A browser keeps a page silent until it was used. Once that is over
    // the moment may have passed, and then nothing is played.
    const asked = Date.now();
    void audio
      .resume()
      .then(() => {
        if (Date.now() - asked < LATEST_MS) ring(audio, TONES[kind]);
      })
      .catch(() => undefined);
  } catch {
    // No sound, and nothing else changes.
  }
};

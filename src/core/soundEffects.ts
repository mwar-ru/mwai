export type SoundCueKind = 'response_done' | 'approval_needed' | 'error';

export interface SoundToneStep {
  freqHz: number;
  durationMs: number;
  delayMs: number;
  gain: number;
  wave: OscillatorType;
}

export function getSoundCueProfile(kind: SoundCueKind): SoundToneStep[] {
  switch (kind) {
    case 'response_done':
      return [
        { freqHz: 587.33, durationMs: 110, delayMs: 0, gain: 0.08, wave: 'sine' },
        { freqHz: 880.0, durationMs: 160, delayMs: 95, gain: 0.075, wave: 'sine' },
      ];
    case 'approval_needed':
      return [
        { freqHz: 523.25, durationMs: 120, delayMs: 0, gain: 0.09, wave: 'triangle' },
        { freqHz: 659.25, durationMs: 120, delayMs: 130, gain: 0.09, wave: 'triangle' },
        { freqHz: 523.25, durationMs: 140, delayMs: 260, gain: 0.07, wave: 'triangle' },
      ];
    case 'error':
      return [
        { freqHz: 330.0, durationMs: 140, delayMs: 0, gain: 0.09, wave: 'sawtooth' },
        { freqHz: 246.94, durationMs: 200, delayMs: 120, gain: 0.08, wave: 'triangle' },
      ];
  }
}

export function shouldPlaySoundCue(
  soundsEnabled: boolean,
  lastPlayedMs: number,
  nowMs: number,
  minIntervalMs = 450,
): boolean {
  if (!soundsEnabled) return false;
  return nowMs - lastPlayedMs >= minIntervalMs;
}

let sharedAudioCtx: AudioContext | null = null;
let lastSoundTimestamp = 0;

export function playUiSound(kind: SoundCueKind, soundsEnabled: boolean, force = false): boolean {
  const now = Date.now();
  if (!force && !shouldPlaySoundCue(soundsEnabled, lastSoundTimestamp, now)) {
    return false;
  }
  if (typeof window === 'undefined') return false;
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return false;

  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtor();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    const baseTime = sharedAudioCtx.currentTime;
    const steps = getSoundCueProfile(kind);

    for (const step of steps) {
      const osc = sharedAudioCtx.createOscillator();
      const gainNode = sharedAudioCtx.createGain();
      osc.type = step.wave;
      osc.frequency.setValueAtTime(step.freqHz, baseTime + step.delayMs / 1000);

      const startSec = baseTime + step.delayMs / 1000;
      const endSec = startSec + step.durationMs / 1000;
      gainNode.gain.setValueAtTime(0.0001, startSec);
      gainNode.gain.exponentialRampToValueAtTime(step.gain, startSec + 0.015);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, endSec);

      osc.connect(gainNode);
      gainNode.connect(sharedAudioCtx.destination);
      osc.start(startSec);
      osc.stop(endSec + 0.02);
    }

    lastSoundTimestamp = now;
    return true;
  } catch {
    return false;
  }
}

export function dispatchDesktopNotification(
  title: string,
  body: string,
  notificationsEnabled: boolean,
): void {
  if (!notificationsEnabled || typeof window === 'undefined') return;
  if (document.visibilityState === 'visible' && document.hasFocus()) return;
  if ('Notification' in window) {
    if (Notification.permission === 'granted') {
      new Notification(title, { body });
    } else if (Notification.permission === 'default') {
      void Notification.requestPermission().then((perm) => {
        if (perm === 'granted') new Notification(title, { body });
      });
    }
  }
}

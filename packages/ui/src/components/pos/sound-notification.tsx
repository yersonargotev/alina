import { useCallback, useRef } from "react";

interface SoundNotificationHook {
  playAlert: () => void;
  playItemReady: () => void;
  playNewOrder: () => void;
}

/**
 * Creates an oscillator-based tone using the Web Audio API.
 * Each call produces a short beep with the given frequency and duration.
 */
const playTone = (
  audioContext: AudioContext,
  frequency: number,
  duration: number,
  type: OscillatorType = "sine"
): void => {
  const oscillator = audioContext.createOscillator();
  const gainNode = audioContext.createGain();

  oscillator.connect(gainNode);
  gainNode.connect(audioContext.destination);

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, audioContext.currentTime);

  gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
  gainNode.gain.exponentialRampToValueAtTime(
    0.001,
    audioContext.currentTime + duration
  );

  oscillator.start(audioContext.currentTime);
  oscillator.stop(audioContext.currentTime + duration);
};

/**
 * Plays a sequence of tones with delays between them.
 */
const playSequence = (
  audioContext: AudioContext,
  notes: Array<{
    delay: number;
    duration: number;
    frequency: number;
    type?: OscillatorType;
  }>
): void => {
  for (const note of notes) {
    setTimeout(() => {
      playTone(audioContext, note.frequency, note.duration, note.type);
    }, note.delay * 1000);
  }
};

/**
 * Hook that provides sound notification functions using Web Audio API.
 * Generates tones without external sound files.
 *
 * Returns only `playNewOrder()`, `playItemReady()`, `playAlert()`.
 * Sound gating is handled by the caller (NotificationProvider reads admin config).
 */
export const useSoundNotification = (): SoundNotificationHook => {
  const audioContextRef = useRef<AudioContext | null>(null);

  const getAudioContext = useCallback((): AudioContext => {
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }

    if (audioContextRef.current.state === "suspended") {
      audioContextRef.current.resume();
    }

    return audioContextRef.current;
  }, []);

  const playNewOrder = useCallback(() => {
    const ctx = getAudioContext();
    playSequence(ctx, [
      { frequency: 523.25, duration: 0.15, delay: 0 },
      { frequency: 659.25, duration: 0.15, delay: 0.15 },
      { frequency: 783.99, duration: 0.25, delay: 0.3 },
    ]);
  }, [getAudioContext]);

  const playItemReady = useCallback(() => {
    const ctx = getAudioContext();
    playSequence(ctx, [
      { frequency: 880, duration: 0.1, delay: 0 },
      { frequency: 880, duration: 0.15, delay: 0.15 },
    ]);
  }, [getAudioContext]);

  const playAlert = useCallback(() => {
    const ctx = getAudioContext();
    playSequence(ctx, [
      { frequency: 440, duration: 0.2, delay: 0, type: "square" },
      { frequency: 440, duration: 0.2, delay: 0.3, type: "square" },
      { frequency: 440, duration: 0.2, delay: 0.6, type: "square" },
    ]);
  }, [getAudioContext]);

  return {
    playAlert,
    playItemReady,
    playNewOrder,
  };
};

export type { SoundNotificationHook };

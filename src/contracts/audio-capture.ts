import type { AudioClip, Unsubscribe } from './common.js';

/** Interleaved PCM chunk as delivered by the platform. */
export interface RawChunk {
  samples: Float32Array;
  sampleRate: number;
  channels: number;
}

/** Microphone provided by the app shell (renderer getUserMedia via IPC); faked in tests. */
export interface MicrophoneSource {
  open(onChunk: (chunk: RawChunk) => void): Promise<{ close(): Promise<void> }>;
}

export interface Recorder {
  /** Throws Error if already recording. */
  start(): Promise<void>;
  /** Closes the mic and returns mono 16 kHz audio. Throws Error if not recording. */
  stop(): Promise<AudioClip>;
  isRecording(): boolean;
  /** RMS level (0..1) of each incoming chunk after downmix, while recording. */
  onLevel(listener: (rms: number) => void): Unsubscribe;
}

export const TARGET_SAMPLE_RATE = 16000;

/**
 * Downmixes (channel average) and resamples (linear interpolation) to 16 kHz mono.
 * Audio beyond maxDurationSec (default 120) is dropped.
 */
export type CreateRecorder = (opts: { mic: MicrophoneSource; maxDurationSec?: number }) => Recorder;

/** Encodes a clip as a 16-bit little-endian PCM mono RIFF/WAVE file (44-byte header). Samples are clamped to [-1, 1]. */
export type EncodeWav = (clip: AudioClip) => Uint8Array;

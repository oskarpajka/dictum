import type { AudioClip } from './common.js';

export interface VadOptions {
  /** Frame RMS at or above this is speech. Default 0.01. */
  threshold?: number;
  /** Frame length in ms. Default 20. */
  frameMs?: number;
  /** Audio kept before the first and after the last speech frame, in ms. Default 200. */
  padMs?: number;
}

/** Removes leading/trailing silence. Returns a new clip (same sampleRate); empty samples if no speech. Input is not mutated. */
export type TrimSilence = (clip: AudioClip, opts?: VadOptions) => AudioClip;

/** True when no frame reaches the threshold (also true for an empty clip). */
export type IsSilent = (clip: AudioClip, opts?: VadOptions) => boolean;

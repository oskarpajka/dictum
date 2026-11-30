// Energy-based silence trimming. Contract: src/contracts/vad.ts
import type { AudioClip } from '../../contracts/common.js';
import type { IsSilent, TrimSilence, VadOptions } from '../../contracts/vad.js';

const DEFAULT_THRESHOLD = 0.01;
const DEFAULT_FRAME_MS = 20;
const DEFAULT_PAD_MS = 200;

/** RMS of the samples in [start, end). */
function frameRms(samples: Float32Array, start: number, end: number): number {
  let sum = 0;
  for (const s of samples.subarray(start, end)) sum += s * s;
  return Math.sqrt(sum / (end - start));
}

function frameLength(clip: AudioClip, opts?: VadOptions): number {
  const frameMs = opts?.frameMs ?? DEFAULT_FRAME_MS;
  return Math.max(1, Math.round((clip.sampleRate * frameMs) / 1000));
}

/** [first, last] indices of frames whose RMS reaches the threshold, or null when there is none. */
function speechFrameRange(clip: AudioClip, opts?: VadOptions): [number, number] | null {
  const threshold = opts?.threshold ?? DEFAULT_THRESHOLD;
  const frameLen = frameLength(clip, opts);
  const total = clip.samples.length;
  let first = -1;
  let last = -1;
  for (let f = 0; f * frameLen < total; f++) {
    const start = f * frameLen;
    if (frameRms(clip.samples, start, Math.min(start + frameLen, total)) >= threshold) {
      if (first === -1) first = f;
      last = f;
    }
  }
  return first === -1 ? null : [first, last];
}

export const trimSilence: TrimSilence = (clip, opts) => {
  const range = speechFrameRange(clip, opts);
  if (range === null || clip.samples.length === 0) {
    return { samples: new Float32Array(0), sampleRate: clip.sampleRate };
  }
  const frameLen = frameLength(clip, opts);
  const pad = Math.round((clip.sampleRate * (opts?.padMs ?? DEFAULT_PAD_MS)) / 1000);
  const start = Math.max(0, range[0] * frameLen - pad);
  const end = Math.min(clip.samples.length, (range[1] + 1) * frameLen + pad);
  return { samples: clip.samples.slice(start, end), sampleRate: clip.sampleRate };
};

export const isSilent: IsSilent = (clip, opts) => speechFrameRange(clip, opts) === null;

import type { AudioClip } from '../../contracts/common.js';
import type {
  CreateRecorder,
  EncodeWav,
  RawChunk,
  Recorder,
} from '../../contracts/audio-capture.js';
import { TARGET_SAMPLE_RATE } from '../../contracts/audio-capture.js';

const DEFAULT_MAX_DURATION_SEC = 120;

/** Averages interleaved channels into mono. A mono chunk is returned unchanged. */
function downmix(chunk: RawChunk): Float32Array {
  const { samples, channels } = chunk;
  if (channels === 1) return samples;
  const frames = Math.floor(samples.length / channels);
  const mono = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += samples[f * channels + c] ?? 0;
    mono[f] = sum / channels;
  }
  return mono;
}

/** Root mean square of a chunk, used for the level meter. */
function rms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSquares = 0;
  for (const s of samples) sumSquares += s * s;
  return Math.sqrt(sumSquares / samples.length);
}

function mergeChunks(chunks: readonly Float32Array[]): Float32Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/** Linear interpolation resampling to the target rate. */
function resample(samples: Float32Array, sampleRate: number): Float32Array {
  if (sampleRate === TARGET_SAMPLE_RATE) return samples;
  const ratio = sampleRate / TARGET_SAMPLE_RATE;
  const outLength = Math.max(0, Math.round(samples.length / ratio));
  const out = new Float32Array(outLength);
  const last = samples.length - 1;
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const i0 = Math.min(Math.floor(pos), last);
    const i1 = Math.min(i0 + 1, last);
    const a = samples[i0] ?? 0;
    const b = samples[i1] ?? 0;
    out[i] = a + (b - a) * (pos - i0);
  }
  return out;
}

export const createRecorder: CreateRecorder = ({ mic, maxDurationSec = DEFAULT_MAX_DURATION_SEC }) => {
  const maxSamples = Math.round(maxDurationSec * TARGET_SAMPLE_RATE);
  const levelListeners = new Set<(rms: number) => void>();

  let recording = false;
  let close: (() => Promise<void>) | null = null;
  let sampleRate = 0;
  let monoChunks: Float32Array[] = [];

  const onChunk = (chunk: RawChunk): void => {
    if (!recording) return;
    if (sampleRate === 0) sampleRate = chunk.sampleRate;
    const mono = downmix(chunk);
    monoChunks.push(mono);
    const level = rms(mono);
    for (const listener of levelListeners) listener(level);
  };

  const recorder: Recorder = {
    async start(): Promise<void> {
      if (recording) throw new Error('Recorder already started');
      recording = true;
      monoChunks = [];
      sampleRate = 0;
      try {
        const handle = await mic.open(onChunk);
        close = handle.close;
      } catch (err) {
        recording = false;
        throw err;
      }
    },

    async stop(): Promise<AudioClip> {
      if (!recording) throw new Error('Recorder not started');
      recording = false;
      const closeMic = close;
      close = null;
      await closeMic?.();

      const mono = resample(mergeChunks(monoChunks), sampleRate);
      const samples = mono.length > maxSamples ? mono.slice(0, maxSamples) : mono;
      monoChunks = [];
      return { samples, sampleRate: TARGET_SAMPLE_RATE };
    },

    isRecording(): boolean {
      return recording;
    },

    onLevel(listener: (rms: number) => void): () => void {
      levelListeners.add(listener);
      return () => levelListeners.delete(listener);
    },
  };
  return recorder;
};

export const encodeWav: EncodeWav = (clip) => {
  const { samples, sampleRate } = clip;
  const dataLength = samples.length * 2;
  const wav = new Uint8Array(44 + dataLength);
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);

  const writeText = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };

  writeText(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true); // size of the fmt chunk
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeText(36, 'data');
  view.setUint32(40, dataLength, true);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }
  return wav;
};

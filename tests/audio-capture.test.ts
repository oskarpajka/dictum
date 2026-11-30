import { describe, it, expect, vi } from 'vitest';
import { createRecorder, encodeWav } from '../src/modules/audio-capture/index.js';
import type { MicrophoneSource, RawChunk } from '../src/contracts/audio-capture.js';

function fakeMic() {
  let push: ((c: RawChunk) => void) | null = null;
  const close = vi.fn(async () => { push = null; });
  const mic: MicrophoneSource = { async open(fn) { push = fn; return { close }; } };
  return { mic, close, emit: (c: RawChunk) => push?.(c) };
}

describe('recorder', () => {
  it('records 16 kHz mono as-is', async () => {
    const f = fakeMic();
    const r = createRecorder({ mic: f.mic });
    await r.start();
    expect(r.isRecording()).toBe(true);
    f.emit({ samples: new Float32Array([0.1, 0.2]), sampleRate: 16000, channels: 1 });
    f.emit({ samples: new Float32Array([0.3]), sampleRate: 16000, channels: 1 });
    const clip = await r.stop();
    expect(clip.sampleRate).toBe(16000);
    expect(Array.from(clip.samples)).toEqual([0.1, 0.2, 0.3].map(Math.fround));
    expect(r.isRecording()).toBe(false);
    expect(f.close).toHaveBeenCalledTimes(1);
  });

  it('downmixes stereo by averaging channels', async () => {
    const f = fakeMic();
    const r = createRecorder({ mic: f.mic });
    await r.start();
    f.emit({ samples: new Float32Array([0.2, 0.4, -1, 1]), sampleRate: 16000, channels: 2 });
    const clip = await r.stop();
    expect(clip.samples.length).toBe(2);
    expect(clip.samples[0]).toBeCloseTo(0.3);
    expect(clip.samples[1]).toBeCloseTo(0);
  });

  it('resamples 48 kHz to 16 kHz (1 s in => ~1 s out, signal preserved)', async () => {
    const f = fakeMic();
    const r = createRecorder({ mic: f.mic });
    await r.start();
    const n = 48000;
    const s = new Float32Array(n);
    for (let i = 0; i < n; i++) s[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48000);
    f.emit({ samples: s.subarray(0, 24000), sampleRate: 48000, channels: 1 });
    f.emit({ samples: s.subarray(24000), sampleRate: 48000, channels: 1 });
    const clip = await r.stop();
    expect(Math.abs(clip.samples.length - 16000)).toBeLessThanOrEqual(2);
    const peak = clip.samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak).toBeGreaterThan(0.45);
    expect(peak).toBeLessThanOrEqual(0.5001);
  });

  it('caps duration at maxDurationSec', async () => {
    const f = fakeMic();
    const r = createRecorder({ mic: f.mic, maxDurationSec: 1 });
    await r.start();
    for (let i = 0; i < 3; i++) f.emit({ samples: new Float32Array(16000).fill(0.1), sampleRate: 16000, channels: 1 });
    expect((await r.stop()).samples.length).toBe(16000);
  });

  it('throws on double start and on stop without start', async () => {
    const f = fakeMic();
    const r = createRecorder({ mic: f.mic });
    await expect(r.stop()).rejects.toThrow();
    await r.start();
    await expect(r.start()).rejects.toThrow();
  });

  it('reports RMS levels while recording', async () => {
    const f = fakeMic();
    const r = createRecorder({ mic: f.mic });
    const levels: number[] = [];
    r.onLevel((v) => levels.push(v));
    await r.start();
    f.emit({ samples: new Float32Array([0.5, -0.5, 0.5, -0.5]), sampleRate: 16000, channels: 1 });
    await r.stop();
    expect(levels).toHaveLength(1);
    expect(levels[0]).toBeCloseTo(0.5);
  });

  it('starts fresh on each recording', async () => {
    const f = fakeMic();
    const r = createRecorder({ mic: f.mic });
    await r.start(); f.emit({ samples: new Float32Array([0.1]), sampleRate: 16000, channels: 1 }); await r.stop();
    await r.start(); f.emit({ samples: new Float32Array([0.2]), sampleRate: 16000, channels: 1 });
    expect((await r.stop()).samples.length).toBe(1);
  });
});

describe('encodeWav', () => {
  it('writes a valid 16-bit PCM mono WAV with clamping', () => {
    const wav = encodeWav({ samples: new Float32Array([0, 1, -1, 2, -2]), sampleRate: 16000 });
    expect(wav.length).toBe(44 + 10);
    const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const str = (o: number) => String.fromCharCode(...wav.subarray(o, o + 4));
    expect(str(0)).toBe('RIFF');
    expect(v.getUint32(4, true)).toBe(36 + 10);
    expect(str(8)).toBe('WAVE');
    expect(str(12)).toBe('fmt ');
    expect(v.getUint16(20, true)).toBe(1);
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getUint32(28, true)).toBe(32000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(str(36)).toBe('data');
    expect(v.getUint32(40, true)).toBe(10);
    expect(v.getInt16(44, true)).toBe(0);
    expect(v.getInt16(46, true)).toBe(32767);
    expect(v.getInt16(48, true)).toBeLessThanOrEqual(-32767);
    expect(v.getInt16(50, true)).toBe(32767);
    expect(v.getInt16(52, true)).toBeLessThanOrEqual(-32767);
  });
});

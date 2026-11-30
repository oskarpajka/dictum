import { describe, it, expect } from 'vitest';
import { trimSilence, isSilent } from '../src/modules/vad/index.js';

const SR = 16000;
function clip(parts: Array<[seconds: number, amp: number]>) {
  const total = parts.reduce((n, [s]) => n + Math.round(s * SR), 0);
  const out = new Float32Array(total);
  let o = 0;
  for (const [s, amp] of parts) {
    const n = Math.round(s * SR);
    for (let i = 0; i < n; i++) out[o + i] = amp * Math.sin((2 * Math.PI * 300 * i) / SR);
    o += n;
  }
  return { samples: out, sampleRate: SR };
}

describe('vad', () => {
  it('trims leading and trailing silence keeping padding', () => {
    const c = clip([[1, 0], [0.5, 0.3], [1, 0]]);
    const t = trimSilence(c);
    expect(t.sampleRate).toBe(SR);
    const sec = t.samples.length / SR;
    expect(sec).toBeGreaterThanOrEqual(0.5 + 0.4 - 0.05);
    expect(sec).toBeLessThanOrEqual(0.5 + 0.4 + 0.05);
  });

  it('honours padMs and threshold options', () => {
    const c = clip([[1, 0], [0.5, 0.3], [1, 0]]);
    expect(trimSilence(c, { padMs: 0 }).samples.length / SR).toBeCloseTo(0.5, 1);
    expect(trimSilence(c, { threshold: 0.5 }).samples.length).toBe(0);
  });

  it('does not over-pad beyond clip boundaries', () => {
    const c = clip([[0.05, 0], [0.5, 0.3]]);
    expect(trimSilence(c).samples.length).toBe(c.samples.length);
  });

  it('keeps internal pauses', () => {
    const c = clip([[0.5, 0.3], [1, 0], [0.5, 0.3]]);
    expect(trimSilence(c, { padMs: 0 }).samples.length / SR).toBeCloseTo(2, 1);
  });

  it('returns empty for silence and treats low noise as silence', () => {
    expect(trimSilence(clip([[1, 0]])).samples.length).toBe(0);
    expect(isSilent(clip([[1, 0.005]]))).toBe(true);
    expect(isSilent({ samples: new Float32Array(0), sampleRate: SR })).toBe(true);
    expect(isSilent(clip([[1, 0], [0.1, 0.3]]))).toBe(false);
  });

  it('does not mutate input', () => {
    const c = clip([[0.5, 0], [0.5, 0.3]]);
    const copy = Float32Array.from(c.samples);
    trimSilence(c);
    expect(c.samples).toEqual(copy);
  });
});

import { describe, it, expect } from 'vitest';
import { createModelPicker } from '../src/modules/model-picker/index.js';

const GiB = 1024 ** 3;
const REQUIRED = ['tiny', 'tiny.en', 'base', 'base.en', 'small', 'small.en', 'medium', 'medium.en', 'large-v3-turbo'];

describe('model-picker', () => {
  const p = createModelPicker();

  it('lists the required catalog, smallest first, with well-formed entries', () => {
    const list = p.list();
    expect(list.map((m) => m.id)).toEqual(expect.arrayContaining(REQUIRED));
    for (let i = 1; i < list.length; i++) expect(list[i]!.sizeBytes).toBeGreaterThanOrEqual(list[i - 1]!.sizeBytes);
    for (const m of list) {
      expect(m.fileName).toBe(`ggml-${m.id}.bin`);
      expect(m.url).toBe(`https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${m.id}.bin`);
      expect(m.multilingual).toBe(!m.id.endsWith('.en'));
      expect(m.sizeBytes).toBeGreaterThan(10_000_000);
      if (m.sha256 !== null) expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('get returns by id and throws for unknown ids', () => {
    expect(p.get('small').id).toBe('small');
    expect(() => p.get('gigantic')).toThrow();
  });

  it('filters by language', () => {
    expect(p.forLanguage('pl').every((m) => m.multilingual)).toBe(true);
    expect(p.forLanguage('auto').map((m) => m.id)).not.toContain('base.en');
    expect(p.forLanguage('en').length).toBe(p.list().length);
  });

  it('recommends by machine and language', () => {
    expect(p.recommend({ totalMemBytes: 2 * GiB, cpuCores: 4 }, 'auto').id).toBe('base');
    expect(p.recommend({ totalMemBytes: 2 * GiB, cpuCores: 4 }, 'en').id).toBe('base.en');
    expect(p.recommend({ totalMemBytes: 6 * GiB, cpuCores: 16 }, 'pl').id).toBe('small');
    expect(p.recommend({ totalMemBytes: 16 * GiB, cpuCores: 4 }, 'en').id).toBe('small.en');
    expect(p.recommend({ totalMemBytes: 16 * GiB, cpuCores: 8 }, 'pl').id).toBe('large-v3-turbo');
    expect(p.recommend({ totalMemBytes: 16 * GiB, cpuCores: 8 }, 'en').id).toBe('large-v3-turbo');
  });

  it('returns copies so callers cannot corrupt the catalog', () => {
    p.list()[0]!.id = 'hacked';
    expect(p.list()[0]!.id).not.toBe('hacked');
  });
});

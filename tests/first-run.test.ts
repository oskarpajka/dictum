import { describe, it, expect, vi } from 'vitest';
import { runFirstRun, needsFirstRun } from '../src/modules/first-run/index.js';
import type { FirstRunAnswer, FirstRunDeps, FirstRunStep, MicStatus } from '../src/contracts/first-run.js';
import { DEFAULT_CONFIG } from '../src/contracts/config-store.js';
import type { ModelInfo } from '../src/contracts/model-picker.js';

const m = (id: string): ModelInfo => ({ id, fileName: `ggml-${id}.bin`, url: `u/${id}`, sizeBytes: 1e8, sha256: null, multilingual: true });
const models = [m('base'), m('small')];

function setup(answers: FirstRunAnswer[], o: { mic?: MicStatus[]; requestMic?: MicStatus; downloadFails?: number } = {}) {
  const prompted: FirstRunStep[] = [];
  const shown: FirstRunStep[] = [];
  const queue = [...answers];
  const mic = [...(o.mic ?? ['granted'])];
  let fails = o.downloadFails ?? 0;
  const deps: FirstRunDeps = {
    ui: {
      prompt: async (s) => { prompted.push(s); const a = queue.shift(); if (!a) throw new Error(`no answer for ${s.kind}`); return a; },
      show: (s) => { shown.push(s); },
    },
    config: { get: () => ({ ...DEFAULT_CONFIG }), update: vi.fn(async (p) => ({ ...DEFAULT_CONFIG, ...p })) },
    checkMic: vi.fn(async () => mic.shift() ?? 'granted'),
    requestMic: vi.fn(async () => o.requestMic ?? 'granted'),
    models,
    recommendedId: 'base',
    downloadModel: vi.fn(async (_m, onProgress) => {
      if (fails-- > 0) throw new Error('network down');
      onProgress(1, 2); onProgress(2, 2);
    }),
  };
  return { deps, prompted, shown, kinds: () => prompted.map((s) => s.kind) };
}
const next: FirstRunAnswer = { action: 'next' };

describe('first-run', () => {
  it('needsFirstRun follows the flag', () => {
    expect(needsFirstRun({ ...DEFAULT_CONFIG, firstRunComplete: false })).toBe(true);
    expect(needsFirstRun({ ...DEFAULT_CONFIG, firstRunComplete: true })).toBe(false);
  });

  it('happy path with defaults', async () => {
    const s = setup([next, next, next]);
    expect(await runFirstRun(s.deps)).toEqual({ completed: true });
    expect(s.kinds()).toEqual(['welcome', 'model', 'hotkey']);
    expect(s.prompted[1]).toEqual({ kind: 'model', options: models, recommendedId: 'base' });
    expect(s.prompted[2]).toEqual({ kind: 'hotkey', current: DEFAULT_CONFIG.hotkey });
    expect(s.shown.filter((x) => x.kind === 'downloading')).toEqual([
      { kind: 'downloading', modelId: 'base', received: 1, total: 2 },
      { kind: 'downloading', modelId: 'base', received: 2, total: 2 },
    ]);
    expect(s.shown.at(-1)).toEqual({ kind: 'done' });
    expect(s.deps.config.update).toHaveBeenCalledTimes(1);
    expect(s.deps.config.update).toHaveBeenCalledWith({ modelId: 'base', hotkey: DEFAULT_CONFIG.hotkey, firstRunComplete: true });
  });

  it('custom model and hotkey; unknown model id re-prompts', async () => {
    const s = setup([next, { action: 'select', modelId: 'nope' }, { action: 'select', modelId: 'small' }, { action: 'setHotkey', hotkey: 'F9' }]);
    await runFirstRun(s.deps);
    expect(s.kinds()).toEqual(['welcome', 'model', 'model', 'hotkey']);
    expect(s.deps.config.update).toHaveBeenCalledWith({ modelId: 'small', hotkey: 'F9', firstRunComplete: true });
    expect(vi.mocked(s.deps.downloadModel).mock.calls[0]![0].id).toBe('small');
  });

  it('requests mic permission when status is prompt', async () => {
    const s = setup([next, next, next], { mic: ['prompt'], requestMic: 'granted' });
    await runFirstRun(s.deps);
    expect(s.deps.requestMic).toHaveBeenCalledTimes(1);
    expect(s.kinds()).not.toContain('microphone');
  });

  it('denied mic: retry rechecks, next continues', async () => {
    const s = setup([next, { action: 'retry' }, next, next, next], { mic: ['denied', 'denied'] });
    expect(await runFirstRun(s.deps)).toEqual({ completed: true });
    expect(s.kinds()).toEqual(['welcome', 'microphone', 'microphone', 'model', 'hotkey']);
    expect(s.prompted[1]).toEqual({ kind: 'microphone', status: 'denied' });
    expect(s.deps.checkMic).toHaveBeenCalledTimes(2);
  });

  it('download failure: retry, then back to model selection', async () => {
    const s = setup([next, next, { action: 'retry' }, next, { action: 'select', modelId: 'small' }, next], { downloadFails: 2 });
    await runFirstRun(s.deps);
    expect(s.kinds()).toEqual(['welcome', 'model', 'download-failed', 'download-failed', 'model', 'hotkey']);
    expect(s.prompted[2]).toEqual({ kind: 'download-failed', modelId: 'base', message: 'network down' });
    expect(s.deps.downloadModel).toHaveBeenCalledTimes(3);
    expect(s.deps.config.update).toHaveBeenCalledWith(expect.objectContaining({ modelId: 'small' }));
  });

  it('cancel anywhere writes nothing', async () => {
    for (let i = 0; i < 3; i++) {
      const answers: FirstRunAnswer[] = [next, next, next];
      answers[i] = { action: 'cancel' };
      const s = setup(answers);
      expect(await runFirstRun(s.deps)).toEqual({ completed: false });
      expect(s.deps.config.update).not.toHaveBeenCalled();
    }
  });
});

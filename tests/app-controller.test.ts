import { describe, it, expect, vi } from 'vitest';
import { createAppController } from '../src/modules/app-controller/index.js';
import type { ControllerDeps, ControllerEvent } from '../src/contracts/app-controller.js';
import { DEFAULT_CONFIG, type DictumConfig } from '../src/contracts/config-store.js';
import type { AudioClip } from '../src/contracts/common.js';

const SR = 16000;
const loud = (sec: number): AudioClip => ({ samples: new Float32Array(Math.round(sec * SR)).fill(0.3), sampleRate: SR });

function setup(o: { clip?: AudioClip; text?: string; transcribeError?: Error; config?: Partial<DictumConfig>; silent?: boolean } = {}) {
  let press = () => {}; let release = () => {};
  let recording = false;
  const deps: ControllerDeps = {
    hotkey: {
      onPress: (l) => { press = l; return () => { press = () => {}; }; },
      onRelease: (l) => { release = l; return () => { release = () => {}; }; },
      start: vi.fn(), stop: vi.fn(),
    },
    recorder: {
      start: vi.fn(async () => { recording = true; }),
      stop: vi.fn(async () => { recording = false; return o.clip ?? loud(1); }),
      isRecording: () => recording,
    },
    trimSilence: vi.fn((c: AudioClip) => c),
    isSilent: vi.fn(() => o.silent ?? false),
    encodeWav: vi.fn(() => new Uint8Array([1, 2])),
    transcribe: vi.fn(async () => { if (o.transcribeError) throw o.transcribeError; return o.text ?? 'hello world'; }),
    postprocess: vi.fn((t: string) => t.trim()),
    inject: vi.fn(async () => {}),
    getConfig: () => ({ ...DEFAULT_CONFIG, ...o.config }),
    setTrayState: vi.fn(),
  };
  const c = createAppController(deps);
  const events: ControllerEvent[] = [];
  c.onEvent((e) => events.push(e));
  c.start();
  const cycle = async () => { press(); await Promise.resolve(); await c.idle(); release(); await c.idle(); };
  return { deps, c, events, cycle, press: () => press(), release: () => release() };
}
const states = (ev: ControllerEvent[]) => ev.filter((e) => e.type === 'state').map((e) => (e as { state: string }).state);

describe('app-controller', () => {
  it('starts the hotkey listener and runs the full pipeline', async () => {
    const s = setup({ config: { language: 'pl', injectMethod: 'type' } });
    expect(s.deps.hotkey.start).toHaveBeenCalled();
    await s.cycle();
    expect(s.deps.transcribe).toHaveBeenCalledWith(new Uint8Array([1, 2]), 'pl');
    expect(s.deps.postprocess).toHaveBeenCalledWith('hello world', 'pl');
    expect(s.deps.inject).toHaveBeenCalledWith('hello world', 'type');
    expect(s.events).toContainEqual({ type: 'transcribed', text: 'hello world' });
    expect(states(s.events)).toEqual(['recording', 'transcribing', 'idle']);
    expect(vi.mocked(s.deps.setTrayState).mock.calls.map((c) => c[0])).toEqual(['recording', 'transcribing', 'idle']);
    expect(s.c.getState()).toBe('idle');
  });

  it('trims silence only when enabled', async () => {
    const a = setup(); await a.cycle();
    expect(a.deps.trimSilence).toHaveBeenCalledTimes(1);
    const b = setup({ config: { trimSilence: false } }); await b.cycle();
    expect(b.deps.trimSilence).not.toHaveBeenCalled();
  });

  it('discards too-short, silent and empty results without injecting', async () => {
    for (const [o, reason] of [[{ clip: loud(0.1) }, 'too-short'], [{ silent: true }, 'silent'], [{ text: '   ' }, 'empty']] as const) {
      const s = setup(o);
      await s.cycle();
      expect(s.deps.inject).not.toHaveBeenCalled();
      expect(s.events).toContainEqual({ type: 'discarded', reason });
      expect(s.c.getState()).toBe('idle');
    }
  });

  it('reports errors and recovers on the next press', async () => {
    const s = setup({ transcribeError: new Error('whisper died') });
    await s.cycle();
    expect(s.c.getState()).toBe('error');
    expect(s.events.some((e) => e.type === 'error' && e.error.message === 'whisper died')).toBe(true);
    await s.cycle();
    expect(s.deps.recorder.start).toHaveBeenCalledTimes(2);
  });

  it('ignores presses while transcribing', async () => {
    const s = setup();
    let finish: (t: string) => void = () => {};
    vi.mocked(s.deps.transcribe).mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    s.press(); await s.c.idle(); s.release();
    await new Promise((r) => setTimeout(r, 0));
    expect(s.c.getState()).toBe('transcribing');
    s.press();
    expect(s.deps.recorder.start).toHaveBeenCalledTimes(1);
    finish('done'); await s.c.idle();
    expect(s.deps.inject).toHaveBeenCalledWith('done', 'paste');
  });

  it('pause ignores presses and discards an in-flight recording', async () => {
    const s = setup();
    s.c.setPaused(true);
    expect(s.c.getState()).toBe('paused');
    s.press(); await s.c.idle();
    expect(s.deps.recorder.start).not.toHaveBeenCalled();
    s.c.setPaused(false);
    expect(s.c.getState()).toBe('idle');
    s.press(); await s.c.idle();
    s.c.setPaused(true); await s.c.idle();
    s.release(); await s.c.idle();
    expect(s.deps.recorder.stop).toHaveBeenCalledTimes(1);
    expect(s.deps.transcribe).not.toHaveBeenCalled();
  });

  it('stop stops the hotkey listener', () => {
    const s = setup();
    s.c.stop();
    expect(s.deps.hotkey.stop).toHaveBeenCalled();
  });
});

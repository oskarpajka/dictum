import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build, FLAGS } from './helpers/electron.js';

describe('recording overlay', () => {
  beforeAll(() => build(), 120_000);

  it('ships the overlay page', () => {
    expect(existsSync('renderer/overlay.html')).toBe(true);
    expect(existsSync('renderer/overlay.js')).toBe(true);
  });

  it('shows a non-focusable always-on-top overlay while recording and hides it afterwards', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dictum-ov-'));
    const report = join(dir, 'report.json');
    const r = spawnSync('xvfb-run', ['-a', resolve('node_modules/.bin/electron'), '.', ...FLAGS, `--user-data-dir=${dir}`, `--smoke-report=${report}`, '--smoke-dictation'],
      { encoding: 'utf8', timeout: 90_000 });
    expect(r.status, r.stderr).toBe(0);
    const rep = JSON.parse(readFileSync(report, 'utf8'));
    expect(rep.micSamples).toBeGreaterThanOrEqual(8000);
    const d = rep.dictation;
    expect(d.states[0]).toBe('recording');
    expect(['idle', 'error']).toContain(d.states.at(-1));
    expect(d.overlayShownWhileRecording).toBe(true);
    expect(d.overlayHiddenAfter).toBe(true);
    expect(d.overlayLevels.length).toBeGreaterThan(0);
    expect(d.overlayWindow).toEqual({ alwaysOnTop: true, focusable: false, frame: false });
  }, 120_000);
});

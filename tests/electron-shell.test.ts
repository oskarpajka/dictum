/** Real Electron app smoke test. Linux CI: needs xvfb-run. Whisper part needs a built whisper-cli + ggml-base model. */
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const WHISPER = process.env.DICTUM_WHISPER_BIN ?? '/home/user/whisper/src/build/bin/whisper-cli';
const MODEL = process.env.DICTUM_MODEL ?? '/home/user/whisper/models/ggml-base.bin';
const ELECTRON = resolve('node_modules/.bin/electron');
const FLAGS = ['--no-sandbox', '--disable-gpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];

function runApp(args: string[], timeoutMs: number) {
  return spawnSync('xvfb-run', ['-a', ELECTRON, '.', ...FLAGS, ...args], { encoding: 'utf8', timeout: timeoutMs, env: { ...process.env, ELECTRON_ENABLE_LOGGING: '0' } });
}

describe('electron shell', () => {
  beforeAll(() => {
    execFileSync('npm', ['run', 'build'], { stdio: 'pipe' });
  }, 120_000);

  it('builds the entry point and preload', () => {
    expect(existsSync('dist/shell/main.js')).toBe(true);
    expect(existsSync('dist/shell/preload.cjs')).toBe(true);
    for (const f of ['renderer/settings.html', 'renderer/settings.js', 'renderer/first-run.html', 'renderer/mic.html']) expect(existsSync(f)).toBe(true);
    for (const s of ['idle', 'recording', 'transcribing', 'error', 'paused']) expect(existsSync(`resources/icons/${s}.png`)).toBe(true);
  });

  it('boots, shows tray + first-run + settings, captures the microphone and writes a smoke report', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dictum-smoke-'));
    const report = join(dir, 'report.json');
    const r = runApp([`--user-data-dir=${dir}`, `--smoke-report=${report}`], 60_000);
    expect(r.status, `stderr:\n${r.stderr}\nstdout:\n${r.stdout}`).toBe(0);
    const rep = JSON.parse(readFileSync(report, 'utf8'));
    expect(rep.tray).toBe(true);
    expect(rep.firstRunWindow).toBe(true);
    expect(rep.settingsWindowOpened).toBe(true);
    expect(rep.micSamples).toBeGreaterThanOrEqual(8000);
    expect(rep.micRms).toBeGreaterThan(0.0001);
    expect(rep.ipcChannels).toEqual(expect.arrayContaining(['settings:get', 'settings:update', 'models:list']));
    expect(rep.config.firstRunComplete).toBe(false);
    expect(existsSync(join(dir, 'config.json'))).toBe(true);
  }, 90_000);

  it.skipIf(!existsSync(WHISPER) || !existsSync(MODEL))('transcribes a wav file with the real whisper sidecar', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dictum-tx-'));
    const r = runApp([`--user-data-dir=${dir}`, `--transcribe-file=${resolve('tests/fixtures/jfk.wav')}`, `--model-path=${MODEL}`, `--whisper-bin=${WHISPER}`, '--language=en'], 120_000);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.toLowerCase()).toContain('ask not what your country can do for you');
  }, 150_000);
});

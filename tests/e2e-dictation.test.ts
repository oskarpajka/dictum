/**
 * Full push-to-talk on a real X display: global hotkey (uiohook) -> mic (jfk.wav as the fake capture device) -> VAD ->
 * whisper.cpp -> postprocess -> clipboard paste (xdotool) into another app. Linux only; needs Xvfb, xdotool,
 * a built whisper-cli and the ggml-base model (skipped otherwise).
 */
import { describe, it, expect } from 'vitest';
import { spawn, execFileSync, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';

const WHISPER = process.env.DICTUM_WHISPER_BIN ?? '/home/user/whisper/src/build/bin/whisper-cli';
const MODEL = process.env.DICTUM_MODEL ?? '/home/user/whisper/models/ggml-base.bin';
const hasTool = (t: string) => spawnSync('which', [t]).status === 0;
const ready = process.platform === 'linux' && hasTool('Xvfb') && hasTool('xdotool') && existsSync(WHISPER) && existsSync(MODEL);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function waitFor(proc: ChildProcess, marker: string, ms: number): Promise<string> {
  return new Promise((res, rej) => {
    let buf = '';
    const t = setTimeout(() => rej(new Error(`timeout waiting for ${marker}; got: ${buf}`)), ms);
    proc.stdout?.on('data', (d: Buffer) => {
      buf += d.toString();
      if (buf.includes(marker)) { clearTimeout(t); res(buf); }
    });
  });
}

describe.skipIf(!ready)('e2e dictation', () => {
  it('hold hotkey, speak, release: the text is pasted into the focused app', async () => {
    execFileSync('npm', ['run', 'build'], { stdio: 'pipe' });
    const display = `:${200 + Math.floor(Math.random() * 600)}`;
    const env = { ...process.env, DISPLAY: display, DICTUM_DEBUG: '1' };
    const xvfb = spawn('Xvfb', [display, '-screen', '0', '1280x800x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
    // The real binary (not the node_modules/.bin wrapper) so signals reach Electron itself.
    const electron = createRequire(import.meta.url)('electron') as string;
    const procs: ChildProcess[] = [xvfb];
    try {
      await sleep(800);
      const ud = mkdtempSync(join(tmpdir(), 'dictum-e2e-'));
      mkdirSync(join(ud, 'models'));
      symlinkSync(MODEL, join(ud, 'models', 'ggml-base.bin'));
      writeFileSync(join(ud, 'config.json'), JSON.stringify({ hotkey: 'Ctrl+Shift+Space', language: 'en', modelId: 'base', injectMethod: 'paste', trimSilence: true, launchAtLogin: false, firstRunComplete: true }));

      const target = spawn(electron, [resolve('tests/fixtures/target-app.cjs'), '--no-sandbox', '--disable-gpu'], { env });
      procs.push(target);
      const targetOut = waitFor(target, 'READY', 30_000);
      await targetOut;

      const dictum = spawn(electron, ['.', '--no-sandbox', '--disable-gpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
        `--use-file-for-fake-audio-capture=${resolve('tests/fixtures/jfk.wav')}`, `--user-data-dir=${ud}`, `--whisper-bin=${WHISPER}`], { env });
      procs.push(dictum);
      let log = '';
      dictum.stderr?.on('data', (d: Buffer) => { log += d.toString(); });
      await sleep(6000);

      const x = (...a: string[]) => execFileSync('xdotool', a, { env });
      const wid = x('search', '--name', 'DictumTarget').toString().trim().split('\n')[0]!;
      x('windowfocus', '--sync', wid); // Xvfb has no window manager, so windowactivate is unavailable
      x('keydown', 'ctrl', 'shift', 'space');
      await sleep(11_500);
      x('keyup', 'space', 'shift', 'ctrl');

      for (let i = 0; i < 60 && !/state idle|state error/.test(log.split('state transcribing')[1] ?? ''); i++) await sleep(500);
      expect(log, log).toMatch(/state recording[\s\S]*state transcribing[\s\S]*transcribed \d+ chars[\s\S]*state idle/);

      const result = waitFor(target, 'TEXTAREA:', 10_000);
      target.kill('SIGUSR2');
      const out = await result;
      expect(out.toLowerCase()).toContain('ask not what your country can do for you');
      // The user's clipboard (an image plus text) survives the paste.
      const clip = JSON.parse(/CLIPBOARD:(.*)/.exec(out)![1]!) as { text: string; hasImage: boolean };
      expect(clip).toEqual({ text: 'user text', hasImage: true });
    } finally {
      for (const p of procs.reverse()) p.kill();
    }
  }, 180_000);
});

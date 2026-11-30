import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const WHISPER = process.env.DICTUM_WHISPER_BIN ?? '/home/user/whisper/src/build/bin/whisper-cli';
const MODEL = process.env.DICTUM_MODEL ?? '/home/user/whisper/models/ggml-base.bin';

describe('packaging', () => {
  it('fetch-whisper resolves a pinned official Windows release asset (dry run)', () => {
    const out = execFileSync('node', ['scripts/fetch-whisper.mjs', '--platform', 'win32', '--arch', 'x64', '--dry-run'], { encoding: 'utf8' });
    const plan = JSON.parse(out);
    expect(plan.platform).toBe('win32');
    expect(plan.url).toMatch(/^https:\/\/github\.com\/ggml-org\/whisper\.cpp\/releases\/download\/v\d+\.\d+\.\d+\/whisper-bin-x64\.zip$/);
    expect(plan.dest).toMatch(/resources[\\/]bin$/);
  });

  it('fetch-whisper plans a source build on macOS and Linux (dry run)', () => {
    for (const platform of ['darwin', 'linux']) {
      const plan = JSON.parse(execFileSync('node', ['scripts/fetch-whisper.mjs', '--platform', platform, '--arch', 'x64', '--dry-run'], { encoding: 'utf8' }));
      expect(plan.build).toBe('cmake');
      expect(plan.ref).toMatch(/^v\d+\.\d+\.\d+$/);
    }
  });

  it('fetch-whisper --from copies a local binary into resources/bin', () => {
    const out = mkdtempSync(join(tmpdir(), 'dictum-bin-'));
    execFileSync('node', ['scripts/fetch-whisper.mjs', '--from', WHISPER, '--out', out]);
    const bin = join(out, 'whisper-cli');
    expect(existsSync(bin)).toBe(true);
    expect(statSync(bin).mode & 0o111).not.toBe(0);
  });

  it('has an electron-builder config for all three platforms', () => {
    const yml = readFileSync('electron-builder.yml', 'utf8');
    for (const s of ['appId: org.commonbranch.dictum', 'productName: Dictum', 'nsis', 'dmg', 'AppImage', 'extraResources']) expect(yml).toContain(s);
    expect(existsSync('build/icon.png')).toBe(true);
  });

  it('packages a Linux app that transcribes with the bundled whisper binary', () => {
    execFileSync('npm', ['run', 'build'], { stdio: 'pipe' });
    execFileSync('node', ['scripts/fetch-whisper.mjs', '--from', WHISPER, '--out', 'resources/bin']);
    execFileSync('npx', ['electron-builder', '--linux', 'dir', '--config', 'electron-builder.yml', '--publish', 'never'], { stdio: 'pipe', timeout: 600_000 });
    const root = resolve('release/linux-unpacked');
    expect(existsSync(join(root, 'resources/bin/whisper-cli'))).toBe(true);
    const exe = join(root, 'dictum');
    expect(existsSync(exe)).toBe(true);
    const dir = mkdtempSync(join(tmpdir(), 'dictum-pkg-'));
    const r = spawnSync('xvfb-run', ['-a', exe, '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, `--transcribe-file=${resolve('tests/fixtures/jfk.wav')}`, `--model-path=${MODEL}`, '--language=en'],
      { encoding: 'utf8', timeout: 120_000 });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.toLowerCase()).toContain('ask not what your country can do for you');
  }, 900_000);
});

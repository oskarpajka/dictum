import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const DOCS = ['README.md', 'CONTRIBUTING.md', 'docs/architecture.md', 'docs/privacy.md'];

describe('docs', () => {
  it('has the required documents', () => {
    for (const f of DOCS) expect(existsSync(f), f).toBe(true);
  });

  it('README covers the essentials', () => {
    const r = readFileSync('README.md', 'utf8');
    for (const h of ['Install', 'Usage', 'Privacy', 'Building from source', 'License']) expect(r).toMatch(new RegExp(`^#+ .*${h}`, 'mi'));
    for (const s of ['whisper.cpp', 'MIT', 'Ctrl+Shift+Space', 'Windows', 'macOS', 'Linux']) expect(r).toContain(s);
  });

  it('architecture doc names every module', () => {
    const a = readFileSync('docs/architecture.md', 'utf8');
    const modules = Object.keys(JSON.parse(readFileSync('harness/modules.json', 'utf8')) as object);
    for (const m of modules) expect(a).toContain(m);
  });

  it('privacy doc states the guarantees', () => {
    const p = readFileSync('docs/privacy.md', 'utf8').toLowerCase();
    for (const s of ['telemetry', 'account', 'offline', 'huggingface.co']) expect(p).toContain(s);
  });

  it('relative links resolve and there are no TODOs', () => {
    for (const f of DOCS) {
      const t = readFileSync(f, 'utf8');
      expect(t).not.toMatch(/\bTODO\b|lorem ipsum/i);
      for (const [, link] of t.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
        if (/^[a-z]+:/i.test(link!)) continue;
        expect(existsSync(join(dirname(f), link!)), `${f} -> ${link}`).toBe(true);
      }
    }
  });
});

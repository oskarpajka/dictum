import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type Server } from 'node:http';
import { createHash } from 'node:crypto';
import { createNodeProcessRunner, createNodeFs, createFetchDownloader } from '../src/modules/node-adapters/index.js';

const dir = mkdtempSync(join(tmpdir(), 'dictum-na-'));
const node = process.execPath;

describe('node process runner', () => {
  const r = createNodeProcessRunner();
  it('streams stdout lines including a final unterminated one', async () => {
    const lines: string[] = [];
    const res = await r.run(node, ['-e', "process.stdout.write('a\\r\\nb\\n'); setTimeout(()=>process.stdout.write('c'),20)"], { onStdoutLine: (l) => lines.push(l) });
    expect(lines).toEqual(['a', 'b', 'c']);
    expect(res.code).toBe(0);
  });
  it('captures stderr, exit code and stdin', async () => {
    const res = await r.run(node, ['-e', "process.stdin.pipe(process.stdout); process.stderr.write('oops'); process.on('exit',()=>{process.exitCode=3})"], { stdin: 'hi' });
    expect(res).toEqual({ code: 3, stdout: 'hi', stderr: 'oops' });
  });
  it('passes arguments without a shell', async () => {
    const res = await r.run(node, ['-e', 'console.log(process.argv[1])', '$HOME; echo pwned']);
    expect(res.stdout.trim()).toBe('$HOME; echo pwned');
  });
  it('rejects on missing binary', async () => {
    await expect(r.run('/nonexistent/whisper-cli', [])).rejects.toThrow();
  });
  it('aborts with AbortError', async () => {
    const ac = new AbortController();
    const p = r.run(node, ['-e', 'setTimeout(()=>{},10000)'], { signal: ac.signal });
    setTimeout(() => ac.abort(), 50);
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    const pre = new AbortController(); pre.abort();
    await expect(r.run(node, ['-e', '1'], { signal: pre.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('node fs', () => {
  const fs = createNodeFs();
  it('reads, writes, renames, checks existence and hashes', async () => {
    await fs.mkdir(join(dir, 'a/b'));
    await fs.mkdir(join(dir, 'a/b'));
    const p = join(dir, 'a/b/x.txt');
    await fs.writeFile(p, 'zażółć');
    expect(await fs.readFile(p)).toBe('zażółć');
    await fs.writeFile(p + '.bin', new Uint8Array([1, 2, 3]));
    expect([...readFileSync(p + '.bin')]).toEqual([1, 2, 3]);
    await fs.writeFile(p + '.2', 'new');
    await fs.rename(p + '.2', p);
    expect(await fs.readFile(p)).toBe('new');
    expect(await fs.exists(p)).toBe(true);
    expect(await fs.exists(join(dir, 'nope'))).toBe(false);
    expect(await fs.sha256(p)).toBe(createHash('sha256').update('new').digest('hex'));
    await fs.unlink(p);
    await fs.unlink(p);
    expect(existsSync(p)).toBe(false);
  });
  it('readFile rejects with ENOENT code for missing files', async () => {
    await expect(fs.readFile(join(dir, 'missing.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('fetch downloader', () => {
  let server: Server;
  let base = '';
  const body = Buffer.alloc(200_000, 7);
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/redirect') { res.writeHead(302, { location: '/file' }); res.end(); return; }
      if (req.url === '/file') { res.writeHead(200, { 'content-length': body.length }); res.end(body); return; }
      if (req.url === '/slow') { res.writeHead(200, { 'content-length': 1_000_000 }); res.write(Buffer.alloc(1000)); return; }
      res.writeHead(404); res.end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const a = server.address();
    base = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
  });
  afterAll(() => { server.closeAllConnections(); server.close(); });
  const d = createFetchDownloader();

  it('downloads following redirects with progress', async () => {
    const dest = join(dir, 'dl/sub/model.bin');
    const progress: Array<[number, number]> = [];
    await d.download(`${base}/redirect`, dest, (r, t) => progress.push([r, t]));
    expect(readFileSync(dest).equals(body)).toBe(true);
    expect(progress.at(-1)).toEqual([body.length, body.length]);
    expect(progress.length).toBeGreaterThan(1);
  });
  it('rejects on HTTP errors without leaving a file', async () => {
    const dest = join(dir, 'dl/missing.bin');
    await expect(d.download(`${base}/nope`, dest, () => {})).rejects.toThrow('404');
    expect(existsSync(dest)).toBe(false);
  });
  it('aborts and removes the partial file', async () => {
    const dest = join(dir, 'dl/slow.bin');
    const ac = new AbortController();
    const p = d.download(`${base}/slow`, dest, () => ac.abort(), ac.signal);
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(existsSync(dest)).toBe(false);
  });
});

writeFileSync(join(dir, '.keep'), '');

#!/usr/bin/env node
/**
 * Fetch the whisper-cli binary used by the packaged app.
 *
 *   node scripts/fetch-whisper.mjs [--platform win32|darwin|linux] [--arch x64|arm64]
 *                                  [--out <dir>] [--dry-run] [--from <path>]
 *
 * - win32: download the pinned official whisper.cpp release zip and extract the
 *   binary and its DLLs into <out>.
 * - darwin/linux: shallow-clone the pinned tag and build with cmake.
 * - --from <path>: skip all of that and copy an existing binary into <out>.
 * - --dry-run: print the plan as one JSON object and do nothing.
 *
 * Node standard library only.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { get } from 'node:https';
import { inflateRawSync } from 'node:zlib';

/** Pinned whisper.cpp release. Bump deliberately; the app is tested against this version. */
const WHISPER_TAG = 'v1.9.1';
const REPO_URL = 'https://github.com/ggml-org/whisper.cpp';
const WIN_ZIP_URL = `${REPO_URL}/releases/download/${WHISPER_TAG}/whisper-bin-x64.zip`;
const DEFAULT_OUT = 'resources/bin';
const FLAGS_WITH_VALUE = ['--platform', '--arch', '--out', '--from'];

const fail = (msg) => {
  process.stderr.write(`fetch-whisper: ${msg}\n`);
  process.exit(1);
};

function parseArgs(argv) {
  const args = { platform: process.platform, arch: process.arch, out: DEFAULT_OUT, dryRun: false, from: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--dry-run') {
      args.dryRun = true;
      continue;
    }
    if (!FLAGS_WITH_VALUE.includes(flag)) fail(`unknown flag: ${flag}`);
    const value = argv[i + 1];
    if (value === undefined) fail(`${flag} needs a value`);
    if (flag === '--platform') args.platform = value;
    else if (flag === '--arch') args.arch = value;
    else if (flag === '--out') args.out = value;
    else args.from = value;
    i += 1;
  }
  if (!['win32', 'darwin', 'linux'].includes(args.platform)) fail(`unsupported platform: ${args.platform}`);
  if (!['x64', 'arm64'].includes(args.arch)) fail(`unsupported arch: ${args.arch}`);
  return args;
}

/** What this run will do, as the JSON object printed by --dry-run. */
function planFor({ platform, arch, out }) {
  const dest = resolve(out);
  if (platform === 'win32') return { platform, arch, url: WIN_ZIP_URL, dest };
  return { platform, arch, build: 'cmake', ref: WHISPER_TAG, dest };
}

/** Copy a binary to dest and make it executable. */
function copyBinary(from, dest) {
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(from, dest);
  chmodSync(dest, 0o755);
}

/** Run a command, inheriting stdio; exit loudly if it fails. */
function run(cmd, cmdArgs) {
  const result = spawnSync(cmd, cmdArgs, { stdio: 'inherit' });
  if (result.error) fail(`cannot run ${cmd}: is it installed?`);
  if (result.status !== 0) fail(`${cmd} ${cmdArgs.join(' ')} failed with exit code ${result.status}`);
}

function download(url, dest, redirectsLeft = 5) {
  return new Promise((onDone, onError) => {
    if (redirectsLeft === 0) {
      onError(new Error(`too many redirects while downloading ${url}`));
      return;
    }
    get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        onDone(download(res.headers.location, dest, redirectsLeft - 1));
        return;
      }
      if (res.statusCode !== 200) {
        onError(new Error(`GET ${url} failed with HTTP ${res.statusCode}`));
        return;
      }
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        writeFileSync(dest, Buffer.concat(chunks));
        onDone();
      });
      res.on('error', onError);
    }).on('error', onError);
  });
}

/**
 * Extract the given entries of a zip file into out. Minimal central-directory
 * reader; GitHub release zips store plain deflate entries.
 */
function unzipEntries(zipPath, out, keep) {
  const zip = readFileSync(zipPath);
  let eocd = zip.length - 22;
  while (eocd >= 0 && zip.readUInt32LE(eocd) !== 0x06054b50) eocd -= 1;
  if (eocd < 0) fail('not a zip file');

  const count = zip.readUInt16LE(eocd + 10);
  let entry = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i += 1) {
    if (zip.readUInt32LE(entry) !== 0x02014b50) fail('corrupt zip: bad central directory entry');
    const method = zip.readUInt16LE(entry + 10);
    const compressedSize = zip.readUInt32LE(entry + 20);
    const nameLen = zip.readUInt16LE(entry + 28);
    const extraLen = zip.readUInt16LE(entry + 30);
    const commentLen = zip.readUInt16LE(entry + 32);
    const localOffset = zip.readUInt32LE(entry + 42);
    const name = zip.toString('utf8', entry + 46, entry + 46 + nameLen);
    entry += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/') || !keep(name)) continue;
    const localNameLen = zip.readUInt16LE(localOffset + 26);
    const localExtraLen = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const data = zip.subarray(dataStart, dataStart + compressedSize);
    const file = method === 0 ? data : inflateRawSync(data);
    writeFileSync(join(out, basename(name)), file);
  }
}

/** win32: download the pinned release zip and unpack the binary plus DLLs. */
async function fetchWindowsZip(out) {
  const zip = join(mkdtempSync(join(tmpdir(), 'dictum-whisper-')), 'whisper-bin-x64.zip');
  process.stderr.write(`downloading ${WIN_ZIP_URL}\n`);
  await download(WIN_ZIP_URL, zip);
  // Release zips nest everything under Release/, so match on the file name.
  unzipEntries(zip, out, (name) => basename(name) === 'whisper-cli.exe' || name.toLowerCase().endsWith('.dll'));
}

/** darwin/linux: shallow-clone the pinned tag, build with cmake, copy the binary. */
function buildFromSource(arch, out) {
  const work = mkdtempSync(join(tmpdir(), 'dictum-whisper-'));
  const src = join(work, 'whisper.cpp');
  const build = join(work, 'build');
  const osxArch = arch === 'arm64' ? 'arm64' : 'x86_64';
  process.stderr.write(`cloning ${WHISPER_TAG}\n`);
  run('git', ['clone', '--depth', '1', '--branch', WHISPER_TAG, REPO_URL, src]);
  process.stderr.write('configuring cmake\n');
  run('cmake', ['-S', src, '-B', build, '-DCMAKE_BUILD_TYPE=Release', '-DBUILD_SHARED_LIBS=OFF', `-DCMAKE_OSX_ARCHITECTURES=${osxArch}`]);
  process.stderr.write('building whisper-cli\n');
  run('cmake', ['--build', build, '--config', 'Release', '--parallel']);
  copyBinary(join(build, 'bin', 'whisper-cli'), join(out, 'whisper-cli'));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.dryRun) {
    process.stdout.write(`${JSON.stringify(planFor(args))}\n`);
    return;
  }
  const out = resolve(args.out);
  mkdirSync(out, { recursive: true }); // resources/bin is gitignored, so it does not exist on a fresh checkout
  const name = args.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli';
  if (args.from) {
    copyBinary(args.from, join(out, name));
    return;
  }
  if (args.platform === 'win32') await fetchWindowsZip(out);
  else buildFromSource(args.arch, out);
}

await main();

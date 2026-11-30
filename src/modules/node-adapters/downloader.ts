import { mkdir, open, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { CreateFetchDownloader } from '../../contracts/node-adapters.js';
import { abortError } from './abort-error.js';

export const createFetchDownloader: CreateFetchDownloader = () => ({
  async download(url, destPath, onProgress, signal) {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
    if (res.body === null) throw new Error(`no response body for ${url}`);
    const total = Number(res.headers.get('content-length') ?? 0);

    await mkdir(dirname(destPath), { recursive: true });
    const file = await open(destPath, 'w');
    let received = 0;
    try {
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done || value === undefined) break;
        await file.write(value);
        received += value.byteLength;
        onProgress(received, total);
      }
      onProgress(received, total);
    } catch (err) {
      await file.close();
      await unlink(destPath).catch(() => undefined);
      if (signal?.aborted) throw abortError();
      throw err;
    }
    await file.close();
  },
});

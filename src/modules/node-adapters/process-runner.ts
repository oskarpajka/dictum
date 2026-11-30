import { spawn } from 'node:child_process';
import type { CreateNodeProcessRunner } from '../../contracts/node-adapters.js';
import { abortError } from './abort-error.js';

export const createNodeProcessRunner: CreateNodeProcessRunner = () => ({
  run: (command, args, opts = {}) =>
    new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
      const { onStdoutLine, signal, stdin } = opts;
      if (signal?.aborted) {
        reject(abortError());
        return;
      }

      // windowsHide: a GUI app spawning console tools (whisper-cli.exe, powershell) would flash a console window per call.
      const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      let stdout = '';
      let stderr = '';
      let partialLine = '';
      let settled = false;

      const onAbort = (): void => {
        if (settled) return;
        settled = true;
        child.kill('SIGTERM');
        reject(abortError());
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        stdout += chunk;
        partialLine += chunk;
        const lines = partialLine.split('\n');
        partialLine = lines.pop() ?? '';
        for (const line of lines) onStdoutLine?.(line.replace(/\r$/, ''));
      });

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
        stderr += chunk;
      });

      child.on('error', (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      });

      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        if (partialLine !== '') onStdoutLine?.(partialLine.replace(/\r$/, ''));
        resolve({ code: code ?? 1, stdout, stderr });
      });

      // Ignore EPIPE when the child exits before consuming stdin.
      child.stdin.on('error', () => undefined);
      if (stdin !== undefined) child.stdin.write(stdin);
      child.stdin.end();
    }),
});

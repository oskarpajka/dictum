/** Shell logging: stderr only, never stdout, never transcribed text. */
export function warn(message: string): void {
  process.stderr.write(`dictum: ${message}\n`);
}

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.stack ?? error.message;
  return String(error);
}

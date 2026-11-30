/** Standard-ish abort error: any Error whose `name` is 'AbortError'. */
export function abortError(): Error {
  const err = new Error('aborted');
  err.name = 'AbortError';
  return err;
}

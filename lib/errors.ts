/** An error whose message is known to be free of paths, URLs, and response content. */
export class SafeError extends Error {}

export class HttpError extends SafeError {
  constructor(readonly status: number, what = 'Upstream request') { super(`${what} failed (${status})`); }
}

/**
 * Describe an error for logs and API responses without exposing its raw message,
 * which can contain local paths, URLs, or fragments of a response body.
 */
export function describeError(error: unknown): string {
  if (error instanceof SafeError) return error.message;
  if (!(error instanceof Error)) return 'Unexpected error';
  if (error.name === 'TimeoutError') return 'Request timed out';
  if (error instanceof SyntaxError) return 'Received invalid JSON';
  const code = (error as NodeJS.ErrnoException).code ?? (error.cause as NodeJS.ErrnoException | undefined)?.code;
  return typeof code === 'string' ? `Unexpected error (${code})` : 'Unexpected error';
}

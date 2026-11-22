export type ErrorCode =
  | 'invalid_input' // parameters do not fit together
  | 'auth' // the key is wrong or not yet activated
  | 'quota_exhausted' // the daily request budget is used up
  | 'provider_unavailable' // the service did not respond or returned an error
  | 'no_route' // no route found between the points
  | 'too_far'; // the route is longer than the service's limit

/**
 * An error the agent can read and fix. Anything that is not a MapsError
 * is a bug in the server code, not in the request.
 */
export class MapsError extends Error {
  override readonly name = 'MapsError';
  readonly code: ErrorCode;
  /** The module where the error happened, e.g. `valhalla`. */
  readonly module: string | undefined;
  /** What the agent should do so that the request succeeds. */
  readonly hint: string | undefined;

  constructor(code: ErrorCode, message: string, details: { module?: string; hint?: string } = {}) {
    super(message);
    this.code = code;
    this.module = details.module;
    this.hint = details.hint;
  }

  /** For example: `[provider_unavailable] valhalla: the service did not respond within 10 s. Try again later.` */
  toText(): string {
    const where = this.module ? `${this.module}: ` : '';
    return [`[${this.code}] ${where}${this.message}`, this.hint].filter(Boolean).join(' ');
  }
}

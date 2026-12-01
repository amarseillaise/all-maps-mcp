import type { Point } from './geo.ts';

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
  readonly points: readonly Point[] | undefined;
  readonly pointIds: readonly string[] | undefined;

  constructor(code: ErrorCode, message: string, details: { module?: string; hint?: string; points?: readonly Point[]; pointIds?: readonly string[] } = {}) {
    super(message);
    this.code = code;
    this.module = details.module;
    this.hint = details.hint;
    this.points = details.points;
    this.pointIds = details.pointIds;
  }

  /** For example: `[provider_unavailable] valhalla: the service did not respond within 10 s. Try again later.` */
  toText(): string {
    const where = this.module ? `${this.module}: ` : '';
    const points = this.pointIds ? `Точки: ${this.pointIds.join(', ')}.` : this.points ? `Точки: ${this.points.map(({ lat, lon }) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`).join('; ')}.` : undefined;
    return [`[${this.code}] ${where}${this.message}`, points, this.hint].filter(Boolean).join(' ');
  }
}

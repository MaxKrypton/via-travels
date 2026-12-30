/**
 * Request rate limiting.
 *
 * Hand-rolled rather than pulled from npm: `express-rate-limit` could not be
 * installed here (root-owned entries in node_modules block npm reify), and the
 * behaviour needed is small enough to own.
 *
 * This is an in-process fixed-window counter. It is per-instance, so behind
 * multiple replicas the effective limit multiplies by the replica count —
 * adequate for abuse control, not for quota enforcement. Swap the store for
 * Redis before scaling out horizontally.
 */

import { NextFunction, Request, Response } from 'express';
import { HttpStatusCodes } from '../utils/helpers';

type Bucket = { count: number; resetAt: number };

export type RateLimitOptions = {
  windowMs: number;
  max: number;
  message?: string;
  /** Defaults to client IP; override to key on something else (e.g. email). */
  keyBy?: (req: Request) => string;
};

const stores = new Map<string, Map<string, Bucket>>();

/** Drops expired buckets so a long-lived process doesn't grow unbounded. */
const sweep = (store: Map<string, Bucket>, now: number) => {
  if (store.size < 5000) return;
  for (const [key, bucket] of store) {
    if (bucket.resetAt <= now) store.delete(key);
  }
};

// Express works out req.ip from the 'trust proxy' setting. Reading x-forwarded-for directly
// would let anyone dodge the limits by sending a made-up address.
const clientIp = (req: Request): string => {
  return req.ip || req.socket?.remoteAddress || 'unknown';
};

export const rateLimit = (name: string, options: RateLimitOptions) => {
  const store = stores.get(name) ?? new Map<string, Bucket>();
  stores.set(name, store);

  const { windowMs, max, keyBy = clientIp } = options;
  const message = options.message ?? 'Too many requests. Please slow down and try again shortly.';

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = keyBy(req);
    sweep(store, now);

    const bucket = store.get(key);
    if (!bucket || bucket.resetAt <= now) {
      store.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    bucket.count += 1;
    if (bucket.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res
        .status(429)
        .json({ status: 'error', message, retry_after_seconds: retryAfterSeconds });
    }

    return next();
  };
};

/** Broad protection for the whole API. */
export const globalRateLimit = rateLimit('global', {
  windowMs: 60_000,
  max: 300,
});

/**
 * Credential endpoints. Keyed on IP *and* the submitted email so one attacker
 * cannot spread a password-spray across many accounts from one address, and a
 * shared NAT does not lock out everyone behind it.
 */
export const authRateLimit = rateLimit('auth', {
  windowMs: 15 * 60_000,
  max: 10,
  message: 'Too many attempts. Please wait a few minutes before trying again.',
  keyBy: (req) => `${clientIp(req)}:${String(req.body?.email ?? req.body?.hotel_id ?? '').toLowerCase()}`,
});

/** Payment verification, booking creation — expensive and abuse-prone. */
export const sensitiveRateLimit = rateLimit('sensitive', {
  windowMs: 60_000,
  max: 20,
  // Phones on one mobile network share an address, so count signed-in people separately.
  keyBy: (req) => req.user?.id ?? clientIp(req),
});

/** Providers retry legitimately; the cap only stops a flood. */
export const webhookRateLimit = rateLimit('webhook', {
  windowMs: 60_000,
  max: 120,
});

/** AI itinerary generation: real per-request cost, so it gets a tight budget. */
export const itineraryRateLimit = rateLimit('itinerary', {
  windowMs: 60 * 60_000,
  max: 12,
  message: 'You have generated a lot of itineraries this hour. Please try again later.',
  keyBy: (req) => req.user?.id ?? clientIp(req),
});

/** Clears all counters. Test helper. */
export const resetRateLimits = (): void => stores.clear();

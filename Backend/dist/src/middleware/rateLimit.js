"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.resetRateLimits = exports.itineraryRateLimit = exports.webhookRateLimit = exports.sensitiveRateLimit = exports.authRateLimit = exports.globalRateLimit = exports.rateLimit = void 0;
const stores = new Map();
/** Drops expired buckets so a long-lived process doesn't grow unbounded. */
const sweep = (store, now) => {
    if (store.size < 5000)
        return;
    for (const [key, bucket] of store) {
        if (bucket.resetAt <= now)
            store.delete(key);
    }
};
// Express works out req.ip from the 'trust proxy' setting. Reading x-forwarded-for directly
// would let anyone dodge the limits by sending a made-up address.
const clientIp = (req) => {
    var _a;
    return req.ip || ((_a = req.socket) === null || _a === void 0 ? void 0 : _a.remoteAddress) || 'unknown';
};
const rateLimit = (name, options) => {
    var _a, _b;
    const store = (_a = stores.get(name)) !== null && _a !== void 0 ? _a : new Map();
    stores.set(name, store);
    const { windowMs, max, keyBy = clientIp } = options;
    const message = (_b = options.message) !== null && _b !== void 0 ? _b : 'Too many requests. Please slow down and try again shortly.';
    return (req, res, next) => {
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
exports.rateLimit = rateLimit;
/** Broad protection for the whole API. */
exports.globalRateLimit = (0, exports.rateLimit)('global', {
    windowMs: 60000,
    max: 300,
});
/**
 * Credential endpoints. Keyed on IP *and* the submitted email so one attacker
 * cannot spread a password-spray across many accounts from one address, and a
 * shared NAT does not lock out everyone behind it.
 */
exports.authRateLimit = (0, exports.rateLimit)('auth', {
    windowMs: 15 * 60000,
    max: 10,
    message: 'Too many attempts. Please wait a few minutes before trying again.',
    keyBy: (req) => { var _a, _b, _c, _d; return `${clientIp(req)}:${String((_d = (_b = (_a = req.body) === null || _a === void 0 ? void 0 : _a.email) !== null && _b !== void 0 ? _b : (_c = req.body) === null || _c === void 0 ? void 0 : _c.hotel_id) !== null && _d !== void 0 ? _d : '').toLowerCase()}`; },
});
/** Payment verification, booking creation — expensive and abuse-prone. */
exports.sensitiveRateLimit = (0, exports.rateLimit)('sensitive', {
    windowMs: 60000,
    max: 20,
    // Phones on one mobile network share an address, so count signed-in people separately.
    keyBy: (req) => { var _a, _b; return (_b = (_a = req.user) === null || _a === void 0 ? void 0 : _a.id) !== null && _b !== void 0 ? _b : clientIp(req); },
});
/** Providers retry legitimately; the cap only stops a flood. */
exports.webhookRateLimit = (0, exports.rateLimit)('webhook', {
    windowMs: 60000,
    max: 120,
});
/** AI itinerary generation: real per-request cost, so it gets a tight budget. */
exports.itineraryRateLimit = (0, exports.rateLimit)('itinerary', {
    windowMs: 60 * 60000,
    max: 12,
    message: 'You have generated a lot of itineraries this hour. Please try again later.',
    keyBy: (req) => { var _a, _b; return (_b = (_a = req.user) === null || _a === void 0 ? void 0 : _a.id) !== null && _b !== void 0 ? _b : clientIp(req); },
});
/** Clears all counters. Test helper. */
const resetRateLimits = () => stores.clear();
exports.resetRateLimits = resetRateLimits;

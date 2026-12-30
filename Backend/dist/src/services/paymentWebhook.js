"use strict";
/**
 * Flutterwave webhook handling.
 *
 * The previous implementation had three defects that together meant payments
 * never confirmed bookings on their own:
 *
 *  1. It HMAC'd the request body with `FLW_SECRET_HASH` and compared that to
 *     the `verif-hash` header. Flutterwave sends the configured secret hash
 *     *verbatim* in that header, so the comparison could never match and every
 *     delivery was rejected as an invalid signature.
 *  2. On `charge.completed` it only logged, with a comment saying the booking
 *     would be updated "when user verifies payment" — so a guest who paid and
 *     closed the app had their booking expire underneath them.
 *  3. Nothing was idempotent, so a retried delivery could be processed twice.
 *
 * The webhook is now treated as a notification only: it tells us a reference
 * changed, and we independently ask the provider what actually happened before
 * touching a booking.
 */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.paymentWebhookService = void 0;
const crypto_1 = __importDefault(require("crypto"));
const drizzle_orm_1 = require("drizzle-orm");
const database_1 = require("../utils/config/database");
const schema_1 = require("../utils/config/schema");
const helpers_1 = require("../utils/helpers");
const Hotel_booking_1 = require("../repository/Hotel.booking");
const FlutterwavePayment_1 = require("../repository/FlutterwavePayment");
const helpers_2 = require("../utils/helpers");
const timingSafeEquals = (a, b) => {
    const left = Buffer.from(a, 'utf8');
    const right = Buffer.from(b, 'utf8');
    if (left.length !== right.length)
        return false;
    return crypto_1.default.timingSafeEqual(left, right);
};
class PaymentWebhookService {
    /**
     * Verifies the `verif-hash` header against the configured shared secret.
     * Refuses everything when no secret is configured, rather than failing open.
     */
    verifySignature(headerValue) {
        const secret = helpers_1.SECRETS.FLW_SECRET_HASH;
        if (!secret) {
            console.error('[webhook] FLW_SECRET_HASH is not configured — rejecting delivery');
            return false;
        }
        if (typeof headerValue !== 'string' || headerValue.length === 0)
            return false;
        return timingSafeEquals(headerValue, secret);
    }
    /**
     * A stable identity for a delivery. Prefers the provider's own transaction id
     * so retries of the same event collapse onto one row.
     */
    eventKey(event, data) {
        var _a, _b;
        const id = (_b = (_a = data === null || data === void 0 ? void 0 : data.id) !== null && _a !== void 0 ? _a : data === null || data === void 0 ? void 0 : data.flw_ref) !== null && _b !== void 0 ? _b : data === null || data === void 0 ? void 0 : data.tx_ref;
        if (id)
            return `flutterwave:${event}:${id}`;
        // Fall back to a digest of the payload so we still de-duplicate.
        return `flutterwave:${event}:${crypto_1.default
            .createHash('sha256')
            .update(JSON.stringify(data !== null && data !== void 0 ? data : {}))
            .digest('hex')}`;
    }
    handle(payload) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            const event = (_b = (_a = payload === null || payload === void 0 ? void 0 : payload.event) !== null && _a !== void 0 ? _a : payload === null || payload === void 0 ? void 0 : payload['event.type']) !== null && _b !== void 0 ? _b : 'unknown';
            const data = (_c = payload === null || payload === void 0 ? void 0 : payload.data) !== null && _c !== void 0 ? _c : {};
            const txRef = data === null || data === void 0 ? void 0 : data.tx_ref;
            const eventKey = this.eventKey(event, data);
            // Claim the event. The unique index on event_key makes this the idempotency
            // gate: a duplicate delivery loses the race and returns early.
            try {
                yield database_1.database.insert(schema_1.paymentEvents).values({
                    event_key: eventKey,
                    provider: 'flutterwave',
                    event_type: event,
                    tx_ref: txRef !== null && txRef !== void 0 ? txRef : null,
                    amount: (data === null || data === void 0 ? void 0 : data.amount) !== undefined ? String(data.amount) : null,
                    currency: (_d = data === null || data === void 0 ? void 0 : data.currency) !== null && _d !== void 0 ? _d : null,
                    status: (_e = data === null || data === void 0 ? void 0 : data.status) !== null && _e !== void 0 ? _e : null,
                    payload,
                });
            }
            catch (error) {
                // 23505 = unique violation: we have seen this delivery already.
                if ((error === null || error === void 0 ? void 0 : error.code) === '23505' ||
                    ((_f = error === null || error === void 0 ? void 0 : error.cause) === null || _f === void 0 ? void 0 : _f.code) === '23505' ||
                    /duplicate key/i.test(String(error === null || error === void 0 ? void 0 : error.message))) {
                    // Seen before. Skip it only if it worked: a delivery that failed part-way must be
                    // tried again, or a guest who paid would never get a confirmed booking.
                    const [earlier] = yield database_1.database
                        .select({ processedAt: schema_1.paymentEvents.processed_at, error: schema_1.paymentEvents.processing_error })
                        .from(schema_1.paymentEvents)
                        .where((0, drizzle_orm_1.eq)(schema_1.paymentEvents.event_key, eventKey))
                        .limit(1);
                    if ((earlier === null || earlier === void 0 ? void 0 : earlier.processedAt) && !earlier.error) {
                        return {
                            status: helpers_2.HttpStatusCodes.OK,
                            body: { status: 'success', message: 'Event already processed' },
                        };
                    }
                }
                else {
                    throw error;
                }
            }
            try {
                const result = yield this.process(event, data, txRef);
                yield database_1.database
                    .update(schema_1.paymentEvents)
                    .set({ processed_at: new Date(), processing_error: null })
                    .where((0, drizzle_orm_1.eq)(schema_1.paymentEvents.event_key, eventKey));
                return result;
            }
            catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                console.error(`[webhook] processing ${event} failed:`, error);
                yield database_1.database
                    .update(schema_1.paymentEvents)
                    .set({ processed_at: new Date(), processing_error: message })
                    .where((0, drizzle_orm_1.eq)(schema_1.paymentEvents.event_key, eventKey));
                // 500 tells Flutterwave to retry; the idempotency gate above makes that safe.
                return {
                    status: helpers_2.HttpStatusCodes.INTERNAL_SERVER_ERROR,
                    body: { status: 'error', message: 'Could not process event' },
                };
            }
        });
    }
    process(event, data, txRef) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const ok = (message) => ({
                status: helpers_2.HttpStatusCodes.OK,
                body: { status: 'success', message },
            });
            if (!txRef)
                return ok('No transaction reference; nothing to do');
            switch (event) {
                case 'charge.completed':
                case 'charge.success': {
                    if ((data === null || data === void 0 ? void 0 : data.status) !== 'successful') {
                        return ok(`Charge reported as ${(_a = data === null || data === void 0 ? void 0 : data.status) !== null && _a !== void 0 ? _a : 'unknown'}; no action`);
                    }
                    // Never trust the webhook body for money. Ask the provider directly —
                    // the body is attacker-shaped if the shared secret ever leaks.
                    const verification = yield FlutterwavePayment_1.paymentRepository.verifyPayment(txRef);
                    if (!verification || verification.status !== helpers_2.HttpStatusCodes.OK) {
                        // Often just a slow or failed lookup. Throwing asks Flutterwave to deliver again.
                        throw new Error(`Provider did not confirm ${txRef} yet`);
                    }
                    const verified = (_b = verification.data) !== null && _b !== void 0 ? _b : {};
                    const confirmation = yield Hotel_booking_1.bookingRepository.confirmPaidBooking({
                        txRef,
                        amountPaid: verified.amount,
                        currencyPaid: verified.currency,
                        providerReference: (_c = verified.flw_ref) !== null && _c !== void 0 ? _c : verified.id,
                    });
                    yield this.linkEventToBooking(txRef, (_d = confirmation.data) === null || _d === void 0 ? void 0 : _d.id);
                    if (confirmation.status !== helpers_2.HttpStatusCodes.OK) {
                        // Log loudly: this is money received against a booking we could not
                        // confirm, and it needs a human.
                        console.error(`[webhook] payment ${txRef} could not be applied: ${confirmation.message}`);
                    }
                    return ok(confirmation.message);
                }
                case 'charge.failed':
                    // The hold is left alone deliberately: the guest may retry within the
                    // payment window, and the expiry sweeper releases it otherwise.
                    return ok('Charge failure recorded');
                default:
                    return ok(`Unhandled event ${event}`);
            }
        });
    }
    linkEventToBooking(txRef, bookingId) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!bookingId)
                return;
            yield database_1.database
                .update(schema_1.paymentEvents)
                .set({ booking_id: bookingId })
                .where((0, drizzle_orm_1.eq)(schema_1.paymentEvents.tx_ref, txRef));
        });
    }
}
exports.paymentWebhookService = new PaymentWebhookService();

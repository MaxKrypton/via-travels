"use strict";
/**
 * Scheduled booking maintenance.
 *
 * Replaces `middleware/booking.cleanup.ts`, which ran the whole sweep inline on
 * every incoming request — adding two full table scans to each API call, and
 * (because the release path was not idempotent) re-crediting room inventory
 * every time anyone touched the API.
 *
 * Both operations here are idempotent, so overlapping runs are harmless.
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.stopBookingMaintenance = exports.startBookingMaintenance = exports.runBookingMaintenance = void 0;
const availability_1 = require("../repository/availability");
const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;
/** Night rows older than this are dropped; bookings remain the history. */
const NIGHT_RETENTION_DAYS = 90;
let timer = null;
let running = false;
/** One pass. Exported so an admin endpoint or test can trigger it directly. */
const runBookingMaintenance = () => __awaiter(void 0, void 0, void 0, function* () {
    const { expired, roomsReleased } = yield availability_1.availabilityRepository.expireStaleHolds();
    const staysCompleted = yield availability_1.availabilityRepository.completePastStays();
    const cutoff = new Date();
    cutoff.setUTCDate(cutoff.getUTCDate() - NIGHT_RETENTION_DAYS);
    yield availability_1.availabilityRepository.pruneOldNights(cutoff);
    return { expiredHolds: expired, roomsReleased, staysCompleted };
});
exports.runBookingMaintenance = runBookingMaintenance;
/**
 * Starts the periodic sweep. Safe to call once at boot; repeated calls are
 * ignored so a hot reload cannot stack timers.
 */
const startBookingMaintenance = (intervalMs = DEFAULT_INTERVAL_MS) => {
    if (timer)
        return;
    const tick = () => __awaiter(void 0, void 0, void 0, function* () {
        if (running)
            return; // a slow pass must not overlap the next tick
        running = true;
        try {
            const result = yield (0, exports.runBookingMaintenance)();
            if (result.expiredHolds > 0 || result.staysCompleted > 0) {
                console.log(`[maintenance] expired ${result.expiredHolds} hold(s), released ${result.roomsReleased} room(s), completed ${result.staysCompleted} stay(s)`);
            }
        }
        catch (error) {
            console.error('[maintenance] sweep failed:', error);
        }
        finally {
            running = false;
        }
    });
    timer = setInterval(tick, intervalMs);
    // Don't hold the event loop open on shutdown.
    if (typeof timer.unref === 'function')
        timer.unref();
    void tick();
};
exports.startBookingMaintenance = startBookingMaintenance;
const stopBookingMaintenance = () => {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
};
exports.stopBookingMaintenance = stopBookingMaintenance;

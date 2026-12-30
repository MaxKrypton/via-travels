"use strict";
/**
 * Date-ranged room availability.
 *
 * Replaces the previous model, where `room.available_inventory` was a single
 * counter with no dates attached. That had three defects this module fixes:
 *
 *   1. A booking for any future date made the room unavailable *immediately*,
 *      for every other date.
 *   2. `SET available = available - n` had no guard, so two concurrent bookings
 *      could both succeed and oversell the room.
 *   3. Releasing inventory was not idempotent, so the counter inflated without
 *      bound every time the release path ran.
 *
 * Here, availability is per room per night, reservations are serialised by a
 * row lock on the room, and release is guarded by `bookings.inventory_released_at`.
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
exports.availabilityRepository = exports.InventoryError = void 0;
const drizzle_orm_1 = require("drizzle-orm");
const database_1 = require("../utils/config/database");
const schema_1 = require("../utils/config/schema");
const dates_1 = require("../utils/dates");
/** Raised when a reservation cannot be satisfied. Callers roll the tx back. */
class InventoryError extends Error {
    constructor(message, soldOutNights = []) {
        super(message);
        this.soldOutNights = soldOutNights;
        this.name = 'InventoryError';
    }
}
exports.InventoryError = InventoryError;
class AvailabilityRepository {
    /**
     * Read-only availability across a stay. Never mutates; safe to call from
     * search and hotel pages.
     */
    check(roomId_1, checkIn_1, checkOut_1, numGuests_1, numRooms_1) {
        return __awaiter(this, arguments, void 0, function* (roomId, checkIn, checkOut, numGuests, numRooms, executor = database_1.database) {
            var _a, _b, _c, _d;
            const nights = (0, dates_1.nightsBetween)(checkIn, checkOut);
            const [roomRow] = yield executor
                .select({
                id: schema_1.room.id,
                type: schema_1.room.type,
                hotelId: schema_1.room.hotel_id,
                maxOccupancy: schema_1.room.max_occupancy,
                totalInventory: schema_1.room.total_inventory,
            })
                .from(schema_1.room)
                .where((0, drizzle_orm_1.eq)(schema_1.room.id, roomId))
                .limit(1);
            const empty = {
                roomId,
                roomType: (_a = roomRow === null || roomRow === void 0 ? void 0 : roomRow.type) !== null && _a !== void 0 ? _a : 'Unknown',
                hotelId: (_b = roomRow === null || roomRow === void 0 ? void 0 : roomRow.hotelId) !== null && _b !== void 0 ? _b : '',
                maxOccupancy: (_c = roomRow === null || roomRow === void 0 ? void 0 : roomRow.maxOccupancy) !== null && _c !== void 0 ? _c : 0,
                totalInventory: (_d = roomRow === null || roomRow === void 0 ? void 0 : roomRow.totalInventory) !== null && _d !== void 0 ? _d : 0,
                minAvailable: 0,
                nights: [],
                soldOutNights: [],
            };
            if (!roomRow) {
                return Object.assign(Object.assign({}, empty), { available: false, reason: 'Room type not found' });
            }
            if (nights.length === 0) {
                return Object.assign(Object.assign({}, empty), { available: false, reason: 'Check-out must be after check-in' });
            }
            if (numRooms <= 0 || numGuests <= 0) {
                return Object.assign(Object.assign({}, empty), { available: false, reason: 'Rooms and guests must be at least 1' });
            }
            const capacity = roomRow.maxOccupancy * numRooms;
            if (numGuests > capacity) {
                return Object.assign(Object.assign({}, empty), { available: false, reason: `${numRooms} ${roomRow.type} room(s) sleep up to ${capacity} guest(s); you asked for ${numGuests}.` });
            }
            const reservedRows = yield executor
                .select({ date: schema_1.roomDateInventory.date, reserved: schema_1.roomDateInventory.units_reserved })
                .from(schema_1.roomDateInventory)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.roomDateInventory.room_id, roomId), (0, drizzle_orm_1.inArray)(schema_1.roomDateInventory.date, nights)));
            const reservedByNight = new Map(reservedRows.map((r) => [(0, dates_1.toNightKey)(r.date), r.reserved]));
            const nightRows = nights.map((date) => {
                var _a;
                const reserved = (_a = reservedByNight.get(date)) !== null && _a !== void 0 ? _a : 0;
                return {
                    date,
                    reserved,
                    total: roomRow.totalInventory,
                    available: Math.max(0, roomRow.totalInventory - reserved),
                };
            });
            const minAvailable = nightRows.reduce((min, n) => Math.min(min, n.available), Infinity);
            const soldOutNights = nightRows.filter((n) => n.available < numRooms).map((n) => n.date);
            const result = Object.assign(Object.assign({}, empty), { roomType: roomRow.type, hotelId: roomRow.hotelId, maxOccupancy: roomRow.maxOccupancy, totalInventory: roomRow.totalInventory, minAvailable: Number.isFinite(minAvailable) ? minAvailable : 0, nights: nightRows, soldOutNights });
            if (soldOutNights.length > 0) {
                return Object.assign(Object.assign({}, result), { available: false, reason: soldOutNights.length === nights.length
                        ? `No ${roomRow.type} rooms left for these dates.`
                        : `Only ${result.minAvailable} ${roomRow.type} room(s) left on ${soldOutNights.join(', ')}.` });
            }
            return Object.assign(Object.assign({}, result), { available: true });
        });
    }
    /**
     * Reserves `numRooms` for every night of the stay. Must run inside a
     * transaction — it takes a row lock on the room so concurrent reservations
     * serialise instead of racing, and it relies on the caller rolling back if it
     * throws.
     *
     * @throws InventoryError when any night would be oversold.
     */
    reserve(tx, roomId, checkIn, checkOut, numRooms) {
        return __awaiter(this, void 0, void 0, function* () {
            const nights = (0, dates_1.nightsBetween)(checkIn, checkOut);
            if (nights.length === 0)
                throw new InventoryError('Check-out must be after check-in');
            if (numRooms <= 0)
                throw new InventoryError('At least one room is required');
            // Serialises every reservation touching this room. Held until commit.
            const [locked] = yield tx.execute((0, drizzle_orm_1.sql) `SELECT id, type, total_inventory FROM ${schema_1.room} WHERE id = ${roomId} FOR UPDATE`).then((r) => (Array.isArray(r) ? r : r.rows));
            if (!locked)
                throw new InventoryError('Room type not found');
            // Add the rooms to every night, creating night rows on first use. The
            // range is contiguous, so generate_series expands it server-side and every
            // value stays a bind parameter.
            const firstNight = nights[0];
            const lastNight = nights[nights.length - 1];
            yield tx.execute((0, drizzle_orm_1.sql) `
      INSERT INTO ${schema_1.roomDateInventory} (room_id, date, units_reserved, updated_at)
      SELECT ${roomId}::uuid, night::date, ${numRooms}, NOW()
      FROM generate_series(${firstNight}::date, ${lastNight}::date, INTERVAL '1 day') AS night
      ON CONFLICT (room_id, date) DO UPDATE
        SET units_reserved = ${schema_1.roomDateInventory}.units_reserved + ${numRooms},
            updated_at     = NOW()
    `);
            // Then assert we did not exceed capacity on any night. Because the room row
            // is locked, no other reservation can slip in between the write and this
            // check; a violation rolls the whole transaction back.
            const overbooked = yield tx
                .select({ date: schema_1.roomDateInventory.date, reserved: schema_1.roomDateInventory.units_reserved })
                .from(schema_1.roomDateInventory)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.roomDateInventory.room_id, roomId), (0, drizzle_orm_1.inArray)(schema_1.roomDateInventory.date, nights), (0, drizzle_orm_1.sql) `${schema_1.roomDateInventory.units_reserved} > ${locked.total_inventory}`));
            if (overbooked.length > 0) {
                const soldOut = overbooked.map((r) => (0, dates_1.toNightKey)(r.date));
                throw new InventoryError(`${locked.type} is no longer available on ${soldOut.join(', ')}. Someone booked it first.`, soldOut);
            }
        });
    }
    /** Removes a previously reserved block. Used by release paths only. */
    unreserve(tx, roomId, checkIn, checkOut, numRooms) {
        return __awaiter(this, void 0, void 0, function* () {
            const nights = (0, dates_1.nightsBetween)(checkIn, checkOut);
            if (nights.length === 0 || numRooms <= 0)
                return;
            yield tx
                .update(schema_1.roomDateInventory)
                .set({
                // Clamped at zero: a double-release can never manufacture inventory.
                units_reserved: (0, drizzle_orm_1.sql) `GREATEST(0, ${schema_1.roomDateInventory.units_reserved} - ${numRooms})`,
                updated_at: new Date(),
            })
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.roomDateInventory.room_id, roomId), (0, drizzle_orm_1.inArray)(schema_1.roomDateInventory.date, nights)));
        });
    }
    /**
     * Releases every room held by a booking, exactly once.
     *
     * Idempotency is enforced by a conditional update on `inventory_released_at`:
     * only the caller that actually flips it from NULL proceeds. This is the
     * guard the old `processExpiredCheckouts()` lacked — it re-credited inventory
     * on every invocation, inflating the counter without bound.
     *
     * @returns rooms actually released (0 if it had already been done)
     */
    releaseForBooking(tx, bookingId) {
        return __awaiter(this, void 0, void 0, function* () {
            const claimed = yield tx
                .update(schema_1.bookings)
                .set({ inventory_released_at: new Date(), updated_at: new Date() })
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.bookings.id, bookingId), (0, drizzle_orm_1.isNull)(schema_1.bookings.inventory_released_at)))
                .returning({ id: schema_1.bookings.id });
            if (claimed.length === 0)
                return 0; // already released by someone else
            const items = yield tx
                .select({
                roomId: schema_1.bookingItems.room_id,
                quantity: schema_1.bookingItems.quantity,
                startDate: schema_1.bookingItems.start_date,
                endDate: schema_1.bookingItems.end_date,
            })
                .from(schema_1.bookingItems)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.bookingItems.booking_id, bookingId), (0, drizzle_orm_1.eq)(schema_1.bookingItems.item_type, 'room')));
            let released = 0;
            for (const item of items) {
                if (!item.roomId)
                    continue;
                yield this.unreserve(tx, item.roomId, item.startDate, item.endDate, item.quantity);
                released += item.quantity;
            }
            return released;
        });
    }
    /**
     * Availability for every room type in a hotel over a stay, in one round trip.
     * Backs the hotel page and the booking screen.
     */
    forHotel(hotelId, checkIn, checkOut) {
        return __awaiter(this, void 0, void 0, function* () {
            const nights = (0, dates_1.nightsBetween)(checkIn, checkOut);
            const rooms = yield database_1.database
                .select({ id: schema_1.room.id, totalInventory: schema_1.room.total_inventory })
                .from(schema_1.room)
                .where((0, drizzle_orm_1.eq)(schema_1.room.hotel_id, hotelId));
            const result = new Map();
            if (rooms.length === 0)
                return result;
            if (nights.length === 0) {
                rooms.forEach((r) => result.set(r.id, { totalInventory: r.totalInventory, minAvailable: r.totalInventory }));
                return result;
            }
            // Peak reservation per room across the requested nights.
            const peaks = yield database_1.database
                .select({
                roomId: schema_1.roomDateInventory.room_id,
                peak: (0, drizzle_orm_1.sql) `MAX(${schema_1.roomDateInventory.units_reserved})`,
            })
                .from(schema_1.roomDateInventory)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.inArray)(schema_1.roomDateInventory.room_id, rooms.map((r) => r.id)), (0, drizzle_orm_1.inArray)(schema_1.roomDateInventory.date, nights)))
                .groupBy(schema_1.roomDateInventory.room_id);
            const peakByRoom = new Map(peaks.map((p) => [p.roomId, Number(p.peak) || 0]));
            rooms.forEach((r) => {
                var _a;
                const peak = (_a = peakByRoom.get(r.id)) !== null && _a !== void 0 ? _a : 0;
                result.set(r.id, {
                    totalInventory: r.totalInventory,
                    minAvailable: Math.max(0, r.totalInventory - peak),
                });
            });
            return result;
        });
    }
    /**
     * Expires bookings whose payment window has closed and returns their rooms.
     * Idempotent per booking via `releaseForBooking`. Intended for a scheduled
     * job, not for the read path — the old code ran this inside `getUserBookings`.
     */
    expireStaleHolds() {
        return __awaiter(this, arguments, void 0, function* (now = new Date()) {
            const stale = yield database_1.database
                .select({ id: schema_1.bookings.id })
                .from(schema_1.bookings)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.bookings.status, 'pending_payment'), (0, drizzle_orm_1.isNull)(schema_1.bookings.inventory_released_at), (0, drizzle_orm_1.lte)(schema_1.bookings.hold_expires_at, now)));
            let roomsReleased = 0;
            let expired = 0;
            for (const { id } of stale) {
                yield database_1.database.transaction((tx) => __awaiter(this, void 0, void 0, function* () {
                    // Re-read under the transaction: a webhook may have confirmed this
                    // booking between the scan above and now.
                    const [current] = yield tx
                        .select({ status: schema_1.bookings.status })
                        .from(schema_1.bookings)
                        .where((0, drizzle_orm_1.eq)(schema_1.bookings.id, id))
                        .limit(1);
                    if (!current || current.status !== 'pending_payment')
                        return;
                    roomsReleased += yield exports.availabilityRepository.releaseForBooking(tx, id);
                    yield tx
                        .update(schema_1.bookings)
                        .set({
                        status: 'expired',
                        payment_status: 'failed',
                        cancelled: true,
                        cancellation_timestamp: now,
                        cancellation_reason: 'Payment window closed before payment was received',
                        updated_at: now,
                    })
                        .where((0, drizzle_orm_1.eq)(schema_1.bookings.id, id));
                    expired += 1;
                }));
            }
            return { expired, roomsReleased };
        });
    }
    /**
     * Marks confirmed stays whose check-out has passed as completed, and drops
     * their now-irrelevant night holds.
     */
    completePastStays() {
        return __awaiter(this, arguments, void 0, function* (now = new Date()) {
            const past = yield database_1.database
                .select({ id: schema_1.bookings.id })
                .from(schema_1.bookings)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.bookings.status, 'confirmed'), (0, drizzle_orm_1.lte)(schema_1.bookings.check_out_date, now)));
            for (const { id } of past) {
                yield database_1.database.transaction((tx) => __awaiter(this, void 0, void 0, function* () {
                    yield exports.availabilityRepository.releaseForBooking(tx, id);
                    yield tx
                        .update(schema_1.bookings)
                        .set({ status: 'completed', updated_at: now })
                        .where((0, drizzle_orm_1.eq)(schema_1.bookings.id, id));
                }));
            }
            return past.length;
        });
    }
    /**
     * Drops night rows that are entirely in the past. Housekeeping only — the
     * booking record remains the source of truth for history.
     */
    pruneOldNights(before) {
        return __awaiter(this, void 0, void 0, function* () {
            yield database_1.database
                .delete(schema_1.roomDateInventory)
                .where((0, drizzle_orm_1.lte)(schema_1.roomDateInventory.date, (0, dates_1.toNightKey)(before)));
        });
    }
}
exports.availabilityRepository = new AvailabilityRepository();

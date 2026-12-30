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

import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { DbExecutor, database } from '../utils/config/database';
import { bookingItems, bookings, room, roomDateInventory } from '../utils/config/schema';
import { NightKey, nightsBetween, toNightKey } from '../utils/dates';

export type NightAvailability = {
  date: NightKey;
  reserved: number;
  total: number;
  available: number;
};

export type AvailabilityResult = {
  available: boolean;
  reason?: string;
  roomId: string;
  roomType: string;
  hotelId: string;
  maxOccupancy: number;
  totalInventory: number;
  /** Smallest number of free rooms across every requested night. */
  minAvailable: number;
  nights: NightAvailability[];
  soldOutNights: NightKey[];
};

/** Raised when a reservation cannot be satisfied. Callers roll the tx back. */
export class InventoryError extends Error {
  constructor(message: string, readonly soldOutNights: NightKey[] = []) {
    super(message);
    this.name = 'InventoryError';
  }
}

class AvailabilityRepository {
  /**
   * Read-only availability across a stay. Never mutates; safe to call from
   * search and hotel pages.
   */
  async check(
    roomId: string,
    checkIn: Date,
    checkOut: Date,
    numGuests: number,
    numRooms: number,
    executor: DbExecutor = database,
  ): Promise<AvailabilityResult> {
    const nights = nightsBetween(checkIn, checkOut);

    const [roomRow] = await executor
      .select({
        id: room.id,
        type: room.type,
        hotelId: room.hotel_id,
        maxOccupancy: room.max_occupancy,
        totalInventory: room.total_inventory,
      })
      .from(room)
      .where(eq(room.id, roomId))
      .limit(1);

    const empty = {
      roomId,
      roomType: roomRow?.type ?? 'Unknown',
      hotelId: roomRow?.hotelId ?? '',
      maxOccupancy: roomRow?.maxOccupancy ?? 0,
      totalInventory: roomRow?.totalInventory ?? 0,
      minAvailable: 0,
      nights: [] as NightAvailability[],
      soldOutNights: [] as NightKey[],
    };

    if (!roomRow) {
      return { ...empty, available: false, reason: 'Room type not found' };
    }
    if (nights.length === 0) {
      return { ...empty, available: false, reason: 'Check-out must be after check-in' };
    }
    if (numRooms <= 0 || numGuests <= 0) {
      return { ...empty, available: false, reason: 'Rooms and guests must be at least 1' };
    }

    const capacity = roomRow.maxOccupancy * numRooms;
    if (numGuests > capacity) {
      return {
        ...empty,
        available: false,
        reason: `${numRooms} ${roomRow.type} room(s) sleep up to ${capacity} guest(s); you asked for ${numGuests}.`,
      };
    }

    const reservedRows = await executor
      .select({ date: roomDateInventory.date, reserved: roomDateInventory.units_reserved })
      .from(roomDateInventory)
      .where(and(eq(roomDateInventory.room_id, roomId), inArray(roomDateInventory.date, nights)));

    const reservedByNight = new Map(reservedRows.map((r) => [toNightKey(r.date), r.reserved]));

    const nightRows: NightAvailability[] = nights.map((date) => {
      const reserved = reservedByNight.get(date) ?? 0;
      return {
        date,
        reserved,
        total: roomRow.totalInventory,
        available: Math.max(0, roomRow.totalInventory - reserved),
      };
    });

    const minAvailable = nightRows.reduce((min, n) => Math.min(min, n.available), Infinity);
    const soldOutNights = nightRows.filter((n) => n.available < numRooms).map((n) => n.date);

    const result = {
      ...empty,
      roomType: roomRow.type,
      hotelId: roomRow.hotelId,
      maxOccupancy: roomRow.maxOccupancy,
      totalInventory: roomRow.totalInventory,
      minAvailable: Number.isFinite(minAvailable) ? minAvailable : 0,
      nights: nightRows,
      soldOutNights,
    };

    if (soldOutNights.length > 0) {
      return {
        ...result,
        available: false,
        reason:
          soldOutNights.length === nights.length
            ? `No ${roomRow.type} rooms left for these dates.`
            : `Only ${result.minAvailable} ${roomRow.type} room(s) left on ${soldOutNights.join(', ')}.`,
      };
    }

    return { ...result, available: true };
  }

  /**
   * Reserves `numRooms` for every night of the stay. Must run inside a
   * transaction — it takes a row lock on the room so concurrent reservations
   * serialise instead of racing, and it relies on the caller rolling back if it
   * throws.
   *
   * @throws InventoryError when any night would be oversold.
   */
  async reserve(
    tx: DbExecutor,
    roomId: string,
    checkIn: Date,
    checkOut: Date,
    numRooms: number,
  ): Promise<void> {
    const nights = nightsBetween(checkIn, checkOut);
    if (nights.length === 0) throw new InventoryError('Check-out must be after check-in');
    if (numRooms <= 0) throw new InventoryError('At least one room is required');

    // Serialises every reservation touching this room. Held until commit.
    const [locked] = await tx.execute(
      sql`SELECT id, type, total_inventory FROM ${room} WHERE id = ${roomId} FOR UPDATE`,
    ).then((r: any) => (Array.isArray(r) ? r : r.rows) as { id: string; type: string; total_inventory: number }[]);

    if (!locked) throw new InventoryError('Room type not found');

    // Add the rooms to every night, creating night rows on first use. The
    // range is contiguous, so generate_series expands it server-side and every
    // value stays a bind parameter.
    const firstNight = nights[0];
    const lastNight = nights[nights.length - 1];

    await tx.execute(sql`
      INSERT INTO ${roomDateInventory} (room_id, date, units_reserved, updated_at)
      SELECT ${roomId}::uuid, night::date, ${numRooms}, NOW()
      FROM generate_series(${firstNight}::date, ${lastNight}::date, INTERVAL '1 day') AS night
      ON CONFLICT (room_id, date) DO UPDATE
        SET units_reserved = ${roomDateInventory}.units_reserved + ${numRooms},
            updated_at     = NOW()
    `);

    // Then assert we did not exceed capacity on any night. Because the room row
    // is locked, no other reservation can slip in between the write and this
    // check; a violation rolls the whole transaction back.
    const overbooked = await tx
      .select({ date: roomDateInventory.date, reserved: roomDateInventory.units_reserved })
      .from(roomDateInventory)
      .where(
        and(
          eq(roomDateInventory.room_id, roomId),
          inArray(roomDateInventory.date, nights),
          sql`${roomDateInventory.units_reserved} > ${locked.total_inventory}`,
        ),
      );

    if (overbooked.length > 0) {
      const soldOut = overbooked.map((r) => toNightKey(r.date));
      throw new InventoryError(
        `${locked.type} is no longer available on ${soldOut.join(', ')}. Someone booked it first.`,
        soldOut,
      );
    }
  }

  /** Removes a previously reserved block. Used by release paths only. */
  async unreserve(
    tx: DbExecutor,
    roomId: string,
    checkIn: Date,
    checkOut: Date,
    numRooms: number,
  ): Promise<void> {
    const nights = nightsBetween(checkIn, checkOut);
    if (nights.length === 0 || numRooms <= 0) return;

    await tx
      .update(roomDateInventory)
      .set({
        // Clamped at zero: a double-release can never manufacture inventory.
        units_reserved: sql`GREATEST(0, ${roomDateInventory.units_reserved} - ${numRooms})`,
        updated_at: new Date(),
      })
      .where(
        and(eq(roomDateInventory.room_id, roomId), inArray(roomDateInventory.date, nights)),
      );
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
  async releaseForBooking(tx: DbExecutor, bookingId: string): Promise<number> {
    const claimed = await tx
      .update(bookings)
      .set({ inventory_released_at: new Date(), updated_at: new Date() })
      .where(and(eq(bookings.id, bookingId), isNull(bookings.inventory_released_at)))
      .returning({ id: bookings.id });

    if (claimed.length === 0) return 0; // already released by someone else

    const items = await tx
      .select({
        roomId: bookingItems.room_id,
        quantity: bookingItems.quantity,
        startDate: bookingItems.start_date,
        endDate: bookingItems.end_date,
      })
      .from(bookingItems)
      .where(and(eq(bookingItems.booking_id, bookingId), eq(bookingItems.item_type, 'room')));

    let released = 0;
    for (const item of items) {
      if (!item.roomId) continue;
      await this.unreserve(tx, item.roomId, item.startDate, item.endDate, item.quantity);
      released += item.quantity;
    }
    return released;
  }

  /**
   * Availability for every room type in a hotel over a stay, in one round trip.
   * Backs the hotel page and the booking screen.
   */
  async forHotel(
    hotelId: string,
    checkIn: Date,
    checkOut: Date,
  ): Promise<Map<string, { totalInventory: number; minAvailable: number }>> {
    const nights = nightsBetween(checkIn, checkOut);
    const rooms = await database
      .select({ id: room.id, totalInventory: room.total_inventory })
      .from(room)
      .where(eq(room.hotel_id, hotelId));

    const result = new Map<string, { totalInventory: number; minAvailable: number }>();
    if (rooms.length === 0) return result;

    if (nights.length === 0) {
      rooms.forEach((r) =>
        result.set(r.id, { totalInventory: r.totalInventory, minAvailable: r.totalInventory }),
      );
      return result;
    }

    // Peak reservation per room across the requested nights.
    const peaks = await database
      .select({
        roomId: roomDateInventory.room_id,
        peak: sql<number>`MAX(${roomDateInventory.units_reserved})`,
      })
      .from(roomDateInventory)
      .where(
        and(
          inArray(
            roomDateInventory.room_id,
            rooms.map((r) => r.id),
          ),
          inArray(roomDateInventory.date, nights),
        ),
      )
      .groupBy(roomDateInventory.room_id);

    const peakByRoom = new Map(peaks.map((p) => [p.roomId, Number(p.peak) || 0]));

    rooms.forEach((r) => {
      const peak = peakByRoom.get(r.id) ?? 0;
      result.set(r.id, {
        totalInventory: r.totalInventory,
        minAvailable: Math.max(0, r.totalInventory - peak),
      });
    });

    return result;
  }

  /**
   * Expires bookings whose payment window has closed and returns their rooms.
   * Idempotent per booking via `releaseForBooking`. Intended for a scheduled
   * job, not for the read path — the old code ran this inside `getUserBookings`.
   */
  async expireStaleHolds(now: Date = new Date()): Promise<{ expired: number; roomsReleased: number }> {
    const stale = await database
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.status, 'pending_payment'),
          isNull(bookings.inventory_released_at),
          lte(bookings.hold_expires_at, now),
        ),
      );

    let roomsReleased = 0;
    let expired = 0;

    for (const { id } of stale) {
      await database.transaction(async (tx) => {
        // Re-read under the transaction: a webhook may have confirmed this
        // booking between the scan above and now.
        const [current] = await tx
          .select({ status: bookings.status })
          .from(bookings)
          .where(eq(bookings.id, id))
          .limit(1);

        if (!current || current.status !== 'pending_payment') return;

        roomsReleased += await availabilityRepository.releaseForBooking(tx, id);
        await tx
          .update(bookings)
          .set({
            status: 'expired',
            payment_status: 'failed',
            cancelled: true,
            cancellation_timestamp: now,
            cancellation_reason: 'Payment window closed before payment was received',
            updated_at: now,
          })
          .where(eq(bookings.id, id));
        expired += 1;
      });
    }

    return { expired, roomsReleased };
  }

  /**
   * Marks confirmed stays whose check-out has passed as completed, and drops
   * their now-irrelevant night holds.
   */
  async completePastStays(now: Date = new Date()): Promise<number> {
    const past = await database
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.status, 'confirmed'), lte(bookings.check_out_date, now)));

    for (const { id } of past) {
      await database.transaction(async (tx) => {
        await availabilityRepository.releaseForBooking(tx, id);
        await tx
          .update(bookings)
          .set({ status: 'completed', updated_at: now })
          .where(eq(bookings.id, id));
      });
    }
    return past.length;
  }

  /**
   * Drops night rows that are entirely in the past. Housekeeping only — the
   * booking record remains the source of truth for history.
   */
  async pruneOldNights(before: Date): Promise<void> {
    await database
      .delete(roomDateInventory)
      .where(lte(roomDateInventory.date, toNightKey(before)));
  }
}

export const availabilityRepository = new AvailabilityRepository();

// Figures for the dashboard. Money comes only from paid bookings that were not cancelled, and
// amounts in different currencies are never added together.
import { and, count, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { database } from '../utils/config/database';
import { bookings, commissionLedger, hotels, room, userProfiles, userTable } from '../utils/config/schema';
import { startOfTodayUtc } from '../utils/dates';
import { availabilityRepository } from './availability';
import { lastDays } from './Places';

const PAID_STATUSES = ['confirmed', 'completed'] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

const isPaid = (booking: { status: string }) => (PAID_STATUSES as readonly string[]).includes(booking.status);
const dayOf = (date: Date) => date.toISOString().slice(0, 10);

type Money = { currency: string; paidByGuests: number; hotelShare: number; commission: number };

const getMoney = async (hotelId?: string, since?: Date): Promise<Money[]> => {
  const rows = await database
    .select({
      currency: commissionLedger.currency,
      paidByGuests: sql<string>`SUM(${commissionLedger.gross_amount})`,
      hotelShare: sql<string>`SUM(${commissionLedger.supplier_payout})`,
      commission: sql<string>`SUM(${commissionLedger.commission_amount})`,
    })
    .from(commissionLedger)
    .where(
      and(
        sql`${commissionLedger.state} <> 'reversed'`,
        hotelId ? eq(commissionLedger.hotel_id, hotelId) : undefined,
        since ? gte(commissionLedger.created_at, since) : undefined,
      ),
    )
    .groupBy(commissionLedger.currency);
  return rows.map((row) => ({
    currency: row.currency,
    paidByGuests: Number(row.paidByGuests),
    hotelShare: Number(row.hotelShare),
    commission: Number(row.commission),
  }));
};

/** Adds who is coming and what the hotel earns. Guests are named only once they have paid. */
export const addGuestsAndEarnings = async <T extends { id: string; user_id: string; status: string }>(rows: T[]) => {
  if (rows.length === 0) return [];
  const paidUserIds = [...new Set(rows.filter(isPaid).map((row) => row.user_id))];
  const guests = paidUserIds.length
    ? await database
        .select({
          id: userTable.id,
          username: userTable.username,
          firstName: userProfiles.first_name,
          lastName: userProfiles.last_name,
          phone: userProfiles.phone_number,
        })
        .from(userTable)
        .leftJoin(userProfiles, eq(userProfiles.user_id, userTable.id))
        .where(inArray(userTable.id, paidUserIds))
    : [];
  const guestById = new Map(
    guests.map((guest) => [
      guest.id,
      { name: [guest.firstName, guest.lastName].filter(Boolean).join(' ') || guest.username, phone: guest.phone },
    ]),
  );

  const shares = await database
    .select({ bookingId: commissionLedger.booking_id, share: sql<string>`SUM(${commissionLedger.supplier_payout})` })
    .from(commissionLedger)
    .where(and(inArray(commissionLedger.booking_id, rows.map((row) => row.id)), sql`${commissionLedger.state} <> 'reversed'`))
    .groupBy(commissionLedger.booking_id);
  const shareById = new Map(shares.map((row) => [row.bookingId, Number(row.share)]));

  return rows.map((row) => ({
    ...row,
    guest: isPaid(row) ? guestById.get(row.user_id) ?? null : null,
    hotel_share: shareById.get(row.id) ?? null,
  }));
};

export const getHotelSummary = async (hotelId: string, days: number) => {
  const today = startOfTodayUtc();
  const tomorrow = new Date(today.getTime() + DAY_MS);
  const since = new Date(today.getTime() - (days - 1) * DAY_MS);

  const [rows, rooms, free, money] = await Promise.all([
    database.select().from(bookings).where(eq(bookings.hotel_id, hotelId)),
    database.select({ id: room.id, total: room.total_inventory }).from(room).where(eq(room.hotel_id, hotelId)),
    availabilityRepository.forHotel(hotelId, today, tomorrow),
    getMoney(hotelId, since),
  ]);

  const paid = rows.filter(isPaid);
  const perDay = new Map<string, number>();
  paid.forEach((booking) => {
    const day = dayOf(booking.created_at);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
  });
  const totalRooms = rooms.reduce((sum, row) => sum + row.total, 0);
  const freeTonight = rooms.reduce((sum, row) => sum + (free.get(row.id)?.minAvailable ?? 0), 0);

  return {
    days,
    money,
    paidBookings: paid.filter((booking) => booking.created_at >= since).length,
    upcoming: paid.filter((booking) => booking.check_in_date >= today).length,
    arrivingToday: paid.filter((booking) => dayOf(booking.check_in_date) === dayOf(today)).length,
    leavingToday: paid.filter((booking) => dayOf(booking.check_out_date) === dayOf(today)).length,
    totalRooms,
    freeTonight,
    daily: lastDays(days).map((day) => ({ day, count: perDay.get(day) ?? 0 })),
  };
};

export const getTeamOverview = async (days: number) => {
  const since = new Date(startOfTodayUtc().getTime() - (days - 1) * DAY_MS);
  const [money, statusRows, dailyRows, refunds, missingPayout] = await Promise.all([
    getMoney(undefined, since),
    database
      .select({ status: bookings.status, total: count() })
      .from(bookings)
      .where(gte(bookings.created_at, since))
      .groupBy(bookings.status),
    database
      .select({ day: sql<string>`to_char(${bookings.created_at}, 'YYYY-MM-DD')`, total: count() })
      .from(bookings)
      .where(and(gte(bookings.created_at, since), inArray(bookings.status, [...PAID_STATUSES])))
      .groupBy(sql`1`),
    // The guest paid and then cancelled: someone has to send the money back by hand.
    database
      .select({ total: count() })
      .from(bookings)
      .where(and(eq(bookings.status, 'cancelled'), eq(bookings.payment_status, 'completed'))),
    // Bookable, but the payment provider has nowhere to send the hotel's share.
    database
      .select({ id: hotels.id, name: hotels.name })
      .from(hotels)
      .where(
        and(
          eq(hotels.status, 'active'),
          sql`COALESCE(${hotels.subaccount_id}, '') = ''`,
          sql`EXISTS (SELECT 1 FROM ${room} WHERE ${room.hotel_id} = ${hotels.id})`,
        ),
      ),
  ]);
  const perDay = new Map(dailyRows.map((row) => [row.day, Number(row.total)]));
  return {
    days,
    money,
    bookings: Object.fromEntries(statusRows.map((row) => [row.status, Number(row.total)])),
    refundsToSend: Number(refunds[0].total),
    hotelsWithoutPayout: missingPayout,
    daily: lastDays(days).map((day) => ({ day, count: perDay.get(day) ?? 0 })),
  };
};

export const getAllBookings = async (limit: number) => {
  const rows = await database
    .select({
      id: bookings.id,
      user_id: bookings.user_id,
      hotel_id: bookings.hotel_id,
      hotel_name: hotels.name,
      check_in_date: bookings.check_in_date,
      check_out_date: bookings.check_out_date,
      total_price: bookings.total_price,
      currency: bookings.currency,
      status: bookings.status,
      payment_status: bookings.payment_status,
      commission_total: bookings.commission_total,
      created_at: bookings.created_at,
    })
    .from(bookings)
    .leftJoin(hotels, eq(bookings.hotel_id, hotels.id))
    .orderBy(desc(bookings.created_at))
    .limit(limit);
  return addGuestsAndEarnings(rows);
};

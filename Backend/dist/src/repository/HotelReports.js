"use strict";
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
exports.getAllBookings = exports.getTeamOverview = exports.getHotelSummary = exports.addGuestsAndEarnings = void 0;
// Figures for the dashboard. Money comes only from paid bookings that were not cancelled, and
// amounts in different currencies are never added together.
const drizzle_orm_1 = require("drizzle-orm");
const database_1 = require("../utils/config/database");
const schema_1 = require("../utils/config/schema");
const dates_1 = require("../utils/dates");
const availability_1 = require("./availability");
const Places_1 = require("./Places");
const PAID_STATUSES = ['confirmed', 'completed'];
const DAY_MS = 24 * 60 * 60 * 1000;
const isPaid = (booking) => PAID_STATUSES.includes(booking.status);
const dayOf = (date) => date.toISOString().slice(0, 10);
const getMoney = (hotelId, since) => __awaiter(void 0, void 0, void 0, function* () {
    const rows = yield database_1.database
        .select({
        currency: schema_1.commissionLedger.currency,
        paidByGuests: (0, drizzle_orm_1.sql) `SUM(${schema_1.commissionLedger.gross_amount})`,
        hotelShare: (0, drizzle_orm_1.sql) `SUM(${schema_1.commissionLedger.supplier_payout})`,
        commission: (0, drizzle_orm_1.sql) `SUM(${schema_1.commissionLedger.commission_amount})`,
    })
        .from(schema_1.commissionLedger)
        .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.sql) `${schema_1.commissionLedger.state} <> 'reversed'`, hotelId ? (0, drizzle_orm_1.eq)(schema_1.commissionLedger.hotel_id, hotelId) : undefined, since ? (0, drizzle_orm_1.gte)(schema_1.commissionLedger.created_at, since) : undefined))
        .groupBy(schema_1.commissionLedger.currency);
    return rows.map((row) => ({
        currency: row.currency,
        paidByGuests: Number(row.paidByGuests),
        hotelShare: Number(row.hotelShare),
        commission: Number(row.commission),
    }));
});
/** Adds who is coming and what the hotel earns. Guests are named only once they have paid. */
const addGuestsAndEarnings = (rows) => __awaiter(void 0, void 0, void 0, function* () {
    if (rows.length === 0)
        return [];
    const paidUserIds = [...new Set(rows.filter(isPaid).map((row) => row.user_id))];
    const guests = paidUserIds.length
        ? yield database_1.database
            .select({
            id: schema_1.userTable.id,
            username: schema_1.userTable.username,
            firstName: schema_1.userProfiles.first_name,
            lastName: schema_1.userProfiles.last_name,
            phone: schema_1.userProfiles.phone_number,
        })
            .from(schema_1.userTable)
            .leftJoin(schema_1.userProfiles, (0, drizzle_orm_1.eq)(schema_1.userProfiles.user_id, schema_1.userTable.id))
            .where((0, drizzle_orm_1.inArray)(schema_1.userTable.id, paidUserIds))
        : [];
    const guestById = new Map(guests.map((guest) => [
        guest.id,
        { name: [guest.firstName, guest.lastName].filter(Boolean).join(' ') || guest.username, phone: guest.phone },
    ]));
    const shares = yield database_1.database
        .select({ bookingId: schema_1.commissionLedger.booking_id, share: (0, drizzle_orm_1.sql) `SUM(${schema_1.commissionLedger.supplier_payout})` })
        .from(schema_1.commissionLedger)
        .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.inArray)(schema_1.commissionLedger.booking_id, rows.map((row) => row.id)), (0, drizzle_orm_1.sql) `${schema_1.commissionLedger.state} <> 'reversed'`))
        .groupBy(schema_1.commissionLedger.booking_id);
    const shareById = new Map(shares.map((row) => [row.bookingId, Number(row.share)]));
    return rows.map((row) => {
        var _a, _b;
        return (Object.assign(Object.assign({}, row), { guest: isPaid(row) ? (_a = guestById.get(row.user_id)) !== null && _a !== void 0 ? _a : null : null, hotel_share: (_b = shareById.get(row.id)) !== null && _b !== void 0 ? _b : null }));
    });
});
exports.addGuestsAndEarnings = addGuestsAndEarnings;
const getHotelSummary = (hotelId, days) => __awaiter(void 0, void 0, void 0, function* () {
    const today = (0, dates_1.startOfTodayUtc)();
    const tomorrow = new Date(today.getTime() + DAY_MS);
    const since = new Date(today.getTime() - (days - 1) * DAY_MS);
    const [rows, rooms, free, money] = yield Promise.all([
        database_1.database.select().from(schema_1.bookings).where((0, drizzle_orm_1.eq)(schema_1.bookings.hotel_id, hotelId)),
        database_1.database.select({ id: schema_1.room.id, total: schema_1.room.total_inventory }).from(schema_1.room).where((0, drizzle_orm_1.eq)(schema_1.room.hotel_id, hotelId)),
        availability_1.availabilityRepository.forHotel(hotelId, today, tomorrow),
        getMoney(hotelId, since),
    ]);
    const paid = rows.filter(isPaid);
    const perDay = new Map();
    paid.forEach((booking) => {
        var _a;
        const day = dayOf(booking.created_at);
        perDay.set(day, ((_a = perDay.get(day)) !== null && _a !== void 0 ? _a : 0) + 1);
    });
    const totalRooms = rooms.reduce((sum, row) => sum + row.total, 0);
    const freeTonight = rooms.reduce((sum, row) => { var _a, _b; return sum + ((_b = (_a = free.get(row.id)) === null || _a === void 0 ? void 0 : _a.minAvailable) !== null && _b !== void 0 ? _b : 0); }, 0);
    return {
        days,
        money,
        paidBookings: paid.filter((booking) => booking.created_at >= since).length,
        upcoming: paid.filter((booking) => booking.check_in_date >= today).length,
        arrivingToday: paid.filter((booking) => dayOf(booking.check_in_date) === dayOf(today)).length,
        leavingToday: paid.filter((booking) => dayOf(booking.check_out_date) === dayOf(today)).length,
        totalRooms,
        freeTonight,
        daily: (0, Places_1.lastDays)(days).map((day) => { var _a; return ({ day, count: (_a = perDay.get(day)) !== null && _a !== void 0 ? _a : 0 }); }),
    };
});
exports.getHotelSummary = getHotelSummary;
const getTeamOverview = (days) => __awaiter(void 0, void 0, void 0, function* () {
    const since = new Date((0, dates_1.startOfTodayUtc)().getTime() - (days - 1) * DAY_MS);
    const [money, statusRows, dailyRows, refunds, missingPayout] = yield Promise.all([
        getMoney(undefined, since),
        database_1.database
            .select({ status: schema_1.bookings.status, total: (0, drizzle_orm_1.count)() })
            .from(schema_1.bookings)
            .where((0, drizzle_orm_1.gte)(schema_1.bookings.created_at, since))
            .groupBy(schema_1.bookings.status),
        database_1.database
            .select({ day: (0, drizzle_orm_1.sql) `to_char(${schema_1.bookings.created_at}, 'YYYY-MM-DD')`, total: (0, drizzle_orm_1.count)() })
            .from(schema_1.bookings)
            .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.gte)(schema_1.bookings.created_at, since), (0, drizzle_orm_1.inArray)(schema_1.bookings.status, [...PAID_STATUSES])))
            .groupBy((0, drizzle_orm_1.sql) `1`),
        // The guest paid and then cancelled: someone has to send the money back by hand.
        database_1.database
            .select({ total: (0, drizzle_orm_1.count)() })
            .from(schema_1.bookings)
            .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.bookings.status, 'cancelled'), (0, drizzle_orm_1.eq)(schema_1.bookings.payment_status, 'completed'))),
        // Bookable, but the payment provider has nowhere to send the hotel's share.
        database_1.database
            .select({ id: schema_1.hotels.id, name: schema_1.hotels.name })
            .from(schema_1.hotels)
            .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.hotels.status, 'active'), (0, drizzle_orm_1.sql) `COALESCE(${schema_1.hotels.subaccount_id}, '') = ''`, (0, drizzle_orm_1.sql) `EXISTS (SELECT 1 FROM ${schema_1.room} WHERE ${schema_1.room.hotel_id} = ${schema_1.hotels.id})`)),
    ]);
    const perDay = new Map(dailyRows.map((row) => [row.day, Number(row.total)]));
    return {
        days,
        money,
        bookings: Object.fromEntries(statusRows.map((row) => [row.status, Number(row.total)])),
        refundsToSend: Number(refunds[0].total),
        hotelsWithoutPayout: missingPayout,
        daily: (0, Places_1.lastDays)(days).map((day) => { var _a; return ({ day, count: (_a = perDay.get(day)) !== null && _a !== void 0 ? _a : 0 }); }),
    };
});
exports.getTeamOverview = getTeamOverview;
const getAllBookings = (limit) => __awaiter(void 0, void 0, void 0, function* () {
    const rows = yield database_1.database
        .select({
        id: schema_1.bookings.id,
        user_id: schema_1.bookings.user_id,
        hotel_id: schema_1.bookings.hotel_id,
        hotel_name: schema_1.hotels.name,
        check_in_date: schema_1.bookings.check_in_date,
        check_out_date: schema_1.bookings.check_out_date,
        total_price: schema_1.bookings.total_price,
        currency: schema_1.bookings.currency,
        status: schema_1.bookings.status,
        payment_status: schema_1.bookings.payment_status,
        commission_total: schema_1.bookings.commission_total,
        created_at: schema_1.bookings.created_at,
    })
        .from(schema_1.bookings)
        .leftJoin(schema_1.hotels, (0, drizzle_orm_1.eq)(schema_1.bookings.hotel_id, schema_1.hotels.id))
        .orderBy((0, drizzle_orm_1.desc)(schema_1.bookings.created_at))
        .limit(limit);
    return (0, exports.addGuestsAndEarnings)(rows);
});
exports.getAllBookings = getAllBookings;

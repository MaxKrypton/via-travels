"use strict";
/**
 * Date handling for stays.
 *
 * All night keys are UTC calendar dates ("YYYY-MM-DD"). A stay from the 3rd to
 * the 6th occupies the nights of the 3rd, 4th and 5th — the check-out date is
 * never an occupied night. Getting this wrong by one night is the classic
 * source of phantom sold-out dates, so the boundary lives here and nowhere else.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseStayDate = exports.startOfTodayUtc = exports.countNights = exports.nightsBetween = exports.fromNightKey = exports.toNightKey = void 0;
/** UTC calendar date of a timestamp, as a night key. */
const toNightKey = (value) => {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
        throw new Error(`Invalid date: ${String(value)}`);
    }
    return date.toISOString().slice(0, 10);
};
exports.toNightKey = toNightKey;
/** Midnight UTC on the given night. */
const fromNightKey = (key) => new Date(`${key}T00:00:00.000Z`);
exports.fromNightKey = fromNightKey;
/**
 * Every night occupied by a stay: check-in inclusive, check-out exclusive.
 * Returns [] when check-out is not strictly after check-in.
 */
const nightsBetween = (checkIn, checkOut) => {
    const nights = [];
    const cursor = (0, exports.fromNightKey)((0, exports.toNightKey)(checkIn));
    const end = (0, exports.fromNightKey)((0, exports.toNightKey)(checkOut));
    while (cursor < end) {
        nights.push((0, exports.toNightKey)(cursor));
        cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return nights;
};
exports.nightsBetween = nightsBetween;
/** Number of chargeable nights in a stay. */
const countNights = (checkIn, checkOut) => (0, exports.nightsBetween)(checkIn, checkOut).length;
exports.countNights = countNights;
/** Midnight UTC today — the earliest date a stay may begin. */
const startOfTodayUtc = () => (0, exports.fromNightKey)((0, exports.toNightKey)(new Date()));
exports.startOfTodayUtc = startOfTodayUtc;
/**
 * Parses a client-supplied date. Accepts "YYYY-MM-DD" (anchored to UTC midnight
 * so a traveller's timezone can't shift the night) or a full ISO timestamp.
 */
const parseStayDate = (value, field) => {
    if (value instanceof Date)
        return value;
    if (typeof value !== 'string' || !value.trim()) {
        throw new Error(`${field} is required`);
    }
    const trimmed = value.trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
        ? new Date(`${trimmed}T00:00:00.000Z`)
        : new Date(trimmed);
    if (Number.isNaN(date.getTime())) {
        throw new Error(`${field} is not a valid date`);
    }
    return date;
};
exports.parseStayDate = parseStayDate;

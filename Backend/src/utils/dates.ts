/**
 * Date handling for stays.
 *
 * All night keys are UTC calendar dates ("YYYY-MM-DD"). A stay from the 3rd to
 * the 6th occupies the nights of the 3rd, 4th and 5th — the check-out date is
 * never an occupied night. Getting this wrong by one night is the classic
 * source of phantom sold-out dates, so the boundary lives here and nowhere else.
 */

export type NightKey = string; // YYYY-MM-DD

/** UTC calendar date of a timestamp, as a night key. */
export const toNightKey = (value: Date | string): NightKey => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date: ${String(value)}`);
  }
  return date.toISOString().slice(0, 10);
};

/** Midnight UTC on the given night. */
export const fromNightKey = (key: NightKey): Date => new Date(`${key}T00:00:00.000Z`);

/**
 * Every night occupied by a stay: check-in inclusive, check-out exclusive.
 * Returns [] when check-out is not strictly after check-in.
 */
export const nightsBetween = (checkIn: Date, checkOut: Date): NightKey[] => {
  const nights: NightKey[] = [];
  const cursor = fromNightKey(toNightKey(checkIn));
  const end = fromNightKey(toNightKey(checkOut));

  while (cursor < end) {
    nights.push(toNightKey(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return nights;
};

/** Number of chargeable nights in a stay. */
export const countNights = (checkIn: Date, checkOut: Date): number =>
  nightsBetween(checkIn, checkOut).length;

/** Midnight UTC today — the earliest date a stay may begin. */
export const startOfTodayUtc = (): Date => fromNightKey(toNightKey(new Date()));

/**
 * Parses a client-supplied date. Accepts "YYYY-MM-DD" (anchored to UTC midnight
 * so a traveller's timezone can't shift the night) or a full ISO timestamp.
 */
export const parseStayDate = (value: unknown, field: string): Date => {
  if (value instanceof Date) return value;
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

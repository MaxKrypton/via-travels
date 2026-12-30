// Dates for a hotel stay.
//
// A night is a calendar day, not a moment in time. toISOString() turns a date into London
// time first, so just after midnight in Kigali it gives yesterday. These helpers use the date
// the person sees on their phone.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export const toDateKey = (date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');

export const fromDateKey = (key) => {
  const [year, month, day] = String(key).slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day);
};

export const addDays = (date, days) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export const countNights = (checkIn, checkOut) =>
  Math.round(
    (Date.UTC(checkOut.getFullYear(), checkOut.getMonth(), checkOut.getDate()) -
      Date.UTC(checkIn.getFullYear(), checkIn.getMonth(), checkIn.getDate())) /
      86400000,
  );

/** Reads the first date of a saved label such as "Jan 5, 2027 - Jan 8, 2027". */
export const parseTripStart = (label) => {
  const match = String(label || '').match(/([A-Za-z]{3})[a-z]*\s+(\d{1,2}),\s*(\d{4})/);
  const month = match ? MONTHS.indexOf(match[1].toLowerCase()) : -1;
  return month >= 0 ? new Date(Number(match[3]), month, Number(match[2])) : null;
};

/**
 * Turns the days a plan mentions a hotel into check-in and check-out dates.
 * Day 2 and day 3 means two nights: in on day 2, out on day 4. The last day of a longer trip
 * is the day home, so it is not counted as a night.
 */
export const getStayForHotel = (days, tripStart, durationDays) => {
  if (!Array.isArray(days) || days.length === 0) return null;

  const nights = durationDays > 1 ? days.filter((day) => day < durationDays) : days;
  if (nights.length === 0) return null;

  const firstDay = nights[0];
  let lastDay = firstDay;
  while (nights.includes(lastDay + 1)) lastDay += 1;

  const label = firstDay === lastDay ? `Day ${firstDay}` : `Days ${firstDay}\u2013${lastDay}`;
  if (!tripStart || tripStart < addDays(new Date(), 0)) return { label, checkIn: null, checkOut: null };

  return {
    label,
    checkIn: toDateKey(addDays(tripStart, firstDay - 1)),
    checkOut: toDateKey(addDays(tripStart, lastDay)),
  };
};

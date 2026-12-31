// Plans a few hours or a day out in Kigali from the places in the database. It runs on the phone,
// so it is instant, free and works again and again.
//
// It reads these tags on a place: "cafe", "restaurant" or "day-out" for what it is, "area:kacyiru"
// for where, "days:4,5,6,0" for the weekdays it opens (0 is Sunday), plus "cheap", "free",
// "upscale", "evening", "evening-only", "book-ahead" and one tag per mood.

const has = (place, tag) => !!place.tags?.includes(tag);
const tagValue = (place, name) => place.tags?.find((tag) => tag.startsWith(`${name}:`))?.slice(name.length + 1);

export const CHEAP_LIMIT_RWF = 5000;

export const MOODS = [
  { key: null, label: "Surprise me" },
  { key: "chill", label: "Chill" },
  { key: "outdoors", label: "Outdoors" },
  { key: "culture", label: "Art & culture" },
  { key: "fun", label: "Fun & games" },
];

const coffee = { key: "coffee", time: "10:00", title: "Coffee" };
const morning = { key: "morning", time: "11:30", title: "Something to do" };

export const LENGTHS = [
  { key: "cafe", label: "Just a café", slots: [coffee] },
  { key: "half", label: "Half a day", slots: [coffee, morning] },
  {
    key: "full",
    label: "Whole day",
    slots: [
      coffee,
      morning,
      { key: "lunch", time: "13:30", title: "Lunch" },
      { key: "afternoon", time: "15:30", title: "Afternoon" },
    ],
  },
  {
    key: "evening",
    label: "Evening",
    slots: [
      { key: "dinner", time: "18:30", title: "Dinner" },
      { key: "night", time: "20:00", title: "After dinner" },
    ],
  },
];

export const getSlots = (length) => LENGTHS.find((item) => item.key === length).slots;

// Some places charge Rwandans less than visitors. This is the local price where there is one.
const getLocalTier = (place) =>
  (place.pricingDetails?.tiers || []).find((tier) => ["national", "rwandan_citizen"].includes(tier.audience));

export const getPrice = (place) => Number(getLocalTier(place)?.adult ?? place.priceRWF) || 0;

const FITS_SLOT = {
  coffee: (place) => has(place, "cafe"),
  lunch: (place) => has(place, "restaurant") && !has(place, "evening-only"),
  dinner: (place) => has(place, "restaurant") && !has(place, "buffet"),
  morning: (place) => has(place, "day-out") && !has(place, "evening-only"),
  afternoon: (place) => has(place, "day-out") && !has(place, "evening-only"),
  night: (place) => has(place, "day-out") && (has(place, "evening") || has(place, "evening-only")),
};

/** Today's hours: "08:00-20:00", null when closed, undefined when the place has not told us. */
export const getHours = (place, date) => (Array.isArray(place.hours) ? place.hours[date.getDay()] : undefined);

const isOpenAt = (place, date, time) => {
  const hours = getHours(place, date);
  if (hours === null) return false;
  if (hours) {
    const [open, close] = hours.split("-");
    // A bar can close after midnight: "17:00-02:00".
    return time >= open && (time < close || close <= open);
  }
  const days = tagValue(place, "days");
  return !days || days.split(",").includes(String(date.getDay()));
};

const isSameDay = (a, b) => a.toDateString() === b.toDateString();

const isCheap = (place) =>
  has(place, "cheap") || has(place, "free") || (getPrice(place) > 0 && getPrice(place) <= CHEAP_LIMIT_RWF);

/** Narrows the list only while something is left, so a wish never leaves an empty slot. */
const prefer = (places, test) => {
  const matching = places.filter(test);
  return matching.length > 0 ? matching : places;
};

/**
 * Picks a place for one slot. `taken` are the other stops, `rejected` the ids already swapped away.
 * Somewhere new matters most, then the mood, the money and being close to the other stops.
 */
export const pickPlace = (places, slot, options, taken = [], rejected = [], random = Math.random) => {
  const { date, mood = null, cheap = false, visited = [], today = new Date() } = options;
  let choices = places.filter(
    (place) =>
      FITS_SLOT[slot.key](place) &&
      isOpenAt(place, date, slot.time) &&
      !has(place, "upscale") &&
      !has(place, "car-free-day") &&
      !(has(place, "book-ahead") && isSameDay(date, today)) &&
      !taken.some((other) => other.id === place.id),
  );
  const areas = taken.map((place) => tagValue(place, "area")).filter(Boolean);

  choices = prefer(choices, (place) => !visited.includes(place.id));
  choices = prefer(choices, (place) => !rejected.includes(place.id));
  if (mood && ["morning", "afternoon", "night"].includes(slot.key)) choices = prefer(choices, (place) => has(place, mood));
  if (cheap) choices = prefer(choices, isCheap);
  if (areas.length > 0) choices = prefer(choices, (place) => areas.includes(tagValue(place, "area")));

  return choices[Math.floor(random() * choices.length)] ?? null;
};

/** Builds the whole outing: activities first, then food and coffee near them. */
export const planDay = (places, length, options, random = Math.random) => {
  const slots = getSlots(length);
  const isMeal = (slot) => ["coffee", "lunch", "dinner"].includes(slot.key);
  const stops = {};
  [...slots.filter((slot) => !isMeal(slot)), ...slots.filter(isMeal)].forEach((slot) => {
    const taken = Object.values(stops).filter(Boolean);
    stops[slot.key] = pickPlace(places, slot, options, taken, [], random);
  });
  return stops;
};

/** Days when Kigali itself changes your plan. */
export const getDayNote = (date) => {
  const dayOfMonth = date.getDate();
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  if (date.getDay() === 6 && dayOfMonth + 7 > lastDay) {
    return "This is Umuganda Saturday. Most places open around midday, so start later.";
  }
  const week = Math.ceil(dayOfMonth / 7);
  if (date.getDay() === 0 && (week === 1 || week === 3)) {
    return "It's Car Free Day. Main roads close to cars from 7 to 11, so go out early and walk, run or cycle.";
  }
  return null;
};

/** What we can honestly say about cost: listed entry fees only. */
export const getCostNote = (stops, formatPrice) => {
  const activities = stops.filter((place) => has(place, "day-out"));
  const fees = activities.reduce((sum, place) => sum + getPrice(place), 0);
  const unknown = activities.filter((place) => getPrice(place) === 0 && !has(place, "free"));
  const parts = [];
  if (fees > 0) {
    const isLocalPrice = activities.some(getLocalTier);
    parts.push(
      `Entry fees: about ${formatPrice(fees, "RWF")} a person${isLocalPrice ? " for Rwandans, more for visitors" : ""}.`,
    );
  }
  if (fees === 0 && activities.length > 0 && unknown.length === 0) parts.push("No entry fees.");
  if (unknown.length > 0) parts.push(`Ask the price at ${unknown.map((place) => place.name).join(" and ")}.`);
  parts.push(activities.length > 0 ? "Food, drinks and transport are extra." : "Check opening hours before you go.");
  return parts.join(" ");
};

/** The description without our research note. */
export const getBlurb = (place) => String(place.description || "").split(" Source: ")[0];

export const getDirectionsUrl = (place) => {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([place.name, place.location, "Rwanda"].filter(Boolean).join(", "))}`;
};

export const getShareText = (title, slots, stops) =>
  [
    title,
    ...slots.filter((slot) => stops[slot.key]).map((slot) => `${slot.time}  ${stops[slot.key].name} (${stops[slot.key].location})`),
    "",
    "Planned with Via Travels",
  ].join("\n");

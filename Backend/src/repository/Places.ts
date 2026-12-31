// Cafes, restaurants and things to do: what they say about themselves and how often guests look.
import { and, eq, gte, sql } from 'drizzle-orm';
import { database } from '../utils/config/database';
import { placeDetails, placeStats, tourismEntries } from '../utils/config/schema';

export const STAT_KINDS = ['view', 'plan', 'directions', 'contact', 'visited'] as const;
export type StatKind = (typeof STAT_KINDS)[number];

export type PlaceUpdate = {
  description?: string;
  location?: string;
  bookingContact?: string | null;
  /** Seven entries from Sunday to Saturday: "08:00-20:00", or null when closed. */
  hours?: (string | null)[] | null;
  menu?: { name: string; priceRwf: number }[];
  instagram?: string | null;
};

const publicDetails = {
  entryId: placeDetails.entry_id,
  hours: placeDetails.hours,
  menu: placeDetails.menu,
  photos: placeDetails.photos,
  instagram: placeDetails.instagram,
};

const TIME = '([01]\\d|2[0-3]):[0-5]\\d';
const HOURS = new RegExp(`^${TIME}-${TIME}$`);
const MAX_MENU_ITEMS = 60;

const text = (value: unknown, max: number, label: string) => {
  const clean = String(value ?? '').trim();
  if (clean.length > max) throw new Error(`${label} is too long (${max} characters at most)`);
  return clean;
};

/** Checks what a partner typed. Throws a message meant for them. */
export const parsePlaceUpdate = (body: any): PlaceUpdate => {
  const update: PlaceUpdate = {};
  if (body.description !== undefined) update.description = text(body.description, 600, 'The description');
  if (body.location !== undefined) {
    update.location = text(body.location, 200, 'The address');
    if (!update.location) throw new Error('Please add an address');
  }
  if (body.bookingContact !== undefined) update.bookingContact = text(body.bookingContact, 100, 'The contact') || null;
  if (body.instagram !== undefined) {
    update.instagram = text(body.instagram, 60, 'The Instagram name').replace(/^@/, '') || null;
    if (update.instagram && !/^[\w.]+$/.test(update.instagram)) throw new Error('Write only the Instagram name, such as questioncaferw');
  }
  if (body.hours !== undefined) {
    const isValid =
      body.hours === null ||
      (Array.isArray(body.hours) && body.hours.length === 7 && body.hours.every((day: unknown) => day === null || HOURS.test(String(day))));
    if (!isValid) throw new Error('Opening hours must have an opening and a closing time for each open day');
    update.hours = body.hours;
  }
  if (body.menu !== undefined) {
    if (!Array.isArray(body.menu) || body.menu.length > MAX_MENU_ITEMS) throw new Error(`The menu can have up to ${MAX_MENU_ITEMS} items`);
    update.menu = body.menu.map((item: any) => {
      const name = text(item?.name, 80, 'A menu item');
      const priceRwf = Math.round(Number(item?.priceRwf));
      if (!name) throw new Error('Every menu item needs a name');
      if (!Number.isFinite(priceRwf) || priceRwf < 0 || priceRwf > 10_000_000) throw new Error(`Check the price of ${name}`);
      return { name, priceRwf };
    });
  }
  return update;
};

class PlaceRepository {
  /** Details for the public list. Empty when the database has not been migrated yet, so the list still works. */
  async getPublicDetails() {
    try {
      const rows = await database.select(publicDetails).from(placeDetails);
      return new Map(rows.map(({ entryId, ...details }) => [entryId, details] as const));
    } catch (error) {
      console.error('[places] details not available, run "npm run migrate":', error instanceof Error ? error.message : error);
      return new Map();
    }
  }

  async get(id: string) {
    const [entry] = await database.select().from(tourismEntries).where(eq(tourismEntries.id, id)).limit(1);
    if (!entry) return null;
    const [details] = await database.select(publicDetails).from(placeDetails).where(eq(placeDetails.entry_id, id)).limit(1);
    return {
      ...entry,
      hours: details?.hours ?? null,
      menu: details?.menu ?? [],
      photos: details?.photos ?? [],
      instagram: details?.instagram ?? null,
    };
  }

  async update(id: string, { description, location, bookingContact, ...details }: PlaceUpdate) {
    await database.transaction(async (tx: any) => {
      await tx
        .update(tourismEntries)
        .set({ description, location, bookingContact, lastVerified: new Date(), updated_at: new Date() })
        .where(eq(tourismEntries.id, id));
      const values = { ...details, updated_at: new Date() };
      await tx
        .insert(placeDetails)
        .values({ entry_id: id, ...values })
        .onConflictDoUpdate({ target: placeDetails.entry_id, set: values });
    });
    return this.get(id);
  }

  async setPhotos(id: string, photos: string[]) {
    await database
      .insert(placeDetails)
      .values({ entry_id: id, photos })
      .onConflictDoUpdate({ target: placeDetails.entry_id, set: { photos, updated_at: new Date() } });
    return photos;
  }

  async count(id: string, kind: StatKind) {
    await database
      .insert(placeStats)
      .values({ entry_id: id, day: new Date().toISOString().slice(0, 10), kind, count: 1 })
      .onConflictDoUpdate({
        target: [placeStats.entry_id, placeStats.day, placeStats.kind],
        set: { count: sql`${placeStats.count} + 1` },
      });
  }

  /** Totals per kind and views per day. */
  async getStats(id: string, days: number) {
    const since = new Date(Date.now() - (days - 1) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const rows = await database
      .select()
      .from(placeStats)
      .where(and(eq(placeStats.entry_id, id), gte(placeStats.day, since)));
    const totals = Object.fromEntries(
      STAT_KINDS.map((kind) => [kind, rows.filter((row) => row.kind === kind).reduce((sum, row) => sum + row.count, 0)]),
    );
    const views = new Map(rows.filter((row) => row.kind === 'view').map((row) => [row.day, row.count]));
    return { days, totals, daily: lastDays(days).map((day) => ({ day, count: views.get(day) ?? 0 })) };
  }
}

export const lastDays = (days: number) =>
  Array.from({ length: days }, (_, index) =>
    new Date(Date.now() - (days - 1 - index) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  );

export const placeRepository = new PlaceRepository();

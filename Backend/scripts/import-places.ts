// Adds researched cafes, things to do, restaurants and hotels (src/seed/rwanda-places.json).
// Usage: npm run import:places            see what would change
//        npm run import:places -- save    change it
//
// Safe to run again after editing the file: places this script added earlier are updated, and places
// you added yourself only gain the tags the day planner needs.
// Imported hotels have no rooms, so guests can find them but not book them. Those with
// "active": false are saved but hidden: they may have closed, or they are luxury places
// ("upscale") that most people using the app will never go to.
import fs from 'fs';
import path from 'path';

type Run = (sql: string, values?: unknown[]) => Promise<{ rows: any[] }>;

type HotelRecord = {
  name: string; city: string; district: string | null; province: string; stars: number;
  gradedYear: number | null; type: string; active: boolean; upscale?: boolean; source: string;
  address?: string; rooms?: number; email?: string; website?: string; aliases?: string[];
};
type PlaceRecord = {
  name: string; aliases?: string[]; kind?: 'cafe' | 'restaurant'; location: string; description: string;
  contact: string | null; priceRwf: number; tags: string[]; source: string;
  tiers?: { audience: string; currency: 'RWF'; adult: number }[];
};

const FILLER = new Set(['the', 'hotel', 'hotels', 'ltd', 'kigali', 'rwanda', 'and', 'at']);

/** "The Pinnacle Kigali" and "Pinnacle Hotel, Kigali" give the same key; "Classic Hotel" and "Classic Lodge" do not. */
export const nameKey = (name: string) => {
  const words = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const kept = words.filter((word) => !FILLER.has(word));
  return (kept.length ? kept : words).sort().join(' ');
};

const describe = (hotel: HotelRecord) => {
  const where = hotel.city === 'Kigali' ? 'Kigali' : `${hotel.city}, ${hotel.province}`;
  const kind = hotel.type.toLowerCase();
  const article = /^[aeiou]/.test(kind) ? 'An' : 'A';
  const grade = hotel.gradedYear ? ` It was given ${hotel.stars} star${hotel.stars === 1 ? '' : 's'} by the Rwanda Development Board in ${hotel.gradedYear}.` : '';
  return `${article} ${kind} in ${where}.${grade}`;
};

const SOURCE_NOTE = 'Source: ';

const toEntry = (place: PlaceRecord) => ({
  name: place.name,
  description: `${place.description} ${SOURCE_NOTE}${place.source}.`,
  location: place.location,
  price: place.priceRwf,
  contact: place.contact,
  // The entry fee for visitors who pay a different one, read by the trip planner.
  pricing: place.tiers ? JSON.stringify({ tiers: place.tiers }) : null,
  tags: [
    ...(place.kind ? ['food-and-drink', 'food', place.kind, ...(place.kind === 'cafe' ? ['coffee'] : [])] : ['day-out']),
    ...place.tags,
  ],
});

/** What a place already in the database should look like after the import. */
const refresh = (current: any, entry: ReturnType<typeof toEntry>) =>
  current.description?.includes(SOURCE_NOTE)
    ? entry
    : {
        name: current.name,
        description: current.description,
        location: current.location,
        price: Number(current.price_rwf),
        contact: current.booking_contact,
        pricing: current.pricing_details && JSON.stringify(current.pricing_details),
        tags: [...new Set([...(current.tags ?? []), ...entry.tags])],
      };

const isSame = (current: any, next: ReturnType<typeof toEntry>) =>
  current.name === next.name && current.description === next.description && current.location === next.location &&
  Number(current.price_rwf) === next.price && (current.booking_contact ?? null) === (next.contact ?? null) &&
  JSON.stringify(current.tags) === JSON.stringify(next.tags);

export const importPlaces = async (
  run: Run,
  data: { hotels: HotelRecord[]; food: PlaceRecord[]; things: PlaceRecord[] },
  save: boolean,
) => {
  const namesOf = (place: { name: string; aliases?: string[] }) => [place.name, ...(place.aliases ?? [])].map(nameKey);

  const knownHotels = new Set((await run('SELECT name FROM hotels')).rows.map((row) => nameKey(row.name)));
  const hotels = data.hotels.filter((hotel) => !namesOf(hotel).some((key) => knownHotels.has(key)));

  const upscale = new Set(data.hotels.filter((hotel) => hotel.upscale).map((hotel) => hotel.name));
  const toHide = (await run(
    `SELECT h.id, h.name FROM hotels h
     WHERE h.hotel_status = 'active' AND h.long_description LIKE $1
       AND NOT EXISTS (SELECT 1 FROM room r WHERE r.hotel_id = h.id)`,
    [`%${SOURCE_NOTE}%`],
  )).rows.filter((row) => upscale.has(row.name));

  const entries = (await run(
    'SELECT id, name, description, location, price_rwf, booking_contact, pricing_details, tags FROM tourism_entries',
  )).rows;
  const knownEntries = new Map(entries.map((row) => [nameKey(row.name), row]));
  const added: ReturnType<typeof toEntry>[] = [];
  const updated: { id: string; entry: ReturnType<typeof toEntry> }[] = [];
  for (const place of [...data.food, ...data.things]) {
    const entry = toEntry(place);
    const key = namesOf(place).find((name) => knownEntries.has(name));
    if (!key) {
      added.push(entry);
      continue;
    }
    const current = knownEntries.get(key);
    const next = refresh(current, entry);
    if (!isSame(current, next)) updated.push({ id: current.id, entry: next });
  }

  if (save) {
    await run('BEGIN');
    try {
      for (const hotel of hotels) {
        await run(
          `INSERT INTO hotels (name, short_description, long_description, star_rating, property_type, street_address,
             city, state, province, country, total_rooms, business_email, map_url, hotel_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Rwanda', $10, $11, $12, $13::hotel_status)`,
          [
            hotel.name,
            `${hotel.type} in ${hotel.city}`,
            `${describe(hotel)} Source: ${hotel.source}.${hotel.website ? ` Website: ${hotel.website}` : ''}`,
            hotel.stars,
            hotel.type,
            hotel.address ?? hotel.district ?? hotel.city,
            hotel.city,
            hotel.district ?? hotel.city,
            hotel.province,
            hotel.rooms ?? 0,
            hotel.email ?? null,
            `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${hotel.name}, ${hotel.city}, Rwanda`)}`,
            hotel.active ? 'active' : 'inactive',
          ],
        );
      }
      for (const hotel of toHide) await run(`UPDATE hotels SET hotel_status = 'inactive' WHERE id = $1`, [hotel.id]);
      for (const entry of added) {
        await run(
          `INSERT INTO tourism_entries (category, name, description, location, price_rwf, price_usd, tags, booking_contact, pricing_details)
           VALUES ('activity', $1, $2, $3, $4, 0, $5, $6, $7::jsonb)`,
          [entry.name, entry.description, entry.location, entry.price, entry.tags, entry.contact, entry.pricing],
        );
      }
      for (const { id, entry } of updated) {
        await run(
          `UPDATE tourism_entries SET name = $2, description = $3, location = $4, price_rwf = $5, tags = $6, booking_contact = $7, pricing_details = $8::jsonb
           WHERE id = $1`,
          [id, entry.name, entry.description, entry.location, entry.price, entry.tags, entry.contact, entry.pricing],
        );
      }
      await run('COMMIT');
    } catch (error) {
      await run('ROLLBACK');
      throw error;
    }
  }
  const isFood = (entry: ReturnType<typeof toEntry>) => entry.tags.includes('food');
  return {
    food: added.filter(isFood).map((entry) => entry.name),
    things: added.filter((entry) => !isFood(entry)).map((entry) => entry.name),
    updated: updated.map(({ entry }) => entry.name),
    shown: hotels.filter((hotel) => hotel.active).map((hotel) => hotel.name),
    hidden: [...hotels.filter((hotel) => !hotel.active), ...toHide].map((hotel) => hotel.name),
  };
};

const main = async () => {
  require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
  const { Client } = require('pg');
  if (!process.env.NEON_DATABASE_URL) throw new Error('NEON_DATABASE_URL is missing. Check Backend/.env.');
  const data = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'src', 'seed', 'rwanda-places.json'), 'utf8'));
  const save = process.argv[2] === 'save';

  const client = new Client({ connectionString: process.env.NEON_DATABASE_URL, ssl: true });
  await client.connect();
  try {
    const result = await importPlaces((sql, values) => client.query(sql, values), data, save);
    const list = (title: string, names: string[]) => console.log(`${title} (${names.length}): ${names.join(', ') || 'none'}\n`);
    list('Cafes and restaurants to add', result.food);
    list('Things to do to add', result.things);
    list('Places to update', result.updated);
    list('Hotels people will see', result.shown);
    list('Hotels kept hidden', result.hidden);
    console.log(save ? 'Saved.' : 'Nothing saved yet. To save, run: npm run import:places -- save');
  } finally {
    await client.end();
  }
};

if (require.main === module) {
  main().catch((error) => {
    console.error('Import failed, nothing was saved:', error.message);
    process.exit(1);
  });
}

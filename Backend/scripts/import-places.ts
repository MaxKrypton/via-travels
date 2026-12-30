// Adds researched hotels, cafes and restaurants (src/seed/rwanda-places.json) to the database.
// Usage: npm run import:places            see what would be added
//        npm run import:places -- save    add it
//
// Places already in the database are left alone, so it is safe to run again after adding to the
// file. Imported hotels have no rooms, so guests can find them but not book them. Those with
// "active": false are saved but hidden: check that they are still open first.
import fs from 'fs';
import path from 'path';

type Run = (sql: string, values?: unknown[]) => Promise<{ rows: any[] }>;

type HotelRecord = {
  name: string; city: string; district: string | null; province: string; stars: number;
  gradedYear: number | null; type: string; active: boolean; source: string;
  address?: string; rooms?: number; email?: string; website?: string; aliases?: string[];
};
type FoodRecord = {
  name: string; kind: 'cafe' | 'restaurant'; location: string; description: string;
  contact: string | null; tags: string[]; source: string;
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

export const importPlaces = async (run: Run, data: { hotels: HotelRecord[]; food: FoodRecord[] }, save: boolean) => {
  const knownHotels = new Set((await run('SELECT name FROM hotels')).rows.map((row) => nameKey(row.name)));
  const knownFood = new Set((await run('SELECT name FROM tourism_entries')).rows.map((row) => nameKey(row.name)));

  const hotels = data.hotels.filter((hotel) => ![hotel.name, ...(hotel.aliases ?? [])].some((name) => knownHotels.has(nameKey(name))));
  const food = data.food.filter((place) => !knownFood.has(nameKey(place.name)));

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
      for (const place of food) {
        await run(
          `INSERT INTO tourism_entries (category, name, description, location, price_rwf, price_usd, tags, booking_contact)
           VALUES ('activity', $1, $2, $3, 0, 0, $4, $5)`,
          [place.name, `${place.description} Source: ${place.source}.`, place.location,
            ['food-and-drink', 'food', place.kind, ...(place.kind === 'cafe' ? ['coffee'] : []), ...place.tags], place.contact],
        );
      }
      await run('COMMIT');
    } catch (error) {
      await run('ROLLBACK');
      throw error;
    }
  }
  return {
    shown: hotels.filter((hotel) => hotel.active).map((hotel) => hotel.name),
    hidden: hotels.filter((hotel) => !hotel.active).map((hotel) => hotel.name),
    food: food.map((place) => place.name),
    skipped: data.hotels.length - hotels.length + data.food.length - food.length,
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
    console.log(`Hotels guests will see (${result.shown.length}): ${result.shown.join(', ')}`);
    console.log(`\nHotels kept hidden until checked (${result.hidden.length}): ${result.hidden.join(', ')}`);
    console.log(`\nCafes and restaurants (${result.food.length}): ${result.food.join(', ')}`);
    console.log(`\nAlready in the database, left alone: ${result.skipped}`);
    console.log(save ? '\nSaved.' : '\nNothing saved yet. To save, run: npm run import:places -- save');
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

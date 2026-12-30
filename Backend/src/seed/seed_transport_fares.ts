/**
 * Seed: Rwanda Intercity Public Transport Fares (RURA, effective 2026-04-06)
 * -------------------------------------------------------------------------
 * Loads ./intercity_transport_fares_2026.json into `tourism_entries`
 * (category = 'transport'). Idempotent.
 *
 * Placement:  Backend/src/seeds/seed_transport_fares.ts
 *             (keep the JSON in the same folder, or set FARE_JSON_PATH)
 *
 * Run:
 *   npx tsx src/seeds/seed_transport_fares.ts            # non-destructive: skips names already present
 *   npx tsx src/seeds/seed_transport_fares.ts --refresh  # deletes prior RURA fare rows, then reinserts
 *
 * Env (optional):
 *   SEED_ADMIN_USER_ID   uuid to set as createdBy (must exist in user_table); else NULL
 *   FARE_JSON_PATH       override path to the JSON dataset
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { sql, eq, and } from 'drizzle-orm';
import { database } from '../utils/config/database';
import { tourismEntries } from '../utils/config/schema';

type NewEntry = typeof tourismEntries.$inferInsert;

interface FareEntry {
  category: 'transport';
  name: string;
  description: string;
  location: string;
  priceRWF: number;
  priceUSD: number | null;
  tags: string[];
  bookingContact: string | null;
  lastVerified: string;      // ISO
  meta: Record<string, unknown>;
}

const REFRESH = process.argv.includes('--refresh');
const ADMIN_ID = process.env.SEED_ADMIN_USER_ID || null;
const JSON_PATH = process.env.FARE_JSON_PATH || join(__dirname, 'intercity_transport_fares_2026.json');
const CHUNK = 500;

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

async function main() {
  const raw = JSON.parse(readFileSync(JSON_PATH, 'utf-8')) as { _meta: any; entries: FareEntry[] };
  const entries = raw.entries;
  console.log(`Loaded ${entries.length} fare rows | source: ${raw._meta.source}`);

  // --refresh: remove previously-seeded RURA fare rows (identified by the 'regulated-fare' tag).
  if (REFRESH) {
    const deleted = await database
      .delete(tourismEntries)
      .where(and(
        eq(tourismEntries.category, 'transport'),
        sql`${tourismEntries.tags} @> ARRAY['regulated-fare']::text[]`
      ))
      .returning({ id: tourismEntries.id });
    console.log(`--refresh: deleted ${deleted.length} existing regulated-fare rows`);
  }

  // Non-destructive guard: skip names already present (table has no unique constraint on name).
  const existing = await database
    .select({ name: tourismEntries.name })
    .from(tourismEntries)
    .where(eq(tourismEntries.category, 'transport'));
  const present = new Set(existing.map(r => r.name));

  const rows: NewEntry[] = entries
    .filter(e => REFRESH || !present.has(e.name))
    .map(e => ({
      category: 'transport',
      name: e.name,
      description: e.description,
      location: e.location,
      priceRWF: e.priceRWF,
      // priceUSD intentionally omitted -> column default 0. Convert at runtime with a live FX rate.
      tags: e.tags,
      bookingContact: e.bookingContact ?? null,
      lastVerified: new Date(e.lastVerified),
      createdBy: ADMIN_ID,
    }));

  const skipped = entries.length - rows.length;
  if (rows.length === 0) {
    console.log(`Nothing to insert (all ${entries.length} present). Use --refresh to reload.`);
    return;
  }

  let inserted = 0;
  for (const c of chunk(rows, CHUNK)) {
    const res = await database.insert(tourismEntries).values(c).returning({ id: tourismEntries.id });
    inserted += res.length;
    console.log(`  inserted ${inserted}/${rows.length}`);
  }
  console.log(`Done. inserted=${inserted} skipped(existing)=${skipped}`);
}

main()
  .then(() => process.exit(0))
  .catch(err => { console.error('SEED FAILED:', err); process.exit(1); });

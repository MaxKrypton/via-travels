// Brings an existing database up to date with the code, once.
// Usage: npm run migrate
import fs from 'fs';
import path from 'path';
import { is } from 'drizzle-orm';
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core';
import * as schema from '../src/utils/config/schema';

type Run = (sql: string) => Promise<{ rows: any[] }>;

const missingColumns = async (run: Run): Promise<string[]> => {
  const { rows } = await run(
    "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'",
  );
  const existing = new Set(rows.map((row) => `${row.table_name}.${row.column_name}`));
  return (Object.values(schema) as unknown[])
    .filter((entry): entry is PgTable => is(entry, PgTable))
    .map((table) => getTableConfig(table))
    .flatMap((table) => table.columns.map((column) => `${table.name}.${column.name}`))
    .filter((name) => !existing.has(name));
};

export const migrate = async (run: Run, runFile: (sql: string) => Promise<unknown>) => {
  const folder = path.resolve(__dirname, '..', 'migrations');
  const applied: string[] = [];

  let missing = await missingColumns(run);
  if (missing.includes('hotels.access_password')) {
    await runFile(fs.readFileSync(path.join(folder, 'add-hotel-password.sql'), 'utf8'));
    applied.push('hotel password');
  }
  // The file runs in one transaction, so its last new table exists only if all of it worked.
  // It must not run twice: it sets every booking's status again from the old columns.
  if (missing.includes('fx_rates.id')) {
    await runFile(fs.readFileSync(path.join(folder, '0001-booking-integrity.up.sql'), 'utf8'));
    applied.push('booking integrity');
  }

  if (missing.includes('place_details.entry_id') || missing.includes('place_stats.entry_id')) {
    await runFile(fs.readFileSync(path.join(folder, '0002-places.up.sql'), 'utf8'));
    applied.push('cafe and activity details');
  }

  missing = await missingColumns(run);
  return { applied, missing };
};

const main = async () => {
  require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
  const { Client } = require('pg');
  if (!process.env.NEON_DATABASE_URL) throw new Error('NEON_DATABASE_URL is missing. Check Backend/.env.');

  const client = new Client({ connectionString: process.env.NEON_DATABASE_URL, ssl: true });
  await client.connect();
  try {
    const run = (sql: string) => client.query(sql);
    const { applied, missing } = await migrate(run, run);
    console.log(applied.length ? `Applied: ${applied.join(', ')}.` : 'Already up to date. Nothing was changed.');
    if (missing.length) console.log(`Still missing from the database: ${missing.join(', ')}`);
  } finally {
    await client.end();
  }
};

if (require.main === module) {
  main().catch((error) => {
    console.error('Migration failed, nothing was changed:', error.message);
    process.exit(1);
  });
}

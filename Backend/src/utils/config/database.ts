import { Pool, neonConfig } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import { config } from 'dotenv';
import ws from 'ws';

config();

// The neon-http driver cannot run transactions ("No transactions support in
// neon-http driver"). Booking creation has to reserve inventory and write the
// booking atomically, so we use the WebSocket pool driver instead. Same
// connection string, same Drizzle API, plus `database.transaction()`.
neonConfig.webSocketConstructor = ws;

export const pool = new Pool({
  connectionString: process.env.NEON_DATABASE_URL as string,
});

export const database = drizzle(pool);

export type Database = typeof database;

/**
 * The type accepted by anything that may run either standalone or inside a
 * transaction. Repository helpers take this so callers can compose them into a
 * single atomic unit.
 */
export type DbExecutor = Database | Parameters<Parameters<Database['transaction']>[0]>[0];

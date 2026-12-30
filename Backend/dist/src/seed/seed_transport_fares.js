"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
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
const fs_1 = require("fs");
const path_1 = require("path");
const drizzle_orm_1 = require("drizzle-orm");
const database_1 = require("../utils/config/database");
const schema_1 = require("../utils/config/schema");
const REFRESH = process.argv.includes('--refresh');
const ADMIN_ID = process.env.SEED_ADMIN_USER_ID || null;
const JSON_PATH = process.env.FARE_JSON_PATH || (0, path_1.join)(__dirname, 'intercity_transport_fares_2026.json');
const CHUNK = 500;
function chunk(arr, n) {
    const out = [];
    for (let i = 0; i < arr.length; i += n)
        out.push(arr.slice(i, i + n));
    return out;
}
function main() {
    return __awaiter(this, void 0, void 0, function* () {
        const raw = JSON.parse((0, fs_1.readFileSync)(JSON_PATH, 'utf-8'));
        const entries = raw.entries;
        console.log(`Loaded ${entries.length} fare rows | source: ${raw._meta.source}`);
        // --refresh: remove previously-seeded RURA fare rows (identified by the 'regulated-fare' tag).
        if (REFRESH) {
            const deleted = yield database_1.database
                .delete(schema_1.tourismEntries)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.tourismEntries.category, 'transport'), (0, drizzle_orm_1.sql) `${schema_1.tourismEntries.tags} @> ARRAY['regulated-fare']::text[]`))
                .returning({ id: schema_1.tourismEntries.id });
            console.log(`--refresh: deleted ${deleted.length} existing regulated-fare rows`);
        }
        // Non-destructive guard: skip names already present (table has no unique constraint on name).
        const existing = yield database_1.database
            .select({ name: schema_1.tourismEntries.name })
            .from(schema_1.tourismEntries)
            .where((0, drizzle_orm_1.eq)(schema_1.tourismEntries.category, 'transport'));
        const present = new Set(existing.map(r => r.name));
        const rows = entries
            .filter(e => REFRESH || !present.has(e.name))
            .map(e => {
            var _a;
            return ({
                category: 'transport',
                name: e.name,
                description: e.description,
                location: e.location,
                priceRWF: e.priceRWF,
                // priceUSD intentionally omitted -> column default 0. Convert at runtime with a live FX rate.
                tags: e.tags,
                bookingContact: (_a = e.bookingContact) !== null && _a !== void 0 ? _a : null,
                lastVerified: new Date(e.lastVerified),
                createdBy: ADMIN_ID,
            });
        });
        const skipped = entries.length - rows.length;
        if (rows.length === 0) {
            console.log(`Nothing to insert (all ${entries.length} present). Use --refresh to reload.`);
            return;
        }
        let inserted = 0;
        for (const c of chunk(rows, CHUNK)) {
            const res = yield database_1.database.insert(schema_1.tourismEntries).values(c).returning({ id: schema_1.tourismEntries.id });
            inserted += res.length;
            console.log(`  inserted ${inserted}/${rows.length}`);
        }
        console.log(`Done. inserted=${inserted} skipped(existing)=${skipped}`);
    });
}
main()
    .then(() => process.exit(0))
    .catch(err => { console.error('SEED FAILED:', err); process.exit(1); });

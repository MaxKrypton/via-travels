"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.migrate = void 0;
// Brings an existing database up to date with the code, once.
// Usage: npm run migrate
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const drizzle_orm_1 = require("drizzle-orm");
const pg_core_1 = require("drizzle-orm/pg-core");
const schema = __importStar(require("../src/utils/config/schema"));
const missingColumns = (run) => __awaiter(void 0, void 0, void 0, function* () {
    const { rows } = yield run("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'");
    const existing = new Set(rows.map((row) => `${row.table_name}.${row.column_name}`));
    return Object.values(schema)
        .filter((entry) => (0, drizzle_orm_1.is)(entry, pg_core_1.PgTable))
        .map((table) => (0, pg_core_1.getTableConfig)(table))
        .flatMap((table) => table.columns.map((column) => `${table.name}.${column.name}`))
        .filter((name) => !existing.has(name));
});
const migrate = (run, runFile) => __awaiter(void 0, void 0, void 0, function* () {
    const folder = path_1.default.resolve(__dirname, '..', 'migrations');
    const applied = [];
    let missing = yield missingColumns(run);
    if (missing.includes('hotels.access_password')) {
        yield runFile(fs_1.default.readFileSync(path_1.default.join(folder, 'add-hotel-password.sql'), 'utf8'));
        applied.push('hotel password');
    }
    // The file runs in one transaction, so its last new table exists only if all of it worked.
    // It must not run twice: it sets every booking's status again from the old columns.
    if (missing.includes('fx_rates.id')) {
        yield runFile(fs_1.default.readFileSync(path_1.default.join(folder, '0001-booking-integrity.up.sql'), 'utf8'));
        applied.push('booking integrity');
    }
    if (missing.includes('place_details.entry_id') || missing.includes('place_stats.entry_id')) {
        yield runFile(fs_1.default.readFileSync(path_1.default.join(folder, '0002-places.up.sql'), 'utf8'));
        applied.push('cafe and activity details');
    }
    missing = yield missingColumns(run);
    return { applied, missing };
});
exports.migrate = migrate;
const main = () => __awaiter(void 0, void 0, void 0, function* () {
    require('dotenv').config({ path: path_1.default.resolve(__dirname, '..', '.env') });
    const { Client } = require('pg');
    if (!process.env.NEON_DATABASE_URL)
        throw new Error('NEON_DATABASE_URL is missing. Check Backend/.env.');
    const client = new Client({ connectionString: process.env.NEON_DATABASE_URL, ssl: true });
    yield client.connect();
    try {
        const run = (sql) => client.query(sql);
        const { applied, missing } = yield (0, exports.migrate)(run, run);
        console.log(applied.length ? `Applied: ${applied.join(', ')}.` : 'Already up to date. Nothing was changed.');
        if (missing.length)
            console.log(`Still missing from the database: ${missing.join(', ')}`);
    }
    finally {
        yield client.end();
    }
});
if (require.main === module) {
    main().catch((error) => {
        console.error('Migration failed, nothing was changed:', error.message);
        process.exit(1);
    });
}

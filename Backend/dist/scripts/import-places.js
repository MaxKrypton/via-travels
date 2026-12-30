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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.importPlaces = exports.nameKey = void 0;
// Adds researched hotels, cafes and restaurants (src/seed/rwanda-places.json) to the database.
// Usage: npm run import:places            see what would be added
//        npm run import:places -- save    add it
//
// Places already in the database are left alone, so it is safe to run again after adding to the
// file. Imported hotels have no rooms, so guests can find them but not book them. Those with
// "active": false are saved but hidden: check that they are still open first.
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const FILLER = new Set(['the', 'hotel', 'hotels', 'ltd', 'kigali', 'rwanda', 'and', 'at']);
/** "The Pinnacle Kigali" and "Pinnacle Hotel, Kigali" give the same key; "Classic Hotel" and "Classic Lodge" do not. */
const nameKey = (name) => {
    const words = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const kept = words.filter((word) => !FILLER.has(word));
    return (kept.length ? kept : words).sort().join(' ');
};
exports.nameKey = nameKey;
const describe = (hotel) => {
    const where = hotel.city === 'Kigali' ? 'Kigali' : `${hotel.city}, ${hotel.province}`;
    const kind = hotel.type.toLowerCase();
    const article = /^[aeiou]/.test(kind) ? 'An' : 'A';
    const grade = hotel.gradedYear ? ` It was given ${hotel.stars} star${hotel.stars === 1 ? '' : 's'} by the Rwanda Development Board in ${hotel.gradedYear}.` : '';
    return `${article} ${kind} in ${where}.${grade}`;
};
const importPlaces = (run, data, save) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e;
    const knownHotels = new Set((yield run('SELECT name FROM hotels')).rows.map((row) => (0, exports.nameKey)(row.name)));
    const knownFood = new Set((yield run('SELECT name FROM tourism_entries')).rows.map((row) => (0, exports.nameKey)(row.name)));
    const hotels = data.hotels.filter((hotel) => { var _a; return ![hotel.name, ...((_a = hotel.aliases) !== null && _a !== void 0 ? _a : [])].some((name) => knownHotels.has((0, exports.nameKey)(name))); });
    const food = data.food.filter((place) => !knownFood.has((0, exports.nameKey)(place.name)));
    if (save) {
        yield run('BEGIN');
        try {
            for (const hotel of hotels) {
                yield run(`INSERT INTO hotels (name, short_description, long_description, star_rating, property_type, street_address,
             city, state, province, country, total_rooms, business_email, map_url, hotel_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Rwanda', $10, $11, $12, $13::hotel_status)`, [
                    hotel.name,
                    `${hotel.type} in ${hotel.city}`,
                    `${describe(hotel)} Source: ${hotel.source}.${hotel.website ? ` Website: ${hotel.website}` : ''}`,
                    hotel.stars,
                    hotel.type,
                    (_b = (_a = hotel.address) !== null && _a !== void 0 ? _a : hotel.district) !== null && _b !== void 0 ? _b : hotel.city,
                    hotel.city,
                    (_c = hotel.district) !== null && _c !== void 0 ? _c : hotel.city,
                    hotel.province,
                    (_d = hotel.rooms) !== null && _d !== void 0 ? _d : 0,
                    (_e = hotel.email) !== null && _e !== void 0 ? _e : null,
                    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${hotel.name}, ${hotel.city}, Rwanda`)}`,
                    hotel.active ? 'active' : 'inactive',
                ]);
            }
            for (const place of food) {
                yield run(`INSERT INTO tourism_entries (category, name, description, location, price_rwf, price_usd, tags, booking_contact)
           VALUES ('activity', $1, $2, $3, 0, 0, $4, $5)`, [place.name, `${place.description} Source: ${place.source}.`, place.location,
                    ['food-and-drink', 'food', place.kind, ...(place.kind === 'cafe' ? ['coffee'] : []), ...place.tags], place.contact]);
            }
            yield run('COMMIT');
        }
        catch (error) {
            yield run('ROLLBACK');
            throw error;
        }
    }
    return {
        shown: hotels.filter((hotel) => hotel.active).map((hotel) => hotel.name),
        hidden: hotels.filter((hotel) => !hotel.active).map((hotel) => hotel.name),
        food: food.map((place) => place.name),
        skipped: data.hotels.length - hotels.length + data.food.length - food.length,
    };
});
exports.importPlaces = importPlaces;
const main = () => __awaiter(void 0, void 0, void 0, function* () {
    require('dotenv').config({ path: path_1.default.resolve(__dirname, '..', '.env') });
    const { Client } = require('pg');
    if (!process.env.NEON_DATABASE_URL)
        throw new Error('NEON_DATABASE_URL is missing. Check Backend/.env.');
    const data = JSON.parse(fs_1.default.readFileSync(path_1.default.resolve(__dirname, '..', 'src', 'seed', 'rwanda-places.json'), 'utf8'));
    const save = process.argv[2] === 'save';
    const client = new Client({ connectionString: process.env.NEON_DATABASE_URL, ssl: true });
    yield client.connect();
    try {
        const result = yield (0, exports.importPlaces)((sql, values) => client.query(sql, values), data, save);
        console.log(`Hotels guests will see (${result.shown.length}): ${result.shown.join(', ')}`);
        console.log(`\nHotels kept hidden until checked (${result.hidden.length}): ${result.hidden.join(', ')}`);
        console.log(`\nCafes and restaurants (${result.food.length}): ${result.food.join(', ')}`);
        console.log(`\nAlready in the database, left alone: ${result.skipped}`);
        console.log(save ? '\nSaved.' : '\nNothing saved yet. To save, run: npm run import:places -- save');
    }
    finally {
        yield client.end();
    }
});
if (require.main === module) {
    main().catch((error) => {
        console.error('Import failed, nothing was saved:', error.message);
        process.exit(1);
    });
}

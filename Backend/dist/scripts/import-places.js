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
// Adds researched cafes, things to do, restaurants and hotels (src/seed/rwanda-places.json).
// Usage: npm run import:places            see what would change
//        npm run import:places -- save    change it
//
// Safe to run again after editing the file: places this script added earlier are updated, and places
// you added yourself only gain the tags the day planner needs.
// Imported hotels have no rooms, so guests can find them but not book them. Those with
// "active": false are saved but hidden: they may have closed, or they are luxury places
// ("upscale") that most people using the app will never go to.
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
const SOURCE_NOTE = 'Source: ';
const toEntry = (place) => ({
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
const refresh = (current, entry) => {
    var _a, _b;
    return ((_a = current.description) === null || _a === void 0 ? void 0 : _a.includes(SOURCE_NOTE))
        ? entry
        : {
            name: current.name,
            description: current.description,
            location: current.location,
            price: Number(current.price_rwf),
            contact: current.booking_contact,
            pricing: current.pricing_details && JSON.stringify(current.pricing_details),
            tags: [...new Set([...((_b = current.tags) !== null && _b !== void 0 ? _b : []), ...entry.tags])],
        };
};
const isSame = (current, next) => {
    var _a, _b;
    return current.name === next.name && current.description === next.description && current.location === next.location &&
        Number(current.price_rwf) === next.price && ((_a = current.booking_contact) !== null && _a !== void 0 ? _a : null) === ((_b = next.contact) !== null && _b !== void 0 ? _b : null) &&
        JSON.stringify(current.tags) === JSON.stringify(next.tags);
};
const importPlaces = (run, data, save) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e;
    const namesOf = (place) => { var _a; return [place.name, ...((_a = place.aliases) !== null && _a !== void 0 ? _a : [])].map(exports.nameKey); };
    const knownHotels = new Set((yield run('SELECT name FROM hotels')).rows.map((row) => (0, exports.nameKey)(row.name)));
    const hotels = data.hotels.filter((hotel) => !namesOf(hotel).some((key) => knownHotels.has(key)));
    const upscale = new Set(data.hotels.filter((hotel) => hotel.upscale).map((hotel) => hotel.name));
    const toHide = (yield run(`SELECT h.id, h.name FROM hotels h
     WHERE h.hotel_status = 'active' AND h.long_description LIKE $1
       AND NOT EXISTS (SELECT 1 FROM room r WHERE r.hotel_id = h.id)`, [`%${SOURCE_NOTE}%`])).rows.filter((row) => upscale.has(row.name));
    const entries = (yield run('SELECT id, name, description, location, price_rwf, booking_contact, pricing_details, tags FROM tourism_entries')).rows;
    const knownEntries = new Map(entries.map((row) => [(0, exports.nameKey)(row.name), row]));
    const added = [];
    const updated = [];
    for (const place of [...data.food, ...data.things]) {
        const entry = toEntry(place);
        const key = namesOf(place).find((name) => knownEntries.has(name));
        if (!key) {
            added.push(entry);
            continue;
        }
        const current = knownEntries.get(key);
        const next = refresh(current, entry);
        if (!isSame(current, next))
            updated.push({ id: current.id, entry: next });
    }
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
            for (const hotel of toHide)
                yield run(`UPDATE hotels SET hotel_status = 'inactive' WHERE id = $1`, [hotel.id]);
            for (const entry of added) {
                yield run(`INSERT INTO tourism_entries (category, name, description, location, price_rwf, price_usd, tags, booking_contact, pricing_details)
           VALUES ('activity', $1, $2, $3, $4, 0, $5, $6, $7::jsonb)`, [entry.name, entry.description, entry.location, entry.price, entry.tags, entry.contact, entry.pricing]);
            }
            for (const { id, entry } of updated) {
                yield run(`UPDATE tourism_entries SET name = $2, description = $3, location = $4, price_rwf = $5, tags = $6, booking_contact = $7, pricing_details = $8::jsonb
           WHERE id = $1`, [id, entry.name, entry.description, entry.location, entry.price, entry.tags, entry.contact, entry.pricing]);
            }
            yield run('COMMIT');
        }
        catch (error) {
            yield run('ROLLBACK');
            throw error;
        }
    }
    const isFood = (entry) => entry.tags.includes('food');
    return {
        food: added.filter(isFood).map((entry) => entry.name),
        things: added.filter((entry) => !isFood(entry)).map((entry) => entry.name),
        updated: updated.map(({ entry }) => entry.name),
        shown: hotels.filter((hotel) => hotel.active).map((hotel) => hotel.name),
        hidden: [...hotels.filter((hotel) => !hotel.active), ...toHide].map((hotel) => hotel.name),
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
        const list = (title, names) => console.log(`${title} (${names.length}): ${names.join(', ') || 'none'}\n`);
        list('Cafes and restaurants to add', result.food);
        list('Things to do to add', result.things);
        list('Places to update', result.updated);
        list('Hotels people will see', result.shown);
        list('Hotels kept hidden', result.hidden);
        console.log(save ? 'Saved.' : 'Nothing saved yet. To save, run: npm run import:places -- save');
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

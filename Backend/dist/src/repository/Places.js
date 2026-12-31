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
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.placeRepository = exports.lastDays = exports.parsePlaceUpdate = exports.STAT_KINDS = void 0;
// Cafes, restaurants and things to do: what they say about themselves and how often guests look.
const drizzle_orm_1 = require("drizzle-orm");
const database_1 = require("../utils/config/database");
const schema_1 = require("../utils/config/schema");
exports.STAT_KINDS = ['view', 'plan', 'directions', 'contact', 'visited'];
const publicDetails = {
    entryId: schema_1.placeDetails.entry_id,
    hours: schema_1.placeDetails.hours,
    menu: schema_1.placeDetails.menu,
    photos: schema_1.placeDetails.photos,
    instagram: schema_1.placeDetails.instagram,
};
const TIME = '([01]\\d|2[0-3]):[0-5]\\d';
const HOURS = new RegExp(`^${TIME}-${TIME}$`);
const MAX_MENU_ITEMS = 60;
const text = (value, max, label) => {
    const clean = String(value !== null && value !== void 0 ? value : '').trim();
    if (clean.length > max)
        throw new Error(`${label} is too long (${max} characters at most)`);
    return clean;
};
/** Checks what a partner typed. Throws a message meant for them. */
const parsePlaceUpdate = (body) => {
    const update = {};
    if (body.description !== undefined)
        update.description = text(body.description, 600, 'The description');
    if (body.location !== undefined) {
        update.location = text(body.location, 200, 'The address');
        if (!update.location)
            throw new Error('Please add an address');
    }
    if (body.bookingContact !== undefined)
        update.bookingContact = text(body.bookingContact, 100, 'The contact') || null;
    if (body.instagram !== undefined) {
        update.instagram = text(body.instagram, 60, 'The Instagram name').replace(/^@/, '') || null;
        if (update.instagram && !/^[\w.]+$/.test(update.instagram))
            throw new Error('Write only the Instagram name, such as questioncaferw');
    }
    if (body.hours !== undefined) {
        const isValid = body.hours === null ||
            (Array.isArray(body.hours) && body.hours.length === 7 && body.hours.every((day) => day === null || HOURS.test(String(day))));
        if (!isValid)
            throw new Error('Opening hours must have an opening and a closing time for each open day');
        update.hours = body.hours;
    }
    if (body.menu !== undefined) {
        if (!Array.isArray(body.menu) || body.menu.length > MAX_MENU_ITEMS)
            throw new Error(`The menu can have up to ${MAX_MENU_ITEMS} items`);
        update.menu = body.menu.map((item) => {
            const name = text(item === null || item === void 0 ? void 0 : item.name, 80, 'A menu item');
            const priceRwf = Math.round(Number(item === null || item === void 0 ? void 0 : item.priceRwf));
            if (!name)
                throw new Error('Every menu item needs a name');
            if (!Number.isFinite(priceRwf) || priceRwf < 0 || priceRwf > 10000000)
                throw new Error(`Check the price of ${name}`);
            return { name, priceRwf };
        });
    }
    return update;
};
exports.parsePlaceUpdate = parsePlaceUpdate;
class PlaceRepository {
    /** Details for the public list. Empty when the database has not been migrated yet, so the list still works. */
    getPublicDetails() {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const rows = yield database_1.database.select(publicDetails).from(schema_1.placeDetails);
                return new Map(rows.map((_a) => {
                    var { entryId } = _a, details = __rest(_a, ["entryId"]);
                    return [entryId, details];
                }));
            }
            catch (error) {
                console.error('[places] details not available, run "npm run migrate":', error instanceof Error ? error.message : error);
                return new Map();
            }
        });
    }
    get(id) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const [entry] = yield database_1.database.select().from(schema_1.tourismEntries).where((0, drizzle_orm_1.eq)(schema_1.tourismEntries.id, id)).limit(1);
            if (!entry)
                return null;
            const [details] = yield database_1.database.select(publicDetails).from(schema_1.placeDetails).where((0, drizzle_orm_1.eq)(schema_1.placeDetails.entry_id, id)).limit(1);
            return Object.assign(Object.assign({}, entry), { hours: (_a = details === null || details === void 0 ? void 0 : details.hours) !== null && _a !== void 0 ? _a : null, menu: (_b = details === null || details === void 0 ? void 0 : details.menu) !== null && _b !== void 0 ? _b : [], photos: (_c = details === null || details === void 0 ? void 0 : details.photos) !== null && _c !== void 0 ? _c : [], instagram: (_d = details === null || details === void 0 ? void 0 : details.instagram) !== null && _d !== void 0 ? _d : null });
        });
    }
    update(id, _a) {
        return __awaiter(this, void 0, void 0, function* () {
            var { description, location, bookingContact } = _a, details = __rest(_a, ["description", "location", "bookingContact"]);
            yield database_1.database.transaction((tx) => __awaiter(this, void 0, void 0, function* () {
                yield tx
                    .update(schema_1.tourismEntries)
                    .set({ description, location, bookingContact, lastVerified: new Date(), updated_at: new Date() })
                    .where((0, drizzle_orm_1.eq)(schema_1.tourismEntries.id, id));
                const values = Object.assign(Object.assign({}, details), { updated_at: new Date() });
                yield tx
                    .insert(schema_1.placeDetails)
                    .values(Object.assign({ entry_id: id }, values))
                    .onConflictDoUpdate({ target: schema_1.placeDetails.entry_id, set: values });
            }));
            return this.get(id);
        });
    }
    setPhotos(id, photos) {
        return __awaiter(this, void 0, void 0, function* () {
            yield database_1.database
                .insert(schema_1.placeDetails)
                .values({ entry_id: id, photos })
                .onConflictDoUpdate({ target: schema_1.placeDetails.entry_id, set: { photos, updated_at: new Date() } });
            return photos;
        });
    }
    count(id, kind) {
        return __awaiter(this, void 0, void 0, function* () {
            yield database_1.database
                .insert(schema_1.placeStats)
                .values({ entry_id: id, day: new Date().toISOString().slice(0, 10), kind, count: 1 })
                .onConflictDoUpdate({
                target: [schema_1.placeStats.entry_id, schema_1.placeStats.day, schema_1.placeStats.kind],
                set: { count: (0, drizzle_orm_1.sql) `${schema_1.placeStats.count} + 1` },
            });
        });
    }
    /** Totals per kind and views per day. */
    getStats(id, days) {
        return __awaiter(this, void 0, void 0, function* () {
            const since = new Date(Date.now() - (days - 1) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
            const rows = yield database_1.database
                .select()
                .from(schema_1.placeStats)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.placeStats.entry_id, id), (0, drizzle_orm_1.gte)(schema_1.placeStats.day, since)));
            const totals = Object.fromEntries(exports.STAT_KINDS.map((kind) => [kind, rows.filter((row) => row.kind === kind).reduce((sum, row) => sum + row.count, 0)]));
            const views = new Map(rows.filter((row) => row.kind === 'view').map((row) => [row.day, row.count]));
            return { days, totals, daily: (0, exports.lastDays)(days).map((day) => { var _a; return ({ day, count: (_a = views.get(day)) !== null && _a !== void 0 ? _a : 0 }); }) };
        });
    }
}
const lastDays = (days) => Array.from({ length: days }, (_, index) => new Date(Date.now() - (days - 1 - index) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
exports.lastDays = lastDays;
exports.placeRepository = new PlaceRepository();

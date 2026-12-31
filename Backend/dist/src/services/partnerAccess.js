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
exports.setPartnerPassword = exports.signInPartner = exports.createPartnerToken = exports.findPartner = exports.generatePassword = exports.passwordMark = exports.partnerCode = exports.MIN_PASSWORD_LENGTH = void 0;
// How a partner (a hotel, or a cafe, restaurant or activity) signs in.
//
// The code is the start of the partner's id, so it needs no column of its own. It is not secret:
// the password is what protects the account.
const crypto_1 = require("crypto");
const bcrypt_1 = __importDefault(require("bcrypt"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const drizzle_orm_1 = require("drizzle-orm");
const database_1 = require("../utils/config/database");
const schema_1 = require("../utils/config/schema");
const helpers_1 = require("../utils/helpers");
exports.MIN_PASSWORD_LENGTH = 10;
const partnerCode = (id) => `VIA-${id.slice(0, 8).toUpperCase()}`;
exports.partnerCode = partnerCode;
/** Changes with the password, so sessions opened with an old password stop working. */
const passwordMark = (hash) => (0, crypto_1.createHash)('sha256').update(hash !== null && hash !== void 0 ? hash : '').digest('hex').slice(0, 16);
exports.passwordMark = passwordMark;
// No 0/O or 1/I/L: people read these out over the phone.
const PASSWORD_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const generatePassword = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => PASSWORD_LETTERS[(0, crypto_1.randomInt)(PASSWORD_LETTERS.length)]).join('')).join('-');
exports.generatePassword = generatePassword;
const hotelFields = { id: schema_1.hotels.id, name: schema_1.hotels.name, email: schema_1.hotels.business_email, passwordHash: schema_1.hotels.access_password };
const placeFields = { id: schema_1.tourismEntries.id, name: schema_1.tourismEntries.name, passwordHash: schema_1.placeDetails.access_password };
const toHotel = (row) => (Object.assign({ kind: 'hotel' }, row));
const toPlace = (row) => (Object.assign({ kind: 'place', email: null }, row));
const findPartner = (kind, id) => __awaiter(void 0, void 0, void 0, function* () {
    if (kind === 'hotel') {
        const [row] = yield database_1.database.select(hotelFields).from(schema_1.hotels).where((0, drizzle_orm_1.eq)(schema_1.hotels.id, id)).limit(1);
        return row ? toHotel(row) : null;
    }
    const [row] = yield database_1.database
        .select(placeFields)
        .from(schema_1.tourismEntries)
        .leftJoin(schema_1.placeDetails, (0, drizzle_orm_1.eq)(schema_1.placeDetails.entry_id, schema_1.tourismEntries.id))
        .where((0, drizzle_orm_1.eq)(schema_1.tourismEntries.id, id))
        .limit(1);
    return row ? toPlace(row) : null;
});
exports.findPartner = findPartner;
/** Accepts "VIA-1A2B3C4D", "1a2b3c4d" or the full id. */
const findByCode = (code) => __awaiter(void 0, void 0, void 0, function* () {
    const start = code.trim().toLowerCase().replace(/^via-?/, '');
    if (!/^[0-9a-f]{8}(-[0-9a-f-]{27})?$/.test(start))
        return null;
    const hotelRows = yield database_1.database.select(hotelFields).from(schema_1.hotels).where((0, drizzle_orm_1.sql) `${schema_1.hotels.id}::text LIKE ${`${start}%`}`).limit(2);
    const placeRows = yield database_1.database
        .select(placeFields)
        .from(schema_1.tourismEntries)
        .innerJoin(schema_1.placeDetails, (0, drizzle_orm_1.eq)(schema_1.placeDetails.entry_id, schema_1.tourismEntries.id))
        .where((0, drizzle_orm_1.sql) `${schema_1.tourismEntries.id}::text LIKE ${`${start}%`}`)
        .limit(2);
    const found = [...hotelRows.map(toHotel), ...placeRows.map(toPlace)];
    return found.length === 1 ? found[0] : null;
});
const createPartnerToken = (partner) => jsonwebtoken_1.default.sign(partner.kind === 'hotel'
    ? { type: 'hotel', hotel_id: partner.id, mark: (0, exports.passwordMark)(partner.passwordHash) }
    : { type: 'place', place_id: partner.id, mark: (0, exports.passwordMark)(partner.passwordHash) }, helpers_1.SECRETS.ACCESS_TOKEN_SECRET, { expiresIn: '7d' });
exports.createPartnerToken = createPartnerToken;
const signInPartner = (code, password) => __awaiter(void 0, void 0, void 0, function* () {
    const partner = yield findByCode(code);
    if (!(partner === null || partner === void 0 ? void 0 : partner.passwordHash))
        return null;
    return (yield bcrypt_1.default.compare(password, partner.passwordHash)) ? partner : null;
});
exports.signInPartner = signInPartner;
const setPartnerPassword = (partner, password) => __awaiter(void 0, void 0, void 0, function* () {
    const passwordHash = yield bcrypt_1.default.hash(password, 10);
    if (partner.kind === 'hotel') {
        yield database_1.database
            .update(schema_1.hotels)
            .set({ access_password: passwordHash, updated_at: new Date() })
            .where((0, drizzle_orm_1.eq)(schema_1.hotels.id, partner.id));
    }
    else {
        yield database_1.database
            .insert(schema_1.placeDetails)
            .values({ entry_id: partner.id, access_password: passwordHash })
            .onConflictDoUpdate({ target: schema_1.placeDetails.entry_id, set: { access_password: passwordHash } });
    }
    return Object.assign(Object.assign({}, partner), { passwordHash });
});
exports.setPartnerPassword = setPartnerPassword;

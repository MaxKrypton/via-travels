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
exports.TeamRoutes = exports.PartnerRoutes = void 0;
// Everything the dashboard needs that guests must not reach.
// /partner is for hotels and places about themselves, /team is for Via staff.
const express_1 = require("express");
const bcrypt_1 = __importDefault(require("bcrypt"));
const drizzle_orm_1 = require("drizzle-orm");
const authMiddleware_1 = require("../middleware/authMiddleware");
const contentAwareImageMiddleware_1 = __importDefault(require("../middleware/contentAwareImageMiddleware"));
const hotelAuthMiddleware_1 = require("../middleware/hotelAuthMiddleware");
const partnerAuth_1 = require("../middleware/partnerAuth");
const rateLimit_1 = require("../middleware/rateLimit");
const RolesAndPermissions_1 = require("../middleware/RolesAndPermissions");
const File_upload_1 = __importDefault(require("../repository/File.upload"));
const HotelReports_1 = require("../repository/HotelReports");
const Places_1 = require("../repository/Places");
const sendEmails_1 = require("../repository/sendEmails");
const partnerAccess_1 = require("../services/partnerAccess");
const database_1 = require("../utils/config/database");
const multer_1 = require("../utils/config/multer");
const schema_1 = require("../utils/config/schema");
const flw = new (require('flutterwave-node-v3'))(process.env.FLW_PUBLIC_KEY, process.env.FLW_SECRET_KEY);
const MAX_PHOTOS = 12;
// Support messages are sent as an HTML email.
const escapeHtml = (value) => value.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`);
const toDays = (value) => Math.min(365, Math.max(7, Math.trunc(Number(value)) || 30));
const describe = (partner) => ({
    kind: partner.kind, id: partner.id, name: partner.name, code: (0, partnerAccess_1.partnerCode)(partner.id),
});
// ---------------------------------------------------------------- partners
exports.PartnerRoutes = (0, express_1.Router)();
exports.PartnerRoutes.post('/login', (req, _res, next) => {
    var _a;
    // The limit counts attempts per partner, so it needs the code where it looks for an email.
    req.body.hotel_id = (_a = req.body) === null || _a === void 0 ? void 0 : _a.code;
    next();
}, rateLimit_1.authRateLimit, (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const partner = yield (0, partnerAccess_1.signInPartner)(String((_a = req.body.code) !== null && _a !== void 0 ? _a : ''), String((_b = req.body.password) !== null && _b !== void 0 ? _b : ''));
    if (!partner)
        return res.status(401).json({ message: 'That code and password do not match. Ask the Via team if you need a new password.' });
    return res.json({ data: { token: (0, partnerAccess_1.createPartnerToken)(partner), partner: describe(partner) } });
})));
exports.PartnerRoutes.get('/me', partnerAuth_1.partnerOnly, (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () { return res.json({ data: describe(req.partner) }); })));
exports.PartnerRoutes.patch('/password', partnerAuth_1.partnerOnly, rateLimit_1.authRateLimit, (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const { current, next } = (_a = req.body) !== null && _a !== void 0 ? _a : {};
    if (!(yield bcrypt_1.default.compare(String(current !== null && current !== void 0 ? current : ''), req.partner.passwordHash))) {
        return res.status(400).json({ message: 'Your current password is not correct' });
    }
    if (String(next !== null && next !== void 0 ? next : '').length < partnerAccess_1.MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ message: `Use at least ${partnerAccess_1.MIN_PASSWORD_LENGTH} characters` });
    }
    const partner = yield (0, partnerAccess_1.setPartnerPassword)(req.partner, String(next));
    return res.json({ message: 'Password changed. Other devices were signed out.', data: { token: (0, partnerAccess_1.createPartnerToken)(partner) } });
})));
exports.PartnerRoutes.post('/support', partnerAuth_1.partnerOnly, (0, rateLimit_1.rateLimit)('support', { windowMs: 60 * 60000, max: 10 }), (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d;
    const message = String((_b = (_a = req.body) === null || _a === void 0 ? void 0 : _a.message) !== null && _b !== void 0 ? _b : '').trim().slice(0, 4000);
    const contact = String((_d = (_c = req.body) === null || _c === void 0 ? void 0 : _c.contact) !== null && _d !== void 0 ? _d : '').trim().slice(0, 100);
    if (!message || !contact)
        return res.status(400).json({ message: 'Write a message and how we can reach you' });
    const partner = req.partner;
    try {
        yield (0, sendEmails_1.sendComplainsEmail)({
            firstname: escapeHtml(partner.name),
            complainerEmail: escapeHtml(contact),
            hotelName: `${escapeHtml(partner.name)} (${(0, partnerAccess_1.partnerCode)(partner.id)})`,
            subject: `Partner message from ${partner.name}`,
            message: escapeHtml(message),
        });
    }
    catch (_e) {
        return res.status(502).json({ message: 'Your message could not be sent. Please call the Via team.' });
    }
    return res.json({ message: 'Sent. We will get back to you.' });
})));
exports.PartnerRoutes.get('/hotels/:hotelId/summary', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToHotel, (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () { return res.json({ data: yield (0, HotelReports_1.getHotelSummary)(req.params.hotelId, toDays(req.query.days)) }); })));
const sendPlace = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const place = yield Places_1.placeRepository.get(req.params.placeId);
    if (!place)
        return res.status(404).json({ message: 'Place not found' });
    return res.json({ data: place });
});
exports.PartnerRoutes.get('/places/:placeId', partnerAuth_1.placeOrTeam, (0, partnerAuth_1.handle)(sendPlace));
exports.PartnerRoutes.get('/places/:placeId/stats', partnerAuth_1.placeOrTeam, (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () { return res.json({ data: yield Places_1.placeRepository.getStats(req.params.placeId, toDays(req.query.days)) }); })));
exports.PartnerRoutes.patch('/places/:placeId', partnerAuth_1.placeOrTeam, (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    let update;
    try {
        update = (0, Places_1.parsePlaceUpdate)((_a = req.body) !== null && _a !== void 0 ? _a : {});
    }
    catch (error) {
        return res.status(400).json({ message: error.message });
    }
    return res.json({ message: 'Saved', data: yield Places_1.placeRepository.update(req.params.placeId, update) });
})));
exports.PartnerRoutes.post('/places/:placeId/photos', partnerAuth_1.placeOrTeam, multer_1.upload.single('photo'), (0, contentAwareImageMiddleware_1.default)({ maxWidth: 1200, maxHeight: 1200, quality: 85 }), (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const file = req.file;
    if (!(file === null || file === void 0 ? void 0 : file.mimetype.startsWith('image/')))
        return res.status(400).json({ message: 'Choose a photo' });
    const place = yield Places_1.placeRepository.get(req.params.placeId);
    if (!place)
        return res.status(404).json({ message: 'Place not found' });
    const photos = (_a = place.photos) !== null && _a !== void 0 ? _a : [];
    if (photos.length >= MAX_PHOTOS)
        return res.status(400).json({ message: `You can have up to ${MAX_PHOTOS} photos. Remove one first.` });
    const url = yield File_upload_1.default.uploadFileToS3(file);
    if (typeof url !== 'string')
        return res.status(502).json({ message: 'The photo could not be uploaded. Please try again.' });
    return res.status(201).json({ data: yield Places_1.placeRepository.setPhotos(place.id, [...photos, url]) });
})));
exports.PartnerRoutes.delete('/places/:placeId/photos', partnerAuth_1.placeOrTeam, (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const place = yield Places_1.placeRepository.get(req.params.placeId);
    if (!place)
        return res.status(404).json({ message: 'Place not found' });
    const photos = ((_a = place.photos) !== null && _a !== void 0 ? _a : []).filter((url) => { var _a; return url !== ((_a = req.body) === null || _a === void 0 ? void 0 : _a.url); });
    return res.json({ data: yield Places_1.placeRepository.setPhotos(place.id, photos) });
})));
// ---------------------------------------------------------------- Via team
exports.TeamRoutes = (0, express_1.Router)();
exports.TeamRoutes.use(authMiddleware_1.authMiddleware, RolesAndPermissions_1.rolesAndPermissions.viaAdminOnly);
exports.TeamRoutes.get('/overview', (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () { return res.json({ data: yield (0, HotelReports_1.getTeamOverview)(toDays(req.query.days)) }); })));
exports.TeamRoutes.get('/bookings', (0, partnerAuth_1.handle)((_req, res) => __awaiter(void 0, void 0, void 0, function* () { return res.json({ data: yield (0, HotelReports_1.getAllBookings)(500) }); })));
const teamHotel = {
    id: schema_1.hotels.id,
    name: schema_1.hotels.name,
    type: schema_1.hotels.property_type,
    city: schema_1.hotels.city,
    status: schema_1.hotels.status,
    phone: schema_1.hotels.business_mobile,
    email: schema_1.hotels.business_email,
    sponsored: schema_1.hotels.sponsored,
    commissionRate: schema_1.hotels.commission_rate,
    hasPassword: (0, drizzle_orm_1.sql) `${schema_1.hotels.access_password} IS NOT NULL`,
    hasPayout: (0, drizzle_orm_1.sql) `COALESCE(${schema_1.hotels.subaccount_id}, '') <> ''`,
    roomTypes: (0, drizzle_orm_1.sql) `(SELECT COUNT(*)::int FROM ${schema_1.room} WHERE ${schema_1.room.hotel_id} = ${schema_1.hotels.id})`,
};
const withCode = (row) => (Object.assign(Object.assign({}, row), { code: (0, partnerAccess_1.partnerCode)(row.id) }));
exports.TeamRoutes.get('/hotels', (0, partnerAuth_1.handle)((_req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const rows = yield database_1.database.select(teamHotel).from(schema_1.hotels).orderBy((0, drizzle_orm_1.asc)(schema_1.hotels.name));
    return res.json({ data: rows.map(withCode) });
})));
exports.TeamRoutes.get('/hotels/:hotelId', (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const [row] = yield database_1.database.select(teamHotel).from(schema_1.hotels).where((0, drizzle_orm_1.eq)(schema_1.hotels.id, req.params.hotelId)).limit(1);
    if (!row)
        return res.status(404).json({ message: 'Hotel not found' });
    return res.json({ data: withCode(row) });
})));
// A hotel starts hidden, without a bank account or a manager, so it can be prepared first.
exports.TeamRoutes.post('/hotels', (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const { name, property_type, street_address, city, business_mobile, business_email, short_description } = (_a = req.body) !== null && _a !== void 0 ? _a : {};
    if (![name, street_address, city].every((value) => String(value !== null && value !== void 0 ? value : '').trim())) {
        return res.status(400).json({ message: 'Name, address and city are needed' });
    }
    const [created] = yield database_1.database
        .insert(schema_1.hotels)
        .values({
        name: String(name).trim(), property_type: property_type || 'Hotel', street_address: String(street_address).trim(),
        city: String(city).trim(), state: String(city).trim(), country: 'Rwanda', star_rating: '0', total_rooms: 0,
        business_mobile: business_mobile || null, business_email: business_email || null,
        short_description: short_description || null, status: 'inactive',
    })
        .returning({ id: schema_1.hotels.id });
    return res.status(201).json({ data: created });
})));
exports.TeamRoutes.patch('/hotels/:hotelId', (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const { status, sponsored, commissionRate } = (_a = req.body) !== null && _a !== void 0 ? _a : {};
    if (status !== undefined && !['active', 'inactive'].includes(status))
        return res.status(400).json({ message: 'Unknown status' });
    const rate = commissionRate === undefined || commissionRate === null ? commissionRate : Number(commissionRate);
    if (typeof rate === 'number' && !(rate >= 0 && rate <= 50))
        return res.status(400).json({ message: 'Commission must be between 0 and 50 percent' });
    yield database_1.database
        .update(schema_1.hotels)
        .set({
        status, sponsored, updated_at: new Date(),
        commission_rate: typeof rate === 'number' ? rate.toFixed(2) : rate,
    })
        .where((0, drizzle_orm_1.eq)(schema_1.hotels.id, req.params.hotelId));
    return res.json({ message: 'Saved' });
})));
// Tells the payment provider where to send the hotel's share of each booking.
exports.TeamRoutes.post('/hotels/:hotelId/payout', (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const { account_bank, account_number, business_mobile, business_email, business_contact } = (_a = req.body) !== null && _a !== void 0 ? _a : {};
    if (![account_bank, account_number, business_mobile, business_email].every(Boolean)) {
        return res.status(400).json({ message: 'Bank code, account number, phone and email are needed' });
    }
    const [hotel] = yield database_1.database.select().from(schema_1.hotels).where((0, drizzle_orm_1.eq)(schema_1.hotels.id, req.params.hotelId)).limit(1);
    if (!hotel)
        return res.status(404).json({ message: 'Hotel not found' });
    const result = yield flw.Subaccount.create({
        account_bank, account_number, business_name: hotel.name, country: 'RW', business_mobile, business_email,
        business_contact: business_contact || hotel.name, business_contact_mobile: business_mobile,
        split_type: 'percentage', split_value: 0.05,
    }).catch((error) => ({ status: 'error', message: error.message }));
    if ((result === null || result === void 0 ? void 0 : result.status) !== 'success') {
        return res.status(400).json({ message: `Flutterwave did not accept this account: ${(_b = result === null || result === void 0 ? void 0 : result.message) !== null && _b !== void 0 ? _b : 'no reason given'}` });
    }
    yield database_1.database
        .update(schema_1.hotels)
        .set({
        subaccount_id: result.data.subaccount_id, account_bank: result.data.account_bank, account_number: result.data.account_number,
        bank_name: result.data.bank_name, business_mobile, business_email, updated_at: new Date(),
    })
        .where((0, drizzle_orm_1.eq)(schema_1.hotels.id, hotel.id));
    return res.json({ message: `Payments for ${hotel.name} will go to ${result.data.bank_name}` });
})));
exports.TeamRoutes.get('/places', (0, partnerAuth_1.handle)((_req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const rows = yield database_1.database
        .select({
        id: schema_1.tourismEntries.id, name: schema_1.tourismEntries.name, category: schema_1.tourismEntries.category, location: schema_1.tourismEntries.location,
        tags: schema_1.tourismEntries.tags, contact: schema_1.tourismEntries.bookingContact, lastVerified: schema_1.tourismEntries.lastVerified,
        hasPassword: (0, drizzle_orm_1.sql) `${schema_1.placeDetails.access_password} IS NOT NULL`,
        hasHours: (0, drizzle_orm_1.sql) `${schema_1.placeDetails.hours} IS NOT NULL`,
        photoCount: (0, drizzle_orm_1.sql) `COALESCE(array_length(${schema_1.placeDetails.photos}, 1), 0)`,
        views: (0, drizzle_orm_1.sql) `(SELECT COALESCE(SUM(count), 0)::int FROM place_stats WHERE place_stats.entry_id = ${schema_1.tourismEntries.id}
        AND kind = 'view' AND day > CURRENT_DATE - 30)`,
    })
        .from(schema_1.tourismEntries)
        .leftJoin(schema_1.placeDetails, (0, drizzle_orm_1.eq)(schema_1.placeDetails.entry_id, schema_1.tourismEntries.id))
        .orderBy((0, drizzle_orm_1.asc)(schema_1.tourismEntries.name));
    return res.json({ data: rows.map(withCode) });
})));
// Makes a new password and shows it once. The old one, and every open session, stops working.
exports.TeamRoutes.post('/access/:kind/:id', (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { kind, id } = req.params;
    if (kind !== 'hotel' && kind !== 'place')
        return res.status(400).json({ message: 'Unknown kind of partner' });
    const partner = yield (0, partnerAccess_1.findPartner)(kind, id);
    if (!partner)
        return res.status(404).json({ message: 'Partner not found' });
    const password = (0, partnerAccess_1.generatePassword)();
    yield (0, partnerAccess_1.setPartnerPassword)(partner, password);
    return res.json({ data: Object.assign(Object.assign({}, describe(partner)), { password }) });
})));

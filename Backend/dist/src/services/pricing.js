"use strict";
/**
 * Server-side pricing engine — the single authority on what anything costs.
 *
 * Previously the client computed the total and the server billed whatever it
 * was sent (`const total_price = req.body.total_price`). Three consequences:
 * any price could be forged, nights were never multiplied (a 7-night stay was
 * charged as one), and `room_pricing.tax_percentage` was never applied at all.
 *
 * A quote produced here is signed, so the total presented to the guest is
 * provably the total charged. Nothing downstream trusts a client-sent amount.
 */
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.pricingService = exports.PricingError = exports.QUOTE_TTL_MS = exports.TOURISM_COMMISSION_RATE = exports.DEFAULT_COMMISSION_RATE = void 0;
const crypto_1 = __importDefault(require("crypto"));
const drizzle_orm_1 = require("drizzle-orm");
const database_1 = require("../utils/config/database");
const schema_1 = require("../utils/config/schema");
const helpers_1 = require("../utils/helpers");
const money_1 = require("../utils/money");
const dates_1 = require("../utils/dates");
const fx_1 = require("./fx");
/** Commission retained when a hotel has no negotiated rate. */
exports.DEFAULT_COMMISSION_RATE = 12;
/** Commission on permits, activities and transfers. */
exports.TOURISM_COMMISSION_RATE = 8;
/** How long a quote stays honourable before it must be recomputed. */
exports.QUOTE_TTL_MS = 15 * 60 * 1000;
class PricingError extends Error {
    constructor(message) {
        super(message);
        this.name = 'PricingError';
    }
}
exports.PricingError = PricingError;
/**
 * The fields a signature commits to. Anything affecting the amount charged must
 * appear here, or it could be swapped after the quote was issued.
 */
const signaturePayload = (quote) => JSON.stringify({
    currency: quote.currency,
    checkIn: quote.checkIn.toISOString(),
    checkOut: quote.checkOut.toISOString(),
    total: quote.totalMinor,
    expiresAt: quote.expiresAt.toISOString(),
    lines: quote.lines.map((line) => {
        var _a;
        return [
            line.itemType,
            (_a = line.roomId) !== null && _a !== void 0 ? _a : line.tourismEntryId,
            line.quantity,
            line.numGuests,
            line.units,
            line.totalMinor,
        ];
    }),
});
class PricingService {
    signingKey() {
        const key = helpers_1.SECRETS.ACCESS_TOKEN_SECRET;
        if (!key)
            throw new PricingError('Server is missing a signing secret');
        return key;
    }
    sign(quote) {
        return crypto_1.default
            .createHmac('sha256', this.signingKey())
            .update(signaturePayload(quote))
            .digest('hex');
    }
    /**
     * Verifies a quote came from us, is unexpired, and has not been edited.
     * Compared in constant time so the signature can't be probed byte by byte.
     */
    verify(quote) {
        const { signature } = quote, rest = __rest(quote, ["signature"]);
        const expected = this.sign(rest);
        const provided = Buffer.from(String(signature || ''), 'utf8');
        const expectedBuf = Buffer.from(expected, 'utf8');
        if (provided.length !== expectedBuf.length ||
            !crypto_1.default.timingSafeEqual(provided, expectedBuf)) {
            throw new PricingError('This price is no longer valid. Please refresh and try again.');
        }
        if (quote.expiresAt.getTime() < Date.now()) {
            throw new PricingError('This price has expired. Please refresh to get an up-to-date total.');
        }
    }
    /**
     * Prices a hotel stay and/or a set of tourism entries as one basket.
     *
     * @param currency the currency to settle in; every line is converted into it
     */
    quote(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { checkIn, checkOut } = params;
            const roomRequests = (_a = params.rooms) !== null && _a !== void 0 ? _a : [];
            const tourismRequests = (_b = params.tourism) !== null && _b !== void 0 ? _b : [];
            const settlementCurrency = (0, money_1.normalizeCurrency)(params.currency || money_1.DEFAULT_CURRENCY);
            if (roomRequests.length === 0 && tourismRequests.length === 0) {
                throw new PricingError('Nothing to price — select at least one room or activity');
            }
            const nights = (0, dates_1.countNights)(checkIn, checkOut);
            if (roomRequests.length > 0 && nights === 0) {
                throw new PricingError('Check-out must be at least one night after check-in');
            }
            const lines = [
                ...(yield this.priceRooms(roomRequests, checkIn, checkOut, settlementCurrency)),
                ...(yield this.priceTourism(tourismRequests, checkIn, settlementCurrency)),
            ];
            const sum = (pick) => lines.reduce((t, l) => t + pick(l), 0);
            const base = {
                currency: settlementCurrency,
                checkIn,
                checkOut,
                nights,
                lines,
                subtotalMinor: sum((l) => l.subtotalMinor),
                discountMinor: sum((l) => l.discountMinor),
                serviceFeeMinor: sum((l) => l.serviceFeeMinor),
                taxMinor: sum((l) => l.taxMinor),
                totalMinor: sum((l) => l.totalMinor),
                commissionMinor: sum((l) => l.commissionMinor),
                expiresAt: new Date(Date.now() + exports.QUOTE_TTL_MS),
            };
            const quote = Object.assign(Object.assign({}, base), { display: {
                    subtotal: (0, money_1.toDecimalString)(base.subtotalMinor, settlementCurrency),
                    discount: (0, money_1.toDecimalString)(base.discountMinor, settlementCurrency),
                    serviceFee: (0, money_1.toDecimalString)(base.serviceFeeMinor, settlementCurrency),
                    tax: (0, money_1.toDecimalString)(base.taxMinor, settlementCurrency),
                    total: (0, money_1.toDecimalString)(base.totalMinor, settlementCurrency),
                } });
            return Object.assign(Object.assign({}, quote), { signature: this.sign(quote) });
        });
    }
    priceRooms(requests, checkIn, checkOut, settlementCurrency) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            if (requests.length === 0)
                return [];
            const roomIds = requests.map((r) => r.roomId);
            const rows = yield database_1.database
                .select({
                roomId: schema_1.room.id,
                roomType: schema_1.room.type,
                maxOccupancy: schema_1.room.max_occupancy,
                hotelId: schema_1.room.hotel_id,
                hotelName: schema_1.hotels.name,
                commissionRate: schema_1.hotels.commission_rate,
                roomFee: schema_1.roomPricing.roomFee,
                serviceFee: schema_1.roomPricing.serviceFee,
                taxPercentage: schema_1.roomPricing.tax_percentage,
                pricingCurrency: schema_1.roomPricing.currency,
            })
                .from(schema_1.room)
                .innerJoin(schema_1.hotels, (0, drizzle_orm_1.eq)(schema_1.hotels.id, schema_1.room.hotel_id))
                .leftJoin(schema_1.roomPricing, (0, drizzle_orm_1.eq)(schema_1.roomPricing.roomTypeId, schema_1.room.id))
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.inArray)(schema_1.room.id, roomIds), (0, drizzle_orm_1.eq)(schema_1.hotels.status, 'active')));
            const byRoomId = new Map(rows.map((r) => [r.roomId, r]));
            // Modifiers that overlap the stay at all; matched per night below.
            const modifiers = yield database_1.database
                .select({
                roomId: schema_1.priceModifiers.roomTypeId,
                percentage: schema_1.priceModifiers.percentage,
                startDate: schema_1.priceModifiers.start_date,
                endDate: schema_1.priceModifiers.end_date,
            })
                .from(schema_1.priceModifiers)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.inArray)(schema_1.priceModifiers.roomTypeId, roomIds), (0, drizzle_orm_1.lte)(schema_1.priceModifiers.start_date, checkOut), (0, drizzle_orm_1.gte)(schema_1.priceModifiers.end_date, checkIn)));
            const nights = (0, dates_1.nightsBetween)(checkIn, checkOut);
            const lines = [];
            for (const request of requests) {
                const row = byRoomId.get(request.roomId);
                if (!row)
                    throw new PricingError(`Room ${request.roomId} is no longer available`);
                if (request.numRooms <= 0)
                    throw new PricingError('Room count must be at least 1');
                if (request.numGuests <= 0)
                    throw new PricingError('Guest count must be at least 1');
                const capacity = row.maxOccupancy * request.numRooms;
                if (request.numGuests > capacity) {
                    throw new PricingError(`${request.numRooms} ${row.roomType} room(s) sleep up to ${capacity} guest(s); you selected ${request.numGuests}.`);
                }
                if (row.roomFee === null || row.roomFee === undefined) {
                    throw new PricingError(`${row.roomType} at ${row.hotelName} has no published rate`);
                }
                const sourceCurrency = (0, money_1.normalizeCurrency)(row.pricingCurrency || money_1.DEFAULT_CURRENCY);
                const rate = yield fx_1.fxService.getRate(sourceCurrency, settlementCurrency);
                const nightlyRateMinor = (0, money_1.convertMinor)((0, money_1.toMinor)(row.roomFee, sourceCurrency), sourceCurrency, settlementCurrency, rate);
                const roomModifiers = modifiers.filter((m) => m.roomId === request.roomId);
                // Price night by night: a seasonal rate covering only part of a stay must
                // apply only to the nights it actually covers.
                let grossMinor = 0;
                let discountMinor = 0;
                const nightly = [];
                for (const night of nights) {
                    const nightDate = new Date(`${night}T12:00:00.000Z`); // midday avoids TZ edges
                    const applicable = roomModifiers.filter((m) => m.startDate <= nightDate && m.endDate >= nightDate);
                    // Best offer wins rather than stacking, so overlapping promos can't
                    // compound into a free room.
                    const bestPercent = applicable.reduce((best, m) => Math.max(best, Number(m.percentage) || 0), 0);
                    const nightGross = nightlyRateMinor * request.numRooms;
                    const nightDiscount = (0, money_1.percentOf)(nightGross, bestPercent);
                    grossMinor += nightGross;
                    discountMinor += nightDiscount;
                    nightly.push({ date: night, amountMinor: nightGross - nightDiscount });
                }
                // Service fee is charged once per room for the stay, not per night.
                const serviceFeeMinor = (0, money_1.convertMinor)((0, money_1.toMinor)((_a = row.serviceFee) !== null && _a !== void 0 ? _a : 0, sourceCurrency), sourceCurrency, settlementCurrency, rate) * request.numRooms;
                const netMinor = grossMinor - discountMinor;
                const taxMinor = (0, money_1.percentOf)(netMinor + serviceFeeMinor, (_b = row.taxPercentage) !== null && _b !== void 0 ? _b : 0);
                const totalMinor = netMinor + serviceFeeMinor + taxMinor;
                // Commission is taken on room revenue only — never on tax, which belongs
                // to the revenue authority, nor on the service fee, which is already ours.
                const commissionRate = row.commissionRate !== null && row.commissionRate !== undefined
                    ? Number(row.commissionRate)
                    : exports.DEFAULT_COMMISSION_RATE;
                const commissionMinor = (0, money_1.percentOf)(netMinor, commissionRate);
                lines.push({
                    itemType: 'room',
                    roomId: request.roomId,
                    description: `${row.roomType} — ${row.hotelName}`,
                    supplierHotelId: row.hotelId,
                    startDate: checkIn,
                    endDate: checkOut,
                    quantity: request.numRooms,
                    numGuests: request.numGuests,
                    units: nights.length,
                    unitPriceMinor: nightlyRateMinor,
                    subtotalMinor: grossMinor,
                    discountMinor,
                    serviceFeeMinor,
                    taxMinor,
                    totalMinor,
                    commissionMinor,
                    commissionRate,
                    currency: settlementCurrency,
                    nightly,
                });
            }
            return lines;
        });
    }
    priceTourism(requests, defaultDate, settlementCurrency) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            if (requests.length === 0)
                return [];
            const entryIds = requests.map((r) => r.entryId);
            const rows = yield database_1.database
                .select({
                id: schema_1.tourismEntries.id,
                name: schema_1.tourismEntries.name,
                category: schema_1.tourismEntries.category,
                priceRWF: schema_1.tourismEntries.priceRWF,
                priceUSD: schema_1.tourismEntries.priceUSD,
            })
                .from(schema_1.tourismEntries)
                .where((0, drizzle_orm_1.inArray)(schema_1.tourismEntries.id, entryIds));
            const byId = new Map(rows.map((r) => [r.id, r]));
            const lines = [];
            for (const request of requests) {
                const entry = byId.get(request.entryId);
                if (!entry)
                    throw new PricingError(`Activity ${request.entryId} is no longer listed`);
                if (request.quantity <= 0)
                    throw new PricingError('Quantity must be at least 1');
                // Prefer the natively-quoted currency to avoid a needless conversion.
                const hasUsd = ((_a = entry.priceUSD) !== null && _a !== void 0 ? _a : 0) > 0;
                const hasRwf = ((_b = entry.priceRWF) !== null && _b !== void 0 ? _b : 0) > 0;
                if (!hasUsd && !hasRwf) {
                    throw new PricingError(`${entry.name} has no published price and cannot be booked yet`);
                }
                const sourceCurrency = hasUsd ? 'USD' : 'RWF';
                const sourceAmount = hasUsd ? entry.priceUSD : entry.priceRWF;
                const rate = yield fx_1.fxService.getRate(sourceCurrency, settlementCurrency);
                const unitPriceMinor = (0, money_1.convertMinor)((0, money_1.toMinor)(sourceAmount, sourceCurrency), sourceCurrency, settlementCurrency, rate);
                const subtotalMinor = unitPriceMinor * request.quantity;
                const commissionMinor = (0, money_1.percentOf)(subtotalMinor, exports.TOURISM_COMMISSION_RATE);
                const activityDate = (_c = request.date) !== null && _c !== void 0 ? _c : defaultDate;
                lines.push({
                    itemType: 'tourism_entry',
                    tourismEntryId: entry.id,
                    description: `${entry.name} (${entry.category})`,
                    startDate: activityDate,
                    endDate: activityDate,
                    quantity: request.quantity,
                    numGuests: request.quantity,
                    units: 1,
                    unitPriceMinor,
                    subtotalMinor,
                    discountMinor: 0,
                    // Permit and park prices are published gross; Via's margin comes out of
                    // the commission rather than being added on top.
                    serviceFeeMinor: 0,
                    taxMinor: 0,
                    totalMinor: subtotalMinor,
                    commissionMinor,
                    commissionRate: exports.TOURISM_COMMISSION_RATE,
                    currency: settlementCurrency,
                });
            }
            return lines;
        });
    }
}
exports.pricingService = new PricingService();

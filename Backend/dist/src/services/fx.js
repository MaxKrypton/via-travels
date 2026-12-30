"use strict";
/**
 * Single source of exchange-rate truth.
 *
 * Previously two constants disagreed by 13%: the app converted at 1 USD =
 * 1,470 RWF (`CurrencyContext.js`) while the itinerary generator used 1,300
 * (`Tourism.entries.ts`). Everything now reads rates from `fx_rates`, which the
 * app fetches from the API rather than shipping its own copy.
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.fxService = void 0;
const drizzle_orm_1 = require("drizzle-orm");
const database_1 = require("../utils/config/database");
const schema_1 = require("../utils/config/schema");
const money_1 = require("../utils/money");
const BASE = 'USD';
const CACHE_TTL_MS = 10 * 60 * 1000;
let cache = null;
/** Last-resort rates, used only if `fx_rates` is empty or unreachable. */
const FALLBACK = { USD: 1, RWF: 1450, EUR: 0.92, GBP: 0.79 };
class FxService {
    getTable() {
        return __awaiter(this, arguments, void 0, function* (force = false) {
            if (!force && cache && Date.now() - cache.loadedAt < CACHE_TTL_MS) {
                return cache.table;
            }
            const table = new Map([[BASE, 1]]);
            try {
                const rows = yield database_1.database
                    .select({
                    quote: schema_1.fxRates.quote_currency,
                    rate: schema_1.fxRates.rate,
                })
                    .from(schema_1.fxRates)
                    .where((0, drizzle_orm_1.eq)(schema_1.fxRates.base_currency, BASE));
                rows.forEach((row) => {
                    const rate = Number(row.rate);
                    if (Number.isFinite(rate) && rate > 0) {
                        table.set((0, money_1.normalizeCurrency)(row.quote), rate);
                    }
                });
            }
            catch (error) {
                console.error('[fx] could not load rates, using fallbacks:', error);
            }
            if (table.size <= 1) {
                Object.entries(FALLBACK).forEach(([code, rate]) => table.set(code, rate));
            }
            cache = { table, loadedAt: Date.now() };
            return table;
        });
    }
    /**
     * Rate to multiply an amount in `from` by, to get `to`.
     * Cross rates go via USD.
     */
    getRate(from, to) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const fromCode = (0, money_1.normalizeCurrency)(from);
            const toCode = (0, money_1.normalizeCurrency)(to);
            if (fromCode === toCode)
                return 1;
            const table = yield this.getTable();
            const fromPerUsd = (_a = table.get(fromCode)) !== null && _a !== void 0 ? _a : FALLBACK[fromCode];
            const toPerUsd = (_b = table.get(toCode)) !== null && _b !== void 0 ? _b : FALLBACK[toCode];
            if (!fromPerUsd || !toPerUsd) {
                throw new Error(`No exchange rate available for ${fromCode} -> ${toCode}`);
            }
            return toPerUsd / fromPerUsd;
        });
    }
    /** All rates against USD, for the client's currency selector. */
    listRates() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const table = yield this.getTable();
            return {
                base: BASE,
                rates: Object.fromEntries(table),
                asOf: new Date((_a = cache === null || cache === void 0 ? void 0 : cache.loadedAt) !== null && _a !== void 0 ? _a : Date.now()).toISOString(),
            };
        });
    }
    upsertRate(quoteCurrency_1, rate_1) {
        return __awaiter(this, arguments, void 0, function* (quoteCurrency, rate, source = 'manual') {
            const quote = (0, money_1.normalizeCurrency)(quoteCurrency);
            const existing = yield database_1.database
                .select({ id: schema_1.fxRates.id })
                .from(schema_1.fxRates)
                .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.fxRates.base_currency, BASE), (0, drizzle_orm_1.eq)(schema_1.fxRates.quote_currency, quote)))
                .limit(1);
            if (existing.length > 0) {
                yield database_1.database
                    .update(schema_1.fxRates)
                    .set({ rate: String(rate), source, fetched_at: new Date() })
                    .where((0, drizzle_orm_1.eq)(schema_1.fxRates.id, existing[0].id));
            }
            else {
                yield database_1.database.insert(schema_1.fxRates).values({
                    base_currency: BASE,
                    quote_currency: quote,
                    rate: String(rate),
                    source,
                });
            }
            cache = null;
        });
    }
}
exports.fxService = new FxService();

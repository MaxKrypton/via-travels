"use strict";
/**
 * Money arithmetic in integer minor units.
 *
 * Every price calculation runs on integers and only becomes a decimal string at
 * the boundary. Doing this in floats is how booking systems end up charging
 * 149.99999999 and failing reconciliation against the payment provider.
 *
 * RWF has no minor unit, so its "minor" value is just whole francs.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.formatMoney = exports.convertMinor = exports.percentOf = exports.toDecimalString = exports.fromMinor = exports.toMinor = exports.currencyExponent = exports.normalizeCurrency = exports.isSupportedCurrency = exports.DEFAULT_CURRENCY = void 0;
const CURRENCY_EXPONENT = {
    RWF: 0,
    UGX: 0,
    TZS: 0,
    KES: 2,
    USD: 2,
    EUR: 2,
    GBP: 2,
};
exports.DEFAULT_CURRENCY = 'RWF';
const isSupportedCurrency = (code) => Object.prototype.hasOwnProperty.call(CURRENCY_EXPONENT, (0, exports.normalizeCurrency)(code));
exports.isSupportedCurrency = isSupportedCurrency;
const normalizeCurrency = (code) => String(code || exports.DEFAULT_CURRENCY).trim().toUpperCase();
exports.normalizeCurrency = normalizeCurrency;
const currencyExponent = (code) => { var _a; return (_a = CURRENCY_EXPONENT[(0, exports.normalizeCurrency)(code)]) !== null && _a !== void 0 ? _a : 2; };
exports.currencyExponent = currencyExponent;
const factor = (code) => 10 ** (0, exports.currencyExponent)(code);
/** Decimal amount (number, or a string from the DB) to integer minor units. */
const toMinor = (amount, currency) => {
    const value = typeof amount === 'string' ? Number(amount) : amount !== null && amount !== void 0 ? amount : 0;
    if (!Number.isFinite(value))
        return 0;
    return Math.round(value * factor(currency));
};
exports.toMinor = toMinor;
/** Integer minor units back to a decimal number. */
const fromMinor = (minor, currency) => minor / factor(currency);
exports.fromMinor = fromMinor;
/** Integer minor units to the fixed-decimal string the DB columns expect. */
const toDecimalString = (minor, currency) => (0, exports.fromMinor)(minor, currency).toFixed((0, exports.currencyExponent)(currency));
exports.toDecimalString = toDecimalString;
/**
 * Applies a percentage to a minor-unit amount, rounding half up.
 * `percent` is a human percentage (7.5 means 7.5%).
 */
const percentOf = (minor, percent) => {
    const pct = typeof percent === 'string' ? Number(percent) : percent !== null && percent !== void 0 ? percent : 0;
    if (!Number.isFinite(pct) || pct === 0)
        return 0;
    return Math.round((minor * pct) / 100);
};
exports.percentOf = percentOf;
/** Converts between currencies given a rate expressed as quote-per-base. */
const convertMinor = (minor, fromCurrency, toCurrency, ratePerBase) => {
    const from = (0, exports.normalizeCurrency)(fromCurrency);
    const to = (0, exports.normalizeCurrency)(toCurrency);
    if (from === to)
        return minor;
    const asDecimal = (0, exports.fromMinor)(minor, from);
    return Math.round(asDecimal * ratePerBase * factor(to));
};
exports.convertMinor = convertMinor;
/** Human-readable, for emails and receipts. */
const formatMoney = (minor, currency) => {
    var _a;
    const code = (0, exports.normalizeCurrency)(currency);
    const exponent = (0, exports.currencyExponent)(code);
    const formatted = (0, exports.fromMinor)(minor, code).toLocaleString('en-US', {
        minimumFractionDigits: exponent,
        maximumFractionDigits: exponent,
    });
    const symbols = { RWF: 'FRW', USD: '$', EUR: '€', GBP: '£' };
    const symbol = (_a = symbols[code]) !== null && _a !== void 0 ? _a : code;
    return symbol.length === 1 ? `${symbol}${formatted}` : `${symbol} ${formatted}`;
};
exports.formatMoney = formatMoney;

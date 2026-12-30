/**
 * Money arithmetic in integer minor units.
 *
 * Every price calculation runs on integers and only becomes a decimal string at
 * the boundary. Doing this in floats is how booking systems end up charging
 * 149.99999999 and failing reconciliation against the payment provider.
 *
 * RWF has no minor unit, so its "minor" value is just whole francs.
 */

const CURRENCY_EXPONENT: Record<string, number> = {
  RWF: 0,
  UGX: 0,
  TZS: 0,
  KES: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
};

export const DEFAULT_CURRENCY = 'RWF';

export const isSupportedCurrency = (code: string): boolean =>
  Object.prototype.hasOwnProperty.call(CURRENCY_EXPONENT, normalizeCurrency(code));

export const normalizeCurrency = (code: unknown): string =>
  String(code || DEFAULT_CURRENCY).trim().toUpperCase();

export const currencyExponent = (code: string): number =>
  CURRENCY_EXPONENT[normalizeCurrency(code)] ?? 2;

const factor = (code: string): number => 10 ** currencyExponent(code);

/** Decimal amount (number, or a string from the DB) to integer minor units. */
export const toMinor = (amount: number | string | null | undefined, currency: string): number => {
  const value = typeof amount === 'string' ? Number(amount) : amount ?? 0;
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * factor(currency));
};

/** Integer minor units back to a decimal number. */
export const fromMinor = (minor: number, currency: string): number =>
  minor / factor(currency);

/** Integer minor units to the fixed-decimal string the DB columns expect. */
export const toDecimalString = (minor: number, currency: string): string =>
  fromMinor(minor, currency).toFixed(currencyExponent(currency));

/**
 * Applies a percentage to a minor-unit amount, rounding half up.
 * `percent` is a human percentage (7.5 means 7.5%).
 */
export const percentOf = (minor: number, percent: number | string | null | undefined): number => {
  const pct = typeof percent === 'string' ? Number(percent) : percent ?? 0;
  if (!Number.isFinite(pct) || pct === 0) return 0;
  return Math.round((minor * pct) / 100);
};

/** Converts between currencies given a rate expressed as quote-per-base. */
export const convertMinor = (
  minor: number,
  fromCurrency: string,
  toCurrency: string,
  ratePerBase: number,
): number => {
  const from = normalizeCurrency(fromCurrency);
  const to = normalizeCurrency(toCurrency);
  if (from === to) return minor;

  const asDecimal = fromMinor(minor, from);
  return Math.round(asDecimal * ratePerBase * factor(to));
};

/** Human-readable, for emails and receipts. */
export const formatMoney = (minor: number, currency: string): string => {
  const code = normalizeCurrency(currency);
  const exponent = currencyExponent(code);
  const formatted = fromMinor(minor, code).toLocaleString('en-US', {
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  });
  const symbols: Record<string, string> = { RWF: 'FRW', USD: '$', EUR: '€', GBP: '£' };
  const symbol = symbols[code] ?? code;
  return symbol.length === 1 ? `${symbol}${formatted}` : `${symbol} ${formatted}`;
};

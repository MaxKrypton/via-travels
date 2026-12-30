/**
 * Single source of exchange-rate truth.
 *
 * Previously two constants disagreed by 13%: the app converted at 1 USD =
 * 1,470 RWF (`CurrencyContext.js`) while the itinerary generator used 1,300
 * (`Tourism.entries.ts`). Everything now reads rates from `fx_rates`, which the
 * app fetches from the API rather than shipping its own copy.
 */

import { and, eq } from 'drizzle-orm';
import { database } from '../utils/config/database';
import { fxRates } from '../utils/config/schema';
import { normalizeCurrency } from '../utils/money';

const BASE = 'USD';
const CACHE_TTL_MS = 10 * 60 * 1000;

type RateTable = Map<string, number>; // quote currency -> units per 1 USD

let cache: { table: RateTable; loadedAt: number } | null = null;

/** Last-resort rates, used only if `fx_rates` is empty or unreachable. */
const FALLBACK: Record<string, number> = { USD: 1, RWF: 1450, EUR: 0.92, GBP: 0.79 };

class FxService {
  async getTable(force = false): Promise<RateTable> {
    if (!force && cache && Date.now() - cache.loadedAt < CACHE_TTL_MS) {
      return cache.table;
    }

    const table: RateTable = new Map([[BASE, 1]]);
    try {
      const rows = await database
        .select({
          quote: fxRates.quote_currency,
          rate: fxRates.rate,
        })
        .from(fxRates)
        .where(eq(fxRates.base_currency, BASE));

      rows.forEach((row) => {
        const rate = Number(row.rate);
        if (Number.isFinite(rate) && rate > 0) {
          table.set(normalizeCurrency(row.quote), rate);
        }
      });
    } catch (error) {
      console.error('[fx] could not load rates, using fallbacks:', error);
    }

    if (table.size <= 1) {
      Object.entries(FALLBACK).forEach(([code, rate]) => table.set(code, rate));
    }

    cache = { table, loadedAt: Date.now() };
    return table;
  }

  /**
   * Rate to multiply an amount in `from` by, to get `to`.
   * Cross rates go via USD.
   */
  async getRate(from: string, to: string): Promise<number> {
    const fromCode = normalizeCurrency(from);
    const toCode = normalizeCurrency(to);
    if (fromCode === toCode) return 1;

    const table = await this.getTable();
    const fromPerUsd = table.get(fromCode) ?? FALLBACK[fromCode];
    const toPerUsd = table.get(toCode) ?? FALLBACK[toCode];

    if (!fromPerUsd || !toPerUsd) {
      throw new Error(`No exchange rate available for ${fromCode} -> ${toCode}`);
    }
    return toPerUsd / fromPerUsd;
  }

  /** All rates against USD, for the client's currency selector. */
  async listRates(): Promise<{ base: string; rates: Record<string, number>; asOf: string }> {
    const table = await this.getTable();
    return {
      base: BASE,
      rates: Object.fromEntries(table),
      asOf: new Date(cache?.loadedAt ?? Date.now()).toISOString(),
    };
  }

  async upsertRate(quoteCurrency: string, rate: number, source = 'manual'): Promise<void> {
    const quote = normalizeCurrency(quoteCurrency);
    const existing = await database
      .select({ id: fxRates.id })
      .from(fxRates)
      .where(and(eq(fxRates.base_currency, BASE), eq(fxRates.quote_currency, quote)))
      .limit(1);

    if (existing.length > 0) {
      await database
        .update(fxRates)
        .set({ rate: String(rate), source, fetched_at: new Date() })
        .where(eq(fxRates.id, existing[0].id));
    } else {
      await database.insert(fxRates).values({
        base_currency: BASE,
        quote_currency: quote,
        rate: String(rate),
        source,
      });
    }
    cache = null;
  }
}

export const fxService = new FxService();

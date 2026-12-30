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

import crypto from 'crypto';
import { and, eq, inArray, lte, gte } from 'drizzle-orm';
import { database } from '../utils/config/database';
import {
  hotels,
  priceModifiers,
  room,
  roomPricing,
  tourismEntries,
} from '../utils/config/schema';
import { SECRETS } from '../utils/helpers';
import {
  DEFAULT_CURRENCY,
  convertMinor,
  normalizeCurrency,
  percentOf,
  toDecimalString,
  toMinor,
} from '../utils/money';
import { countNights, nightsBetween, toNightKey } from '../utils/dates';
import { fxService } from './fx';

/** Commission retained when a hotel has no negotiated rate. */
export const DEFAULT_COMMISSION_RATE = 12;
/** Commission on permits, activities and transfers. */
export const TOURISM_COMMISSION_RATE = 8;
/** How long a quote stays honourable before it must be recomputed. */
export const QUOTE_TTL_MS = 15 * 60 * 1000;

export type RoomRequest = {
  roomId: string;
  numRooms: number;
  numGuests: number;
};

export type TourismRequest = {
  entryId: string;
  quantity: number;
  date?: Date;
};

export type QuoteLine = {
  itemType: 'room' | 'tourism_entry';
  roomId?: string;
  tourismEntryId?: string;
  description: string;
  supplierHotelId?: string;
  startDate: Date;
  endDate: Date;
  quantity: number;
  numGuests: number;
  units: number;
  unitPriceMinor: number;
  subtotalMinor: number;
  discountMinor: number;
  serviceFeeMinor: number;
  taxMinor: number;
  totalMinor: number;
  commissionMinor: number;
  commissionRate: number;
  currency: string;
  /** Per-night breakdown, so the app can show why a total is what it is. */
  nightly?: { date: string; amountMinor: number }[];
};

export type Quote = {
  currency: string;
  checkIn: Date;
  checkOut: Date;
  nights: number;
  lines: QuoteLine[];
  subtotalMinor: number;
  discountMinor: number;
  serviceFeeMinor: number;
  taxMinor: number;
  totalMinor: number;
  commissionMinor: number;
  /** Display strings, so the client never re-derives money. */
  display: {
    subtotal: string;
    discount: string;
    serviceFee: string;
    tax: string;
    total: string;
  };
  expiresAt: Date;
  signature: string;
};

export class PricingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PricingError';
  }
}

/**
 * The fields a signature commits to. Anything affecting the amount charged must
 * appear here, or it could be swapped after the quote was issued.
 */
const signaturePayload = (quote: Omit<Quote, 'signature'>) =>
  JSON.stringify({
    currency: quote.currency,
    checkIn: quote.checkIn.toISOString(),
    checkOut: quote.checkOut.toISOString(),
    total: quote.totalMinor,
    expiresAt: quote.expiresAt.toISOString(),
    lines: quote.lines.map((line) => [
      line.itemType,
      line.roomId ?? line.tourismEntryId,
      line.quantity,
      line.numGuests,
      line.units,
      line.totalMinor,
    ]),
  });

class PricingService {
  private signingKey(): string {
    const key = SECRETS.ACCESS_TOKEN_SECRET;
    if (!key) throw new PricingError('Server is missing a signing secret');
    return key;
  }

  sign(quote: Omit<Quote, 'signature'>): string {
    return crypto
      .createHmac('sha256', this.signingKey())
      .update(signaturePayload(quote))
      .digest('hex');
  }

  /**
   * Verifies a quote came from us, is unexpired, and has not been edited.
   * Compared in constant time so the signature can't be probed byte by byte.
   */
  verify(quote: Quote): void {
    const { signature, ...rest } = quote;
    const expected = this.sign(rest);
    const provided = Buffer.from(String(signature || ''), 'utf8');
    const expectedBuf = Buffer.from(expected, 'utf8');

    if (
      provided.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(provided, expectedBuf)
    ) {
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
  async quote(params: {
    checkIn: Date;
    checkOut: Date;
    rooms?: RoomRequest[];
    tourism?: TourismRequest[];
    currency?: string;
  }): Promise<Quote> {
    const { checkIn, checkOut } = params;
    const roomRequests = params.rooms ?? [];
    const tourismRequests = params.tourism ?? [];
    const settlementCurrency = normalizeCurrency(params.currency || DEFAULT_CURRENCY);

    if (roomRequests.length === 0 && tourismRequests.length === 0) {
      throw new PricingError('Nothing to price — select at least one room or activity');
    }

    const nights = countNights(checkIn, checkOut);
    if (roomRequests.length > 0 && nights === 0) {
      throw new PricingError('Check-out must be at least one night after check-in');
    }

    const lines: QuoteLine[] = [
      ...(await this.priceRooms(roomRequests, checkIn, checkOut, settlementCurrency)),
      ...(await this.priceTourism(tourismRequests, checkIn, settlementCurrency)),
    ];

    const sum = (pick: (line: QuoteLine) => number) => lines.reduce((t, l) => t + pick(l), 0);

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
      expiresAt: new Date(Date.now() + QUOTE_TTL_MS),
    };

    const quote: Omit<Quote, 'signature'> = {
      ...base,
      display: {
        subtotal: toDecimalString(base.subtotalMinor, settlementCurrency),
        discount: toDecimalString(base.discountMinor, settlementCurrency),
        serviceFee: toDecimalString(base.serviceFeeMinor, settlementCurrency),
        tax: toDecimalString(base.taxMinor, settlementCurrency),
        total: toDecimalString(base.totalMinor, settlementCurrency),
      },
    };

    return { ...quote, signature: this.sign(quote) };
  }

  private async priceRooms(
    requests: RoomRequest[],
    checkIn: Date,
    checkOut: Date,
    settlementCurrency: string,
  ): Promise<QuoteLine[]> {
    if (requests.length === 0) return [];

    const roomIds = requests.map((r) => r.roomId);
    const rows = await database
      .select({
        roomId: room.id,
        roomType: room.type,
        maxOccupancy: room.max_occupancy,
        hotelId: room.hotel_id,
        hotelName: hotels.name,
        commissionRate: hotels.commission_rate,
        roomFee: roomPricing.roomFee,
        serviceFee: roomPricing.serviceFee,
        taxPercentage: roomPricing.tax_percentage,
        pricingCurrency: roomPricing.currency,
      })
      .from(room)
      .innerJoin(hotels, eq(hotels.id, room.hotel_id))
      .leftJoin(roomPricing, eq(roomPricing.roomTypeId, room.id))
      .where(and(inArray(room.id, roomIds), eq(hotels.status, 'active')));

    const byRoomId = new Map(rows.map((r) => [r.roomId, r]));

    // Modifiers that overlap the stay at all; matched per night below.
    const modifiers = await database
      .select({
        roomId: priceModifiers.roomTypeId,
        percentage: priceModifiers.percentage,
        startDate: priceModifiers.start_date,
        endDate: priceModifiers.end_date,
      })
      .from(priceModifiers)
      .where(
        and(
          inArray(priceModifiers.roomTypeId, roomIds),
          lte(priceModifiers.start_date, checkOut),
          gte(priceModifiers.end_date, checkIn),
        ),
      );

    const nights = nightsBetween(checkIn, checkOut);
    const lines: QuoteLine[] = [];

    for (const request of requests) {
      const row = byRoomId.get(request.roomId);
      if (!row) throw new PricingError(`Room ${request.roomId} is no longer available`);
      if (request.numRooms <= 0) throw new PricingError('Room count must be at least 1');
      if (request.numGuests <= 0) throw new PricingError('Guest count must be at least 1');

      const capacity = row.maxOccupancy * request.numRooms;
      if (request.numGuests > capacity) {
        throw new PricingError(
          `${request.numRooms} ${row.roomType} room(s) sleep up to ${capacity} guest(s); you selected ${request.numGuests}.`,
        );
      }
      if (row.roomFee === null || row.roomFee === undefined) {
        throw new PricingError(`${row.roomType} at ${row.hotelName} has no published rate`);
      }

      const sourceCurrency = normalizeCurrency(row.pricingCurrency || DEFAULT_CURRENCY);
      const rate = await fxService.getRate(sourceCurrency, settlementCurrency);

      const nightlyRateMinor = convertMinor(
        toMinor(row.roomFee, sourceCurrency),
        sourceCurrency,
        settlementCurrency,
        rate,
      );

      const roomModifiers = modifiers.filter((m) => m.roomId === request.roomId);

      // Price night by night: a seasonal rate covering only part of a stay must
      // apply only to the nights it actually covers.
      let grossMinor = 0;
      let discountMinor = 0;
      const nightly: { date: string; amountMinor: number }[] = [];

      for (const night of nights) {
        const nightDate = new Date(`${night}T12:00:00.000Z`); // midday avoids TZ edges
        const applicable = roomModifiers.filter(
          (m) => m.startDate <= nightDate && m.endDate >= nightDate,
        );
        // Best offer wins rather than stacking, so overlapping promos can't
        // compound into a free room.
        const bestPercent = applicable.reduce(
          (best, m) => Math.max(best, Number(m.percentage) || 0),
          0,
        );

        const nightGross = nightlyRateMinor * request.numRooms;
        const nightDiscount = percentOf(nightGross, bestPercent);

        grossMinor += nightGross;
        discountMinor += nightDiscount;
        nightly.push({ date: night, amountMinor: nightGross - nightDiscount });
      }

      // Service fee is charged once per room for the stay, not per night.
      const serviceFeeMinor = convertMinor(
        toMinor(row.serviceFee ?? 0, sourceCurrency),
        sourceCurrency,
        settlementCurrency,
        rate,
      ) * request.numRooms;

      const netMinor = grossMinor - discountMinor;
      const taxMinor = percentOf(netMinor + serviceFeeMinor, row.taxPercentage ?? 0);
      const totalMinor = netMinor + serviceFeeMinor + taxMinor;

      // Commission is taken on room revenue only — never on tax, which belongs
      // to the revenue authority, nor on the service fee, which is already ours.
      const commissionRate =
        row.commissionRate !== null && row.commissionRate !== undefined
          ? Number(row.commissionRate)
          : DEFAULT_COMMISSION_RATE;
      const commissionMinor = percentOf(netMinor, commissionRate);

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
  }

  private async priceTourism(
    requests: TourismRequest[],
    defaultDate: Date,
    settlementCurrency: string,
  ): Promise<QuoteLine[]> {
    if (requests.length === 0) return [];

    const entryIds = requests.map((r) => r.entryId);
    const rows = await database
      .select({
        id: tourismEntries.id,
        name: tourismEntries.name,
        category: tourismEntries.category,
        priceRWF: tourismEntries.priceRWF,
        priceUSD: tourismEntries.priceUSD,
      })
      .from(tourismEntries)
      .where(inArray(tourismEntries.id, entryIds));

    const byId = new Map(rows.map((r) => [r.id, r]));
    const lines: QuoteLine[] = [];

    for (const request of requests) {
      const entry = byId.get(request.entryId);
      if (!entry) throw new PricingError(`Activity ${request.entryId} is no longer listed`);
      if (request.quantity <= 0) throw new PricingError('Quantity must be at least 1');

      // Prefer the natively-quoted currency to avoid a needless conversion.
      const hasUsd = (entry.priceUSD ?? 0) > 0;
      const hasRwf = (entry.priceRWF ?? 0) > 0;
      if (!hasUsd && !hasRwf) {
        throw new PricingError(`${entry.name} has no published price and cannot be booked yet`);
      }

      const sourceCurrency = hasUsd ? 'USD' : 'RWF';
      const sourceAmount = hasUsd ? entry.priceUSD! : entry.priceRWF!;
      const rate = await fxService.getRate(sourceCurrency, settlementCurrency);

      const unitPriceMinor = convertMinor(
        toMinor(sourceAmount, sourceCurrency),
        sourceCurrency,
        settlementCurrency,
        rate,
      );

      const subtotalMinor = unitPriceMinor * request.quantity;
      const commissionMinor = percentOf(subtotalMinor, TOURISM_COMMISSION_RATE);
      const activityDate = request.date ?? defaultDate;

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
        commissionRate: TOURISM_COMMISSION_RATE,
        currency: settlementCurrency,
      });
    }

    return lines;
  }
}

export const pricingService = new PricingService();

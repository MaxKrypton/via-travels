/**
 * Booking lifecycle.
 *
 * Rewritten to close the defects in the original implementation:
 *
 *  - The client supplied `total_price` and the server billed it verbatim.
 *    Pricing is now computed server-side and the quote is signed.
 *  - `updateBooking` spread `req.body` into the row, so any authenticated user
 *    could set `payment_status: 'completed'` on any booking. Guests can now
 *    only change a small allowlist on bookings they own.
 *  - Reads and cancellation took an id with no ownership check (IDOR).
 *  - Creation was not transactional; a hand-rolled rollback could leave
 *    orphaned rows. Everything now runs in one transaction.
 *  - Confirmation never checked the amount actually paid.
 *  - `processExpiredCheckouts()` re-credited inventory on every call and was
 *    invoked from read paths. Expiry is now an idempotent scheduled job in
 *    `availability.ts`.
 */

import { Request } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { HttpStatusCodes } from '../utils/helpers';
import { database } from '../utils/config/database';
import { DataResponse } from '../utils/types';
import {
  bookingItems,
  bookings,
  commissionLedger,
  hotels,
  room,
} from '../utils/config/schema';
import { InventoryError, availabilityRepository } from './availability';
import { addGuestsAndEarnings } from './HotelReports';
import {
  PricingError,
  Quote,
  QuoteLine,
  pricingService,
} from '../services/pricing';
import { generateTxRef, paymentRepository } from './FlutterwavePayment';
import { fromMinor, normalizeCurrency, toDecimalString, toMinor } from '../utils/money';
import { parseStayDate, startOfTodayUtc } from '../utils/dates';
import { sendBookingPaymentLinkEmail } from './sendEmails';
import { DataResponse as Response } from '../utils/types';

/** How long inventory is held while the guest completes payment. */
const PAYMENT_WINDOW_MS = 30 * 60 * 1000;

/**
 * Tolerance when comparing what was paid against what was quoted, in minor
 * units. Providers occasionally round; anything larger is a real mismatch.
 */
const AMOUNT_TOLERANCE_MINOR = 1;

/** Fields a guest may change on their own booking. Nothing money-related. */
const GUEST_EDITABLE_FIELDS = ['cancellation_reason'] as const;

export type CreateBookingInput = {
  hotelId?: string;
  checkIn: Date;
  checkOut: Date;
  rooms: { roomId: string; numRooms: number; numGuests: number }[];
  tourism?: { entryId: string; quantity: number; date?: Date }[];
  currency?: string;
  itineraryId?: string;
};

class BookingRepository {
  // ---------------------------------------------------------------------
  // Quoting
  // ---------------------------------------------------------------------

  /**
   * Prices a prospective booking and checks availability, without reserving
   * anything. The app calls this to render a total it can trust.
   */
  async quoteBooking(req: Request): Promise<DataResponse> {
    try {
      const input = this.parseBookingInput(req);
      const currency = normalizeCurrency(
        input.currency || req.user?.preferred_currency || 'RWF',
      );

      // Surface a sold-out room before quoting, so the guest gets the real
      // reason rather than a price they cannot act on.
      for (const line of input.rooms) {
        const availability = await availabilityRepository.check(
          line.roomId,
          input.checkIn,
          input.checkOut,
          line.numGuests,
          line.numRooms,
        );
        if (!availability.available) {
          return {
            data: { available: false, roomId: line.roomId, availability },
            message: availability.reason ?? 'Those dates are not available',
            status: HttpStatusCodes.BAD_REQUEST,
          };
        }
      }

      const quote = await pricingService.quote({
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        rooms: input.rooms,
        tourism: input.tourism,
        currency,
      });

      return {
        data: { available: true, quote: this.serializeQuote(quote) },
        message: 'Quote generated',
        status: HttpStatusCodes.OK,
      };
    } catch (error) {
      return this.toErrorResponse(error, 'Could not price this booking');
    }
  }

  // ---------------------------------------------------------------------
  // Creation
  // ---------------------------------------------------------------------

  /**
   * Creates a booking, holding inventory for every requested night, then opens
   * a payment session. Inventory reservation and the booking write share one
   * transaction: either the guest holds every room, or none.
   */
  async createBooking(req: Request): Promise<DataResponse> {
    const userId = req.user?.id;
    if (!userId) {
      return { data: null, message: 'Not authenticated', status: HttpStatusCodes.UNAUTHORIZED };
    }

    let input: CreateBookingInput;
    let quote: Quote;

    try {
      input = this.parseBookingInput(req);
      // Prices always come from the server. Anything the client sent is ignored.
      quote = await pricingService.quote({
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        rooms: input.rooms,
        tourism: input.tourism,
        currency: normalizeCurrency(input.currency || req.user?.preferred_currency || 'RWF'),
      });
    } catch (error) {
      return this.toErrorResponse(error, 'Could not price this booking');
    }

    const txRef = generateTxRef();
    const now = new Date();
    const holdExpiresAt = new Date(now.getTime() + PAYMENT_WINDOW_MS);
    // The hotel comes from the rooms, never from the address: the payout follows it.
    const hotelId = this.primaryHotelId(quote);
    if (input.rooms.length > 0 && input.hotelId && quote.lines.some((l) => l.supplierHotelId && l.supplierHotelId !== input.hotelId)) {
      return { data: null, message: 'Those rooms belong to a different hotel', status: HttpStatusCodes.BAD_REQUEST };
    }

    let bookingId: string;

    try {
      bookingId = await database.transaction(async (tx) => {
        // Reserve first: if any night is gone, we abort before writing anything.
        // Always lock rooms in the same order, so two bookings cannot block each other.
        const roomLines = [...quote.lines].sort((a, b) => String(a.roomId).localeCompare(String(b.roomId)));
        for (const line of roomLines) {
          if (line.itemType !== 'room' || !line.roomId) continue;
          await availabilityRepository.reserve(
            tx,
            line.roomId,
            line.startDate,
            line.endDate,
            line.quantity,
          );
        }

        const [created] = await tx
          .insert(bookings)
          .values({
            user_id: userId,
            hotel_id: hotelId ?? null,
            check_in_date: input.checkIn,
            check_out_date: input.checkOut,
            total_price: toDecimalString(quote.totalMinor, quote.currency),
            subtotal: toDecimalString(quote.subtotalMinor, quote.currency),
            tax_total: toDecimalString(quote.taxMinor, quote.currency),
            service_fee_total: toDecimalString(quote.serviceFeeMinor, quote.currency),
            commission_total: toDecimalString(quote.commissionMinor, quote.currency),
            currency: quote.currency,
            tx_ref: txRef,
            payment_status: 'pending',
            status: 'pending_payment',
            hold_expires_at: holdExpiresAt,
            itinerary_id: input.itineraryId ?? null,
          })
          .returning({ id: bookings.id });

        await tx.insert(bookingItems).values(
          quote.lines.map((line) => ({
            booking_id: created.id,
            item_type: line.itemType,
            room_id: line.roomId ?? null,
            tourism_entry_id: line.tourismEntryId ?? null,
            description: line.description,
            supplier_hotel_id: line.supplierHotelId ?? null,
            start_date: line.startDate,
            end_date: line.endDate,
            quantity: line.quantity,
            num_guests: line.numGuests,
            units: line.units,
            unit_price: toDecimalString(line.unitPriceMinor, line.currency),
            subtotal: toDecimalString(line.subtotalMinor, line.currency),
            service_fee: toDecimalString(line.serviceFeeMinor, line.currency),
            tax: toDecimalString(line.taxMinor, line.currency),
            discount: toDecimalString(line.discountMinor, line.currency),
            total: toDecimalString(line.totalMinor, line.currency),
            commission: toDecimalString(line.commissionMinor, line.currency),
            currency: line.currency,
          })),
        );

        return created.id;
      });
    } catch (error) {
      if (error instanceof InventoryError) {
        return { data: null, message: error.message, status: HttpStatusCodes.BAD_REQUEST };
      }
      console.error('[booking] creation failed:', error);
      return {
        data: null,
        message: 'We could not hold those rooms. Please try again.',
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR,
      };
    }

    // Payment session is opened after the hold exists, so a guest can never be
    // sent to checkout for rooms we do not actually have.
    const payment = await this.openPaymentSession(req, bookingId, txRef, quote, hotelId);

    if (!payment.ok) {
      // Nothing was charged; give the rooms straight back rather than making
      // the guest wait out the hold window.
      await this.releaseAndMark(bookingId, 'expired', 'Payment session could not be opened');
      return {
        data: null,
        message: payment.message,
        status: HttpStatusCodes.BAD_REQUEST,
      };
    }

    const emailSent = await this.sendPaymentLink(req, bookingId, quote, payment.checkoutUrl, hotelId);

    return {
      message: emailSent
        ? `Rooms held. We emailed your payment link to ${req.user?.email}.`
        : 'Rooms held. Complete payment to confirm your booking.',
      data: {
        booking_id: bookingId,
        checkout_url: payment.checkoutUrl,
        tx_ref: txRef,
        email_sent: emailSent,
        hold_expires_at: holdExpiresAt.toISOString(),
        quote: this.serializeQuote(quote),
      },
      status: HttpStatusCodes.CREATED,
    };
  }

  // ---------------------------------------------------------------------
  // Confirmation
  // ---------------------------------------------------------------------

  /**
   * Confirms a booking against a verified payment.
   *
   * Shared by the webhook and the client-initiated verify call. Idempotent, and
   * it checks that the amount actually paid matches the amount quoted — the
   * original code confirmed on a successful status alone, so underpaying would
   * have been accepted.
   */
  async confirmPaidBooking(params: {
    txRef: string;
    amountPaid?: number;
    currencyPaid?: string;
    providerReference?: string;
  }): Promise<DataResponse> {
    const { txRef, amountPaid, currencyPaid } = params;

    return database.transaction(async (tx) => {
      const [booking] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.tx_ref, txRef))
        .limit(1)
        // The webhook and the app often confirm at the same moment. Locking the row makes the
        // second one wait and see "already confirmed", so commission is recorded once.
        .for('update');

      if (!booking) {
        return { data: null, message: 'No booking for that reference', status: HttpStatusCodes.NOT_FOUND };
      }

      if (booking.status === 'confirmed' || booking.status === 'completed') {
        return { data: booking, message: 'Booking already confirmed', status: HttpStatusCodes.OK };
      }

      if (booking.status === 'cancelled') {
        return {
          data: booking,
          message: 'This booking was cancelled; the payment needs a refund',
          status: HttpStatusCodes.BAD_REQUEST,
        };
      }

      // Underpayment guard.
      if (amountPaid !== undefined) {
        const paidCurrency = normalizeCurrency(currencyPaid || booking.currency);
        const expectedMinor = toMinor(booking.total_price, booking.currency);
        const paidMinor = toMinor(amountPaid, paidCurrency);

        if (paidCurrency !== normalizeCurrency(booking.currency)) {
          return {
            data: booking,
            message: `Payment currency ${paidCurrency} does not match the booking currency ${booking.currency}`,
            status: HttpStatusCodes.BAD_REQUEST,
          };
        }
        if (paidMinor + AMOUNT_TOLERANCE_MINOR < expectedMinor) {
          return {
            data: booking,
            message: `Underpayment: received ${amountPaid} ${paidCurrency}, expected ${booking.total_price}`,
            status: HttpStatusCodes.BAD_REQUEST,
          };
        }
      }

      // An expired hold may have released the rooms already; take them back
      // before confirming, so a late payment cannot confirm a booking whose
      // inventory has been resold.
      if (booking.status === 'expired' || booking.inventory_released_at) {
        const items = await tx
          .select()
          .from(bookingItems)
          .where(and(eq(bookingItems.booking_id, booking.id), eq(bookingItems.item_type, 'room')));

        try {
          for (const item of items) {
            if (!item.room_id) continue;
            await availabilityRepository.reserve(
              tx,
              item.room_id,
              item.start_date,
              item.end_date,
              item.quantity,
            );
          }
        } catch (error) {
          if (error instanceof InventoryError) {
            return {
              data: booking,
              message:
                'Payment arrived after the hold expired and the rooms have been taken. This booking needs a refund.',
              status: HttpStatusCodes.BAD_REQUEST,
            };
          }
          throw error;
        }

        await tx
          .update(bookings)
          .set({ inventory_released_at: null })
          .where(eq(bookings.id, booking.id));
      }

      const confirmedAt = new Date();
      const [confirmed] = await tx
        .update(bookings)
        .set({
          status: 'confirmed',
          payment_status: 'completed',
          cancelled: false,
          confirmed_at: confirmedAt,
          hold_expires_at: null,
          updated_at: confirmedAt,
        })
        .where(eq(bookings.id, booking.id))
        .returning();

      await this.accrueCommission(tx, booking.id);

      return { data: confirmed, message: 'Booking confirmed', status: HttpStatusCodes.OK };
    });
  }

  /**
   * Client-initiated verification. Asks the provider what happened, then routes
   * through the same confirmation path the webhook uses.
   */
  async verifyBookingPayment(req: Request): Promise<DataResponse> {
    const bookingId = req.params.booking_id ?? req.params.bookingId;

    const access = await this.assertCanAccess(req, bookingId);
    if (!access.ok) return access.response;

    const booking = access.booking;
    if (!booking.tx_ref) {
      return { data: null, message: 'This booking has no payment reference', status: HttpStatusCodes.BAD_REQUEST };
    }
    if (booking.status === 'confirmed' || booking.status === 'completed') {
      return { data: booking, message: 'Booking already confirmed', status: HttpStatusCodes.OK };
    }

    const verification = await paymentRepository.verifyPayment(booking.tx_ref);
    if (!verification || verification.status !== HttpStatusCodes.OK) {
      return {
        data: null,
        message: verification?.message || 'Payment has not completed yet',
        status: HttpStatusCodes.BAD_REQUEST,
      };
    }

    const paid = verification.data ?? {};
    return this.confirmPaidBooking({
      txRef: booking.tx_ref,
      amountPaid: paid.amount,
      currencyPaid: paid.currency,
      providerReference: paid.flw_ref ?? paid.id,
    });
  }

  // ---------------------------------------------------------------------
  // Reads (all ownership-scoped)
  // ---------------------------------------------------------------------

  async getUserBookings(req: Request): Promise<DataResponse> {
    const requestedUserId = req.params.userId;
    const actingUserId = req.user?.id;

    if (!actingUserId) {
      return { data: null, message: 'Not authenticated', status: HttpStatusCodes.UNAUTHORIZED };
    }
    // Guests may only read their own bookings. This was the IDOR: the id came
    // straight from the URL with no comparison against the caller.
    if (requestedUserId && requestedUserId !== actingUserId && req.user?.role !== 'via-admin') {
      return { data: null, message: 'You can only view your own bookings', status: HttpStatusCodes.FORBIDDEN };
    }

    try {
      const rows = await database
        .select()
        .from(bookings)
        .where(eq(bookings.user_id, requestedUserId || actingUserId))
        .orderBy(desc(bookings.created_at));

      const detailed = await this.attachItems(rows);
      return { data: detailed, message: 'Bookings fetched', status: HttpStatusCodes.OK };
    } catch (error) {
      return this.toErrorResponse(error, 'Could not load bookings');
    }
  }

  async getSpecificBooking(req: Request): Promise<DataResponse> {
    const access = await this.assertCanAccess(req, req.params.bookingId);
    if (!access.ok) return access.response;

    const [detailed] = await this.attachItems([access.booking]);
    return { data: detailed, message: 'Booking fetched', status: HttpStatusCodes.OK };
  }

  // ---------------------------------------------------------------------
  // Mutations
  // ---------------------------------------------------------------------

  /**
   * Guests may only touch an allowlist of non-financial fields on their own
   * booking. Dates, prices and payment status are deliberately not editable —
   * changing dates means re-quoting and re-reserving, which is a new booking.
   */
  async updateBooking(req: Request): Promise<DataResponse> {
    const access = await this.assertCanAccess(req, req.params.bookingId);
    if (!access.ok) return access.response;

    const updates: Record<string, unknown> = {};
    for (const field of GUEST_EDITABLE_FIELDS) {
      if (field in req.body) updates[field] = req.body[field];
    }

    if (Object.keys(updates).length === 0) {
      return {
        data: null,
        message: `Nothing to update. Editable fields: ${GUEST_EDITABLE_FIELDS.join(', ')}. To change dates or rooms, cancel and rebook.`,
        status: HttpStatusCodes.BAD_REQUEST,
      };
    }

    const [updated] = await database
      .update(bookings)
      .set({ ...updates, updated_at: new Date() })
      .where(eq(bookings.id, access.booking.id))
      .returning();

    return { data: updated, message: 'Booking updated', status: HttpStatusCodes.OK };
  }

  async cancelBooking(req: Request): Promise<DataResponse> {
    const access = await this.assertCanAccess(req, req.params.bookingId);
    if (!access.ok) return access.response;

    const booking = access.booking;
    if (booking.status === 'cancelled' || booking.status === 'expired') {
      return { data: booking, message: 'Booking is already cancelled', status: HttpStatusCodes.BAD_REQUEST };
    }
    if (booking.status === 'completed') {
      return { data: booking, message: 'Completed stays cannot be cancelled', status: HttpStatusCodes.BAD_REQUEST };
    }

    const reason = String(req.body?.cancellation_reason || 'Cancelled by guest').slice(0, 500);
    const now = new Date();

    const result = await database.transaction(async (tx) => {
      const roomsFreed = await availabilityRepository.releaseForBooking(tx, booking.id);

      const [cancelled] = await tx
        .update(bookings)
        .set({
          status: 'cancelled',
          cancelled: true,
          cancellation_timestamp: now,
          cancellation_reason: reason,
          updated_at: now,
        })
        .where(eq(bookings.id, booking.id))
        .returning();

      // A cancelled booking earns nothing; reverse any accrual.
      await tx
        .update(commissionLedger)
        .set({ state: 'reversed' })
        .where(eq(commissionLedger.booking_id, booking.id));

      return { cancelled, roomsFreed };
    });

    return {
      data: {
        ...result.cancelled,
        rooms_freed: result.roomsFreed,
        // Refund is not automated yet; surfacing it beats silently implying one.
        refund_status: booking.payment_status === 'completed' ? 'manual_review' : 'not_applicable',
      },
      message:
        booking.payment_status === 'completed'
          ? `Booking cancelled. ${result.roomsFreed} room(s) released. Our team will process your refund.`
          : `Booking cancelled. ${result.roomsFreed} room(s) released.`,
      status: HttpStatusCodes.OK,
    };
  }

  // ---------------------------------------------------------------------
  // Hotel-facing
  // ---------------------------------------------------------------------

  async getHotelBookings(req: Request): Promise<DataResponse> {
    const hotelId = (req.query.hotel_id as string) || (req as any).hotel?.id;
    if (!hotelId) {
      return { data: null, message: 'Hotel ID is required', status: HttpStatusCodes.BAD_REQUEST };
    }

    // The route has already checked that the caller manages this hotel.
    const scopedHotelId = (req as any).hotel?.id;
    if (req.user?.role !== 'via-admin' && scopedHotelId && scopedHotelId !== hotelId) {
      return { data: null, message: 'You can only view your own hotel bookings', status: HttpStatusCodes.FORBIDDEN };
    }

    try {
      const rows = await database
        .select()
        .from(bookings)
        .where(eq(bookings.hotel_id, hotelId))
        .orderBy(desc(bookings.created_at));

      return { data: await addGuestsAndEarnings(await this.attachItems(rows)), message: 'Hotel bookings retrieved', status: HttpStatusCodes.OK };
    } catch (error) {
      return this.toErrorResponse(error, 'Could not load hotel bookings');
    }
  }

  // ---------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------

  private parseBookingInput(req: Request): CreateBookingInput {
    const body = req.body ?? {};
    const checkIn = parseStayDate(body.check_in_date ?? body.checkIn, 'check_in_date');
    const checkOut = parseStayDate(body.check_out_date ?? body.checkOut, 'check_out_date');

    if (checkOut <= checkIn) {
      throw new PricingError('Check-out must be after check-in');
    }
    if (checkIn < startOfTodayUtc()) {
      throw new PricingError('Check-in cannot be in the past');
    }

    const rawRooms = Array.isArray(body.roomTypes)
      ? body.roomTypes
      : Array.isArray(body.rooms)
        ? body.rooms
        : [];

    const rooms = rawRooms.map((entry: any) => {
      const roomId = entry.roomtypeId ?? entry.roomTypeId ?? entry.roomId ?? entry.room_id;
      if (!roomId) throw new PricingError('Each room selection needs a room id');
      return {
        roomId: String(roomId),
        numRooms: Math.trunc(Number(entry.num_rooms ?? entry.numRooms ?? 1)),
        numGuests: Math.trunc(Number(entry.num_guests ?? entry.numGuests ?? 1)),
      };
    });

    const rawTourism = Array.isArray(body.tourism) ? body.tourism : [];
    const tourism = rawTourism.map((entry: any) => {
      const entryId = entry.entryId ?? entry.entry_id ?? entry.id;
      if (!entryId) throw new PricingError('Each activity needs an entry id');
      return {
        entryId: String(entryId),
        quantity: Math.trunc(Number(entry.quantity ?? 1)),
        date: entry.date ? parseStayDate(entry.date, 'activity date') : undefined,
      };
    });

    if (rooms.length === 0 && tourism.length === 0) {
      throw new PricingError('Select at least one room or activity');
    }

    return {
      hotelId: req.params.hotelId || body.hotel_id || undefined,
      checkIn,
      checkOut,
      rooms,
      tourism,
      currency: body.currency,
      itineraryId: body.itinerary_id ?? body.itineraryId,
    };
  }

  /** The hotel a booking is primarily against, for single-property stays. */
  private primaryHotelId(quote: Quote): string | undefined {
    const hotelIds = new Set(
      quote.lines.map((line) => line.supplierHotelId).filter(Boolean) as string[],
    );
    return hotelIds.size === 1 ? [...hotelIds][0] : undefined;
  }

  private platformShareMinor(quote: Quote): number {
    const hotelPayout = quote.lines
      .filter((line) => line.itemType === 'room')
      .reduce((sum, line) => sum + line.totalMinor - line.commissionMinor, 0);
    return quote.totalMinor - hotelPayout;
  }

  private async openPaymentSession(
    req: Request,
    bookingId: string,
    txRef: string,
    quote: Quote,
    hotelId?: string,
  ): Promise<{ ok: true; checkoutUrl: string } | { ok: false; message: string }> {
    let subAccountId: string | undefined;
    if (hotelId) {
      const [hotel] = await database
        .select({ subaccount: hotels.subaccount_id })
        .from(hotels)
        .where(eq(hotels.id, hotelId))
        .limit(1);
      subAccountId = hotel?.subaccount ?? undefined;
    }

    const roomCount = quote.lines
      .filter((l) => l.itemType === 'room')
      .reduce((sum, l) => sum + l.quantity, 0);
    const guestCount = quote.lines.reduce((sum, l) => sum + l.numGuests, 0);

    const response = await paymentRepository.Payment(
      {
        amount: fromMinor(quote.totalMinor, quote.currency),
        currency: quote.currency,
        name: req.user?.username as string,
        email: req.user?.email as string,
        phone_number: req.user?.phone_number || '',
        customizationsTitle: roomCount > 0 ? `Via Travels — ${roomCount} room(s)` : 'Via Travels booking',
        customizationsDescription: `${guestCount} guest(s), ${quote.nights} night(s)`,
        tx_ref: txRef,
      },
      subAccountId,
      subAccountId
        ? {
            subAccountId,
            // Everything except the hotel's own rooms stays with Via: its commission, plus
            // money for permits and activities that belongs to other suppliers.
            commissionAmount: fromMinor(this.platformShareMinor(quote), quote.currency),
          }
        : undefined,
    );

    const checkoutUrl = response?.data?.checkout_link;
    if (!response || response.status !== HttpStatusCodes.OK || !checkoutUrl) {
      return { ok: false, message: response?.message || 'Could not start payment' };
    }
    return { ok: true, checkoutUrl };
  }

  private async sendPaymentLink(
    req: Request,
    bookingId: string,
    quote: Quote,
    checkoutLink: string,
    hotelId?: string,
  ): Promise<boolean> {
    try {
      let hotelName = 'Your trip';
      if (hotelId) {
        const [hotel] = await database
          .select({ name: hotels.name })
          .from(hotels)
          .where(eq(hotels.id, hotelId))
          .limit(1);
        hotelName = hotel?.name ?? hotelName;
      }

      await sendBookingPaymentLinkEmail({
        email: req.user?.email as string,
        firstname: req.user?.username as string,
        hotelName,
        amount: toDecimalString(quote.totalMinor, quote.currency),
        currency: quote.currency,
        checkoutLink,
        checkInDate: quote.checkIn,
        checkOutDate: quote.checkOut,
        roomsBooked: quote.lines.filter((l) => l.itemType === 'room').reduce((s, l) => s + l.quantity, 0),
        guests: quote.lines.reduce((s, l) => s + l.numGuests, 0),
        bookingId,
      });
      return true;
    } catch (error) {
      // A failed email must never fail the booking — the guest still has the
      // checkout link in the API response.
      console.error('[booking] payment link email failed:', error);
      return false;
    }
  }

  /** Records what Via earned and what each supplier is owed. Idempotent. */
  private async accrueCommission(tx: any, bookingId: string): Promise<void> {
    const existing = await tx
      .select({ id: commissionLedger.id })
      .from(commissionLedger)
      .where(eq(commissionLedger.booking_id, bookingId))
      .limit(1);
    if (existing.length > 0) return;

    const items = await tx
      .select()
      .from(bookingItems)
      .where(eq(bookingItems.booking_id, bookingId));

    if (items.length === 0) return;

    await tx.insert(commissionLedger).values(
      items.map((item: any) => {
        const grossMinor = toMinor(item.total, item.currency);
        const commissionMinor = toMinor(item.commission, item.currency);
        const rate = grossMinor > 0 ? (commissionMinor / grossMinor) * 100 : 0;
        return {
          booking_id: bookingId,
          booking_item_id: item.id,
          hotel_id: item.supplier_hotel_id ?? null,
          gross_amount: item.total,
          commission_rate: rate.toFixed(2),
          commission_amount: item.commission,
          supplier_payout: toDecimalString(grossMinor - commissionMinor, item.currency),
          currency: item.currency,
          state: 'accrued',
        };
      }),
    );
  }

  /** Releases a booking's rooms and marks it terminal. Used on failure paths. */
  private async releaseAndMark(
    bookingId: string,
    status: 'expired' | 'cancelled',
    reason: string,
  ): Promise<void> {
    try {
      await database.transaction(async (tx) => {
        await availabilityRepository.releaseForBooking(tx, bookingId);
        await tx
          .update(bookings)
          .set({
            status,
            payment_status: 'failed',
            cancelled: true,
            cancellation_timestamp: new Date(),
            cancellation_reason: reason,
            updated_at: new Date(),
          })
          .where(eq(bookings.id, bookingId));
      });
    } catch (error) {
      // Worth alerting on: rooms may stay held until the expiry sweeper runs.
      console.error(`[booking] could not release booking ${bookingId}:`, error);
    }
  }

  /**
   * Loads a booking and checks the caller may see it. Returns a ready-made
   * error response rather than a boolean, so callers cannot forget to handle it.
   */
  private async assertCanAccess(
    req: Request,
    bookingId: string,
  ): Promise<
    | { ok: true; booking: typeof bookings.$inferSelect }
    | { ok: false; response: DataResponse }
  > {
    if (!bookingId) {
      return { ok: false, response: { data: null, message: 'Booking id is required', status: HttpStatusCodes.BAD_REQUEST } };
    }
    const userId = req.user?.id;
    if (!userId) {
      return { ok: false, response: { data: null, message: 'Not authenticated', status: HttpStatusCodes.UNAUTHORIZED } };
    }

    const [booking] = await database
      .select()
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .limit(1);

    if (!booking) {
      return { ok: false, response: { data: null, message: 'Booking not found', status: HttpStatusCodes.NOT_FOUND } };
    }

    const isOwner = booking.user_id === userId;
    const isAdmin = req.user?.role === 'via-admin';
    const managesHotel =
      !!(req as any).hotel?.id && (req as any).hotel.id === booking.hotel_id;

    if (!isOwner && !isAdmin && !managesHotel) {
      // Deliberately "not found" rather than "forbidden": confirming a booking
      // exists would let an attacker enumerate ids.
      return { ok: false, response: { data: null, message: 'Booking not found', status: HttpStatusCodes.NOT_FOUND } };
    }

    return { ok: true, booking };
  }

  private async attachItems(rows: (typeof bookings.$inferSelect)[]) {
    if (rows.length === 0) return [];

    const items = await database
      .select()
      .from(bookingItems)
      .where(inArray(bookingItems.booking_id, rows.map((r) => r.id)));

    const roomIds = items.map((i) => i.room_id).filter(Boolean) as string[];
    const roomRows = roomIds.length
      ? await database
          .select({ id: room.id, type: room.type, hotelId: room.hotel_id })
          .from(room)
          .where(inArray(room.id, roomIds))
      : [];
    const roomById = new Map(roomRows.map((r) => [r.id, r]));

    const hotelIds = [...new Set(rows.map((r) => r.hotel_id).filter(Boolean) as string[])];
    const hotelRows = hotelIds.length
      ? await database
          .select({ id: hotels.id, name: hotels.name, city: hotels.city })
          .from(hotels)
          .where(inArray(hotels.id, hotelIds))
      : [];
    const hotelById = new Map(hotelRows.map((h) => [h.id, h]));

    const itemsByBooking = new Map<string, typeof items>();
    items.forEach((item) => {
      const list = itemsByBooking.get(item.booking_id) ?? [];
      list.push(item);
      itemsByBooking.set(item.booking_id, list);
    });

    return rows.map((booking) => ({
      ...booking,
      hotel: booking.hotel_id ? hotelById.get(booking.hotel_id) ?? null : null,
      items: (itemsByBooking.get(booking.id) ?? []).map((item) => ({
        ...item,
        room: item.room_id ? roomById.get(item.room_id) ?? null : null,
      })),
      // Kept so existing clients that read `room_types` keep working.
      room_types: (itemsByBooking.get(booking.id) ?? [])
        .filter((item) => item.item_type === 'room')
        .map((item) => ({
          roomTypeId: item.room_id,
          num_rooms: item.quantity,
          num_guests: item.num_guests,
        })),
    }));
  }

  /** Quote in wire form: decimal strings, so the client never does money math. */
  private serializeQuote(quote: Quote) {
    return {
      currency: quote.currency,
      check_in: quote.checkIn.toISOString(),
      check_out: quote.checkOut.toISOString(),
      nights: quote.nights,
      subtotal: quote.display.subtotal,
      discount: quote.display.discount,
      service_fee: quote.display.serviceFee,
      tax: quote.display.tax,
      total: quote.display.total,
      expires_at: quote.expiresAt.toISOString(),
      signature: quote.signature,
      lines: quote.lines.map((line: QuoteLine) => ({
        item_type: line.itemType,
        room_id: line.roomId,
        tourism_entry_id: line.tourismEntryId,
        description: line.description,
        quantity: line.quantity,
        num_guests: line.numGuests,
        units: line.units,
        unit_price: toDecimalString(line.unitPriceMinor, line.currency),
        subtotal: toDecimalString(line.subtotalMinor, line.currency),
        discount: toDecimalString(line.discountMinor, line.currency),
        service_fee: toDecimalString(line.serviceFeeMinor, line.currency),
        tax: toDecimalString(line.taxMinor, line.currency),
        total: toDecimalString(line.totalMinor, line.currency),
        currency: line.currency,
      })),
    };
  }

  private toErrorResponse(error: unknown, fallback: string): DataResponse {
    if (error instanceof PricingError || error instanceof InventoryError) {
      return { data: null, message: error.message, status: HttpStatusCodes.BAD_REQUEST };
    }
    if (error instanceof Error && /required|valid date|after check-in/i.test(error.message)) {
      return { data: null, message: error.message, status: HttpStatusCodes.BAD_REQUEST };
    }
    console.error(`[booking] ${fallback}:`, error);
    return { data: null, message: fallback, status: HttpStatusCodes.INTERNAL_SERVER_ERROR };
  }
}

export const bookingRepository = new BookingRepository();

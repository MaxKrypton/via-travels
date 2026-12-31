"use strict";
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
exports.bookingRepository = void 0;
const drizzle_orm_1 = require("drizzle-orm");
const helpers_1 = require("../utils/helpers");
const database_1 = require("../utils/config/database");
const schema_1 = require("../utils/config/schema");
const availability_1 = require("./availability");
const HotelReports_1 = require("./HotelReports");
const pricing_1 = require("../services/pricing");
const FlutterwavePayment_1 = require("./FlutterwavePayment");
const money_1 = require("../utils/money");
const dates_1 = require("../utils/dates");
const sendEmails_1 = require("./sendEmails");
/** How long inventory is held while the guest completes payment. */
const PAYMENT_WINDOW_MS = 30 * 60 * 1000;
/**
 * Tolerance when comparing what was paid against what was quoted, in minor
 * units. Providers occasionally round; anything larger is a real mismatch.
 */
const AMOUNT_TOLERANCE_MINOR = 1;
/** Fields a guest may change on their own booking. Nothing money-related. */
const GUEST_EDITABLE_FIELDS = ['cancellation_reason'];
class BookingRepository {
    // ---------------------------------------------------------------------
    // Quoting
    // ---------------------------------------------------------------------
    /**
     * Prices a prospective booking and checks availability, without reserving
     * anything. The app calls this to render a total it can trust.
     */
    quoteBooking(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const input = this.parseBookingInput(req);
                const currency = (0, money_1.normalizeCurrency)(input.currency || ((_a = req.user) === null || _a === void 0 ? void 0 : _a.preferred_currency) || 'RWF');
                // Surface a sold-out room before quoting, so the guest gets the real
                // reason rather than a price they cannot act on.
                for (const line of input.rooms) {
                    const availability = yield availability_1.availabilityRepository.check(line.roomId, input.checkIn, input.checkOut, line.numGuests, line.numRooms);
                    if (!availability.available) {
                        return {
                            data: { available: false, roomId: line.roomId, availability },
                            message: (_b = availability.reason) !== null && _b !== void 0 ? _b : 'Those dates are not available',
                            status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                        };
                    }
                }
                const quote = yield pricing_1.pricingService.quote({
                    checkIn: input.checkIn,
                    checkOut: input.checkOut,
                    rooms: input.rooms,
                    tourism: input.tourism,
                    currency,
                });
                return {
                    data: { available: true, quote: this.serializeQuote(quote) },
                    message: 'Quote generated',
                    status: helpers_1.HttpStatusCodes.OK,
                };
            }
            catch (error) {
                return this.toErrorResponse(error, 'Could not price this booking');
            }
        });
    }
    // ---------------------------------------------------------------------
    // Creation
    // ---------------------------------------------------------------------
    /**
     * Creates a booking, holding inventory for every requested night, then opens
     * a payment session. Inventory reservation and the booking write share one
     * transaction: either the guest holds every room, or none.
     */
    createBooking(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const userId = (_a = req.user) === null || _a === void 0 ? void 0 : _a.id;
            if (!userId) {
                return { data: null, message: 'Not authenticated', status: helpers_1.HttpStatusCodes.UNAUTHORIZED };
            }
            let input;
            let quote;
            try {
                input = this.parseBookingInput(req);
                // Prices always come from the server. Anything the client sent is ignored.
                quote = yield pricing_1.pricingService.quote({
                    checkIn: input.checkIn,
                    checkOut: input.checkOut,
                    rooms: input.rooms,
                    tourism: input.tourism,
                    currency: (0, money_1.normalizeCurrency)(input.currency || ((_b = req.user) === null || _b === void 0 ? void 0 : _b.preferred_currency) || 'RWF'),
                });
            }
            catch (error) {
                return this.toErrorResponse(error, 'Could not price this booking');
            }
            const txRef = (0, FlutterwavePayment_1.generateTxRef)();
            const now = new Date();
            const holdExpiresAt = new Date(now.getTime() + PAYMENT_WINDOW_MS);
            // The hotel comes from the rooms, never from the address: the payout follows it.
            const hotelId = this.primaryHotelId(quote);
            if (input.rooms.length > 0 && input.hotelId && quote.lines.some((l) => l.supplierHotelId && l.supplierHotelId !== input.hotelId)) {
                return { data: null, message: 'Those rooms belong to a different hotel', status: helpers_1.HttpStatusCodes.BAD_REQUEST };
            }
            let bookingId;
            try {
                bookingId = yield database_1.database.transaction((tx) => __awaiter(this, void 0, void 0, function* () {
                    var _a;
                    // Reserve first: if any night is gone, we abort before writing anything.
                    // Always lock rooms in the same order, so two bookings cannot block each other.
                    const roomLines = [...quote.lines].sort((a, b) => String(a.roomId).localeCompare(String(b.roomId)));
                    for (const line of roomLines) {
                        if (line.itemType !== 'room' || !line.roomId)
                            continue;
                        yield availability_1.availabilityRepository.reserve(tx, line.roomId, line.startDate, line.endDate, line.quantity);
                    }
                    const [created] = yield tx
                        .insert(schema_1.bookings)
                        .values({
                        user_id: userId,
                        hotel_id: hotelId !== null && hotelId !== void 0 ? hotelId : null,
                        check_in_date: input.checkIn,
                        check_out_date: input.checkOut,
                        total_price: (0, money_1.toDecimalString)(quote.totalMinor, quote.currency),
                        subtotal: (0, money_1.toDecimalString)(quote.subtotalMinor, quote.currency),
                        tax_total: (0, money_1.toDecimalString)(quote.taxMinor, quote.currency),
                        service_fee_total: (0, money_1.toDecimalString)(quote.serviceFeeMinor, quote.currency),
                        commission_total: (0, money_1.toDecimalString)(quote.commissionMinor, quote.currency),
                        currency: quote.currency,
                        tx_ref: txRef,
                        payment_status: 'pending',
                        status: 'pending_payment',
                        hold_expires_at: holdExpiresAt,
                        itinerary_id: (_a = input.itineraryId) !== null && _a !== void 0 ? _a : null,
                    })
                        .returning({ id: schema_1.bookings.id });
                    yield tx.insert(schema_1.bookingItems).values(quote.lines.map((line) => {
                        var _a, _b, _c;
                        return ({
                            booking_id: created.id,
                            item_type: line.itemType,
                            room_id: (_a = line.roomId) !== null && _a !== void 0 ? _a : null,
                            tourism_entry_id: (_b = line.tourismEntryId) !== null && _b !== void 0 ? _b : null,
                            description: line.description,
                            supplier_hotel_id: (_c = line.supplierHotelId) !== null && _c !== void 0 ? _c : null,
                            start_date: line.startDate,
                            end_date: line.endDate,
                            quantity: line.quantity,
                            num_guests: line.numGuests,
                            units: line.units,
                            unit_price: (0, money_1.toDecimalString)(line.unitPriceMinor, line.currency),
                            subtotal: (0, money_1.toDecimalString)(line.subtotalMinor, line.currency),
                            service_fee: (0, money_1.toDecimalString)(line.serviceFeeMinor, line.currency),
                            tax: (0, money_1.toDecimalString)(line.taxMinor, line.currency),
                            discount: (0, money_1.toDecimalString)(line.discountMinor, line.currency),
                            total: (0, money_1.toDecimalString)(line.totalMinor, line.currency),
                            commission: (0, money_1.toDecimalString)(line.commissionMinor, line.currency),
                            currency: line.currency,
                        });
                    }));
                    return created.id;
                }));
            }
            catch (error) {
                if (error instanceof availability_1.InventoryError) {
                    return { data: null, message: error.message, status: helpers_1.HttpStatusCodes.BAD_REQUEST };
                }
                console.error('[booking] creation failed:', error);
                return {
                    data: null,
                    message: 'We could not hold those rooms. Please try again.',
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR,
                };
            }
            // Payment session is opened after the hold exists, so a guest can never be
            // sent to checkout for rooms we do not actually have.
            const payment = yield this.openPaymentSession(req, bookingId, txRef, quote, hotelId);
            if (!payment.ok) {
                // Nothing was charged; give the rooms straight back rather than making
                // the guest wait out the hold window.
                yield this.releaseAndMark(bookingId, 'expired', 'Payment session could not be opened');
                return {
                    data: null,
                    message: payment.message,
                    status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                };
            }
            const emailSent = yield this.sendPaymentLink(req, bookingId, quote, payment.checkoutUrl, hotelId);
            return {
                message: emailSent
                    ? `Rooms held. We emailed your payment link to ${(_c = req.user) === null || _c === void 0 ? void 0 : _c.email}.`
                    : 'Rooms held. Complete payment to confirm your booking.',
                data: {
                    booking_id: bookingId,
                    checkout_url: payment.checkoutUrl,
                    tx_ref: txRef,
                    email_sent: emailSent,
                    hold_expires_at: holdExpiresAt.toISOString(),
                    quote: this.serializeQuote(quote),
                },
                status: helpers_1.HttpStatusCodes.CREATED,
            };
        });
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
    confirmPaidBooking(params) {
        return __awaiter(this, void 0, void 0, function* () {
            const { txRef, amountPaid, currencyPaid } = params;
            return database_1.database.transaction((tx) => __awaiter(this, void 0, void 0, function* () {
                const [booking] = yield tx
                    .select()
                    .from(schema_1.bookings)
                    .where((0, drizzle_orm_1.eq)(schema_1.bookings.tx_ref, txRef))
                    .limit(1)
                    // The webhook and the app often confirm at the same moment. Locking the row makes the
                    // second one wait and see "already confirmed", so commission is recorded once.
                    .for('update');
                if (!booking) {
                    return { data: null, message: 'No booking for that reference', status: helpers_1.HttpStatusCodes.NOT_FOUND };
                }
                if (booking.status === 'confirmed' || booking.status === 'completed') {
                    return { data: booking, message: 'Booking already confirmed', status: helpers_1.HttpStatusCodes.OK };
                }
                if (booking.status === 'cancelled') {
                    return {
                        data: booking,
                        message: 'This booking was cancelled; the payment needs a refund',
                        status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                    };
                }
                // Underpayment guard.
                if (amountPaid !== undefined) {
                    const paidCurrency = (0, money_1.normalizeCurrency)(currencyPaid || booking.currency);
                    const expectedMinor = (0, money_1.toMinor)(booking.total_price, booking.currency);
                    const paidMinor = (0, money_1.toMinor)(amountPaid, paidCurrency);
                    if (paidCurrency !== (0, money_1.normalizeCurrency)(booking.currency)) {
                        return {
                            data: booking,
                            message: `Payment currency ${paidCurrency} does not match the booking currency ${booking.currency}`,
                            status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                        };
                    }
                    if (paidMinor + AMOUNT_TOLERANCE_MINOR < expectedMinor) {
                        return {
                            data: booking,
                            message: `Underpayment: received ${amountPaid} ${paidCurrency}, expected ${booking.total_price}`,
                            status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                        };
                    }
                }
                // An expired hold may have released the rooms already; take them back
                // before confirming, so a late payment cannot confirm a booking whose
                // inventory has been resold.
                if (booking.status === 'expired' || booking.inventory_released_at) {
                    const items = yield tx
                        .select()
                        .from(schema_1.bookingItems)
                        .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.bookingItems.booking_id, booking.id), (0, drizzle_orm_1.eq)(schema_1.bookingItems.item_type, 'room')));
                    try {
                        for (const item of items) {
                            if (!item.room_id)
                                continue;
                            yield availability_1.availabilityRepository.reserve(tx, item.room_id, item.start_date, item.end_date, item.quantity);
                        }
                    }
                    catch (error) {
                        if (error instanceof availability_1.InventoryError) {
                            return {
                                data: booking,
                                message: 'Payment arrived after the hold expired and the rooms have been taken. This booking needs a refund.',
                                status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                            };
                        }
                        throw error;
                    }
                    yield tx
                        .update(schema_1.bookings)
                        .set({ inventory_released_at: null })
                        .where((0, drizzle_orm_1.eq)(schema_1.bookings.id, booking.id));
                }
                const confirmedAt = new Date();
                const [confirmed] = yield tx
                    .update(schema_1.bookings)
                    .set({
                    status: 'confirmed',
                    payment_status: 'completed',
                    cancelled: false,
                    confirmed_at: confirmedAt,
                    hold_expires_at: null,
                    updated_at: confirmedAt,
                })
                    .where((0, drizzle_orm_1.eq)(schema_1.bookings.id, booking.id))
                    .returning();
                yield this.accrueCommission(tx, booking.id);
                return { data: confirmed, message: 'Booking confirmed', status: helpers_1.HttpStatusCodes.OK };
            }));
        });
    }
    /**
     * Client-initiated verification. Asks the provider what happened, then routes
     * through the same confirmation path the webhook uses.
     */
    verifyBookingPayment(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const bookingId = (_a = req.params.booking_id) !== null && _a !== void 0 ? _a : req.params.bookingId;
            const access = yield this.assertCanAccess(req, bookingId);
            if (!access.ok)
                return access.response;
            const booking = access.booking;
            if (!booking.tx_ref) {
                return { data: null, message: 'This booking has no payment reference', status: helpers_1.HttpStatusCodes.BAD_REQUEST };
            }
            if (booking.status === 'confirmed' || booking.status === 'completed') {
                return { data: booking, message: 'Booking already confirmed', status: helpers_1.HttpStatusCodes.OK };
            }
            const verification = yield FlutterwavePayment_1.paymentRepository.verifyPayment(booking.tx_ref);
            if (!verification || verification.status !== helpers_1.HttpStatusCodes.OK) {
                return {
                    data: null,
                    message: (verification === null || verification === void 0 ? void 0 : verification.message) || 'Payment has not completed yet',
                    status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                };
            }
            const paid = (_b = verification.data) !== null && _b !== void 0 ? _b : {};
            return this.confirmPaidBooking({
                txRef: booking.tx_ref,
                amountPaid: paid.amount,
                currencyPaid: paid.currency,
                providerReference: (_c = paid.flw_ref) !== null && _c !== void 0 ? _c : paid.id,
            });
        });
    }
    // ---------------------------------------------------------------------
    // Reads (all ownership-scoped)
    // ---------------------------------------------------------------------
    getUserBookings(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const requestedUserId = req.params.userId;
            const actingUserId = (_a = req.user) === null || _a === void 0 ? void 0 : _a.id;
            if (!actingUserId) {
                return { data: null, message: 'Not authenticated', status: helpers_1.HttpStatusCodes.UNAUTHORIZED };
            }
            // Guests may only read their own bookings. This was the IDOR: the id came
            // straight from the URL with no comparison against the caller.
            if (requestedUserId && requestedUserId !== actingUserId && ((_b = req.user) === null || _b === void 0 ? void 0 : _b.role) !== 'via-admin') {
                return { data: null, message: 'You can only view your own bookings', status: helpers_1.HttpStatusCodes.FORBIDDEN };
            }
            try {
                const rows = yield database_1.database
                    .select()
                    .from(schema_1.bookings)
                    .where((0, drizzle_orm_1.eq)(schema_1.bookings.user_id, requestedUserId || actingUserId))
                    .orderBy((0, drizzle_orm_1.desc)(schema_1.bookings.created_at));
                const detailed = yield this.attachItems(rows);
                return { data: detailed, message: 'Bookings fetched', status: helpers_1.HttpStatusCodes.OK };
            }
            catch (error) {
                return this.toErrorResponse(error, 'Could not load bookings');
            }
        });
    }
    getSpecificBooking(req) {
        return __awaiter(this, void 0, void 0, function* () {
            const access = yield this.assertCanAccess(req, req.params.bookingId);
            if (!access.ok)
                return access.response;
            const [detailed] = yield this.attachItems([access.booking]);
            return { data: detailed, message: 'Booking fetched', status: helpers_1.HttpStatusCodes.OK };
        });
    }
    // ---------------------------------------------------------------------
    // Mutations
    // ---------------------------------------------------------------------
    /**
     * Guests may only touch an allowlist of non-financial fields on their own
     * booking. Dates, prices and payment status are deliberately not editable —
     * changing dates means re-quoting and re-reserving, which is a new booking.
     */
    updateBooking(req) {
        return __awaiter(this, void 0, void 0, function* () {
            const access = yield this.assertCanAccess(req, req.params.bookingId);
            if (!access.ok)
                return access.response;
            const updates = {};
            for (const field of GUEST_EDITABLE_FIELDS) {
                if (field in req.body)
                    updates[field] = req.body[field];
            }
            if (Object.keys(updates).length === 0) {
                return {
                    data: null,
                    message: `Nothing to update. Editable fields: ${GUEST_EDITABLE_FIELDS.join(', ')}. To change dates or rooms, cancel and rebook.`,
                    status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                };
            }
            const [updated] = yield database_1.database
                .update(schema_1.bookings)
                .set(Object.assign(Object.assign({}, updates), { updated_at: new Date() }))
                .where((0, drizzle_orm_1.eq)(schema_1.bookings.id, access.booking.id))
                .returning();
            return { data: updated, message: 'Booking updated', status: helpers_1.HttpStatusCodes.OK };
        });
    }
    cancelBooking(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const access = yield this.assertCanAccess(req, req.params.bookingId);
            if (!access.ok)
                return access.response;
            const booking = access.booking;
            if (booking.status === 'cancelled' || booking.status === 'expired') {
                return { data: booking, message: 'Booking is already cancelled', status: helpers_1.HttpStatusCodes.BAD_REQUEST };
            }
            if (booking.status === 'completed') {
                return { data: booking, message: 'Completed stays cannot be cancelled', status: helpers_1.HttpStatusCodes.BAD_REQUEST };
            }
            const reason = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.cancellation_reason) || 'Cancelled by guest').slice(0, 500);
            const now = new Date();
            const result = yield database_1.database.transaction((tx) => __awaiter(this, void 0, void 0, function* () {
                const roomsFreed = yield availability_1.availabilityRepository.releaseForBooking(tx, booking.id);
                const [cancelled] = yield tx
                    .update(schema_1.bookings)
                    .set({
                    status: 'cancelled',
                    cancelled: true,
                    cancellation_timestamp: now,
                    cancellation_reason: reason,
                    updated_at: now,
                })
                    .where((0, drizzle_orm_1.eq)(schema_1.bookings.id, booking.id))
                    .returning();
                // A cancelled booking earns nothing; reverse any accrual.
                yield tx
                    .update(schema_1.commissionLedger)
                    .set({ state: 'reversed' })
                    .where((0, drizzle_orm_1.eq)(schema_1.commissionLedger.booking_id, booking.id));
                return { cancelled, roomsFreed };
            }));
            return {
                data: Object.assign(Object.assign({}, result.cancelled), { rooms_freed: result.roomsFreed, 
                    // Refund is not automated yet; surfacing it beats silently implying one.
                    refund_status: booking.payment_status === 'completed' ? 'manual_review' : 'not_applicable' }),
                message: booking.payment_status === 'completed'
                    ? `Booking cancelled. ${result.roomsFreed} room(s) released. Our team will process your refund.`
                    : `Booking cancelled. ${result.roomsFreed} room(s) released.`,
                status: helpers_1.HttpStatusCodes.OK,
            };
        });
    }
    // ---------------------------------------------------------------------
    // Hotel-facing
    // ---------------------------------------------------------------------
    getHotelBookings(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const hotelId = req.query.hotel_id || ((_a = req.hotel) === null || _a === void 0 ? void 0 : _a.id);
            if (!hotelId) {
                return { data: null, message: 'Hotel ID is required', status: helpers_1.HttpStatusCodes.BAD_REQUEST };
            }
            // The route has already checked that the caller manages this hotel.
            const scopedHotelId = (_b = req.hotel) === null || _b === void 0 ? void 0 : _b.id;
            if (((_c = req.user) === null || _c === void 0 ? void 0 : _c.role) !== 'via-admin' && scopedHotelId && scopedHotelId !== hotelId) {
                return { data: null, message: 'You can only view your own hotel bookings', status: helpers_1.HttpStatusCodes.FORBIDDEN };
            }
            try {
                const rows = yield database_1.database
                    .select()
                    .from(schema_1.bookings)
                    .where((0, drizzle_orm_1.eq)(schema_1.bookings.hotel_id, hotelId))
                    .orderBy((0, drizzle_orm_1.desc)(schema_1.bookings.created_at));
                return { data: yield (0, HotelReports_1.addGuestsAndEarnings)(yield this.attachItems(rows)), message: 'Hotel bookings retrieved', status: helpers_1.HttpStatusCodes.OK };
            }
            catch (error) {
                return this.toErrorResponse(error, 'Could not load hotel bookings');
            }
        });
    }
    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------
    parseBookingInput(req) {
        var _a, _b, _c, _d;
        const body = (_a = req.body) !== null && _a !== void 0 ? _a : {};
        const checkIn = (0, dates_1.parseStayDate)((_b = body.check_in_date) !== null && _b !== void 0 ? _b : body.checkIn, 'check_in_date');
        const checkOut = (0, dates_1.parseStayDate)((_c = body.check_out_date) !== null && _c !== void 0 ? _c : body.checkOut, 'check_out_date');
        if (checkOut <= checkIn) {
            throw new pricing_1.PricingError('Check-out must be after check-in');
        }
        if (checkIn < (0, dates_1.startOfTodayUtc)()) {
            throw new pricing_1.PricingError('Check-in cannot be in the past');
        }
        const rawRooms = Array.isArray(body.roomTypes)
            ? body.roomTypes
            : Array.isArray(body.rooms)
                ? body.rooms
                : [];
        const rooms = rawRooms.map((entry) => {
            var _a, _b, _c, _d, _e, _f, _g;
            const roomId = (_c = (_b = (_a = entry.roomtypeId) !== null && _a !== void 0 ? _a : entry.roomTypeId) !== null && _b !== void 0 ? _b : entry.roomId) !== null && _c !== void 0 ? _c : entry.room_id;
            if (!roomId)
                throw new pricing_1.PricingError('Each room selection needs a room id');
            return {
                roomId: String(roomId),
                numRooms: Math.trunc(Number((_e = (_d = entry.num_rooms) !== null && _d !== void 0 ? _d : entry.numRooms) !== null && _e !== void 0 ? _e : 1)),
                numGuests: Math.trunc(Number((_g = (_f = entry.num_guests) !== null && _f !== void 0 ? _f : entry.numGuests) !== null && _g !== void 0 ? _g : 1)),
            };
        });
        const rawTourism = Array.isArray(body.tourism) ? body.tourism : [];
        const tourism = rawTourism.map((entry) => {
            var _a, _b, _c;
            const entryId = (_b = (_a = entry.entryId) !== null && _a !== void 0 ? _a : entry.entry_id) !== null && _b !== void 0 ? _b : entry.id;
            if (!entryId)
                throw new pricing_1.PricingError('Each activity needs an entry id');
            return {
                entryId: String(entryId),
                quantity: Math.trunc(Number((_c = entry.quantity) !== null && _c !== void 0 ? _c : 1)),
                date: entry.date ? (0, dates_1.parseStayDate)(entry.date, 'activity date') : undefined,
            };
        });
        if (rooms.length === 0 && tourism.length === 0) {
            throw new pricing_1.PricingError('Select at least one room or activity');
        }
        return {
            hotelId: req.params.hotelId || body.hotel_id || undefined,
            checkIn,
            checkOut,
            rooms,
            tourism,
            currency: body.currency,
            itineraryId: (_d = body.itinerary_id) !== null && _d !== void 0 ? _d : body.itineraryId,
        };
    }
    /** The hotel a booking is primarily against, for single-property stays. */
    primaryHotelId(quote) {
        const hotelIds = new Set(quote.lines.map((line) => line.supplierHotelId).filter(Boolean));
        return hotelIds.size === 1 ? [...hotelIds][0] : undefined;
    }
    platformShareMinor(quote) {
        const hotelPayout = quote.lines
            .filter((line) => line.itemType === 'room')
            .reduce((sum, line) => sum + line.totalMinor - line.commissionMinor, 0);
        return quote.totalMinor - hotelPayout;
    }
    openPaymentSession(req, bookingId, txRef, quote, hotelId) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            let subAccountId;
            if (hotelId) {
                const [hotel] = yield database_1.database
                    .select({ subaccount: schema_1.hotels.subaccount_id })
                    .from(schema_1.hotels)
                    .where((0, drizzle_orm_1.eq)(schema_1.hotels.id, hotelId))
                    .limit(1);
                subAccountId = (_a = hotel === null || hotel === void 0 ? void 0 : hotel.subaccount) !== null && _a !== void 0 ? _a : undefined;
            }
            const roomCount = quote.lines
                .filter((l) => l.itemType === 'room')
                .reduce((sum, l) => sum + l.quantity, 0);
            const guestCount = quote.lines.reduce((sum, l) => sum + l.numGuests, 0);
            const response = yield FlutterwavePayment_1.paymentRepository.Payment({
                amount: (0, money_1.fromMinor)(quote.totalMinor, quote.currency),
                currency: quote.currency,
                name: (_b = req.user) === null || _b === void 0 ? void 0 : _b.username,
                email: (_c = req.user) === null || _c === void 0 ? void 0 : _c.email,
                phone_number: ((_d = req.user) === null || _d === void 0 ? void 0 : _d.phone_number) || '',
                customizationsTitle: roomCount > 0 ? `Via Travels — ${roomCount} room(s)` : 'Via Travels booking',
                customizationsDescription: `${guestCount} guest(s), ${quote.nights} night(s)`,
                tx_ref: txRef,
            }, subAccountId, subAccountId
                ? {
                    subAccountId,
                    // Everything except the hotel's own rooms stays with Via: its commission, plus
                    // money for permits and activities that belongs to other suppliers.
                    commissionAmount: (0, money_1.fromMinor)(this.platformShareMinor(quote), quote.currency),
                }
                : undefined);
            const checkoutUrl = (_e = response === null || response === void 0 ? void 0 : response.data) === null || _e === void 0 ? void 0 : _e.checkout_link;
            if (!response || response.status !== helpers_1.HttpStatusCodes.OK || !checkoutUrl) {
                return { ok: false, message: (response === null || response === void 0 ? void 0 : response.message) || 'Could not start payment' };
            }
            return { ok: true, checkoutUrl };
        });
    }
    sendPaymentLink(req, bookingId, quote, checkoutLink, hotelId) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                let hotelName = 'Your trip';
                if (hotelId) {
                    const [hotel] = yield database_1.database
                        .select({ name: schema_1.hotels.name })
                        .from(schema_1.hotels)
                        .where((0, drizzle_orm_1.eq)(schema_1.hotels.id, hotelId))
                        .limit(1);
                    hotelName = (_a = hotel === null || hotel === void 0 ? void 0 : hotel.name) !== null && _a !== void 0 ? _a : hotelName;
                }
                yield (0, sendEmails_1.sendBookingPaymentLinkEmail)({
                    email: (_b = req.user) === null || _b === void 0 ? void 0 : _b.email,
                    firstname: (_c = req.user) === null || _c === void 0 ? void 0 : _c.username,
                    hotelName,
                    amount: (0, money_1.toDecimalString)(quote.totalMinor, quote.currency),
                    currency: quote.currency,
                    checkoutLink,
                    checkInDate: quote.checkIn,
                    checkOutDate: quote.checkOut,
                    roomsBooked: quote.lines.filter((l) => l.itemType === 'room').reduce((s, l) => s + l.quantity, 0),
                    guests: quote.lines.reduce((s, l) => s + l.numGuests, 0),
                    bookingId,
                });
                return true;
            }
            catch (error) {
                // A failed email must never fail the booking — the guest still has the
                // checkout link in the API response.
                console.error('[booking] payment link email failed:', error);
                return false;
            }
        });
    }
    /** Records what Via earned and what each supplier is owed. Idempotent. */
    accrueCommission(tx, bookingId) {
        return __awaiter(this, void 0, void 0, function* () {
            const existing = yield tx
                .select({ id: schema_1.commissionLedger.id })
                .from(schema_1.commissionLedger)
                .where((0, drizzle_orm_1.eq)(schema_1.commissionLedger.booking_id, bookingId))
                .limit(1);
            if (existing.length > 0)
                return;
            const items = yield tx
                .select()
                .from(schema_1.bookingItems)
                .where((0, drizzle_orm_1.eq)(schema_1.bookingItems.booking_id, bookingId));
            if (items.length === 0)
                return;
            yield tx.insert(schema_1.commissionLedger).values(items.map((item) => {
                var _a;
                const grossMinor = (0, money_1.toMinor)(item.total, item.currency);
                const commissionMinor = (0, money_1.toMinor)(item.commission, item.currency);
                const rate = grossMinor > 0 ? (commissionMinor / grossMinor) * 100 : 0;
                return {
                    booking_id: bookingId,
                    booking_item_id: item.id,
                    hotel_id: (_a = item.supplier_hotel_id) !== null && _a !== void 0 ? _a : null,
                    gross_amount: item.total,
                    commission_rate: rate.toFixed(2),
                    commission_amount: item.commission,
                    supplier_payout: (0, money_1.toDecimalString)(grossMinor - commissionMinor, item.currency),
                    currency: item.currency,
                    state: 'accrued',
                };
            }));
        });
    }
    /** Releases a booking's rooms and marks it terminal. Used on failure paths. */
    releaseAndMark(bookingId, status, reason) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                yield database_1.database.transaction((tx) => __awaiter(this, void 0, void 0, function* () {
                    yield availability_1.availabilityRepository.releaseForBooking(tx, bookingId);
                    yield tx
                        .update(schema_1.bookings)
                        .set({
                        status,
                        payment_status: 'failed',
                        cancelled: true,
                        cancellation_timestamp: new Date(),
                        cancellation_reason: reason,
                        updated_at: new Date(),
                    })
                        .where((0, drizzle_orm_1.eq)(schema_1.bookings.id, bookingId));
                }));
            }
            catch (error) {
                // Worth alerting on: rooms may stay held until the expiry sweeper runs.
                console.error(`[booking] could not release booking ${bookingId}:`, error);
            }
        });
    }
    /**
     * Loads a booking and checks the caller may see it. Returns a ready-made
     * error response rather than a boolean, so callers cannot forget to handle it.
     */
    assertCanAccess(req, bookingId) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            if (!bookingId) {
                return { ok: false, response: { data: null, message: 'Booking id is required', status: helpers_1.HttpStatusCodes.BAD_REQUEST } };
            }
            const userId = (_a = req.user) === null || _a === void 0 ? void 0 : _a.id;
            if (!userId) {
                return { ok: false, response: { data: null, message: 'Not authenticated', status: helpers_1.HttpStatusCodes.UNAUTHORIZED } };
            }
            const [booking] = yield database_1.database
                .select()
                .from(schema_1.bookings)
                .where((0, drizzle_orm_1.eq)(schema_1.bookings.id, bookingId))
                .limit(1);
            if (!booking) {
                return { ok: false, response: { data: null, message: 'Booking not found', status: helpers_1.HttpStatusCodes.NOT_FOUND } };
            }
            const isOwner = booking.user_id === userId;
            const isAdmin = ((_b = req.user) === null || _b === void 0 ? void 0 : _b.role) === 'via-admin';
            const managesHotel = !!((_c = req.hotel) === null || _c === void 0 ? void 0 : _c.id) && req.hotel.id === booking.hotel_id;
            if (!isOwner && !isAdmin && !managesHotel) {
                // Deliberately "not found" rather than "forbidden": confirming a booking
                // exists would let an attacker enumerate ids.
                return { ok: false, response: { data: null, message: 'Booking not found', status: helpers_1.HttpStatusCodes.NOT_FOUND } };
            }
            return { ok: true, booking };
        });
    }
    attachItems(rows) {
        return __awaiter(this, void 0, void 0, function* () {
            if (rows.length === 0)
                return [];
            const items = yield database_1.database
                .select()
                .from(schema_1.bookingItems)
                .where((0, drizzle_orm_1.inArray)(schema_1.bookingItems.booking_id, rows.map((r) => r.id)));
            const roomIds = items.map((i) => i.room_id).filter(Boolean);
            const roomRows = roomIds.length
                ? yield database_1.database
                    .select({ id: schema_1.room.id, type: schema_1.room.type, hotelId: schema_1.room.hotel_id })
                    .from(schema_1.room)
                    .where((0, drizzle_orm_1.inArray)(schema_1.room.id, roomIds))
                : [];
            const roomById = new Map(roomRows.map((r) => [r.id, r]));
            const hotelIds = [...new Set(rows.map((r) => r.hotel_id).filter(Boolean))];
            const hotelRows = hotelIds.length
                ? yield database_1.database
                    .select({ id: schema_1.hotels.id, name: schema_1.hotels.name, city: schema_1.hotels.city })
                    .from(schema_1.hotels)
                    .where((0, drizzle_orm_1.inArray)(schema_1.hotels.id, hotelIds))
                : [];
            const hotelById = new Map(hotelRows.map((h) => [h.id, h]));
            const itemsByBooking = new Map();
            items.forEach((item) => {
                var _a;
                const list = (_a = itemsByBooking.get(item.booking_id)) !== null && _a !== void 0 ? _a : [];
                list.push(item);
                itemsByBooking.set(item.booking_id, list);
            });
            return rows.map((booking) => {
                var _a, _b, _c;
                return (Object.assign(Object.assign({}, booking), { hotel: booking.hotel_id ? (_a = hotelById.get(booking.hotel_id)) !== null && _a !== void 0 ? _a : null : null, items: ((_b = itemsByBooking.get(booking.id)) !== null && _b !== void 0 ? _b : []).map((item) => {
                        var _a;
                        return (Object.assign(Object.assign({}, item), { room: item.room_id ? (_a = roomById.get(item.room_id)) !== null && _a !== void 0 ? _a : null : null }));
                    }), 
                    // Kept so existing clients that read `room_types` keep working.
                    room_types: ((_c = itemsByBooking.get(booking.id)) !== null && _c !== void 0 ? _c : [])
                        .filter((item) => item.item_type === 'room')
                        .map((item) => ({
                        roomTypeId: item.room_id,
                        num_rooms: item.quantity,
                        num_guests: item.num_guests,
                    })) }));
            });
        });
    }
    /** Quote in wire form: decimal strings, so the client never does money math. */
    serializeQuote(quote) {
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
            lines: quote.lines.map((line) => ({
                item_type: line.itemType,
                room_id: line.roomId,
                tourism_entry_id: line.tourismEntryId,
                description: line.description,
                quantity: line.quantity,
                num_guests: line.numGuests,
                units: line.units,
                unit_price: (0, money_1.toDecimalString)(line.unitPriceMinor, line.currency),
                subtotal: (0, money_1.toDecimalString)(line.subtotalMinor, line.currency),
                discount: (0, money_1.toDecimalString)(line.discountMinor, line.currency),
                service_fee: (0, money_1.toDecimalString)(line.serviceFeeMinor, line.currency),
                tax: (0, money_1.toDecimalString)(line.taxMinor, line.currency),
                total: (0, money_1.toDecimalString)(line.totalMinor, line.currency),
                currency: line.currency,
            })),
        };
    }
    toErrorResponse(error, fallback) {
        if (error instanceof pricing_1.PricingError || error instanceof availability_1.InventoryError) {
            return { data: null, message: error.message, status: helpers_1.HttpStatusCodes.BAD_REQUEST };
        }
        if (error instanceof Error && /required|valid date|after check-in/i.test(error.message)) {
            return { data: null, message: error.message, status: helpers_1.HttpStatusCodes.BAD_REQUEST };
        }
        console.error(`[booking] ${fallback}:`, error);
        return { data: null, message: fallback, status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR };
    }
}
exports.bookingRepository = new BookingRepository();

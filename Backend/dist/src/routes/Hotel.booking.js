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
Object.defineProperty(exports, "__esModule", { value: true });
exports.BookingRoutes = void 0;
// Routes (booking.routes.ts)
const express_1 = require("express");
const Hotel_booking_1 = require("../services/Hotel.booking");
const Hotel_booking_2 = require("../repository/Hotel.booking");
const axios_1 = require("axios");
const authMiddleware_1 = require("../middleware/authMiddleware");
const hotelAuthMiddleware_1 = require("../middleware/hotelAuthMiddleware");
const RolesAndPermissions_1 = require("../middleware/RolesAndPermissions");
const rateLimit_1 = require("../middleware/rateLimit");
exports.BookingRoutes = (0, express_1.Router)();
/**
 * Price a prospective stay without reserving anything.
 *
 * The app calls this before showing a total, so the figure on screen is the
 * server's figure. Previously the client computed the total itself and the
 * server billed whatever it was handed.
 */
exports.BookingRoutes.post('/quote/:hotelId', authMiddleware_1.authMiddleware, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const result = yield Hotel_booking_2.bookingRepository.quoteBooking(req);
    return res.status(result.status).json(result);
}));
// Also reachable without a hotel in the path, for mixed itinerary baskets.
exports.BookingRoutes.post('/quote', authMiddleware_1.authMiddleware, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const result = yield Hotel_booking_2.bookingRepository.quoteBooking(req);
    return res.status(result.status).json(result);
}));
exports.BookingRoutes.post('/create/:hotelId', authMiddleware_1.authMiddleware, rateLimit_1.sensitiveRateLimit, (req, res) => Hotel_booking_1.BookingService.createBooking(req, res));
// Basket checkout for an itinerary (rooms + permits + activities together).
exports.BookingRoutes.post('/create', authMiddleware_1.authMiddleware, rateLimit_1.sensitiveRateLimit, (req, res) => Hotel_booking_1.BookingService.createBooking(req, res));
// Verify payment status for a booking. Ownership is checked in the repository.
exports.BookingRoutes.get('/:booking_id/verify-payment', authMiddleware_1.authMiddleware, rateLimit_1.sensitiveRateLimit, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const result = yield Hotel_booking_2.bookingRepository.verifyBookingPayment(req);
        return res.status(result.status).json(result);
    }
    catch (error) {
        console.error('[booking] verify-payment failed:', error);
        return res.status(axios_1.HttpStatusCode.InternalServerError).json({
            data: null,
            message: 'Internal server error',
            status: 500
        });
    }
}));
// Hotel-facing list. Declared before '/:bookingId' so it is not swallowed by it.
exports.BookingRoutes.get('/', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToHotel, (req, res) => Hotel_booking_1.BookingService.getHotelBookings(req, res));
exports.BookingRoutes.get('/user/:userId', authMiddleware_1.authMiddleware, (req, res) => {
    return Hotel_booking_1.BookingService.getUserBookings(req, res);
});
// The caller's own bookings, without needing to know their user id.
exports.BookingRoutes.get('/me/all', authMiddleware_1.authMiddleware, (req, res) => {
    return Hotel_booking_1.BookingService.getUserBookings(req, res);
});
exports.BookingRoutes.get('/:bookingId', authMiddleware_1.authMiddleware, (req, res) => {
    return Hotel_booking_1.BookingService.getSpecificBooking(req, res);
});
exports.BookingRoutes.patch('/update/:bookingId', authMiddleware_1.authMiddleware, (req, res) => {
    return Hotel_booking_1.BookingService.updateBooking(req, res);
});
exports.BookingRoutes.patch('/cancel/:bookingId', authMiddleware_1.authMiddleware, (req, res) => {
    return Hotel_booking_1.BookingService.cancelBooking(req, res);
});

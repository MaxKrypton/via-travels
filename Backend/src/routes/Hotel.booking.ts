// Routes (booking.routes.ts)
import { Router, Request, Response } from "express";
import { BookingService } from "../services/Hotel.booking";
import { bookingRepository } from "../repository/Hotel.booking";
import { HttpStatusCode } from "axios";
import { authMiddleware } from "../middleware/authMiddleware";
import { hotelAuthMiddleware } from "../middleware/hotelAuthMiddleware";
import { rolesAndPermissions } from "../middleware/RolesAndPermissions";
import { sensitiveRateLimit } from "../middleware/rateLimit";

export const BookingRoutes = Router();

/**
 * Price a prospective stay without reserving anything.
 *
 * The app calls this before showing a total, so the figure on screen is the
 * server's figure. Previously the client computed the total itself and the
 * server billed whatever it was handed.
 */
BookingRoutes.post('/quote/:hotelId', authMiddleware, async (req: Request, res: Response) => {
  const result = await bookingRepository.quoteBooking(req);
  return res.status(result.status).json(result);
});

// Also reachable without a hotel in the path, for mixed itinerary baskets.
BookingRoutes.post('/quote', authMiddleware, async (req: Request, res: Response) => {
  const result = await bookingRepository.quoteBooking(req);
  return res.status(result.status).json(result);
});

BookingRoutes.post(
  '/create/:hotelId',
  authMiddleware,
  sensitiveRateLimit,
  (req: Request, res: Response) => BookingService.createBooking(req, res),
);

// Basket checkout for an itinerary (rooms + permits + activities together).
BookingRoutes.post(
  '/create',
  authMiddleware,
  sensitiveRateLimit,
  (req: Request, res: Response) => BookingService.createBooking(req, res),
);

// Verify payment status for a booking. Ownership is checked in the repository.
BookingRoutes.get(
  '/:booking_id/verify-payment',
  authMiddleware,
  sensitiveRateLimit,
  async (req: Request, res: Response) => {
    try {
      const result = await bookingRepository.verifyBookingPayment(req);
      return res.status(result.status).json(result);
    } catch (error) {
      console.error('[booking] verify-payment failed:', error);
      return res.status(HttpStatusCode.InternalServerError).json({
        data: null,
        message: 'Internal server error',
        status: 500
      });
    }
  },
);

// Hotel-facing list. Declared before '/:bookingId' so it is not swallowed by it.
BookingRoutes.get(
  '/',
  hotelAuthMiddleware,
  rolesAndPermissions.hotelManagerOrAdminPermitted,
  rolesAndPermissions.scopedToHotel,
  (req: Request, res: Response) => BookingService.getHotelBookings(req, res),
);

BookingRoutes.get('/user/:userId', authMiddleware, (req: Request, res: Response) => {
  return BookingService.getUserBookings(req, res);
});

// The caller's own bookings, without needing to know their user id.
BookingRoutes.get('/me/all', authMiddleware, (req: Request, res: Response) => {
  return BookingService.getUserBookings(req, res);
});

BookingRoutes.get('/:bookingId', authMiddleware, (req: Request, res: Response) => {
  return BookingService.getSpecificBooking(req, res);
});

BookingRoutes.patch('/update/:bookingId', authMiddleware, (req: Request, res: Response) => {
  return BookingService.updateBooking(req, res);
});

BookingRoutes.patch('/cancel/:bookingId', authMiddleware, (req: Request, res: Response) => {
  return BookingService.cancelBooking(req, res);
});

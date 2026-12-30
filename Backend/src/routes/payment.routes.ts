// Backend/src/routes/payment.routes.ts
import { Router, Request, Response } from 'express';
import { paymentRepository } from '../repository/FlutterwavePayment';
import { authMiddleware } from '../middleware/authMiddleware';
import { HttpStatusCodes } from '../utils/helpers';
import { paymentWebhookService } from '../services/paymentWebhook';
import { fxService } from '../services/fx';
import { sensitiveRateLimit, webhookRateLimit } from '../middleware/rateLimit';

export const PaymentRoutes = Router();

/**
 * Ad-hoc payment initiation.
 *
 * Deliberately does NOT accept an arbitrary amount any more: taking a
 * client-supplied figure here was a way around the pricing engine. Booking
 * payments are opened by `POST /hotels/booking/create/:hotelId`, which prices
 * server-side; this route now only reports that.
 */
PaymentRoutes.post('/initiate', authMiddleware, (_req: Request, res: Response) => {
  return res.status(HttpStatusCodes.BAD_REQUEST).json({
    status: 'error',
    message:
      'Payments are opened through the booking flow so the amount is computed server-side. Use POST /api/v1/hotels/booking/create/:hotelId.',
  });
});

// Verify a payment by reference. Read-only; booking state changes go through
// the booking verify endpoint, which checks ownership.
PaymentRoutes.get(
  '/verify/:tx_ref',
  authMiddleware,
  sensitiveRateLimit,
  async (req: Request, res: Response) => {
    try {
      const { tx_ref } = req.params;
      if (!tx_ref) {
        return res
          .status(HttpStatusCodes.BAD_REQUEST)
          .json({ status: 'error', message: 'Transaction reference is required' });
      }

      const result = await paymentRepository.verifyPayment(tx_ref);
      return res.status(result?.status || HttpStatusCodes.OK).json(result);
    } catch (error: any) {
      console.error('Payment verification error:', error);
      return res
        .status(HttpStatusCodes.INTERNAL_SERVER_ERROR)
        .json({ status: 'error', message: 'Payment verification failed' });
    }
  },
);

/**
 * Flutterwave webhook. Unauthenticated by necessity — authenticity comes from
 * the `verif-hash` shared secret, not from a session.
 */
PaymentRoutes.post('/webhook', webhookRateLimit, async (req: Request, res: Response) => {
  if (!paymentWebhookService.verifySignature(req.headers['verif-hash'])) {
    console.warn('[webhook] rejected delivery with invalid signature');
    return res
      .status(HttpStatusCodes.UNAUTHORIZED)
      .json({ status: 'error', message: 'Invalid webhook signature' });
  }

  try {
    const outcome = await paymentWebhookService.handle(req.body);
    return res.status(outcome.status).json(outcome.body);
  } catch (error: any) {
    console.error('Webhook processing error:', error);
    return res
      .status(HttpStatusCodes.INTERNAL_SERVER_ERROR)
      .json({ status: 'error', message: 'Webhook processing failed' });
  }
});

/**
 * Live exchange rates. The app used to ship its own hardcoded table which
 * disagreed with the server's by 13%; it now reads from here.
 */
PaymentRoutes.get('/fx-rates', async (_req: Request, res: Response) => {
  try {
    const rates = await fxService.listRates();
    return res.status(HttpStatusCodes.OK).json({ status: 'success', data: rates });
  } catch (error: any) {
    console.error('FX rate lookup failed:', error);
    return res
      .status(HttpStatusCodes.INTERNAL_SERVER_ERROR)
      .json({ status: 'error', message: 'Could not load exchange rates' });
  }
});

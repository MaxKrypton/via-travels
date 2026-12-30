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
exports.PaymentRoutes = void 0;
// Backend/src/routes/payment.routes.ts
const express_1 = require("express");
const FlutterwavePayment_1 = require("../repository/FlutterwavePayment");
const authMiddleware_1 = require("../middleware/authMiddleware");
const helpers_1 = require("../utils/helpers");
const paymentWebhook_1 = require("../services/paymentWebhook");
const fx_1 = require("../services/fx");
const rateLimit_1 = require("../middleware/rateLimit");
exports.PaymentRoutes = (0, express_1.Router)();
/**
 * Ad-hoc payment initiation.
 *
 * Deliberately does NOT accept an arbitrary amount any more: taking a
 * client-supplied figure here was a way around the pricing engine. Booking
 * payments are opened by `POST /hotels/booking/create/:hotelId`, which prices
 * server-side; this route now only reports that.
 */
exports.PaymentRoutes.post('/initiate', authMiddleware_1.authMiddleware, (_req, res) => {
    return res.status(helpers_1.HttpStatusCodes.BAD_REQUEST).json({
        status: 'error',
        message: 'Payments are opened through the booking flow so the amount is computed server-side. Use POST /api/v1/hotels/booking/create/:hotelId.',
    });
});
// Verify a payment by reference. Read-only; booking state changes go through
// the booking verify endpoint, which checks ownership.
exports.PaymentRoutes.get('/verify/:tx_ref', authMiddleware_1.authMiddleware, rateLimit_1.sensitiveRateLimit, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { tx_ref } = req.params;
        if (!tx_ref) {
            return res
                .status(helpers_1.HttpStatusCodes.BAD_REQUEST)
                .json({ status: 'error', message: 'Transaction reference is required' });
        }
        const result = yield FlutterwavePayment_1.paymentRepository.verifyPayment(tx_ref);
        return res.status((result === null || result === void 0 ? void 0 : result.status) || helpers_1.HttpStatusCodes.OK).json(result);
    }
    catch (error) {
        console.error('Payment verification error:', error);
        return res
            .status(helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR)
            .json({ status: 'error', message: 'Payment verification failed' });
    }
}));
/**
 * Flutterwave webhook. Unauthenticated by necessity — authenticity comes from
 * the `verif-hash` shared secret, not from a session.
 */
exports.PaymentRoutes.post('/webhook', rateLimit_1.webhookRateLimit, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    if (!paymentWebhook_1.paymentWebhookService.verifySignature(req.headers['verif-hash'])) {
        console.warn('[webhook] rejected delivery with invalid signature');
        return res
            .status(helpers_1.HttpStatusCodes.UNAUTHORIZED)
            .json({ status: 'error', message: 'Invalid webhook signature' });
    }
    try {
        const outcome = yield paymentWebhook_1.paymentWebhookService.handle(req.body);
        return res.status(outcome.status).json(outcome.body);
    }
    catch (error) {
        console.error('Webhook processing error:', error);
        return res
            .status(helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR)
            .json({ status: 'error', message: 'Webhook processing failed' });
    }
}));
/**
 * Live exchange rates. The app used to ship its own hardcoded table which
 * disagreed with the server's by 13%; it now reads from here.
 */
exports.PaymentRoutes.get('/fx-rates', (_req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const rates = yield fx_1.fxService.listRates();
        return res.status(helpers_1.HttpStatusCodes.OK).json({ status: 'success', data: rates });
    }
    catch (error) {
        console.error('FX rate lookup failed:', error);
        return res
            .status(helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR)
            .json({ status: 'error', message: 'Could not load exchange rates' });
    }
}));

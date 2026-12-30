/**
 * Flutterwave webhook handling.
 *
 * The previous implementation had three defects that together meant payments
 * never confirmed bookings on their own:
 *
 *  1. It HMAC'd the request body with `FLW_SECRET_HASH` and compared that to
 *     the `verif-hash` header. Flutterwave sends the configured secret hash
 *     *verbatim* in that header, so the comparison could never match and every
 *     delivery was rejected as an invalid signature.
 *  2. On `charge.completed` it only logged, with a comment saying the booking
 *     would be updated "when user verifies payment" — so a guest who paid and
 *     closed the app had their booking expire underneath them.
 *  3. Nothing was idempotent, so a retried delivery could be processed twice.
 *
 * The webhook is now treated as a notification only: it tells us a reference
 * changed, and we independently ask the provider what actually happened before
 * touching a booking.
 */

import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import { database } from '../utils/config/database';
import { paymentEvents } from '../utils/config/schema';
import { SECRETS } from '../utils/helpers';
import { bookingRepository } from '../repository/Hotel.booking';
import { paymentRepository } from '../repository/FlutterwavePayment';
import { HttpStatusCodes } from '../utils/helpers';

export type WebhookOutcome = {
  status: number;
  body: { status: string; message: string };
};

const timingSafeEquals = (a: string, b: string): boolean => {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
};

class PaymentWebhookService {
  /**
   * Verifies the `verif-hash` header against the configured shared secret.
   * Refuses everything when no secret is configured, rather than failing open.
   */
  verifySignature(headerValue: unknown): boolean {
    const secret = SECRETS.FLW_SECRET_HASH;
    if (!secret) {
      console.error('[webhook] FLW_SECRET_HASH is not configured — rejecting delivery');
      return false;
    }
    if (typeof headerValue !== 'string' || headerValue.length === 0) return false;
    return timingSafeEquals(headerValue, secret);
  }

  /**
   * A stable identity for a delivery. Prefers the provider's own transaction id
   * so retries of the same event collapse onto one row.
   */
  private eventKey(event: string, data: any): string {
    const id = data?.id ?? data?.flw_ref ?? data?.tx_ref;
    if (id) return `flutterwave:${event}:${id}`;
    // Fall back to a digest of the payload so we still de-duplicate.
    return `flutterwave:${event}:${crypto
      .createHash('sha256')
      .update(JSON.stringify(data ?? {}))
      .digest('hex')}`;
  }

  async handle(payload: any): Promise<WebhookOutcome> {
    const event: string = payload?.event ?? payload?.['event.type'] ?? 'unknown';
    const data = payload?.data ?? {};
    const txRef: string | undefined = data?.tx_ref;
    const eventKey = this.eventKey(event, data);

    // Claim the event. The unique index on event_key makes this the idempotency
    // gate: a duplicate delivery loses the race and returns early.
    try {
      await database.insert(paymentEvents).values({
        event_key: eventKey,
        provider: 'flutterwave',
        event_type: event,
        tx_ref: txRef ?? null,
        amount: data?.amount !== undefined ? String(data.amount) : null,
        currency: data?.currency ?? null,
        status: data?.status ?? null,
        payload,
      });
    } catch (error: any) {
      // 23505 = unique violation: we have seen this delivery already.
      if (
        error?.code === '23505' ||
        error?.cause?.code === '23505' ||
        /duplicate key/i.test(String(error?.message))
      ) {
        // Seen before. Skip it only if it worked: a delivery that failed part-way must be
        // tried again, or a guest who paid would never get a confirmed booking.
        const [earlier] = await database
          .select({ processedAt: paymentEvents.processed_at, error: paymentEvents.processing_error })
          .from(paymentEvents)
          .where(eq(paymentEvents.event_key, eventKey))
          .limit(1);
        if (earlier?.processedAt && !earlier.error) {
          return {
            status: HttpStatusCodes.OK,
            body: { status: 'success', message: 'Event already processed' },
          };
        }
      } else {
        throw error;
      }
    }

    try {
      const result = await this.process(event, data, txRef);
      await database
        .update(paymentEvents)
        .set({ processed_at: new Date(), processing_error: null })
        .where(eq(paymentEvents.event_key, eventKey));
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[webhook] processing ${event} failed:`, error);

      await database
        .update(paymentEvents)
        .set({ processed_at: new Date(), processing_error: message })
        .where(eq(paymentEvents.event_key, eventKey));

      // 500 tells Flutterwave to retry; the idempotency gate above makes that safe.
      return {
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR,
        body: { status: 'error', message: 'Could not process event' },
      };
    }
  }

  private async process(event: string, data: any, txRef?: string): Promise<WebhookOutcome> {
    const ok = (message: string): WebhookOutcome => ({
      status: HttpStatusCodes.OK,
      body: { status: 'success', message },
    });

    if (!txRef) return ok('No transaction reference; nothing to do');

    switch (event) {
      case 'charge.completed':
      case 'charge.success': {
        if (data?.status !== 'successful') {
          return ok(`Charge reported as ${data?.status ?? 'unknown'}; no action`);
        }

        // Never trust the webhook body for money. Ask the provider directly —
        // the body is attacker-shaped if the shared secret ever leaks.
        const verification = await paymentRepository.verifyPayment(txRef);
        if (!verification || verification.status !== HttpStatusCodes.OK) {
          // Often just a slow or failed lookup. Throwing asks Flutterwave to deliver again.
          throw new Error(`Provider did not confirm ${txRef} yet`);
        }

        const verified = verification.data ?? {};
        const confirmation = await bookingRepository.confirmPaidBooking({
          txRef,
          amountPaid: verified.amount,
          currencyPaid: verified.currency,
          providerReference: verified.flw_ref ?? verified.id,
        });

        await this.linkEventToBooking(txRef, confirmation.data?.id);

        if (confirmation.status !== HttpStatusCodes.OK) {
          // Log loudly: this is money received against a booking we could not
          // confirm, and it needs a human.
          console.error(
            `[webhook] payment ${txRef} could not be applied: ${confirmation.message}`,
          );
        }
        return ok(confirmation.message);
      }

      case 'charge.failed':
        // The hold is left alone deliberately: the guest may retry within the
        // payment window, and the expiry sweeper releases it otherwise.
        return ok('Charge failure recorded');

      default:
        return ok(`Unhandled event ${event}`);
    }
  }

  private async linkEventToBooking(txRef: string, bookingId?: string): Promise<void> {
    if (!bookingId) return;
    await database
      .update(paymentEvents)
      .set({ booking_id: bookingId })
      .where(eq(paymentEvents.tx_ref, txRef));
  }
}

export const paymentWebhookService = new PaymentWebhookService();

/**
 * Scheduled booking maintenance.
 *
 * Replaces `middleware/booking.cleanup.ts`, which ran the whole sweep inline on
 * every incoming request — adding two full table scans to each API call, and
 * (because the release path was not idempotent) re-crediting room inventory
 * every time anyone touched the API.
 *
 * Both operations here are idempotent, so overlapping runs are harmless.
 */

import { availabilityRepository } from '../repository/availability';

const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;
/** Night rows older than this are dropped; bookings remain the history. */
const NIGHT_RETENTION_DAYS = 90;

let timer: NodeJS.Timeout | null = null;
let running = false;

export type MaintenanceResult = {
  expiredHolds: number;
  roomsReleased: number;
  staysCompleted: number;
};

/** One pass. Exported so an admin endpoint or test can trigger it directly. */
export const runBookingMaintenance = async (): Promise<MaintenanceResult> => {
  const { expired, roomsReleased } = await availabilityRepository.expireStaleHolds();
  const staysCompleted = await availabilityRepository.completePastStays();

  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - NIGHT_RETENTION_DAYS);
  await availabilityRepository.pruneOldNights(cutoff);

  return { expiredHolds: expired, roomsReleased, staysCompleted };
};

/**
 * Starts the periodic sweep. Safe to call once at boot; repeated calls are
 * ignored so a hot reload cannot stack timers.
 */
export const startBookingMaintenance = (intervalMs = DEFAULT_INTERVAL_MS): void => {
  if (timer) return;

  const tick = async () => {
    if (running) return; // a slow pass must not overlap the next tick
    running = true;
    try {
      const result = await runBookingMaintenance();
      if (result.expiredHolds > 0 || result.staysCompleted > 0) {
        console.log(
          `[maintenance] expired ${result.expiredHolds} hold(s), released ${result.roomsReleased} room(s), completed ${result.staysCompleted} stay(s)`,
        );
      }
    } catch (error) {
      console.error('[maintenance] sweep failed:', error);
    } finally {
      running = false;
    }
  };

  timer = setInterval(tick, intervalMs);
  // Don't hold the event loop open on shutdown.
  if (typeof timer.unref === 'function') timer.unref();

  void tick();
};

export const stopBookingMaintenance = (): void => {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
};

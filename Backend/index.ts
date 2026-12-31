// Backend/index.ts
import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import bodyParser from 'body-parser';
import { config } from 'dotenv';
import { authRoutes } from './src/routes/auth';
import { HotelBasicDataRoutes } from './src/routes/Hotels.basic-data';
import { HotelRoomsRoutes } from './src/routes/Hotels.rooms';
import { HotelPricingAvailabilityRoutes } from './src/routes/Hotels.pricing-availability';
import { HotelPriceModifiersRoutes } from './src/routes/Hotels.price-modifiers';
import { BookingRoutes } from './src/routes/Hotel.booking';
import { ReviewRoute } from './src/routes/Hotel.user-reviews';
import { ProfileRoute } from './src/routes/profile';
import { authMiddleware } from './src/middleware/authMiddleware';
import { HotelMediaRoute } from './src/routes/Hotel.media';
import { HotelPostRoute } from './src/routes/Hotel.posts';
import { VideoRoute } from './src/routes/Content.videos';
import { complaintsRoutes } from './src/routes/Client.complaints';
import { InvitationRoutes } from './src/routes/invitations';
import { PaymentRoutes } from './src/routes/payment.routes';
import { bookingRoutes } from './src/routes/bookings';
import hotelAuthRoutes from './src/routes/hotelAuth';
import { TourismRoutes } from './src/routes/Tourism';
import { PartnerRoutes, TeamRoutes } from './src/routes/partner';
import { globalRateLimit } from './src/middleware/rateLimit';
import { startBookingMaintenance } from './src/jobs/bookingMaintenance';

config();

const app = express();
const port = process.env.PORT || 8000;
const isProduction = process.env.NODE_ENV === 'production';

// Behind a load balancer, so req.ip reflects the client rather than the proxy.
// Rate limiting keys on it.
app.set('trust proxy', 1);

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
// helmet, morgan and cookie-parser were installed but never mounted.
app.use(
  helmet({
    // The API serves JSON; the one HTML response (email verification) is
    // self-contained and inlines its styles.
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);

// An explicit allowlist in production; `cors()` with no options reflected any
// origin, which combined with cookie auth is a CSRF footgun.
const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Mobile apps and server-to-server calls send no Origin header.
      if (!origin) return callback(null, true);
      if (!isProduction || allowedOrigins.length === 0) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error(`Origin ${origin} is not allowed`));
    },
    credentials: true,
  }),
);

app.use(morgan(isProduction ? 'combined' : 'dev'));
app.use(cookieParser());
// Cap the body size; the default is unbounded enough to be a cheap DoS.
app.use(bodyParser.json({ limit: '1mb' }));
app.use(bodyParser.urlencoded({ extended: true, limit: '1mb' }));
app.use(globalRateLimit);

// Health check
app.get('/health', (req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development',
    flutterwaveConfigured: !!(process.env.FLW_PUBLIC_KEY && process.env.FLW_SECRET_KEY),
    // Without this, webhooks are rejected and bookings never auto-confirm.
    webhookConfigured: !!process.env.FLW_SECRET_HASH,
    emailConfigured: !!process.env.FROM_EMAIL,
    mailjetConfigured: !!(process.env.Node_MailJet_APIKEY_PUBLIC && process.env.Node_MailJet_APIKEY_PRIVATE),
    aiConfigured: !!process.env.ANTHROPIC_API_KEY,
  });
});

// Routes
app.get('/api/v1/test', (req: Request, res: Response) => {
  res.json({ message: 'Welcome to Via Travels API' });
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/hotel-auth', hotelAuthRoutes);
app.use('/api/v1/profile', ProfileRoute);
app.use('/api/v1/hotels', HotelBasicDataRoutes);
app.use('/api/v1/hotels/rooms', HotelRoomsRoutes);
app.use('/api/v1/hotels/availability', HotelPricingAvailabilityRoutes);
app.use('/api/v1/hotels/discounts', HotelPriceModifiersRoutes);
app.use('/api/v1/hotels/booking', BookingRoutes);
app.use('/api/v1/hotels/reviews', ReviewRoute);
app.use('/api/v1/hotels/Media', HotelMediaRoute);
app.use('/api/v1/hotels/posts', HotelPostRoute);
app.use('/api/v1/content/videos', VideoRoute);
app.use('/api/v1/complaints', authMiddleware, complaintsRoutes);
app.use('/api/v1/invitation', authMiddleware, InvitationRoutes);

// Payment routes
app.use('/api/v1/payment', PaymentRoutes);

// User bookings routes
app.use('/api/v1/my-bookings', bookingRoutes);
app.use('/api/v1/tourism', TourismRoutes);

// Dashboard
app.use('/api/v1/partner', PartnerRoutes);
app.use('/api/v1/team', TeamRoutes);

// Unknown route — JSON, so mobile clients get a parseable body.
app.use((req: Request, res: Response) => {
  res.status(404).json({ status: 'error', message: `No route for ${req.method} ${req.path}` });
});

// Error handling middleware
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(err?.status || 500).json({
    status: 'error',
    message: 'Internal server error',
    // Never leak internals in production.
    error: isProduction ? undefined : err?.message,
  });
});

app.listen(port, () => {
  console.log(`[server]: Server is running at http://localhost:${port}`);
  console.log(`📧 Email service: ${process.env.FROM_EMAIL || '❌ NOT CONFIGURED'}`);
  console.log(`🔑 Mailjet Keys: ${process.env.Node_MailJet_APIKEY_PUBLIC ? '✅ Configured' : '❌ Missing'}`);
  console.log(`💳 Flutterwave: ${process.env.FLW_PUBLIC_KEY ? '✅ Configured' : '❌ Missing'}`);
  console.log(
    `🪝 Webhook secret: ${process.env.FLW_SECRET_HASH ? '✅ Configured' : '❌ Missing — payments will NOT auto-confirm'}`,
  );
  console.log(`🤖 Anthropic: ${process.env.ANTHROPIC_API_KEY ? '✅ Configured' : '❌ Missing'}`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);

  // Expires stale holds and completes past stays. Previously this ran inline on
  // every request, which was both slow and (because release was not idempotent)
  // the cause of unbounded inventory inflation.
  startBookingMaintenance();
  console.log('🧹 Booking maintenance scheduled');
});

"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
// Backend/index.ts
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const morgan_1 = __importDefault(require("morgan"));
const cookie_parser_1 = __importDefault(require("cookie-parser"));
const body_parser_1 = __importDefault(require("body-parser"));
const dotenv_1 = require("dotenv");
const auth_1 = require("./src/routes/auth");
const Hotels_basic_data_1 = require("./src/routes/Hotels.basic-data");
const Hotels_rooms_1 = require("./src/routes/Hotels.rooms");
const Hotels_pricing_availability_1 = require("./src/routes/Hotels.pricing-availability");
const Hotels_price_modifiers_1 = require("./src/routes/Hotels.price-modifiers");
const Hotel_booking_1 = require("./src/routes/Hotel.booking");
const Hotel_user_reviews_1 = require("./src/routes/Hotel.user-reviews");
const profile_1 = require("./src/routes/profile");
const authMiddleware_1 = require("./src/middleware/authMiddleware");
const Hotel_media_1 = require("./src/routes/Hotel.media");
const Hotel_posts_1 = require("./src/routes/Hotel.posts");
const Content_videos_1 = require("./src/routes/Content.videos");
const Client_complaints_1 = require("./src/routes/Client.complaints");
const invitations_1 = require("./src/routes/invitations");
const payment_routes_1 = require("./src/routes/payment.routes");
const bookings_1 = require("./src/routes/bookings");
const hotelAuth_1 = __importDefault(require("./src/routes/hotelAuth"));
const Tourism_1 = require("./src/routes/Tourism");
const partner_1 = require("./src/routes/partner");
const rateLimit_1 = require("./src/middleware/rateLimit");
const bookingMaintenance_1 = require("./src/jobs/bookingMaintenance");
(0, dotenv_1.config)();
const app = (0, express_1.default)();
const port = process.env.PORT || 8000;
const isProduction = process.env.NODE_ENV === 'production';
// Behind a load balancer, so req.ip reflects the client rather than the proxy.
// Rate limiting keys on it.
app.set('trust proxy', 1);
// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
// helmet, morgan and cookie-parser were installed but never mounted.
app.use((0, helmet_1.default)({
    // The API serves JSON; the one HTML response (email verification) is
    // self-contained and inlines its styles.
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
// An explicit allowlist in production; `cors()` with no options reflected any
// origin, which combined with cookie auth is a CSRF footgun.
const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
app.use((0, cors_1.default)({
    origin: (origin, callback) => {
        // Mobile apps and server-to-server calls send no Origin header.
        if (!origin)
            return callback(null, true);
        if (!isProduction || allowedOrigins.length === 0)
            return callback(null, true);
        if (allowedOrigins.includes(origin))
            return callback(null, true);
        return callback(new Error(`Origin ${origin} is not allowed`));
    },
    credentials: true,
}));
app.use((0, morgan_1.default)(isProduction ? 'combined' : 'dev'));
app.use((0, cookie_parser_1.default)());
// Cap the body size; the default is unbounded enough to be a cheap DoS.
app.use(body_parser_1.default.json({ limit: '1mb' }));
app.use(body_parser_1.default.urlencoded({ extended: true, limit: '1mb' }));
app.use(rateLimit_1.globalRateLimit);
// Health check
app.get('/health', (req, res) => {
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
app.get('/api/v1/test', (req, res) => {
    res.json({ message: 'Welcome to Via Travels API' });
});
app.use('/api/v1/auth', auth_1.authRoutes);
app.use('/api/v1/hotel-auth', hotelAuth_1.default);
app.use('/api/v1/profile', profile_1.ProfileRoute);
app.use('/api/v1/hotels', Hotels_basic_data_1.HotelBasicDataRoutes);
app.use('/api/v1/hotels/rooms', Hotels_rooms_1.HotelRoomsRoutes);
app.use('/api/v1/hotels/availability', Hotels_pricing_availability_1.HotelPricingAvailabilityRoutes);
app.use('/api/v1/hotels/discounts', Hotels_price_modifiers_1.HotelPriceModifiersRoutes);
app.use('/api/v1/hotels/booking', Hotel_booking_1.BookingRoutes);
app.use('/api/v1/hotels/reviews', Hotel_user_reviews_1.ReviewRoute);
app.use('/api/v1/hotels/Media', Hotel_media_1.HotelMediaRoute);
app.use('/api/v1/hotels/posts', Hotel_posts_1.HotelPostRoute);
app.use('/api/v1/content/videos', Content_videos_1.VideoRoute);
app.use('/api/v1/complaints', authMiddleware_1.authMiddleware, Client_complaints_1.complaintsRoutes);
app.use('/api/v1/invitation', authMiddleware_1.authMiddleware, invitations_1.InvitationRoutes);
// Payment routes
app.use('/api/v1/payment', payment_routes_1.PaymentRoutes);
// User bookings routes
app.use('/api/v1/my-bookings', bookings_1.bookingRoutes);
app.use('/api/v1/tourism', Tourism_1.TourismRoutes);
// Dashboard
app.use('/api/v1/partner', partner_1.PartnerRoutes);
app.use('/api/v1/team', partner_1.TeamRoutes);
// Unknown route — JSON, so mobile clients get a parseable body.
app.use((req, res) => {
    res.status(404).json({ status: 'error', message: `No route for ${req.method} ${req.path}` });
});
// Error handling middleware
app.use((err, req, res, _next) => {
    console.error('Unhandled error:', err);
    res.status((err === null || err === void 0 ? void 0 : err.status) || 500).json({
        status: 'error',
        message: 'Internal server error',
        // Never leak internals in production.
        error: isProduction ? undefined : err === null || err === void 0 ? void 0 : err.message,
    });
});
app.listen(port, () => {
    console.log(`[server]: Server is running at http://localhost:${port}`);
    console.log(`📧 Email service: ${process.env.FROM_EMAIL || '❌ NOT CONFIGURED'}`);
    console.log(`🔑 Mailjet Keys: ${process.env.Node_MailJet_APIKEY_PUBLIC ? '✅ Configured' : '❌ Missing'}`);
    console.log(`💳 Flutterwave: ${process.env.FLW_PUBLIC_KEY ? '✅ Configured' : '❌ Missing'}`);
    console.log(`🪝 Webhook secret: ${process.env.FLW_SECRET_HASH ? '✅ Configured' : '❌ Missing — payments will NOT auto-confirm'}`);
    console.log(`🤖 Anthropic: ${process.env.ANTHROPIC_API_KEY ? '✅ Configured' : '❌ Missing'}`);
    console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
    // Expires stale holds and completes past stays. Previously this ran inline on
    // every request, which was both slow and (because release was not idempotent)
    // the cause of unbounded inventory inflation.
    (0, bookingMaintenance_1.startBookingMaintenance)();
    console.log('🧹 Booking maintenance scheduled');
});

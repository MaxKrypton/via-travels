import {
  pgTable,
  text,
  uuid,
  varchar,
  timestamp,
  boolean,
  date,
  integer,
  time,
  decimal,
  jsonb,
  interval,
  inet,
  pgEnum,
  index,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";

// Enums
export const hotelStatus = pgEnum("hotel_status", ["active", "inactive"]);
export const paymentOptions = pgEnum('payment_options', ["Visa", "MasterCard", "Momo", "Irembo"]);
export const Roles = pgEnum('roles', ["customer","hotel-manager", "via-admin"]);

export const mediaType = pgEnum('media_type', ['photo', 'video']);
export const mediaTypeCategories = pgEnum('media_type_categories', ['landscape', 'portrait', 'profile', 'room', 'gallery', 'sponsored', 'virtualTours']);
export const paymentStatus = pgEnum("payment_status", ["pending", "completed", "failed", "cancelled"]);

// Lifecycle of a booking, independent of how its payment went. `payment_status`
// answers "did the money arrive"; this answers "does the guest have a room".
export const bookingStatus = pgEnum("booking_status", [
  "pending_payment", // inventory is held, awaiting funds
  "confirmed",       // paid and guaranteed
  "cancelled",       // cancelled by guest or hotel
  "expired",         // payment window elapsed, inventory released
  "completed",       // checkout date passed on a confirmed booking
]);

// What a single line on a booking refers to. `room` is a hotel room-night;
// `tourism_entry` is a permit, activity, or transfer from tourism_entries.
// Having both on one booking is what lets an itinerary check out as one basket.
export const bookingItemType = pgEnum("booking_item_type", ["room", "tourism_entry"]);

// userTable & Profiles
export const userTable = pgTable('user_table', {
  id: uuid('id').defaultRandom().primaryKey(),
  username: varchar('username', { length: 50 }).notNull().unique(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  password: text('password'),
  auth_provider: varchar('auth_provider', { length: 20 }).default('email'),
  email_verified: boolean('email_verified').default(false),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

export const userRolesTable = pgTable('user_roles_table', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => userTable.id, { onDelete: 'cascade' }).notNull(),
  roles: Roles('roles').default("customer").notNull(),
  created_at: timestamp('created_at').defaultNow().notNull()
});

export const userProfiles = pgTable('user_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => userTable.id, { onDelete: 'cascade' }).notNull(),
  first_name: varchar('first_name', { length: 50 }),
  last_name: varchar('last_name', { length: 50 }),
  phone_number: varchar('phone_number', { length: 20 }),
  date_of_birth: date('date_of_birth'),
  avatar_url: text('avatar_url'),
  preferred_language: varchar('preferred_language', { length: 10 }).default('en'),
  preferred_currency: varchar('preferred_currency', { length: 3 }).default('USD'),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

export const otpTable = pgTable("OTP", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: varchar("email", { length: 255 }).notNull(),
  code: varchar("code", { length: 6 }).notNull(), // 6-digit OTP code
  expires_at: timestamp("expires_at").notNull(), // Expiration time
  verified: boolean("verified").notNull().default(false),
  created_at: timestamp("created_at").defaultNow().notNull(),
})

// Core hotel information
export const hotels = pgTable('hotels', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  short_description: text('short_description'),
  long_description: text('long_description'),
  star_rating: decimal('star_rating').notNull(),
  property_type: varchar('property_type', { length: 50 }).notNull(),
  built_year: integer('built_year'),
  last_renovation_year: integer('last_renovation_year'),
  category: varchar('chain_affiliation', { length: 100 }),
  // Hotel Location
  street_address: text('street_address').notNull(),
  city: varchar('city', { length: 100 }).notNull(),
  state: varchar('state', { length: 100 }).notNull(),
  province: varchar('province', { length: 100 }),
  country: varchar('country', { length: 100 }).notNull(),
  postal_code: varchar('postal_code', { length: 20 }),
  latitude: decimal('latitude', { precision: 10, scale: 7 }),
  longitude: decimal('longitude', { precision: 10, scale: 7 }),
  map_url: text('map_url'),
  // Banking data
  account_bank: varchar('account_bank'),
  account_number: varchar('account_number'),
  bank_name: varchar('bank_name'),
  subaccount_id: varchar('subaccount_id'),
  business_mobile: varchar('business_mobile'),
  business_email: varchar('business_email'),
  business_contact: varchar('business_contact'),
  business_contact_mobile: varchar('business_contact_mobile'),
  //hotel services
  total_rooms: integer('total_rooms').notNull(),
  cancellation_policy: text('cancellation_policy'),
  payment_options: paymentOptions('payment_options').array(),
  menu_download_url: text('menu_download_url'),
  sponsored: boolean('sponsored').default(false),
  // Commission Via retains on each booking, as a percentage of the item
  // subtotal. Negotiated per property; falls back to DEFAULT_COMMISSION_RATE.
  commission_rate: decimal('commission_rate', { precision: 5, scale: 2 }),
  status: hotelStatus('hotel_status').default('active').notNull(),
  // Hotel management
  management_email: varchar("management_email"),
  management_name: varchar("management_name"),
  // Hotel authentication - password for direct hotel login
  access_password: text('access_password'), // Hashed password for hotel login
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

export const hotelManagement = pgTable('hotel_management', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => userTable.id, { onDelete: 'cascade' }).notNull(),
  hotel_id: uuid('hotel_id').references(() => hotels.id, { onDelete: 'cascade' }).notNull()
});

// Hotel media with enhanced categorization
export const hotelMedia = pgTable('hotel_media', {
  id: uuid('id').defaultRandom().primaryKey(),
  hotel_id: uuid('hotel_id').references(() => hotels.id, { onDelete: 'cascade' }).notNull(),
  media_type: mediaType('media_type').notNull(),
  media_category: mediaTypeCategories('media_type_categories').notNull(),
  url: varchar('media_url').notNull(),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

export const hotelPosts = pgTable('hotel_posts', {
  id: uuid('id').defaultRandom().primaryKey(),
  hotel_id: uuid('hotel_id').references(() => hotels.id, { onDelete: 'cascade' }).notNull(),
  caption: varchar('caption').notNull(),
  postDescription: varchar('postDescription').notNull(),
  url: varchar('media_url').notNull(),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

// Room types
export const room = pgTable('room', {
  id: uuid('id').defaultRandom().primaryKey(),
  hotel_id: uuid('hotel_id').references(() => hotels.id, { onDelete: 'cascade' }).notNull(),
  type: varchar('type').notNull(),
  description: text('description'),
  max_occupancy: integer('max_occupancy').notNull(),
  num_beds: integer('num_beds').notNull(),
  room_size: decimal('room_size', { precision: 10, scale: 2 }),
  total_inventory: integer('total_inventory').default(1).notNull(),
  available_inventory: integer('available_inventory').notNull(),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

// Room pricing
export const roomPricing = pgTable('room_pricing', {
  id: uuid('id').defaultRandom().primaryKey(),
  roomTypeId: uuid('roomTypeId').references(() => room.id, { onDelete: 'cascade' }).notNull(),
  roomFee: decimal('room_fee', { precision: 10, scale: 2 }).notNull(),
  serviceFee: decimal('service_fee', { precision: 10, scale: 2 }).notNull(),
  currency: varchar('currency', { length: 3 }).default('USD').notNull(),
  tax_percentage: decimal('tax_percentage', { precision: 5, scale: 2 }).notNull(),
  child_policy: text('child_policy'),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

// Room availability tracking
export const roomAvailability = pgTable('room_availability', {
  id: uuid('id').defaultRandom().primaryKey(),
  roomTypeId: uuid('roomTypeId').references(() => room.id, { onDelete: 'cascade' }).notNull(),
  available: boolean('available').default(true).notNull(),
  date: timestamp('date').defaultNow().notNull(),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

// Price modifiers (seasonal rates, special offers)
export const priceModifiers = pgTable('price_modifiers', {
  id: uuid('id').defaultRandom().primaryKey(),
  roomTypeId: uuid('roomTypeId').references(() => room.id, { onDelete: 'cascade' }).notNull(),
  percentage: decimal('percentage', { precision: 5, scale: 2 }).notNull(),
  start_date: timestamp('start_date').notNull(),
  end_date: timestamp('end_date').notNull(),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

// Bookings
export const bookings = pgTable('bookings', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => userTable.id).notNull(),
  // Null for itinerary baskets that contain no hotel stay (permits/activities
  // only). Room items carry their own hotel via the room they reference.
  hotel_id: uuid('hotel_id').references(() => hotels.id),
  check_in_date: timestamp('check_in_date').notNull(),
  check_out_date: timestamp('check_out_date').notNull(),
  // Authoritative, server-computed. Never accepted from a client.
  total_price: decimal('total_price', { precision: 12, scale: 2 }).notNull(),
  subtotal: decimal('subtotal', { precision: 12, scale: 2 }),
  tax_total: decimal('tax_total', { precision: 12, scale: 2 }),
  service_fee_total: decimal('service_fee_total', { precision: 12, scale: 2 }),
  commission_total: decimal('commission_total', { precision: 12, scale: 2 }),
  currency: varchar('currency', { length: 3 }).default('USD').notNull(),
  tx_ref: varchar('tx_ref'),
  payment_status: paymentStatus('payment_status').default("pending").notNull(),
  status: bookingStatus('status').default('pending_payment').notNull(),
  // When the inventory hold lapses if payment has not landed.
  hold_expires_at: timestamp('hold_expires_at'),
  // Set once inventory has been returned, so release is never applied twice.
  inventory_released_at: timestamp('inventory_released_at'),
  confirmed_at: timestamp('confirmed_at'),
  // Set when an itinerary was checked out as a basket.
  itinerary_id: uuid('itinerary_id'),
  cancelled: boolean('cancelled_booking').default(false),
  cancellation_timestamp: timestamp('cancellation_timestamp'),
  cancellation_reason: text('cancellation_reason'),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
}, (table) => [
  index('bookings_user_idx').on(table.user_id),
  uniqueIndex('bookings_tx_ref_idx').on(table.tx_ref),
  // Drives the expiry sweeper.
  index('bookings_hold_expiry_idx').on(table.status, table.hold_expires_at),
]);

/**
 * Superseded by `bookingItems`. Retained so existing rows survive the migration
 * and can be reconciled; no new code writes here.
 * @deprecated
 */
export const bookingRoomTypes = pgTable('booking_room_types', {
  id: uuid('id').defaultRandom().primaryKey(),
  booking_id: uuid('booking_id').references(() => bookings.id).notNull(),
  roomTypeId: uuid('roomTypeId').references(() => room.id).notNull(),
  num_rooms: integer('num_rooms').notNull(),
  num_guests: integer('num_guests').notNull()
});

/**
 * One line per thing being bought. A hotel stay is one row per room type; an
 * itinerary basket adds rows for permits, activities and transfers alongside.
 * Every money column is written by the server-side pricing engine.
 */
export const bookingItems = pgTable('booking_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  booking_id: uuid('booking_id').references(() => bookings.id, { onDelete: 'cascade' }).notNull(),
  item_type: bookingItemType('item_type').notNull(),

  // Exactly one of these is set, according to item_type.
  room_id: uuid('room_id').references(() => room.id),
  tourism_entry_id: uuid('tourism_entry_id').references(() => tourismEntries.id),

  // Denormalised so a booking still reads correctly after a room is renamed or
  // a tourism entry is repriced. A receipt must not change retroactively.
  description: varchar('description', { length: 255 }).notNull(),
  supplier_hotel_id: uuid('supplier_hotel_id').references(() => hotels.id),

  // Nights for a room; the activity date window for a tourism entry.
  start_date: timestamp('start_date').notNull(),
  end_date: timestamp('end_date').notNull(),
  quantity: integer('quantity').notNull(),   // rooms, or permits/seats
  num_guests: integer('num_guests').notNull(),
  units: integer('units').notNull(),         // nights for a room, else 1

  unit_price: decimal('unit_price', { precision: 12, scale: 2 }).notNull(),
  subtotal: decimal('subtotal', { precision: 12, scale: 2 }).notNull(),
  service_fee: decimal('service_fee', { precision: 12, scale: 2 }).default('0').notNull(),
  tax: decimal('tax', { precision: 12, scale: 2 }).default('0').notNull(),
  discount: decimal('discount', { precision: 12, scale: 2 }).default('0').notNull(),
  total: decimal('total', { precision: 12, scale: 2 }).notNull(),
  // What Via retains from this line.
  commission: decimal('commission', { precision: 12, scale: 2 }).default('0').notNull(),
  currency: varchar('currency', { length: 3 }).notNull(),

  created_at: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('booking_items_booking_idx').on(table.booking_id),
  index('booking_items_room_idx').on(table.room_id),
]);

/**
 * Per-room, per-night reservation counts. This is the fix for the single global
 * `room.available_inventory` counter, which had no notion of dates: a booking
 * for next December made a room unavailable today, and releasing inventory was
 * not idempotent.
 *
 * A night is available when `units_reserved < room.total_inventory`. Rows are
 * created lazily on first reservation; a missing row means zero reserved.
 */
export const roomDateInventory = pgTable('room_date_inventory', {
  room_id: uuid('room_id').references(() => room.id, { onDelete: 'cascade' }).notNull(),
  // The night being occupied (the check-out date itself is never occupied).
  date: date('date').notNull(),
  units_reserved: integer('units_reserved').default(0).notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.room_id, table.date] }),
  index('room_date_inventory_date_idx').on(table.date),
]);

/**
 * Every webhook delivery and verification result, keyed so a repeated delivery
 * is a no-op. Flutterwave retries; without this, a retry could double-confirm
 * or double-credit.
 */
export const paymentEvents = pgTable('payment_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  // Provider's event identity. Unique — this is the idempotency guarantee.
  event_key: varchar('event_key', { length: 255 }).notNull(),
  provider: varchar('provider', { length: 30 }).default('flutterwave').notNull(),
  event_type: varchar('event_type', { length: 60 }),
  tx_ref: varchar('tx_ref', { length: 255 }),
  booking_id: uuid('booking_id').references(() => bookings.id),
  amount: decimal('amount', { precision: 12, scale: 2 }),
  currency: varchar('currency', { length: 3 }),
  status: varchar('status', { length: 40 }),
  // Full provider payload, for dispute resolution.
  payload: jsonb('payload'),
  processed_at: timestamp('processed_at'),
  processing_error: text('processing_error'),
  created_at: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  uniqueIndex('payment_events_event_key_idx').on(table.event_key),
  index('payment_events_tx_ref_idx').on(table.tx_ref),
]);

/**
 * What Via earned and what each supplier is owed, per confirmed booking line.
 * Without this there is no way to reconcile Flutterwave settlements against
 * what the platform believes it is due.
 */
export const commissionLedger = pgTable('commission_ledger', {
  id: uuid('id').defaultRandom().primaryKey(),
  booking_id: uuid('booking_id').references(() => bookings.id).notNull(),
  booking_item_id: uuid('booking_item_id').references(() => bookingItems.id, { onDelete: 'cascade' }),
  hotel_id: uuid('hotel_id').references(() => hotels.id),
  gross_amount: decimal('gross_amount', { precision: 12, scale: 2 }).notNull(),
  commission_rate: decimal('commission_rate', { precision: 5, scale: 2 }).notNull(),
  commission_amount: decimal('commission_amount', { precision: 12, scale: 2 }).notNull(),
  supplier_payout: decimal('supplier_payout', { precision: 12, scale: 2 }).notNull(),
  currency: varchar('currency', { length: 3 }).notNull(),
  // 'accrued' when the booking confirms, 'settled' once the payout clears.
  state: varchar('state', { length: 20 }).default('accrued').notNull(),
  settled_at: timestamp('settled_at'),
  created_at: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('commission_ledger_booking_idx').on(table.booking_id),
  index('commission_ledger_hotel_idx').on(table.hotel_id),
]);

/**
 * Server-side FX. Replaces the two disagreeing hardcoded rates (1470 in the
 * app, 1300 in the itinerary generator). One row per currency pair; the app
 * reads rates from the API rather than shipping its own.
 */
export const fxRates = pgTable('fx_rates', {
  id: uuid('id').defaultRandom().primaryKey(),
  base_currency: varchar('base_currency', { length: 3 }).notNull(),
  quote_currency: varchar('quote_currency', { length: 3 }).notNull(),
  rate: decimal('rate', { precision: 18, scale: 8 }).notNull(),
  source: varchar('source', { length: 40 }).default('manual').notNull(),
  fetched_at: timestamp('fetched_at').defaultNow().notNull(),
}, (table) => [
  uniqueIndex('fx_rates_pair_idx').on(table.base_currency, table.quote_currency),
]);


// Reviews
export const reviews = pgTable('reviews', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => userTable.id).notNull(),
  hotel_id: uuid('hotel_id').references(() => hotels.id).notNull(),
  rating: decimal('rating').notNull(),
  mediaUrl: text('media_url'),
  review_text: text('review_text'),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

/*
// Destinations
export const destinations = pgTable('destinations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  description: text('description'),
  cover_image_url: text('cover_image_url'),
  location_data: text('location_data'),
  featured: boolean('featured').default(false),
  display_order: integer('display_order'),
  season_recommendations: text('season_recommendations').array(),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

*/

// Content Discovery
export const videos = pgTable('videos', {
  id: uuid('id').defaultRandom().primaryKey(),
  hotel_id: uuid('hotel_id').references(() => hotels.id).notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  video_url: text('video_url').notNull(),
  thumbnail_url: text('thumbnail_url'),
  view_count: integer('view_count').default(0),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

export const videoLikes = pgTable('video_likes', {
  id: uuid('id').defaultRandom().primaryKey(),
  video_id: uuid('video_id').references(() => videos.id, { onDelete: 'cascade' }).notNull(),
  user_id: uuid('user_id').references(() => userTable.id, { onDelete: 'cascade' }).notNull(),
  created_at: timestamp('created_at').defaultNow().notNull()
});

export const videoSaves = pgTable('video_saves', {
  id: uuid('id').defaultRandom().primaryKey(),
  video_id: uuid('video_id').references(() => videos.id, { onDelete: 'cascade' }).notNull(),
  user_id: uuid('user_id').references(() => userTable.id, { onDelete: 'cascade' }).notNull(),
  created_at: timestamp('created_at').defaultNow().notNull()
});

// Algorithm-based but can be added manually
/*
export const deals = pgTable('deals', {
  id: uuid('id').defaultRandom().primaryKey(),
  hotel_id: uuid('hotel_id').references(() => hotels.id).notNull(),
  destination_id: uuid('destination_id').references(() => destinations.id).notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  description: text('description'),
  original_price: decimal('original_price', { precision: 10, scale: 2 }).notNull(),
  discounted_price: decimal('discounted_price', { precision: 10, scale: 2 }).notNull(),
  discount_percentage: decimal('discount_percentage', { precision: 5, scale: 2 }).notNull(),
  valid_from: date('valid_from').notNull(),
  valid_to: date('valid_to').notNull(),
  terms_conditions: text('terms_conditions'),
  available_inventory: integer('available_inventory').notNull(),
  booking_count: integer('booking_count').default(0),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

// Location-Based
export const recommendedPlaces = pgTable('recommended_places', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  place_type: varchar('place_type', { length: 50 }).notNull(),
  reference_id: uuid('reference_id').notNull(),
  recommendation_reason: text('recommendation_reason'),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});
*/

// User Engagement
export const wishlists = pgTable('wishlists', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => userTable.id).notNull(),
  hotel_id: uuid('hotel_id').references(() => hotels.id).notNull(),
  notes: text('notes'),
  created_at: timestamp('created_at').defaultNow().notNull()
});

// Notifications
export const notifications = pgTable('notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').references(() => userTable.id).notNull(),
  type: varchar('type', { length: 50 }).notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  message: text('message').notNull(),
  read: boolean('read').default(false),
  expiry_date: timestamp('expiry_date'),
  created_at: timestamp('created_at').defaultNow().notNull()
});

/*
// Support System
export const helpArticles = pgTable('help_articles', {
  id: uuid('id').defaultRandom().primaryKey(),
  category: varchar('category', { length: 100 }).notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  content: text('content').notNull(),
  view_count: integer('view_count').default(0),
  related_articles: uuid('related_articles').array(),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});
*/


export const tourismCategories = pgEnum('tourism_category', [
  'accommodation', 'attraction', 'activity', 'transport', 'permit'
]);

export const tourismEntries = pgTable('tourism_entries', {
  id: uuid('id').defaultRandom().primaryKey(),
  category: tourismCategories('category').notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  description: text('description'),
  location: varchar('location', { length: 255 }),
  priceRWF: integer('price_rwf').default(0),
  priceUSD: integer('price_usd').default(0),
  pricingDetails: jsonb('pricing_details'),   // <-- add this line
  tags: text('tags').array(),
  bookingContact: varchar('booking_contact', { length: 100 }),
  lastVerified: timestamp('last_verified').defaultNow(),
  createdBy: uuid('created_by').references(() => userTable.id),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

/** What a cafe, restaurant or activity adds about itself. One row per place, made when first needed. */
export const placeDetails = pgTable('place_details', {
  entry_id: uuid('entry_id').primaryKey().references(() => tourismEntries.id, { onDelete: 'cascade' }),
  hours: jsonb('hours').$type<(string | null)[] | null>(),
  menu: jsonb('menu').$type<{ name: string; priceRwf: number }[]>(),
  photos: text('photos').array(),
  instagram: varchar('instagram', { length: 60 }),
  access_password: text('access_password'), // Hashed. Never send it out.
  updated_at: timestamp('updated_at').defaultNow().notNull(),
});

/** How often guests looked at a place, per day. Holds no information about the guests. */
export const placeStats = pgTable('place_stats', {
  entry_id: uuid('entry_id').references(() => tourismEntries.id, { onDelete: 'cascade' }).notNull(),
  day: date('day').notNull(),
  kind: varchar('kind', { length: 20 }).notNull(),
  count: integer('count').default(0).notNull(),
}, (table) => [primaryKey({ columns: [table.entry_id, table.day, table.kind] })]);

export const itineraries = pgTable('itineraries', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => userTable.id, { onDelete: 'cascade' }).notNull(),
  rawText: text('raw_text').notNull(),
  travelDates: varchar('travel_dates', { length: 100 }),
  budget: varchar('budget', { length: 50 }),
  groupSize: integer('group_size'),
  interests: text('interests').array(),
  durationDays: integer('duration_days'),
  rating: integer('rating'),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull()
});

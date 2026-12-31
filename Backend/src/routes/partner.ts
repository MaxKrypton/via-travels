// Everything the dashboard needs that guests must not reach.
// /partner is for hotels and places about themselves, /team is for Via staff.
import { NextFunction, Request, Response, Router } from 'express';
import bcrypt from 'bcrypt';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { authMiddleware } from '../middleware/authMiddleware';
import contentAwareImageMiddleware from '../middleware/contentAwareImageMiddleware';
import { hotelAuthMiddleware } from '../middleware/hotelAuthMiddleware';
import { handle, partnerOnly, placeOrTeam } from '../middleware/partnerAuth';
import { authRateLimit, rateLimit } from '../middleware/rateLimit';
import { rolesAndPermissions } from '../middleware/RolesAndPermissions';
import fileUpload from '../repository/File.upload';
import { getAllBookings, getHotelSummary, getTeamOverview } from '../repository/HotelReports';
import { parsePlaceUpdate, placeRepository } from '../repository/Places';
import { sendComplainsEmail } from '../repository/sendEmails';
import {
  MIN_PASSWORD_LENGTH, createPartnerToken, findPartner, generatePassword, partnerCode,
  setPartnerPassword, signInPartner, type Partner,
} from '../services/partnerAccess';
import { database } from '../utils/config/database';
import { upload } from '../utils/config/multer';
import { hotelMedia, hotelPosts, hotels, placeDetails, reviews, room, tourismEntries, userTable, videos } from '../utils/config/schema';

const flw = new (require('flutterwave-node-v3'))(process.env.FLW_PUBLIC_KEY, process.env.FLW_SECRET_KEY);

const MAX_PHOTOS = 12;
// Support messages are sent as an HTML email.
const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`);
const toDays = (value: unknown) => Math.min(365, Math.max(7, Math.trunc(Number(value)) || 30));
const describe = (partner: Partner) => ({
  kind: partner.kind, id: partner.id, name: partner.name, code: partnerCode(partner.id),
});

// ---------------------------------------------------------------- partners

export const PartnerRoutes = Router();

PartnerRoutes.post(
  '/login',
  (req: Request, _res: Response, next: NextFunction) => {
    // The limit counts attempts per partner, so it needs the code where it looks for an email.
    req.body.hotel_id = req.body?.code;
    next();
  },
  authRateLimit,
  handle(async (req, res) => {
    const partner = await signInPartner(String(req.body.code ?? ''), String(req.body.password ?? ''));
    if (!partner) return res.status(401).json({ message: 'That code and password do not match. Ask the Via team if you need a new password.' });
    return res.json({ data: { token: createPartnerToken(partner), partner: describe(partner) } });
  }),
);

PartnerRoutes.get('/me', partnerOnly, handle(async (req, res) => res.json({ data: describe(req.partner!) })));

PartnerRoutes.patch(
  '/password',
  partnerOnly,
  authRateLimit,
  handle(async (req, res) => {
    const { current, next } = req.body ?? {};
    if (!(await bcrypt.compare(String(current ?? ''), req.partner!.passwordHash!))) {
      return res.status(400).json({ message: 'Your current password is not correct' });
    }
    if (String(next ?? '').length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ message: `Use at least ${MIN_PASSWORD_LENGTH} characters` });
    }
    const partner = await setPartnerPassword(req.partner!, String(next));
    return res.json({ message: 'Password changed. Other devices were signed out.', data: { token: createPartnerToken(partner) } });
  }),
);

PartnerRoutes.post(
  '/support',
  partnerOnly,
  rateLimit('support', { windowMs: 60 * 60_000, max: 10 }),
  handle(async (req, res) => {
    const message = String(req.body?.message ?? '').trim().slice(0, 4000);
    const contact = String(req.body?.contact ?? '').trim().slice(0, 100);
    if (!message || !contact) return res.status(400).json({ message: 'Write a message and how we can reach you' });
    const partner = req.partner!;
    try {
      await sendComplainsEmail({
        firstname: escapeHtml(partner.name),
        complainerEmail: escapeHtml(contact),
        hotelName: `${escapeHtml(partner.name)} (${partnerCode(partner.id)})`,
        subject: `Partner message from ${partner.name}`,
        message: escapeHtml(message),
      });
    } catch {
      return res.status(502).json({ message: 'Your message could not be sent. Please call the Via team.' });
    }
    return res.json({ message: 'Sent. We will get back to you.' });
  }),
);

PartnerRoutes.get(
  '/hotels/:hotelId/summary',
  hotelAuthMiddleware,
  rolesAndPermissions.hotelManagerOrAdminPermitted,
  rolesAndPermissions.scopedToHotel,
  handle(async (req, res) => res.json({ data: await getHotelSummary(req.params.hotelId, toDays(req.query.days)) })),
);

const PHOTO_CATEGORIES = hotelMedia.media_category.enumValues;

PartnerRoutes.patch(
  '/media/:mediaId',
  hotelAuthMiddleware,
  rolesAndPermissions.hotelManagerOrAdminPermitted,
  rolesAndPermissions.scopedToRecord('mediaId', hotelMedia),
  handle(async (req, res) => {
    const category = req.body?.category;
    if (!PHOTO_CATEGORIES.includes(category)) return res.status(400).json({ message: 'Unknown category' });
    await database
      .update(hotelMedia)
      .set({ media_category: category, updated_at: new Date() })
      .where(eq(hotelMedia.id, req.params.mediaId));
    return res.json({ message: 'Saved' });
  }),
);

const sendPlace = async (req: Request, res: Response) => {
  const place = await placeRepository.get(req.params.placeId);
  if (!place) return res.status(404).json({ message: 'Place not found' });
  return res.json({ data: place });
};

PartnerRoutes.get('/places/:placeId', placeOrTeam, handle(sendPlace));

PartnerRoutes.get(
  '/places/:placeId/stats',
  placeOrTeam,
  handle(async (req, res) => res.json({ data: await placeRepository.getStats(req.params.placeId, toDays(req.query.days)) })),
);

PartnerRoutes.patch(
  '/places/:placeId',
  placeOrTeam,
  handle(async (req, res) => {
    let update;
    try {
      update = parsePlaceUpdate(req.body ?? {});
    } catch (error) {
      return res.status(400).json({ message: (error as Error).message });
    }
    return res.json({ message: 'Saved', data: await placeRepository.update(req.params.placeId, update) });
  }),
);

PartnerRoutes.post(
  '/places/:placeId/photos',
  placeOrTeam,
  upload.single('photo'),
  contentAwareImageMiddleware({ maxWidth: 1200, maxHeight: 1200, quality: 85 }),
  handle(async (req, res) => {
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file?.mimetype.startsWith('image/')) return res.status(400).json({ message: 'Choose a photo' });
    const place = await placeRepository.get(req.params.placeId);
    if (!place) return res.status(404).json({ message: 'Place not found' });
    const photos = place.photos ?? [];
    if (photos.length >= MAX_PHOTOS) return res.status(400).json({ message: `You can have up to ${MAX_PHOTOS} photos. Remove one first.` });
    const url = await fileUpload.uploadFileToS3(file);
    if (typeof url !== 'string') return res.status(502).json({ message: 'The photo could not be uploaded. Please try again.' });
    return res.status(201).json({ data: await placeRepository.setPhotos(place.id, [...photos, url]) });
  }),
);

PartnerRoutes.delete(
  '/places/:placeId/photos',
  placeOrTeam,
  handle(async (req, res) => {
    const place = await placeRepository.get(req.params.placeId);
    if (!place) return res.status(404).json({ message: 'Place not found' });
    const photos = (place.photos ?? []).filter((url: string) => url !== req.body?.url);
    return res.json({ data: await placeRepository.setPhotos(place.id, photos) });
  }),
);

// ---------------------------------------------------------------- Via team

export const TeamRoutes = Router();
TeamRoutes.use(authMiddleware, rolesAndPermissions.viaAdminOnly);

TeamRoutes.get('/overview', handle(async (req, res) => res.json({ data: await getTeamOverview(toDays(req.query.days)) })));

// Every picture and video in the app, newest first, with who it belongs to.
TeamRoutes.get('/media', handle(async (_req, res) => {
  const [photos, clips, posts, places] = await Promise.all([
    database
      .select({
        id: hotelMedia.id, url: hotelMedia.url, type: hotelMedia.media_type, category: hotelMedia.media_category,
        createdAt: hotelMedia.created_at, ownerId: hotels.id, owner: hotels.name,
      })
      .from(hotelMedia)
      .innerJoin(hotels, eq(hotelMedia.hotel_id, hotels.id)),
    database
      .select({
        id: videos.id, url: videos.video_url, cover: videos.thumbnail_url, title: videos.title, views: videos.view_count,
        createdAt: videos.created_at, ownerId: hotels.id, owner: hotels.name,
      })
      .from(videos)
      .innerJoin(hotels, eq(videos.hotel_id, hotels.id)),
    database
      .select({
        id: hotelPosts.id, url: hotelPosts.url, title: hotelPosts.caption, text: hotelPosts.postDescription,
        createdAt: hotelPosts.created_at, ownerId: hotels.id, owner: hotels.name,
      })
      .from(hotelPosts)
      .innerJoin(hotels, eq(hotelPosts.hotel_id, hotels.id)),
    database
      .select({ photos: placeDetails.photos, createdAt: placeDetails.updated_at, ownerId: tourismEntries.id, owner: tourismEntries.name })
      .from(placeDetails)
      .innerJoin(tourismEntries, eq(placeDetails.entry_id, tourismEntries.id)),
  ]);
  const items = [
    ...photos.map((item) => ({ ...item, kind: 'photo', ownerKind: 'hotel' })),
    ...clips.map((item) => ({ ...item, type: 'video', kind: 'video', ownerKind: 'hotel' })),
    ...posts.map((item) => ({ ...item, type: 'photo', kind: 'post', ownerKind: 'hotel' })),
    ...places.flatMap(({ photos: urls, ...item }) =>
      (urls ?? []).map((url) => ({ ...item, id: url, url, type: 'photo', kind: 'place', ownerKind: 'place' })),
    ),
  ];
  return res.json({ data: items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()) });
}));

TeamRoutes.get('/reviews', handle(async (_req, res) => {
  const rows = await database
    .select({
      reviewId: reviews.id, rating: reviews.rating, reviewText: reviews.review_text, mediaUrl: reviews.mediaUrl,
      createdAt: reviews.created_at, username: userTable.username, hotelId: hotels.id, hotel: hotels.name,
    })
    .from(reviews)
    .innerJoin(hotels, eq(reviews.hotel_id, hotels.id))
    .innerJoin(userTable, eq(reviews.user_id, userTable.id))
    .orderBy(desc(reviews.created_at));
  return res.json({ data: rows });
}));

TeamRoutes.get('/bookings', handle(async (_req, res) => res.json({ data: await getAllBookings(500) })));

const teamHotel = {
  id: hotels.id,
  name: hotels.name,
  type: hotels.property_type,
  city: hotels.city,
  shortDescription: hotels.short_description,
  stars: hotels.star_rating,
  createdAt: hotels.created_at,
  status: hotels.status,
  phone: hotels.business_mobile,
  email: hotels.business_email,
  sponsored: hotels.sponsored,
  commissionRate: hotels.commission_rate,
  hasPassword: sql<boolean>`${hotels.access_password} IS NOT NULL`,
  hasPayout: sql<boolean>`COALESCE(${hotels.subaccount_id}, '') <> ''`,
  // Written out in full: Drizzle drops the table names here, and "hotel_id = id" would compare a row with itself.
  roomTypes: sql<number>`(SELECT COUNT(*)::int FROM room WHERE room.hotel_id = hotels.id)`,
  photoCount: sql<number>`(SELECT COUNT(*)::int FROM hotel_media WHERE hotel_media.hotel_id = hotels.id)`,
  videoCount: sql<number>`(SELECT COUNT(*)::int FROM videos WHERE videos.hotel_id = hotels.id)`,
  cover: sql<string | null>`(SELECT media_url FROM hotel_media WHERE hotel_media.hotel_id = hotels.id
    AND media_type = 'photo' ORDER BY created_at LIMIT 1)`,
};
const withCode = <T extends { id: string }>(row: T) => ({ ...row, code: partnerCode(row.id) });

TeamRoutes.get('/hotels', handle(async (_req, res) => {
  const rows = await database.select(teamHotel).from(hotels).orderBy(asc(hotels.name));
  return res.json({ data: rows.map(withCode) });
}));

TeamRoutes.get('/hotels/:hotelId', handle(async (req, res) => {
  const [row] = await database.select(teamHotel).from(hotels).where(eq(hotels.id, req.params.hotelId)).limit(1);
  if (!row) return res.status(404).json({ message: 'Hotel not found' });
  // Everything the team can edit. Never the password, and the account number only as its last digits.
  const [full] = await database.select().from(hotels).where(eq(hotels.id, req.params.hotelId)).limit(1);
  const { access_password, account_number, account_bank, subaccount_id, ...profile } = full;
  return res.json({ data: { ...withCode(row), bankName: full.bank_name, accountEnding: account_number?.slice(-3) ?? null, profile } });
}));

// A hotel starts hidden, without a bank account or a manager, so it can be prepared first.
TeamRoutes.post('/hotels', handle(async (req, res) => {
  const { name, property_type, street_address, city, business_mobile, business_email, short_description } = req.body ?? {};
  if (![name, street_address, city].every((value) => String(value ?? '').trim())) {
    return res.status(400).json({ message: 'Name, address and city are needed' });
  }
  const [created] = await database
    .insert(hotels)
    .values({
      name: String(name).trim(), property_type: property_type || 'Hotel', street_address: String(street_address).trim(),
      city: String(city).trim(), state: String(city).trim(), country: 'Rwanda', star_rating: '0', total_rooms: 0,
      business_mobile: business_mobile || null, business_email: business_email || null,
      short_description: short_description || null, status: 'inactive',
    })
    .returning({ id: hotels.id });
  return res.status(201).json({ data: created });
}));

TeamRoutes.patch('/hotels/:hotelId', handle(async (req, res) => {
  const { status, sponsored, commissionRate } = req.body ?? {};
  if (status !== undefined && !['active', 'inactive'].includes(status)) return res.status(400).json({ message: 'Unknown status' });
  const rate = commissionRate === undefined || commissionRate === null ? commissionRate : Number(commissionRate);
  if (typeof rate === 'number' && !(rate >= 0 && rate <= 50)) return res.status(400).json({ message: 'Commission must be between 0 and 50 percent' });
  await database
    .update(hotels)
    .set({
      status, sponsored, updated_at: new Date(),
      commission_rate: typeof rate === 'number' ? rate.toFixed(2) : rate,
    })
    .where(eq(hotels.id, req.params.hotelId));
  return res.json({ message: 'Saved' });
}));

// Tells the payment provider where to send the hotel's share of each booking.
TeamRoutes.post('/hotels/:hotelId/payout', handle(async (req, res) => {
  const { account_bank, account_number, business_mobile, business_email, business_contact } = req.body ?? {};
  if (![account_bank, account_number, business_mobile, business_email].every(Boolean)) {
    return res.status(400).json({ message: 'Bank code, account number, phone and email are needed' });
  }
  const [hotel] = await database.select().from(hotels).where(eq(hotels.id, req.params.hotelId)).limit(1);
  if (!hotel) return res.status(404).json({ message: 'Hotel not found' });
  const result = await flw.Subaccount.create({
    account_bank, account_number, business_name: hotel.name, country: 'RW', business_mobile, business_email,
    business_contact: business_contact || hotel.name, business_contact_mobile: business_mobile,
    split_type: 'percentage', split_value: 0.05,
  }).catch((error: Error) => ({ status: 'error', message: error.message }));
  if (result?.status !== 'success') {
    return res.status(400).json({ message: `Flutterwave did not accept this account: ${result?.message ?? 'no reason given'}` });
  }
  await database
    .update(hotels)
    .set({
      subaccount_id: result.data.subaccount_id, account_bank: result.data.account_bank, account_number: result.data.account_number,
      bank_name: result.data.bank_name, business_mobile, business_email, updated_at: new Date(),
    })
    .where(eq(hotels.id, hotel.id));
  return res.json({ message: `Payments for ${hotel.name} will go to ${result.data.bank_name}` });
}));

TeamRoutes.get('/places', handle(async (_req, res) => {
  const rows = await database
    .select({
      id: tourismEntries.id, name: tourismEntries.name, category: tourismEntries.category, location: tourismEntries.location,
      tags: tourismEntries.tags, contact: tourismEntries.bookingContact, lastVerified: tourismEntries.lastVerified,
      hasPassword: sql<boolean>`${placeDetails.access_password} IS NOT NULL`,
      hasHours: sql<boolean>`${placeDetails.hours} IS NOT NULL`,
      photoCount: sql<number>`COALESCE(array_length(${placeDetails.photos}, 1), 0)`,
      views: sql<number>`(SELECT COALESCE(SUM(count), 0)::int FROM place_stats WHERE place_stats.entry_id = ${tourismEntries.id}
        AND kind = 'view' AND day > CURRENT_DATE - 30)`,
    })
    .from(tourismEntries)
    .leftJoin(placeDetails, eq(placeDetails.entry_id, tourismEntries.id))
    .orderBy(asc(tourismEntries.name));
  return res.json({ data: rows.map(withCode) });
}));

// Makes a new password and shows it once. The old one, and every open session, stops working.
TeamRoutes.post('/access/:kind/:id', handle(async (req, res) => {
  const { kind, id } = req.params;
  if (kind !== 'hotel' && kind !== 'place') return res.status(400).json({ message: 'Unknown kind of partner' });
  const partner = await findPartner(kind, id);
  if (!partner) return res.status(404).json({ message: 'Partner not found' });
  const password = generatePassword();
  await setPartnerPassword(partner, password);
  return res.json({ data: { ...describe(partner), password } });
}));

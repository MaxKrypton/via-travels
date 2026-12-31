// How a partner (a hotel, or a cafe, restaurant or activity) signs in.
//
// The code is the start of the partner's id, so it needs no column of its own. It is not secret:
// the password is what protects the account.
import { createHash, randomInt } from 'crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { eq, sql } from 'drizzle-orm';
import { database } from '../utils/config/database';
import { hotels, placeDetails, tourismEntries } from '../utils/config/schema';
import { SECRETS } from '../utils/helpers';

export type PartnerKind = 'hotel' | 'place';
export type Partner = { kind: PartnerKind; id: string; name: string; email: string | null; passwordHash: string | null };

export const MIN_PASSWORD_LENGTH = 10;

export const partnerCode = (id: string) => `VIA-${id.slice(0, 8).toUpperCase()}`;

/** Changes with the password, so sessions opened with an old password stop working. */
export const passwordMark = (hash: string | null | undefined) =>
  createHash('sha256').update(hash ?? '').digest('hex').slice(0, 16);

// No 0/O or 1/I/L: people read these out over the phone.
const PASSWORD_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const generatePassword = () =>
  Array.from({ length: 3 }, () =>
    Array.from({ length: 4 }, () => PASSWORD_LETTERS[randomInt(PASSWORD_LETTERS.length)]).join(''),
  ).join('-');

const hotelFields = { id: hotels.id, name: hotels.name, email: hotels.business_email, passwordHash: hotels.access_password };
const placeFields = { id: tourismEntries.id, name: tourismEntries.name, passwordHash: placeDetails.access_password };

const toHotel = (row: any): Partner => ({ kind: 'hotel', ...row });
const toPlace = (row: any): Partner => ({ kind: 'place', email: null, ...row });

export const findPartner = async (kind: PartnerKind, id: string): Promise<Partner | null> => {
  if (kind === 'hotel') {
    const [row] = await database.select(hotelFields).from(hotels).where(eq(hotels.id, id)).limit(1);
    return row ? toHotel(row) : null;
  }
  const [row] = await database
    .select(placeFields)
    .from(tourismEntries)
    .leftJoin(placeDetails, eq(placeDetails.entry_id, tourismEntries.id))
    .where(eq(tourismEntries.id, id))
    .limit(1);
  return row ? toPlace(row) : null;
};

/** Accepts "VIA-1A2B3C4D", "1a2b3c4d" or the full id. */
const findByCode = async (code: string): Promise<Partner | null> => {
  const start = code.trim().toLowerCase().replace(/^via-?/, '');
  if (!/^[0-9a-f]{8}(-[0-9a-f-]{27})?$/.test(start)) return null;

  const hotelRows = await database.select(hotelFields).from(hotels).where(sql`${hotels.id}::text LIKE ${`${start}%`}`).limit(2);
  const placeRows = await database
    .select(placeFields)
    .from(tourismEntries)
    .innerJoin(placeDetails, eq(placeDetails.entry_id, tourismEntries.id))
    .where(sql`${tourismEntries.id}::text LIKE ${`${start}%`}`)
    .limit(2);
  const found = [...hotelRows.map(toHotel), ...placeRows.map(toPlace)];
  return found.length === 1 ? found[0] : null;
};

export const createPartnerToken = (partner: Partner) =>
  jwt.sign(
    partner.kind === 'hotel'
      ? { type: 'hotel', hotel_id: partner.id, mark: passwordMark(partner.passwordHash) }
      : { type: 'place', place_id: partner.id, mark: passwordMark(partner.passwordHash) },
    SECRETS.ACCESS_TOKEN_SECRET,
    { expiresIn: '7d' },
  );

export const signInPartner = async (code: string, password: string): Promise<Partner | null> => {
  const partner = await findByCode(code);
  if (!partner?.passwordHash) return null;
  return (await bcrypt.compare(password, partner.passwordHash)) ? partner : null;
};

export const setPartnerPassword = async (partner: Partner, password: string): Promise<Partner> => {
  const passwordHash = await bcrypt.hash(password, 10);
  if (partner.kind === 'hotel') {
    await database
      .update(hotels)
      .set({ access_password: passwordHash, updated_at: new Date() })
      .where(eq(hotels.id, partner.id));
  } else {
    await database
      .insert(placeDetails)
      .values({ entry_id: partner.id, access_password: passwordHash })
      .onConflictDoUpdate({ target: placeDetails.entry_id, set: { access_password: passwordHash } });
  }
  return { ...partner, passwordHash };
};

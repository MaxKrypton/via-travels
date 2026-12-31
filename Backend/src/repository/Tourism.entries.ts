import { Request } from 'express';
import { database } from '../utils/config/database';
import { hotelMedia, hotels, itineraries, tourismEntries, userTable, videos } from '../utils/config/schema';
import { eq, ilike, or, and, desc } from 'drizzle-orm';
import { fxService } from '../services/fx';
import { hotelRepository } from './Hotels.basic-data';
import { placeRepository } from './Places';
import { HttpStatusCodes } from '../utils/helpers';
import { DataResponse } from '../utils/types';
import Anthropic from '@anthropic-ai/sdk';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const ITINERARY_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-6';
// Includes the model's own thinking, so this is well above the length of a plan.
const ITINERARY_MAX_TOKENS = 16000;
const ITINERARY_MAX_CONTINUATIONS = 1;
const CONTEXT_ENTRY_LIMIT = 45;
const DESCRIPTION_LIMIT = 180;
// Refreshed from the fx_rates table before every plan, so the planner and checkout agree.
let rwfPerUsd = 1450;
const SUPPORTED_ITINERARY_CURRENCIES = ['RWF', 'USD'] as const;

type ItineraryCurrency = (typeof SUPPORTED_ITINERARY_CURRENCIES)[number];

type BudgetTier = 'budget' | 'mid-range' | 'luxury' | 'flexible';

type BudgetProfile = {
  raw: string;
  currency: ItineraryCurrency;
  tier: BudgetTier;
  amountUSD?: number;
  perPersonPerDayUSD?: number;
  guidance: string;
};

const interestKeywords: Record<string, string[]> = {
  wildlife: ['wildlife', 'gorilla', 'monkey', 'chimpanzee', 'nyungwe', 'akagera', 'volcanoes', 'safari', 'permit'],
  culture: ['culture', 'community', 'heritage', 'museum', 'dance', 'craft', 'pottery', 'historical', 'art', 'market'],
  nature: ['nature', 'park', 'forest', 'lake', 'volcano', 'trail', 'waterfall', 'canopy', 'scenic'],
  adventure: ['adventure', 'hike', 'trek', 'kayak', 'cycling', 'canopy', 'trail', 'activity'],
  history: ['history', 'historical', 'museum', 'heritage', 'memorial', 'genocide'],
  food: ['food', 'coffee', 'cafe', 'restaurant', 'market', 'culinary', 'agritourism'],
  relaxation: ['relaxation', 'lake', 'beach', 'spa', 'resort', 'retreat', 'lodge'],
  art: ['art', 'gallery', 'craft', 'dance', 'culture'],
  coffee: ['coffee', 'coffee-tour', 'agritourism', 'food'],
  markets: ['market', 'markets', 'crafts', 'shopping', 'local'],
  hiking: ['hiking', 'hike', 'trail', 'trek', 'multi-day-trek', 'canopy'],
  'lake kivu': ['lake-kivu', 'lake kivu', 'rubavu', 'karongi', 'beach', 'boat', 'relaxation'],
  'gorilla trekking': ['gorilla', 'gorilla-trekking', 'volcanoes-national-park', 'volcanoes', 'permit'],
};

const budgetSignals: Record<Exclude<BudgetTier, 'flexible'>, string[]> = {
  budget: ['budget', 'affordable', 'guesthouse', 'guest-house', 'bus', 'moto', 'free', 'low-cost'],
  'mid-range': ['mid-range', 'boutique', 'comfortable', '3-star', 'moderate'],
  luxury: ['luxury', 'upscale', 'upper-range', 'resort', 'lodge', '5-star', '4-star', 'private', 'premium'],
};

const truncate = (value: string | null | undefined, limit = DESCRIPTION_LIMIT) => {
  if (!value) return '';
  return value.length <= limit ? value : `${value.slice(0, limit - 1).trim()}...`;
};

const normalizeInterests = (interests: unknown): string[] =>
  Array.isArray(interests)
    ? interests.map((interest) => String(interest).toLowerCase()).filter(Boolean)
    : [];

type TourismEntry = typeof tourismEntries.$inferSelect;

type ItineraryHotel = {
  id: string;
  name: string;
  shortDescription: string | null;
  longDescription: string | null;
  starRating: string;
  propertyType: string;
  streetAddress: string;
  city: string;
  state: string;
  country: string;
  latitude: string | null;
  longitude: string | null;
  businessEmail: string | null;
  businessMobile: string | null;
  businessContact: string | null;
  businessContactMobile: string | null;
  fromPrice: string | null;
  currency: string | null;
  /** Days of the plan that mention this hotel, e.g. [2, 3] */
  days: number[];
  media: {
    id: string;
    mediaType: string;
    mediaCategory: string;
    url: string;
  }[];
  videos: {
    id: string;
    title: string;
    videoUrl: string;
    thumbnailUrl: string | null;
    viewCount: number | null;
  }[];
};

const normalizeCurrency = (currency: unknown): ItineraryCurrency => {
  const normalized = String(currency || '').trim().toUpperCase();
  return SUPPORTED_ITINERARY_CURRENCIES.includes(normalized as ItineraryCurrency)
    ? (normalized as ItineraryCurrency)
    : 'RWF';
};

const getBudgetCurrency = (raw: string, preferredCurrency: ItineraryCurrency): ItineraryCurrency => {
  const normalized = raw.toLowerCase();
  if (normalized.includes('usd') || normalized.includes('$')) return 'USD';
  if (normalized.includes('rwf') || normalized.includes('frw')) return 'RWF';
  return preferredCurrency;
};

const convertUSDToCurrency = (amountUSD: number, currency: ItineraryCurrency) =>
  currency === 'RWF' ? amountUSD * rwfPerUsd : amountUSD;

const formatCurrencyAmount = (amountUSD: number, currency: ItineraryCurrency) => {
  const converted = convertUSDToCurrency(amountUSD, currency);
  if (currency === 'RWF') return `FRW ${Math.round(converted).toLocaleString('en-US')}`;
  return `$${converted.toFixed(2)}`;
};

// Who is travelling. Rwanda charges parks, permits and museums by residency, and the gap is
// large: a gorilla permit is $1,500 for a foreign visitor and $200 for an East African citizen.
// Each list names the groups used in the price data, closest match first.
const TRAVELER_TYPES = {
  international: { label: 'International visitor', audiences: ['foreigner', 'international_visitor', 'international_non_resident'] },
  african: { label: 'African citizen (outside East Africa)', audiences: ['african_citizen_or_foreign_resident_in_africa', 'african_citizen_other_than_eac', 'pan_african_out_of_eac', 'foreigner', 'international_visitor', 'international_non_resident'] },
  resident: { label: 'Foreign resident in Rwanda', audiences: ['foreign_resident_in_rwanda', 'foreign_resident_in_rwanda_eac', 'international_resident_in_rwanda', 'rwandan_eac_resident', 'pan_african_eac_resident'] },
  eac: { label: 'East African citizen', audiences: ['east_african_citizen', 'rwandan_eac_citizen', 'eac_cepgl_citizen'] },
  rwandan: { label: 'Rwandan citizen', audiences: ['rwandan_citizen', 'national', 'rwandan_eac_citizen'] },
} as const;

type TravelerType = keyof typeof TRAVELER_TYPES;

const normalizeTravelerType = (value: unknown): TravelerType =>
  Object.prototype.hasOwnProperty.call(TRAVELER_TYPES, String(value)) ? (String(value) as TravelerType) : 'international';

/** Adult price in USD for this kind of traveller, or null when the data has no matching rate. */
const getResidencyPriceUSD = (entry: TourismEntry, traveler: TravelerType): number | null => {
  const tiers = (entry.pricingDetails as { tiers?: any[] } | null)?.tiers;
  if (!Array.isArray(tiers)) return null;

  for (const audience of TRAVELER_TYPES[traveler].audiences) {
    const tier = tiers.find((t) => t.audience === audience && (!t.ageGroup || t.ageGroup === 'adult'));
    const amount = Number(tier?.adult ?? tier?.ratesByNights?.['1']);
    if (tier && Number.isFinite(amount) && amount > 0) {
      return tier.currency === 'RWF' ? amount / rwfPerUsd : amount;
    }
  }
  return null;
};

const parseBudgetProfile = (
  budget: unknown,
  days: number,
  groupSize: number,
  preferredCurrency: ItineraryCurrency,
): BudgetProfile => {
  const raw = String(budget || '').trim();
  const currency = getBudgetCurrency(raw, preferredCurrency);
  const numericValue = Number((raw.match(/[\d,.]+/)?.[0] || '').replace(/,/g, ''));
  const hasNumericBudget = Number.isFinite(numericValue) && numericValue > 0;
  const amountUSD = hasNumericBudget
    ? currency === 'RWF'
      ? numericValue / rwfPerUsd
      : numericValue
    : undefined;
  const perPersonPerDayUSD = amountUSD ? amountUSD / Math.max(1, days) / Math.max(1, groupSize) : undefined;

  let tier: BudgetTier = 'flexible';
  if (perPersonPerDayUSD !== undefined) {
    if (perPersonPerDayUSD < 80) tier = 'budget';
    else if (perPersonPerDayUSD < 220) tier = 'mid-range';
    else tier = 'luxury';
  } else if (/(budget|cheap|affordable|low)/i.test(raw)) {
    tier = 'budget';
  } else if (/(luxury|premium|high|upscale)/i.test(raw)) {
    tier = 'luxury';
  } else if (/(moderate|mid|medium)/i.test(raw)) {
    tier = 'mid-range';
  }

  const guidanceByTier: Record<BudgetTier, string> = {
    budget:
      'Prioritize free/low-cost attractions, guesthouses, public transport, markets, and lower-cost wildlife alternatives. Do not include expensive permits unless they clearly fit the stated budget.',
    'mid-range':
      'Balance comfort and cost: mid-range hotels, selective paid activities, and private transfers only where they materially improve the route.',
    luxury:
      'Use premium lodges/hotels, private transfers, flagship permits, and more comfort-forward pacing where verified data supports it.',
    flexible:
      'Use a balanced mix of costs and explain trade-offs where a premium activity is included.',
  };

  return {
    raw: raw || 'moderate',
    currency,
    tier,
    amountUSD,
    perPersonPerDayUSD,
    guidance: guidanceByTier[tier],
  };
};

const getEntryPriceUSD = (entry: TourismEntry) => {
  if (entry.priceUSD && entry.priceUSD > 0) return entry.priceUSD;
  if (entry.priceRWF && entry.priceRWF > 0) return entry.priceRWF / rwfPerUsd;
  return 0;
};

// Nobody gives hotel nights, transport or permits away: no price there means we don't know it.
const isPriceUnknown = (entry: TourismEntry) =>
  getEntryPriceUSD(entry) === 0 &&
  (['accommodation', 'transport', 'permit'].includes(entry.category) || !!entry.tags?.includes('food-and-drink') ||
    (!!entry.tags?.includes('day-out') && !entry.tags.includes('free')));

const formatEntryPrice = (entry: TourismEntry, currency: ItineraryCurrency) => {
  const entryPriceUSD = getEntryPriceUSD(entry);
  if (isPriceUnknown(entry)) return 'not published, tell the traveler to confirm it';
  if (entryPriceUSD <= 0) return 'no listed entry fee';
  const unit = entry.category === 'accommodation' ? ' per room per night' : '';
  return `${formatCurrencyAmount(entryPriceUSD, currency)}${unit}`;
};

const getSearchableEntryText = (entry: TourismEntry) =>
  [
    entry.name,
    entry.location,
    entry.description,
    entry.category,
    ...(entry.tags || []),
  ].join(' ').toLowerCase();

// What kind of place it is. "Virunga Hotel" and "Virunga Lodge" are different businesses.
const TYPE_WORDS = new Set(['hotel', 'resort', 'lodge', 'boutique', 'restaurant', 'guesthouse', 'motel', 'apartments', 'apartment', 'suites', 'suite']);

const toWords = (value: string | null | undefined) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/guest house/g, 'guesthouse')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

const normalizeMatchText = (value: string | null | undefined) =>
  toWords(value).filter((word) => word !== 'the' && !TYPE_WORDS.has(word)).join(' ');

// Once words like "hotel" are removed, these say where a hotel is, not which one it is.
const PLACE_WORDS = new Set(['kigali', 'musanze', 'rubavu', 'gisenyi', 'karongi', 'kibuye', 'huye', 'nyungwe', 'akagera', 'virunga', 'volcanoes', 'kivu', 'lake', 'rwanda', 'park', 'national']);
const isDistinctive = (shortName: string) =>
  shortName.split(' ').some((word) => word.length >= 4 && !PLACE_WORDS.has(word));

const typesConflict = (left: string[], right: string[]) => {
  const leftTypes = left.filter((word) => TYPE_WORDS.has(word));
  const rightTypes = right.filter((word) => TYPE_WORDS.has(word));
  return leftTypes.length > 0 && rightTypes.length > 0 && !leftTypes.some((word) => rightTypes.includes(word));
};

const isNamedIn = (text: string, hotelName: string) => {
  const name = toWords(hotelName).filter((word) => word !== 'the');
  const words = toWords(text).filter((word) => word !== 'the');
  if (name.length === 0) return false;
  if (` ${words.join(' ')} `.includes(` ${name.join(' ')} `)) return true;

  // Older plans may shorten a name: "Chez Lando" for "Hotel Chez Lando". Accept that when what
  // is left still identifies the hotel and is not followed by a different kind of place.
  const short = name.filter((word) => !TYPE_WORDS.has(word));
  if (!isDistinctive(short.join(' '))) return false;
  return words.some((_, start) => {
    if (short.some((word, offset) => words[start + offset] !== word)) return false;
    const neighbours = [words[start - 1], words[start + short.length]].filter(Boolean);
    return !typesConflict(neighbours, name);
  });
};

/** Splits a plan into its "Day N" sections. */
const splitIntoDays = (text: string): { day: number; text: string }[] => {
  const sections: { day: number; text: string }[] = [];
  text.split('\n').forEach((line) => {
    const heading = line.match(/^#{1,4}\s*\**\s*day\s+(\d+)/i);
    if (heading) sections.push({ day: Number(heading[1]), text: line });
    else if (/^#{1,2}\s/.test(line)) sections.push({ day: 0, text: line }); // totals, notes
    else if (sections.length > 0) sections[sections.length - 1].text += `\n${line}`;
  });
  return sections.filter((section) => section.day > 0);
};

const getTokenSet = (value: string) =>
  new Set(
    normalizeMatchText(value)
      .split(' ')
      .filter((token) => token.length >= 3)
  );

const getTokenOverlapScore = (left: string, right: string) => {
  const leftTokens = getTokenSet(left);
  const rightTokens = getTokenSet(right);
  if (leftTokens.size === 0 || rightTokens.size === 0) return 0;

  let overlap = 0;
  leftTokens.forEach((token) => {
    if (rightTokens.has(token)) overlap += 1;
  });

  return overlap / Math.max(leftTokens.size, rightTokens.size);
};

const isHotelMatch = (suggestedName: string, hotelName: string) => {
  const normalizedSuggestion = normalizeMatchText(suggestedName);
  const normalizedHotel = normalizeMatchText(hotelName);
  if (!normalizedSuggestion || !normalizedHotel) return false;

  if (typesConflict(toWords(suggestedName), toWords(hotelName))) return false;
  if (normalizedSuggestion === normalizedHotel) return true;
  // "Kigali" alone would match every hotel in Kigali.
  if (!isDistinctive(normalizedSuggestion) || !isDistinctive(normalizedHotel)) return false;

  return (
    ` ${normalizedSuggestion} `.includes(` ${normalizedHotel} `) ||
    ` ${normalizedHotel} `.includes(` ${normalizedSuggestion} `) ||
    getTokenOverlapScore(suggestedName, hotelName) > 0.6
  );
};

// Matches whole words, so "art" finds "art" and "arts" but not "depart". Longer keywords may
// also start a word, so "museum" finds "museums".
const keywordPatterns = new Map<string, RegExp>();
const hasKeyword = (text: string, keyword: string) => {
  let pattern = keywordPatterns.get(keyword);
  if (!pattern) {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    pattern = new RegExp(`(^|[^a-z0-9])${escaped}${keyword.length <= 5 ? '(s|es|ing|ers?)?([^a-z0-9]|$)' : ''}`);
    keywordPatterns.set(keyword, pattern);
  }
  return pattern.test(text);
};

const getEntryInterestMatches = (entry: TourismEntry, interests: string[]) => {
  const searchable = getSearchableEntryText(entry);
  return interests.filter((interest) => {
    const keywords = interestKeywords[interest] || [interest];
    return keywords.some((keyword) => hasKeyword(searchable, keyword));
  });
};

const getLocationKey = (entry: TourismEntry) => {
  const location = (entry.location || 'rwanda').toLowerCase();
  if (location.includes('kigali')) return 'kigali';
  if (location.includes('musanze') || location.includes('volcano')) return 'musanze/volcanoes';
  if (location.includes('nyungwe')) return 'nyungwe';
  if (location.includes('akagera')) return 'akagera';
  if (location.includes('rubavu') || location.includes('kivu') || location.includes('karongi')) return 'lake-kivu';
  if (location.includes('huye') || location.includes('nyanza')) return 'southern-cultural';
  return location.split(',')[0].trim() || 'rwanda';
};

const scoreEntry = (
  entry: TourismEntry,
  interests: string[],
  budgetProfile: BudgetProfile,
  days = 1,
  bookableIds: Set<string> = new Set(),
) => {
  const searchable = getSearchableEntryText(entry);

  let score = 0;
  const interestMatches = getEntryInterestMatches(entry, interests);
  score += interestMatches.length * 10;

  for (const interest of interests) {
    const keywords = interestKeywords[interest] || [interest];
    for (const keyword of keywords) {
      if (hasKeyword(searchable, keyword)) score += 4;
    }
  }

  if (entry.category === 'activity') score += 5;
  if (entry.category === 'attraction') score += 5;
  if (entry.category === 'accommodation') score += 3;
  if (entry.category === 'transport') score += 2;
  if (entry.category === 'permit') score += 1;
  if (!isPriceUnknown(entry)) score += 1;
  // A stay the traveler can book in the app is worth more than one they have to chase by email.
  if (bookableIds.has(entry.id)) score += 8;

  const tierSignals = budgetProfile.tier === 'flexible' ? [] : budgetSignals[budgetProfile.tier];
  for (const signal of tierSignals) {
    if (hasKeyword(searchable, signal)) score += 5;
  }

  const entryPriceUSD = getEntryPriceUSD(entry);
  if (budgetProfile.perPersonPerDayUSD && entryPriceUSD > 0) {
    // A night is paid every day. A permit is paid once, so weigh it against the whole trip.
    const paidOnce = entry.category === 'permit' || entry.category === 'activity';
    const allowance = budgetProfile.perPersonPerDayUSD * (paidOnce ? days : 1);
    if (entryPriceUSD <= allowance * 0.4) score += 5;
    if (entryPriceUSD <= allowance) score += 3;
    if (entryPriceUSD > allowance * 1.5) score -= 8;
    if (entryPriceUSD > allowance * 3) score -= 14;
  }

  // The thing they came for: someone who asks for gorillas needs the gorilla permit.
  const asksForGorillas = interests.includes('gorilla trekking');
  if (asksForGorillas && entry.category === 'permit' && hasKeyword(entry.name.toLowerCase(), 'gorilla')) score += 20;

  if (budgetProfile.tier === 'budget') {
    if (entry.category === 'permit' && entryPriceUSD >= 200) score -= 16;
    if (hasKeyword(searchable, 'private')) score -= 5;
    if (entryPriceUSD === 0 && !isPriceUnknown(entry)) score += 4;
  }

  if (budgetProfile.tier === 'luxury') {
    if (entry.category === 'transport' && hasKeyword(searchable, 'bus')) score -= 5;
    if (entry.category === 'accommodation' && hasKeyword(searchable, 'budget')) score -= 8;
  }

  return score;
};

const selectRelevantEntries = (
  entries: TourismEntry[],
  interests: string[],
  budgetProfile: BudgetProfile,
  days = 1,
  bookableIds: Set<string> = new Set(),
) => {
  const ranked = entries
    .map((entry) => ({ entry, score: scoreEntry(entry, interests, budgetProfile, days, bookableIds) }))
    .sort((a, b) => b.score - a.score)
    .map(({ entry }) => entry);
  const selected: TourismEntry[] = [];
  const selectedIds = new Set<string>();
  const categoryCounts = new Map<string, number>();
  const locationCounts = new Map<string, number>();
  const categoryCaps: Record<string, number> = {
    attraction: 14,
    activity: 14,
    accommodation: 9,
    transport: 6,
    permit: 5,
  };

  const pushEntry = (entry: TourismEntry, enforceCaps = true) => {
    if (selectedIds.has(entry.id) || selected.length >= CONTEXT_ENTRY_LIMIT) return;

    const category = entry.category || 'other';
    const locationKey = getLocationKey(entry);
    const categoryCount = categoryCounts.get(category) || 0;
    const locationCount = locationCounts.get(locationKey) || 0;

    if (enforceCaps && categoryCaps[category] && categoryCount >= categoryCaps[category]) return;
    if (enforceCaps && category === 'accommodation' && locationCount >= 3) return;
    if (enforceCaps && (category === 'activity' || category === 'attraction') && locationCount >= 6) return;

    selected.push(entry);
    selectedIds.add(entry.id);
    categoryCounts.set(category, categoryCount + 1);
    locationCounts.set(locationKey, locationCount + 1);
  };

  for (const interest of interests) {
    const interestRanked = ranked.filter((entry) => getEntryInterestMatches(entry, [interest]).length > 0);
    interestRanked.slice(0, 4).forEach((entry) => pushEntry(entry));
  }

  const addCategory = (category: string, limit: number) => {
    ranked
      .filter((entry) => entry.category === category)
      .slice(0, limit)
      .forEach((entry) => pushEntry(entry));
  };

  addCategory('activity', 14);
  addCategory('attraction', 14);
  addCategory('accommodation', 12);
  addCategory('transport', 8);
  addCategory('permit', 6);

  ranked.forEach((entry) => pushEntry(entry));
  // Fill what is left, but never with more bus fares: there are about a thousand of them.
  ranked.filter((entry) => entry.category !== 'transport').forEach((entry) => pushEntry(entry, false));

  return selected.slice(0, CONTEXT_ENTRY_LIMIT);
};

type NewEntry = typeof tourismEntries.$inferInsert;

class TourismRepository {
  /**
   * Hotels from the plan that can be booked in the app, in the order the plan visits them.
   */
  private async getSuggestedHotels(itineraryTexts: string[]): Promise<ItineraryHotel[][]> {
    const hotelRows = await database
      .select({
        hotel: hotels,
        media: hotelMedia,
        video: videos,
      })
      .from(hotels)
      .leftJoin(hotelMedia, eq(hotels.id, hotelMedia.hotel_id))
      .leftJoin(videos, eq(hotels.id, videos.hotel_id))
      .where(eq(hotels.status, 'active'));

    const prices = await hotelRepository.getFromPrices();
    const hotelMap = new Map<string, ItineraryHotel>();
    const mediaIdsByHotel = new Map<string, Set<string>>();
    const videoIdsByHotel = new Map<string, Set<string>>();

    hotelRows.forEach((row) => {
      const hotel = row.hotel;
      if (!itineraryTexts.some((text) => isNamedIn(text, hotel.name))) return;

      if (!hotelMap.has(hotel.id)) {
        hotelMap.set(hotel.id, {
          id: hotel.id,
          name: hotel.name,
          shortDescription: hotel.short_description,
          longDescription: hotel.long_description,
          starRating: String(hotel.star_rating),
          propertyType: hotel.property_type,
          streetAddress: hotel.street_address,
          city: hotel.city,
          state: hotel.state,
          country: hotel.country,
          latitude: hotel.latitude ? String(hotel.latitude) : null,
          longitude: hotel.longitude ? String(hotel.longitude) : null,
          businessEmail: hotel.business_email,
          businessMobile: hotel.business_mobile,
          businessContact: hotel.business_contact,
          businessContactMobile: hotel.business_contact_mobile,
          fromPrice: prices.get(hotel.id)?.fromPrice ?? null,
          currency: prices.get(hotel.id)?.currency ?? null,
          days: [],
          media: [],
          videos: [],
        });
        mediaIdsByHotel.set(hotel.id, new Set());
        videoIdsByHotel.set(hotel.id, new Set());
      }

      const mappedHotel = hotelMap.get(hotel.id)!;
      const mediaIds = mediaIdsByHotel.get(hotel.id)!;
      const videoIds = videoIdsByHotel.get(hotel.id)!;

      if (row.media && !mediaIds.has(row.media.id)) {
        mediaIds.add(row.media.id);
        mappedHotel.media.push({
          id: row.media.id,
          mediaType: row.media.media_type,
          mediaCategory: row.media.media_category,
          url: row.media.url,
        });
      }

      if (row.video && !videoIds.has(row.video.id)) {
        videoIds.add(row.video.id);
        mappedHotel.videos.push({
          id: row.video.id,
          title: row.video.title,
          videoUrl: row.video.video_url,
          thumbnailUrl: row.video.thumbnail_url,
          viewCount: row.video.view_count,
        });
      }
    });

    return itineraryTexts.map((text) => {
      const days = splitIntoDays(text);
      return Array.from(hotelMap.values())
        .filter((hotel) => isNamedIn(text, hotel.name))
        .map((hotel) => ({
          ...hotel,
          days: [...new Set(days.filter((d) => isNamedIn(d.text, hotel.name)).map((d) => d.day))].sort((a, b) => a - b),
        }))
        .sort((a, b) => (a.days[0] ?? 99) - (b.days[0] ?? 99))
        .slice(0, 6);
    });
  }

  // Get all entries with optional filters
  async getAllEntries(req: Request): Promise<DataResponse> {
    try {
      const { category, search } = req.query;

      let query = database.select().from(tourismEntries);

      if (category && search) {
        query = query.where(
          and(
            eq(tourismEntries.category, category as any),
            or(
              ilike(tourismEntries.name, `%${search}%`),
              ilike(tourismEntries.location, `%${search}%`)
            )
          )
        ) as any;
      } else if (category) {
        query = query.where(eq(tourismEntries.category, category as any)) as any;
      } else if (search) {
        query = query.where(
          or(
            ilike(tourismEntries.name, `%${search}%`),
            ilike(tourismEntries.location, `%${search}%`)
          )
        ) as any;
      }

      const [entries, details] = await Promise.all([query, placeRepository.getPublicDetails()]);
      return { data: entries.map((entry) => ({ ...entry, ...details.get(entry.id) })), status: HttpStatusCodes.OK, message: 'Entries fetched successfully' };
    } catch (error) {
      return { data: null, status: HttpStatusCodes.INTERNAL_SERVER_ERROR, message: `Error: ${error}` };
    }
  }

  // Create entry (admin only)
  async createEntry(req: Request): Promise<DataResponse> {
    try {
      const userId = req.user?.id;
      const payload: NewEntry = {
        ...req.body,
        createdBy: userId,
      };
      const [created] = await database.insert(tourismEntries).values(payload).returning();
      return { data: created, status: HttpStatusCodes.CREATED, message: 'Entry created' };
    } catch (error) {
      return { data: null, status: HttpStatusCodes.INTERNAL_SERVER_ERROR, message: `Error: ${error}` };
    }
  }

  // Update entry
  async updateEntry(req: Request): Promise<DataResponse> {
    try {
      const { id } = req.params;
      const [updated] = await database
        .update(tourismEntries)
        .set({ ...req.body, updated_at: new Date() })
        .where(eq(tourismEntries.id, id))
        .returning();
      return { data: updated, status: HttpStatusCodes.OK, message: 'Entry updated' };
    } catch (error) {
      return { data: null, status: HttpStatusCodes.INTERNAL_SERVER_ERROR, message: `Error: ${error}` };
    }
  }

  // Delete entry
  async deleteEntry(req: Request): Promise<DataResponse> {
    try {
      const { id } = req.params;
      const [deleted] = await database
        .delete(tourismEntries)
        .where(eq(tourismEntries.id, id))
        .returning();
      return { data: deleted, status: HttpStatusCodes.OK, message: 'Entry deleted' };
    } catch (error) {
      return { data: null, status: HttpStatusCodes.INTERNAL_SERVER_ERROR, message: `Error: ${error}` };
    }
  }

  // Generate itinerary using Claude + Rwanda tourism data (RAG)
  async generateItinerary(req: Request): Promise<DataResponse> {
    try {
      const userId = req.user?.id;
      const { travelDates, budget, groupSize, interests, durationDays, currency, travelerType } = req.body;
      rwfPerUsd = await fxService.getRate('USD', 'RWF');
      const traveler = normalizeTravelerType(travelerType);
      const normalizedInterests = normalizeInterests(interests);
      const requestedDays = Math.max(1, Math.min(21, parseInt(durationDays) || 3));
      const requestedGroupSize = Math.max(1, parseInt(groupSize) || 1);
      const preferredCurrency = normalizeCurrency(currency);
      const budgetProfile = parseBudgetProfile(budget, requestedDays, requestedGroupSize, preferredCurrency);
      const perPersonPerDayLabel = budgetProfile.perPersonPerDayUSD
        ? `, about ${formatCurrencyAmount(budgetProfile.perPersonPerDayUSD, preferredCurrency)} per person per day`
        : '';

      // Fetch relevant tourism data from database
      const [storedEntries, bookableHotels, hotelPrices] = await Promise.all([
        database.select().from(tourismEntries),
        database.select({ id: hotels.id, name: hotels.name }).from(hotels).where(eq(hotels.status, 'active')),
        hotelRepository.getFromPrices(),
      ]);

      // Put the price this traveler will really pay on each entry: their residency rate for
      // parks and permits, and our own room rate for hotels that can be booked in the app.
      const bookableIds = new Set<string>();
      const allEntries = storedEntries.map((entry) => {
        if (entry.category === 'accommodation') {
          const hotel = bookableHotels.find((h) => isHotelMatch(entry.name, h.name));
          const rate = hotel && hotelPrices.get(hotel.id);
          if (!hotel || !rate) return entry;
          bookableIds.add(entry.id);
          const usd = rate.currency === 'RWF' ? Number(rate.fromPrice) / rwfPerUsd : Number(rate.fromPrice);
          // The booking name, so the plan and the booking button say the same thing.
          return { ...entry, name: hotel.name, priceUSD: usd, priceRWF: 0 };
        }
        const residencyPrice = getResidencyPriceUSD(entry, traveler);
        return residencyPrice === null ? entry : { ...entry, priceUSD: residencyPrice, priceRWF: 0 };
      });
      const relevantEntries = selectRelevantEntries(allEntries, normalizedInterests, budgetProfile, requestedDays, bookableIds);

      // Build context from database (RAG)
      const context = relevantEntries.map(e =>
        `[${e.category.toUpperCase()}] ${e.name} | ${e.location || 'Rwanda'} | ${truncate(e.description)} | Price: ${formatEntryPrice(e, preferredCurrency)} | Contact: ${e.bookingContact || 'N/A'}${bookableIds.has(e.id) ? ' | BOOKABLE IN APP' : ''} | Tags: ${(e.tags || []).filter((tag) => !tag.includes(':')).join(', ')}`
      ).join('\n');

      const prompt = `You are a Rwanda travel expert. Using ONLY the verified Rwanda tourism data below, create a complete but concise ${requestedDays}-day itinerary.

VERIFIED RWANDA TOURISM DATA:
${context}

TRAVELER PREFERENCES:
- Travel dates: ${travelDates || 'flexible'}
- Budget: ${budgetProfile.raw}
- Currency for all prices: ${preferredCurrency}
- Budget profile: ${budgetProfile.tier}${perPersonPerDayLabel}
- Budget guidance: ${budgetProfile.guidance}
- Group size: ${requestedGroupSize} person(s)
- Traveler type: ${TRAVELER_TYPES[traveler].label}. Park, permit and museum prices above are already the adult rate for this traveler.
- Interests: ${normalizedInterests.join(', ') || 'general tourism'}
- Duration: ${requestedDays} days

Rules:
- Only recommend places listed in the verified data above.
- Start every day with a heading written exactly like "## Day 2: Musanze". Under it, name that night's accommodation exactly as it is spelled in the data.
- Prefer accommodation marked BOOKABLE IN APP when it fits the budget and the route.
- Give each day somewhere to eat or drink coffee when the data has a place near that day's stops.
- Never invent a price. If a price is not published, say it needs confirming and leave it out of the totals.
- Room prices are per room per night. Assume two people share a room.
- Make the itinerary visibly personalized to the selected interests and budget profile. Different interest/budget combinations should produce meaningfully different destinations, activities, accommodation level, transport style, and pacing.
- Start with a one-line trip theme that names the dominant interest/budget style, for example "Budget culture and food loop" or "Luxury wildlife and lake retreat".
- Cover every selected interest at least once when verified data allows it. If one interest cannot be covered, say so briefly in the notes.
- Keep each day concise: route/header, accommodation, morning, afternoon, evening, why it fits the preferences, and daily costs.
- Avoid repeating the same city/region or the same activity type on consecutive days unless travel logistics require it.
- For budget trips, prefer free/low-cost attractions, public or shared transport, guesthouses, and skip premium permits that would break the budget.
- For mid-range trips, mix signature paid activities with affordable local experiences.
- For luxury trips, use premium accommodation and private transfers where available in the verified data.
- Include all activity, accommodation, transport, daily, and final costs only in ${preferredCurrency}. Do not mix USD and RWF in the itinerary.
- Include one final trip total.
- Include a short "Budget fit" note after the final total explaining whether the plan is under, near, or above the stated budget.
- Do not include long explanations, source commentary, or duplicate sections.
- End with the exact line: END OF ITINERARY`;

      let itineraryText = '';
      let messages: any[] = [{ role: 'user', content: prompt }];

      for (let attempt = 0; attempt <= ITINERARY_MAX_CONTINUATIONS; attempt += 1) {
        const response = await anthropic.messages.create({
          model: ITINERARY_MODEL,
          max_tokens: ITINERARY_MAX_TOKENS,
          // Claude Sonnet 5.6 always thinks first; low effort keeps the wait and the cost down.
          thinking: { type: 'adaptive' },
          output_config: { effort: 'low' },
          messages
        } as Anthropic.MessageCreateParamsNonStreaming);

        const chunk = response.content
          .filter((content) => content.type === 'text')
          .map((content) => content.text)
          .join('\n')
          .trim();

        itineraryText = [itineraryText, chunk].filter(Boolean).join('\n\n');

        if (response.stop_reason !== 'max_tokens') {
          break;
        }

        messages = [
          { role: 'user', content: prompt },
          { role: 'assistant', content: itineraryText },
          {
            role: 'user',
            content:
              'Continue exactly from where you stopped. Do not restart, do not repeat earlier sections, and finish the remaining itinerary days, cost tables, final trip total, and END OF ITINERARY line.'
          }
        ];
      }

      itineraryText = itineraryText.replace(/\n?END OF ITINERARY\s*$/i, '').trim();

      if (!itineraryText.trim()) {
        return {
          data: null,
          status: HttpStatusCodes.INTERNAL_SERVER_ERROR,
          message: 'Itinerary generation returned an empty response'
        };
      }

      const [suggestedHotels] = await this.getSuggestedHotels([itineraryText]);

      // Save to database
      const [saved] = await database.insert(itineraries).values({
        userId: userId!,
        rawText: itineraryText,
        travelDates,
        budget,
        groupSize: requestedGroupSize,
        interests: normalizedInterests,
        durationDays: requestedDays,
      }).returning();

      return {
        data: { itinerary: itineraryText, id: saved.id, hotels: suggestedHotels },
        status: HttpStatusCodes.CREATED,
        message: 'Itinerary generated successfully'
      };
    } catch (error) {
      // The reason (no API credit, wrong key, busy) is for us to read, not for the guest.
      console.error('[planner] could not write an itinerary:', error instanceof Error ? error.message : error);
      return {
        data: null,
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR,
        message: 'The trip planner is not available right now. Please try again later.',
      };
    }
  }

  // Get saved itineraries for user
  async getSavedItineraries(req: Request): Promise<DataResponse> {
    try {
      const userId = req.user?.id;
      const saved = await database
        .select()
        .from(itineraries)
        .where(eq(itineraries.userId, userId!))
        .orderBy(desc(itineraries.created_at));
      const planHotels = await this.getSuggestedHotels(saved.map((plan) => plan.rawText));
      return { data: saved.map((plan, i) => ({ ...plan, hotels: planHotels[i] })), status: HttpStatusCodes.OK, message: 'Itineraries fetched' };
    } catch (error) {
      return { data: null, status: HttpStatusCodes.INTERNAL_SERVER_ERROR, message: `Error: ${error}` };
    }
  }
}

export const tourismRepository = new TourismRepository();

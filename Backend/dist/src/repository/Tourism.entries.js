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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.tourismRepository = void 0;
const database_1 = require("../utils/config/database");
const schema_1 = require("../utils/config/schema");
const drizzle_orm_1 = require("drizzle-orm");
const fx_1 = require("../services/fx");
const Hotels_basic_data_1 = require("./Hotels.basic-data");
const Places_1 = require("./Places");
const helpers_1 = require("../utils/helpers");
const sdk_1 = __importDefault(require("@anthropic-ai/sdk"));
const anthropic = new sdk_1.default({ apiKey: process.env.ANTHROPIC_API_KEY });
const ITINERARY_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-6';
// Includes the model's own thinking, so this is well above the length of a plan.
const ITINERARY_MAX_TOKENS = 16000;
const ITINERARY_MAX_CONTINUATIONS = 1;
const CONTEXT_ENTRY_LIMIT = 45;
const DESCRIPTION_LIMIT = 180;
// Refreshed from the fx_rates table before every plan, so the planner and checkout agree.
let rwfPerUsd = 1450;
const SUPPORTED_ITINERARY_CURRENCIES = ['RWF', 'USD'];
const interestKeywords = {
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
const budgetSignals = {
    budget: ['budget', 'affordable', 'guesthouse', 'guest-house', 'bus', 'moto', 'free', 'low-cost'],
    'mid-range': ['mid-range', 'boutique', 'comfortable', '3-star', 'moderate'],
    luxury: ['luxury', 'upscale', 'upper-range', 'resort', 'lodge', '5-star', '4-star', 'private', 'premium'],
};
const truncate = (value, limit = DESCRIPTION_LIMIT) => {
    if (!value)
        return '';
    return value.length <= limit ? value : `${value.slice(0, limit - 1).trim()}...`;
};
const normalizeInterests = (interests) => Array.isArray(interests)
    ? interests.map((interest) => String(interest).toLowerCase()).filter(Boolean)
    : [];
const normalizeCurrency = (currency) => {
    const normalized = String(currency || '').trim().toUpperCase();
    return SUPPORTED_ITINERARY_CURRENCIES.includes(normalized)
        ? normalized
        : 'RWF';
};
const getBudgetCurrency = (raw, preferredCurrency) => {
    const normalized = raw.toLowerCase();
    if (normalized.includes('usd') || normalized.includes('$'))
        return 'USD';
    if (normalized.includes('rwf') || normalized.includes('frw'))
        return 'RWF';
    return preferredCurrency;
};
const convertUSDToCurrency = (amountUSD, currency) => currency === 'RWF' ? amountUSD * rwfPerUsd : amountUSD;
const formatCurrencyAmount = (amountUSD, currency) => {
    const converted = convertUSDToCurrency(amountUSD, currency);
    if (currency === 'RWF')
        return `FRW ${Math.round(converted).toLocaleString('en-US')}`;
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
};
const normalizeTravelerType = (value) => Object.prototype.hasOwnProperty.call(TRAVELER_TYPES, String(value)) ? String(value) : 'international';
/** Adult price in USD for this kind of traveller, or null when the data has no matching rate. */
const getResidencyPriceUSD = (entry, traveler) => {
    var _a, _b, _c;
    const tiers = (_a = entry.pricingDetails) === null || _a === void 0 ? void 0 : _a.tiers;
    if (!Array.isArray(tiers))
        return null;
    for (const audience of TRAVELER_TYPES[traveler].audiences) {
        const tier = tiers.find((t) => t.audience === audience && (!t.ageGroup || t.ageGroup === 'adult'));
        const amount = Number((_b = tier === null || tier === void 0 ? void 0 : tier.adult) !== null && _b !== void 0 ? _b : (_c = tier === null || tier === void 0 ? void 0 : tier.ratesByNights) === null || _c === void 0 ? void 0 : _c['1']);
        if (tier && Number.isFinite(amount) && amount > 0) {
            return tier.currency === 'RWF' ? amount / rwfPerUsd : amount;
        }
    }
    return null;
};
const parseBudgetProfile = (budget, days, groupSize, preferredCurrency) => {
    var _a;
    const raw = String(budget || '').trim();
    const currency = getBudgetCurrency(raw, preferredCurrency);
    const numericValue = Number((((_a = raw.match(/[\d,.]+/)) === null || _a === void 0 ? void 0 : _a[0]) || '').replace(/,/g, ''));
    const hasNumericBudget = Number.isFinite(numericValue) && numericValue > 0;
    const amountUSD = hasNumericBudget
        ? currency === 'RWF'
            ? numericValue / rwfPerUsd
            : numericValue
        : undefined;
    const perPersonPerDayUSD = amountUSD ? amountUSD / Math.max(1, days) / Math.max(1, groupSize) : undefined;
    let tier = 'flexible';
    if (perPersonPerDayUSD !== undefined) {
        if (perPersonPerDayUSD < 80)
            tier = 'budget';
        else if (perPersonPerDayUSD < 220)
            tier = 'mid-range';
        else
            tier = 'luxury';
    }
    else if (/(budget|cheap|affordable|low)/i.test(raw)) {
        tier = 'budget';
    }
    else if (/(luxury|premium|high|upscale)/i.test(raw)) {
        tier = 'luxury';
    }
    else if (/(moderate|mid|medium)/i.test(raw)) {
        tier = 'mid-range';
    }
    const guidanceByTier = {
        budget: 'Prioritize free/low-cost attractions, guesthouses, public transport, markets, and lower-cost wildlife alternatives. Do not include expensive permits unless they clearly fit the stated budget.',
        'mid-range': 'Balance comfort and cost: mid-range hotels, selective paid activities, and private transfers only where they materially improve the route.',
        luxury: 'Use premium lodges/hotels, private transfers, flagship permits, and more comfort-forward pacing where verified data supports it.',
        flexible: 'Use a balanced mix of costs and explain trade-offs where a premium activity is included.',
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
const getEntryPriceUSD = (entry) => {
    if (entry.priceUSD && entry.priceUSD > 0)
        return entry.priceUSD;
    if (entry.priceRWF && entry.priceRWF > 0)
        return entry.priceRWF / rwfPerUsd;
    return 0;
};
// Nobody gives hotel nights, transport or permits away: no price there means we don't know it.
const isPriceUnknown = (entry) => {
    var _a, _b;
    return getEntryPriceUSD(entry) === 0 &&
        (['accommodation', 'transport', 'permit'].includes(entry.category) || !!((_a = entry.tags) === null || _a === void 0 ? void 0 : _a.includes('food-and-drink')) ||
            (!!((_b = entry.tags) === null || _b === void 0 ? void 0 : _b.includes('day-out')) && !entry.tags.includes('free')));
};
const formatEntryPrice = (entry, currency) => {
    const entryPriceUSD = getEntryPriceUSD(entry);
    if (isPriceUnknown(entry))
        return 'not published, tell the traveler to confirm it';
    if (entryPriceUSD <= 0)
        return 'no listed entry fee';
    const unit = entry.category === 'accommodation' ? ' per room per night' : '';
    return `${formatCurrencyAmount(entryPriceUSD, currency)}${unit}`;
};
const getSearchableEntryText = (entry) => [
    entry.name,
    entry.location,
    entry.description,
    entry.category,
    ...(entry.tags || []),
].join(' ').toLowerCase();
// What kind of place it is. "Virunga Hotel" and "Virunga Lodge" are different businesses.
const TYPE_WORDS = new Set(['hotel', 'resort', 'lodge', 'boutique', 'restaurant', 'guesthouse', 'motel', 'apartments', 'apartment', 'suites', 'suite']);
const toWords = (value) => String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/guest house/g, 'guesthouse')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
const normalizeMatchText = (value) => toWords(value).filter((word) => word !== 'the' && !TYPE_WORDS.has(word)).join(' ');
// Once words like "hotel" are removed, these say where a hotel is, not which one it is.
const PLACE_WORDS = new Set(['kigali', 'musanze', 'rubavu', 'gisenyi', 'karongi', 'kibuye', 'huye', 'nyungwe', 'akagera', 'virunga', 'volcanoes', 'kivu', 'lake', 'rwanda', 'park', 'national']);
const isDistinctive = (shortName) => shortName.split(' ').some((word) => word.length >= 4 && !PLACE_WORDS.has(word));
const typesConflict = (left, right) => {
    const leftTypes = left.filter((word) => TYPE_WORDS.has(word));
    const rightTypes = right.filter((word) => TYPE_WORDS.has(word));
    return leftTypes.length > 0 && rightTypes.length > 0 && !leftTypes.some((word) => rightTypes.includes(word));
};
const isNamedIn = (text, hotelName) => {
    const name = toWords(hotelName).filter((word) => word !== 'the');
    const words = toWords(text).filter((word) => word !== 'the');
    if (name.length === 0)
        return false;
    if (` ${words.join(' ')} `.includes(` ${name.join(' ')} `))
        return true;
    // Older plans may shorten a name: "Chez Lando" for "Hotel Chez Lando". Accept that when what
    // is left still identifies the hotel and is not followed by a different kind of place.
    const short = name.filter((word) => !TYPE_WORDS.has(word));
    if (!isDistinctive(short.join(' ')))
        return false;
    return words.some((_, start) => {
        if (short.some((word, offset) => words[start + offset] !== word))
            return false;
        const neighbours = [words[start - 1], words[start + short.length]].filter(Boolean);
        return !typesConflict(neighbours, name);
    });
};
/** Splits a plan into its "Day N" sections. */
const splitIntoDays = (text) => {
    const sections = [];
    text.split('\n').forEach((line) => {
        const heading = line.match(/^#{1,4}\s*\**\s*day\s+(\d+)/i);
        if (heading)
            sections.push({ day: Number(heading[1]), text: line });
        else if (/^#{1,2}\s/.test(line))
            sections.push({ day: 0, text: line }); // totals, notes
        else if (sections.length > 0)
            sections[sections.length - 1].text += `\n${line}`;
    });
    return sections.filter((section) => section.day > 0);
};
const getTokenSet = (value) => new Set(normalizeMatchText(value)
    .split(' ')
    .filter((token) => token.length >= 3));
const getTokenOverlapScore = (left, right) => {
    const leftTokens = getTokenSet(left);
    const rightTokens = getTokenSet(right);
    if (leftTokens.size === 0 || rightTokens.size === 0)
        return 0;
    let overlap = 0;
    leftTokens.forEach((token) => {
        if (rightTokens.has(token))
            overlap += 1;
    });
    return overlap / Math.max(leftTokens.size, rightTokens.size);
};
const isHotelMatch = (suggestedName, hotelName) => {
    const normalizedSuggestion = normalizeMatchText(suggestedName);
    const normalizedHotel = normalizeMatchText(hotelName);
    if (!normalizedSuggestion || !normalizedHotel)
        return false;
    if (typesConflict(toWords(suggestedName), toWords(hotelName)))
        return false;
    if (normalizedSuggestion === normalizedHotel)
        return true;
    // "Kigali" alone would match every hotel in Kigali.
    if (!isDistinctive(normalizedSuggestion) || !isDistinctive(normalizedHotel))
        return false;
    return (` ${normalizedSuggestion} `.includes(` ${normalizedHotel} `) ||
        ` ${normalizedHotel} `.includes(` ${normalizedSuggestion} `) ||
        getTokenOverlapScore(suggestedName, hotelName) > 0.6);
};
// Matches whole words, so "art" finds "art" and "arts" but not "depart". Longer keywords may
// also start a word, so "museum" finds "museums".
const keywordPatterns = new Map();
const hasKeyword = (text, keyword) => {
    let pattern = keywordPatterns.get(keyword);
    if (!pattern) {
        const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        pattern = new RegExp(`(^|[^a-z0-9])${escaped}${keyword.length <= 5 ? '(s|es|ing|ers?)?([^a-z0-9]|$)' : ''}`);
        keywordPatterns.set(keyword, pattern);
    }
    return pattern.test(text);
};
const getEntryInterestMatches = (entry, interests) => {
    const searchable = getSearchableEntryText(entry);
    return interests.filter((interest) => {
        const keywords = interestKeywords[interest] || [interest];
        return keywords.some((keyword) => hasKeyword(searchable, keyword));
    });
};
const getLocationKey = (entry) => {
    const location = (entry.location || 'rwanda').toLowerCase();
    if (location.includes('kigali'))
        return 'kigali';
    if (location.includes('musanze') || location.includes('volcano'))
        return 'musanze/volcanoes';
    if (location.includes('nyungwe'))
        return 'nyungwe';
    if (location.includes('akagera'))
        return 'akagera';
    if (location.includes('rubavu') || location.includes('kivu') || location.includes('karongi'))
        return 'lake-kivu';
    if (location.includes('huye') || location.includes('nyanza'))
        return 'southern-cultural';
    return location.split(',')[0].trim() || 'rwanda';
};
const scoreEntry = (entry, interests, budgetProfile, days = 1, bookableIds = new Set()) => {
    const searchable = getSearchableEntryText(entry);
    let score = 0;
    const interestMatches = getEntryInterestMatches(entry, interests);
    score += interestMatches.length * 10;
    for (const interest of interests) {
        const keywords = interestKeywords[interest] || [interest];
        for (const keyword of keywords) {
            if (hasKeyword(searchable, keyword))
                score += 4;
        }
    }
    if (entry.category === 'activity')
        score += 5;
    if (entry.category === 'attraction')
        score += 5;
    if (entry.category === 'accommodation')
        score += 3;
    if (entry.category === 'transport')
        score += 2;
    if (entry.category === 'permit')
        score += 1;
    if (!isPriceUnknown(entry))
        score += 1;
    // A stay the traveler can book in the app is worth more than one they have to chase by email.
    if (bookableIds.has(entry.id))
        score += 8;
    const tierSignals = budgetProfile.tier === 'flexible' ? [] : budgetSignals[budgetProfile.tier];
    for (const signal of tierSignals) {
        if (hasKeyword(searchable, signal))
            score += 5;
    }
    const entryPriceUSD = getEntryPriceUSD(entry);
    if (budgetProfile.perPersonPerDayUSD && entryPriceUSD > 0) {
        // A night is paid every day. A permit is paid once, so weigh it against the whole trip.
        const paidOnce = entry.category === 'permit' || entry.category === 'activity';
        const allowance = budgetProfile.perPersonPerDayUSD * (paidOnce ? days : 1);
        if (entryPriceUSD <= allowance * 0.4)
            score += 5;
        if (entryPriceUSD <= allowance)
            score += 3;
        if (entryPriceUSD > allowance * 1.5)
            score -= 8;
        if (entryPriceUSD > allowance * 3)
            score -= 14;
    }
    // The thing they came for: someone who asks for gorillas needs the gorilla permit.
    const asksForGorillas = interests.includes('gorilla trekking');
    if (asksForGorillas && entry.category === 'permit' && hasKeyword(entry.name.toLowerCase(), 'gorilla'))
        score += 20;
    if (budgetProfile.tier === 'budget') {
        if (entry.category === 'permit' && entryPriceUSD >= 200)
            score -= 16;
        if (hasKeyword(searchable, 'private'))
            score -= 5;
        if (entryPriceUSD === 0 && !isPriceUnknown(entry))
            score += 4;
    }
    if (budgetProfile.tier === 'luxury') {
        if (entry.category === 'transport' && hasKeyword(searchable, 'bus'))
            score -= 5;
        if (entry.category === 'accommodation' && hasKeyword(searchable, 'budget'))
            score -= 8;
    }
    return score;
};
const selectRelevantEntries = (entries, interests, budgetProfile, days = 1, bookableIds = new Set()) => {
    const ranked = entries
        .map((entry) => ({ entry, score: scoreEntry(entry, interests, budgetProfile, days, bookableIds) }))
        .sort((a, b) => b.score - a.score)
        .map(({ entry }) => entry);
    const selected = [];
    const selectedIds = new Set();
    const categoryCounts = new Map();
    const locationCounts = new Map();
    const categoryCaps = {
        attraction: 14,
        activity: 14,
        accommodation: 9,
        transport: 6,
        permit: 5,
    };
    const pushEntry = (entry, enforceCaps = true) => {
        if (selectedIds.has(entry.id) || selected.length >= CONTEXT_ENTRY_LIMIT)
            return;
        const category = entry.category || 'other';
        const locationKey = getLocationKey(entry);
        const categoryCount = categoryCounts.get(category) || 0;
        const locationCount = locationCounts.get(locationKey) || 0;
        if (enforceCaps && categoryCaps[category] && categoryCount >= categoryCaps[category])
            return;
        if (enforceCaps && category === 'accommodation' && locationCount >= 3)
            return;
        if (enforceCaps && (category === 'activity' || category === 'attraction') && locationCount >= 6)
            return;
        selected.push(entry);
        selectedIds.add(entry.id);
        categoryCounts.set(category, categoryCount + 1);
        locationCounts.set(locationKey, locationCount + 1);
    };
    for (const interest of interests) {
        const interestRanked = ranked.filter((entry) => getEntryInterestMatches(entry, [interest]).length > 0);
        interestRanked.slice(0, 4).forEach((entry) => pushEntry(entry));
    }
    const addCategory = (category, limit) => {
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
class TourismRepository {
    /**
     * Hotels from the plan that can be booked in the app, in the order the plan visits them.
     */
    getSuggestedHotels(itineraryTexts) {
        return __awaiter(this, void 0, void 0, function* () {
            const hotelRows = yield database_1.database
                .select({
                hotel: schema_1.hotels,
                media: schema_1.hotelMedia,
                video: schema_1.videos,
            })
                .from(schema_1.hotels)
                .leftJoin(schema_1.hotelMedia, (0, drizzle_orm_1.eq)(schema_1.hotels.id, schema_1.hotelMedia.hotel_id))
                .leftJoin(schema_1.videos, (0, drizzle_orm_1.eq)(schema_1.hotels.id, schema_1.videos.hotel_id))
                .where((0, drizzle_orm_1.eq)(schema_1.hotels.status, 'active'));
            const prices = yield Hotels_basic_data_1.hotelRepository.getFromPrices();
            const hotelMap = new Map();
            const mediaIdsByHotel = new Map();
            const videoIdsByHotel = new Map();
            hotelRows.forEach((row) => {
                var _a, _b, _c, _d;
                const hotel = row.hotel;
                if (!itineraryTexts.some((text) => isNamedIn(text, hotel.name)))
                    return;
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
                        fromPrice: (_b = (_a = prices.get(hotel.id)) === null || _a === void 0 ? void 0 : _a.fromPrice) !== null && _b !== void 0 ? _b : null,
                        currency: (_d = (_c = prices.get(hotel.id)) === null || _c === void 0 ? void 0 : _c.currency) !== null && _d !== void 0 ? _d : null,
                        days: [],
                        media: [],
                        videos: [],
                    });
                    mediaIdsByHotel.set(hotel.id, new Set());
                    videoIdsByHotel.set(hotel.id, new Set());
                }
                const mappedHotel = hotelMap.get(hotel.id);
                const mediaIds = mediaIdsByHotel.get(hotel.id);
                const videoIds = videoIdsByHotel.get(hotel.id);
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
                    .map((hotel) => (Object.assign(Object.assign({}, hotel), { days: [...new Set(days.filter((d) => isNamedIn(d.text, hotel.name)).map((d) => d.day))].sort((a, b) => a - b) })))
                    .sort((a, b) => { var _a, _b; return ((_a = a.days[0]) !== null && _a !== void 0 ? _a : 99) - ((_b = b.days[0]) !== null && _b !== void 0 ? _b : 99); })
                    .slice(0, 6);
            });
        });
    }
    // Get all entries with optional filters
    getAllEntries(req) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { category, search } = req.query;
                let query = database_1.database.select().from(schema_1.tourismEntries);
                if (category && search) {
                    query = query.where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.tourismEntries.category, category), (0, drizzle_orm_1.or)((0, drizzle_orm_1.ilike)(schema_1.tourismEntries.name, `%${search}%`), (0, drizzle_orm_1.ilike)(schema_1.tourismEntries.location, `%${search}%`))));
                }
                else if (category) {
                    query = query.where((0, drizzle_orm_1.eq)(schema_1.tourismEntries.category, category));
                }
                else if (search) {
                    query = query.where((0, drizzle_orm_1.or)((0, drizzle_orm_1.ilike)(schema_1.tourismEntries.name, `%${search}%`), (0, drizzle_orm_1.ilike)(schema_1.tourismEntries.location, `%${search}%`)));
                }
                const [entries, details] = yield Promise.all([query, Places_1.placeRepository.getPublicDetails()]);
                return { data: entries.map((entry) => (Object.assign(Object.assign({}, entry), details.get(entry.id)))), status: helpers_1.HttpStatusCodes.OK, message: 'Entries fetched successfully' };
            }
            catch (error) {
                return { data: null, status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR, message: `Error: ${error}` };
            }
        });
    }
    // Create entry (admin only)
    createEntry(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const userId = (_a = req.user) === null || _a === void 0 ? void 0 : _a.id;
                const payload = Object.assign(Object.assign({}, req.body), { createdBy: userId });
                const [created] = yield database_1.database.insert(schema_1.tourismEntries).values(payload).returning();
                return { data: created, status: helpers_1.HttpStatusCodes.CREATED, message: 'Entry created' };
            }
            catch (error) {
                return { data: null, status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR, message: `Error: ${error}` };
            }
        });
    }
    // Update entry
    updateEntry(req) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { id } = req.params;
                const [updated] = yield database_1.database
                    .update(schema_1.tourismEntries)
                    .set(Object.assign(Object.assign({}, req.body), { updated_at: new Date() }))
                    .where((0, drizzle_orm_1.eq)(schema_1.tourismEntries.id, id))
                    .returning();
                return { data: updated, status: helpers_1.HttpStatusCodes.OK, message: 'Entry updated' };
            }
            catch (error) {
                return { data: null, status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR, message: `Error: ${error}` };
            }
        });
    }
    // Delete entry
    deleteEntry(req) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { id } = req.params;
                const [deleted] = yield database_1.database
                    .delete(schema_1.tourismEntries)
                    .where((0, drizzle_orm_1.eq)(schema_1.tourismEntries.id, id))
                    .returning();
                return { data: deleted, status: helpers_1.HttpStatusCodes.OK, message: 'Entry deleted' };
            }
            catch (error) {
                return { data: null, status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR, message: `Error: ${error}` };
            }
        });
    }
    // Generate itinerary using Claude + Rwanda tourism data (RAG)
    generateItinerary(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const userId = (_a = req.user) === null || _a === void 0 ? void 0 : _a.id;
                const { travelDates, budget, groupSize, interests, durationDays, currency, travelerType } = req.body;
                rwfPerUsd = yield fx_1.fxService.getRate('USD', 'RWF');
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
                const [storedEntries, bookableHotels, hotelPrices] = yield Promise.all([
                    database_1.database.select().from(schema_1.tourismEntries),
                    database_1.database.select({ id: schema_1.hotels.id, name: schema_1.hotels.name }).from(schema_1.hotels).where((0, drizzle_orm_1.eq)(schema_1.hotels.status, 'active')),
                    Hotels_basic_data_1.hotelRepository.getFromPrices(),
                ]);
                // Put the price this traveler will really pay on each entry: their residency rate for
                // parks and permits, and our own room rate for hotels that can be booked in the app.
                const bookableIds = new Set();
                const allEntries = storedEntries.map((entry) => {
                    if (entry.category === 'accommodation') {
                        const hotel = bookableHotels.find((h) => isHotelMatch(entry.name, h.name));
                        const rate = hotel && hotelPrices.get(hotel.id);
                        if (!hotel || !rate)
                            return entry;
                        bookableIds.add(entry.id);
                        const usd = rate.currency === 'RWF' ? Number(rate.fromPrice) / rwfPerUsd : Number(rate.fromPrice);
                        // The booking name, so the plan and the booking button say the same thing.
                        return Object.assign(Object.assign({}, entry), { name: hotel.name, priceUSD: usd, priceRWF: 0 });
                    }
                    const residencyPrice = getResidencyPriceUSD(entry, traveler);
                    return residencyPrice === null ? entry : Object.assign(Object.assign({}, entry), { priceUSD: residencyPrice, priceRWF: 0 });
                });
                const relevantEntries = selectRelevantEntries(allEntries, normalizedInterests, budgetProfile, requestedDays, bookableIds);
                // Build context from database (RAG)
                const context = relevantEntries.map(e => `[${e.category.toUpperCase()}] ${e.name} | ${e.location || 'Rwanda'} | ${truncate(e.description)} | Price: ${formatEntryPrice(e, preferredCurrency)} | Contact: ${e.bookingContact || 'N/A'}${bookableIds.has(e.id) ? ' | BOOKABLE IN APP' : ''} | Tags: ${(e.tags || []).filter((tag) => !tag.includes(':')).join(', ')}`).join('\n');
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
                let messages = [{ role: 'user', content: prompt }];
                for (let attempt = 0; attempt <= ITINERARY_MAX_CONTINUATIONS; attempt += 1) {
                    const response = yield anthropic.messages.create({
                        model: ITINERARY_MODEL,
                        max_tokens: ITINERARY_MAX_TOKENS,
                        // Claude Sonnet 5.6 always thinks first; low effort keeps the wait and the cost down.
                        thinking: { type: 'adaptive' },
                        output_config: { effort: 'low' },
                        messages
                    });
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
                            content: 'Continue exactly from where you stopped. Do not restart, do not repeat earlier sections, and finish the remaining itinerary days, cost tables, final trip total, and END OF ITINERARY line.'
                        }
                    ];
                }
                itineraryText = itineraryText.replace(/\n?END OF ITINERARY\s*$/i, '').trim();
                if (!itineraryText.trim()) {
                    return {
                        data: null,
                        status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR,
                        message: 'Itinerary generation returned an empty response'
                    };
                }
                const [suggestedHotels] = yield this.getSuggestedHotels([itineraryText]);
                // Save to database
                const [saved] = yield database_1.database.insert(schema_1.itineraries).values({
                    userId: userId,
                    rawText: itineraryText,
                    travelDates,
                    budget,
                    groupSize: requestedGroupSize,
                    interests: normalizedInterests,
                    durationDays: requestedDays,
                }).returning();
                return {
                    data: { itinerary: itineraryText, id: saved.id, hotels: suggestedHotels },
                    status: helpers_1.HttpStatusCodes.CREATED,
                    message: 'Itinerary generated successfully'
                };
            }
            catch (error) {
                // The reason (no API credit, wrong key, busy) is for us to read, not for the guest.
                console.error('[planner] could not write an itinerary:', error instanceof Error ? error.message : error);
                return {
                    data: null,
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR,
                    message: 'The trip planner is not available right now. Please try again later.',
                };
            }
        });
    }
    // Get saved itineraries for user
    getSavedItineraries(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const userId = (_a = req.user) === null || _a === void 0 ? void 0 : _a.id;
                const saved = yield database_1.database
                    .select()
                    .from(schema_1.itineraries)
                    .where((0, drizzle_orm_1.eq)(schema_1.itineraries.userId, userId))
                    .orderBy((0, drizzle_orm_1.desc)(schema_1.itineraries.created_at));
                const planHotels = yield this.getSuggestedHotels(saved.map((plan) => plan.rawText));
                return { data: saved.map((plan, i) => (Object.assign(Object.assign({}, plan), { hotels: planHotels[i] }))), status: helpers_1.HttpStatusCodes.OK, message: 'Itineraries fetched' };
            }
            catch (error) {
                return { data: null, status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR, message: `Error: ${error}` };
            }
        });
    }
}
exports.tourismRepository = new TourismRepository();

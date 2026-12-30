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
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.hotelRepository = void 0;
const helpers_1 = require("../utils/helpers");
const database_1 = require("../utils/config/database");
const drizzle_orm_1 = require("drizzle-orm");
const schema_1 = require("../utils/config/schema");
const RolesAndPermissions_1 = require("../middleware/RolesAndPermissions");
const User_1 = require("./User");
const sendEmails_1 = require("./sendEmails");
const Flutterwave = require('flutterwave-node-v3');
const flw = new Flutterwave(helpers_1.SECRETS.FLW_PUBLIC_KEY, helpers_1.SECRETS.FLW_SECRET_KEY);
const AuthData = new User_1.AuthenticationRepository();
// Never send these to the app: anyone can open a hotel profile.
const publicHotel = (hotel) => {
    const { access_password, account_bank, account_number, bank_name, subaccount_id, management_email, management_name, commission_rate } = hotel, visible = __rest(hotel, ["access_password", "account_bank", "account_number", "bank_name", "subaccount_id", "management_email", "management_name", "commission_rate"]);
    return visible;
};
// Only Via staff may change these. A hotel editing its own page must not be able to set
// its commission, its payout account or its paid placement.
const STAFF_ONLY_FIELDS = [
    'commission_rate', 'subaccount_id', 'account_bank', 'account_number', 'bank_name',
    'sponsored', 'status', 'star_rating', 'management_email',
];
class Hotels {
    /** Lowest nightly room price per hotel, so cards can show a real "from" price. */
    getFromPrices() {
        return __awaiter(this, void 0, void 0, function* () {
            const rates = yield database_1.database
                .select({ hotelId: schema_1.room.hotel_id, fee: (0, drizzle_orm_1.sql) `MIN(${schema_1.roomPricing.roomFee})`, currency: schema_1.roomPricing.currency })
                .from(schema_1.room)
                .innerJoin(schema_1.roomPricing, (0, drizzle_orm_1.eq)(schema_1.roomPricing.roomTypeId, schema_1.room.id))
                .groupBy(schema_1.room.hotel_id, schema_1.roomPricing.currency);
            return new Map(rates.map((r) => [r.hotelId, { fromPrice: r.fee, currency: r.currency }]));
        });
    }
    /** Average and number of guest reviews per hotel. Hotels without reviews are absent. */
    getReviewScores() {
        return __awaiter(this, void 0, void 0, function* () {
            const scores = yield database_1.database
                .select({
                hotelId: schema_1.reviews.hotel_id,
                average: (0, drizzle_orm_1.sql) `ROUND(AVG(${schema_1.reviews.rating}), 1)`,
                count: (0, drizzle_orm_1.sql) `COUNT(*)::int`,
            })
                .from(schema_1.reviews)
                .groupBy(schema_1.reviews.hotel_id);
            return new Map(scores.map((s) => [s.hotelId, { reviewAverage: Number(s.average), reviewCount: s.count }]));
        });
    }
    // Create - Register New Hotel
    createHotel(req) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const hotelData = {
                    name: req.body.name,
                    short_description: req.body.short_description,
                    long_description: req.body.long_description,
                    star_rating: req.body.star_rating,
                    property_type: req.body.property_type,
                    built_year: req.body.built_year,
                    last_renovation_year: req.body.last_renovation_year,
                    category: req.body.category,
                    street_address: req.body.street_address,
                    city: req.body.city,
                    state: req.body.state,
                    province: req.body.province,
                    country: req.body.country,
                    postal_code: req.body.postal_code,
                    latitude: req.body.latitude,
                    longitude: req.body.longitude,
                    map_url: req.body.map_url,
                    total_rooms: req.body.total_rooms,
                    cancellation_policy: req.body.cancellation_policy,
                    payment_options: req.body.payment_options,
                    menu_download_url: req.body.menu_download_url,
                    sponsored: req.body.sponsored,
                    status: req.body.status,
                    management_email: req.body.management_email,
                    management_name: req.body.management_name
                };
                const hotelDataSubAccountPayload = {
                    account_bank: req.body.account_bank,
                    account_number: req.body.account_number,
                    business_name: hotelData.name,
                    country: "RW",
                    business_mobile: req.body.business_mobile,
                    business_email: req.body.business_email,
                    business_contact: req.body.business_contact,
                    business_contact_mobile: req.body.business_contact_mobile,
                    split_type: 'percentage',
                    split_value: 0.05,
                };
                // First Create a payment subAccount
                const response = yield flw.Subaccount.create(hotelDataSubAccountPayload);
                const { status, message } = response;
                if (status === "success") {
                    const subAccountInfo = response.data;
                    const hotelPayload = Object.assign(Object.assign({}, hotelData), { account_bank: subAccountInfo.account_bank, account_number: subAccountInfo.account_number, bank_name: subAccountInfo.bank_name, business_name: hotelData.name, subaccount_id: subAccountInfo.subaccount_id, country: "RW", business_mobile: req.body.business_mobile, business_email: req.body.business_email, business_contact: req.body.business_contact, business_contact_mobile: req.body.business_contact_mobile, split_type: 'percentage', split_value: 0.05 });
                    const [createdHotel] = yield database_1.database
                        .insert(schema_1.hotels)
                        .values(hotelPayload)
                        .returning();
                    const userExists = yield AuthData.checkExistingUserWithData(hotelData.management_email);
                    const { emailValidationStatus, data: existingManager } = userExists;
                    if (emailValidationStatus !== helpers_1.HttpStatusCodes.OK && (existingManager === null || existingManager === void 0 ? void 0 : existingManager.id)) {
                        yield database_1.database.insert(schema_1.hotelManagement).values({
                            user_id: existingManager.id,
                            hotel_id: createdHotel.id
                        });
                        const updatedRoles = yield database_1.database.update(schema_1.userRolesTable).set({
                            roles: "hotel-manager"
                        }).where((0, drizzle_orm_1.eq)(schema_1.userRolesTable.user_id, existingManager.id)).returning();
                        if (updatedRoles.length === 0) {
                            yield database_1.database.insert(schema_1.userRolesTable).values({
                                user_id: existingManager.id,
                                roles: "hotel-manager"
                            });
                        }
                        return {
                            data: publicHotel(createdHotel),
                            message: 'Hotel profile successfully created and linked to the existing hotel manager.',
                            status: helpers_1.HttpStatusCodes.CREATED,
                        };
                    }
                    // Generate password
                    const password = AuthData.generateSecurePassword();
                    const hashedPassword = yield AuthData.hashPassword(password);
                    const newUser = yield AuthData.createUser({
                        username: hotelData.management_name,
                        email: hotelData.management_email,
                        password: hashedPassword,
                        email_verified: false
                    });
                    // Insert Credentials into Hotel Management
                    yield database_1.database.insert(schema_1.hotelManagement).values({
                        user_id: newUser.id,
                        hotel_id: createdHotel.id
                    });
                    yield database_1.database.insert(schema_1.userRolesTable).values({
                        user_id: newUser.id,
                        roles: "hotel-manager"
                    });
                    yield (0, sendEmails_1.sendHotelManagementCredentials)({
                        username: newUser.username,
                        password,
                        managerEmail: newUser.email,
                        subject: "Your Hotel Management Access Credentials"
                    });
                    return {
                        data: publicHotel(createdHotel),
                        message: 'Hotel profile successfully created. Security credentials for hotel management have been sent via email.',
                        status: helpers_1.HttpStatusCodes.CREATED,
                    };
                }
                return {
                    message: `Something went wrong while registering Banking data`,
                    status: helpers_1.HttpStatusCodes.CREATED,
                };
            }
            catch (error) {
                return {
                    data: null,
                    message: error instanceof Error ? error.message : 'An unknown error occurred',
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR,
                };
            }
        });
    }
    // Read - Get All Hotels
    getAllHotels() {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const rawResults = yield database_1.database
                    .select({
                    // Hotel details
                    id: schema_1.hotels.id,
                    name: schema_1.hotels.name,
                    shortDescription: schema_1.hotels.short_description,
                    longDescription: schema_1.hotels.long_description,
                    starRating: schema_1.hotels.star_rating,
                    propertyType: schema_1.hotels.property_type,
                    builtYear: schema_1.hotels.built_year,
                    lastRenovationYear: schema_1.hotels.last_renovation_year,
                    category: schema_1.hotels.category,
                    // Location details
                    streetAddress: schema_1.hotels.street_address,
                    city: schema_1.hotels.city,
                    state: schema_1.hotels.state,
                    province: schema_1.hotels.province,
                    country: schema_1.hotels.country,
                    postalCode: schema_1.hotels.postal_code,
                    latitude: schema_1.hotels.latitude,
                    longitude: schema_1.hotels.longitude,
                    mapUrl: schema_1.hotels.map_url,
                    // Services
                    totalRooms: schema_1.hotels.total_rooms,
                    cancellationPolicy: schema_1.hotels.cancellation_policy,
                    paymentOptions: schema_1.hotels.payment_options,
                    menuDownloadUrl: schema_1.hotels.menu_download_url,
                    sponsored: schema_1.hotels.sponsored,
                    status: schema_1.hotels.status,
                    // Media details
                    media: schema_1.hotelMedia
                })
                    .from(schema_1.hotels)
                    .leftJoin(schema_1.hotelMedia, (0, drizzle_orm_1.eq)(schema_1.hotels.id, schema_1.hotelMedia.hotel_id))
                    .where((0, drizzle_orm_1.eq)(schema_1.hotels.status, 'active'));
                // Process results to group by hotel
                const hotelsMap = new Map();
                rawResults.forEach(row => {
                    if (!hotelsMap.has(row.id)) {
                        hotelsMap.set(row.id, Object.assign(Object.assign({}, row), { media: row.media ? [row.media] : [] }));
                    }
                    else {
                        if (row.media) {
                            hotelsMap.get(row.id).media.push(row.media);
                        }
                    }
                });
                const [prices, scores] = yield Promise.all([this.getFromPrices(), this.getReviewScores()]);
                const hotelsWithMedia = Array.from(hotelsMap.values()).map((hotel) => {
                    var _a, _b, _c, _d, _e, _f, _g, _h;
                    return (Object.assign(Object.assign({}, hotel), { fromPrice: (_b = (_a = prices.get(hotel.id)) === null || _a === void 0 ? void 0 : _a.fromPrice) !== null && _b !== void 0 ? _b : null, currency: (_d = (_c = prices.get(hotel.id)) === null || _c === void 0 ? void 0 : _c.currency) !== null && _d !== void 0 ? _d : null, reviewAverage: (_f = (_e = scores.get(hotel.id)) === null || _e === void 0 ? void 0 : _e.reviewAverage) !== null && _f !== void 0 ? _f : null, reviewCount: (_h = (_g = scores.get(hotel.id)) === null || _g === void 0 ? void 0 : _g.reviewCount) !== null && _h !== void 0 ? _h : 0 }));
                });
                return {
                    data: hotelsWithMedia,
                    message: 'Hotels fetched successfully',
                    status: helpers_1.HttpStatusCodes.OK,
                };
            }
            catch (error) {
                return {
                    data: null,
                    message: error instanceof Error ? error.message : 'An unknown error occurred',
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR,
                };
            }
        });
    }
    // Read - Get Specific Hotel
    getSpecificHotel(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const hotelId = req.params.hotelId;
            try {
                // Fetch Hotel Base Information
                const hotelBase = yield database_1.database
                    .select()
                    .from(schema_1.hotels)
                    .where((0, drizzle_orm_1.eq)(schema_1.hotels.id, hotelId))
                    .execute();
                if (hotelBase.length === 0) {
                    return {
                        data: null,
                        message: 'Hotel not found',
                        status: helpers_1.HttpStatusCodes.NOT_FOUND,
                    };
                }
                // Fetch Media in a separate query
                const mediaList = yield database_1.database
                    .select({
                    id: schema_1.hotelMedia.id,
                    mediaType: schema_1.hotelMedia.media_type,
                    url: schema_1.hotelMedia.url,
                })
                    .from(schema_1.hotelMedia)
                    .where((0, drizzle_orm_1.eq)(schema_1.hotelMedia.hotel_id, hotelId))
                    .execute();
                // Fetch Rooms with Pricing
                const roomsWithPricing = yield database_1.database
                    .select({
                    roomId: schema_1.room.id,
                    roomType: schema_1.room.type,
                    description: schema_1.room.description,
                    totalInventory: schema_1.room.total_inventory,
                    maxOccupancy: schema_1.room.max_occupancy,
                    roomFee: schema_1.roomPricing.roomFee,
                    serviceFee: schema_1.roomPricing.serviceFee,
                    currency: schema_1.roomPricing.currency,
                })
                    .from(schema_1.room)
                    .leftJoin(schema_1.roomPricing, (0, drizzle_orm_1.eq)(schema_1.room.id, schema_1.roomPricing.roomTypeId))
                    .where((0, drizzle_orm_1.eq)(schema_1.room.hotel_id, hotelId))
                    .execute();
                // Construct complete hotel profile
                const score = (yield this.getReviewScores()).get(hotelId);
                const hotelProfile = Object.assign(Object.assign({}, publicHotel(hotelBase[0])), { reviewAverage: (_a = score === null || score === void 0 ? void 0 : score.reviewAverage) !== null && _a !== void 0 ? _a : null, reviewCount: (_b = score === null || score === void 0 ? void 0 : score.reviewCount) !== null && _b !== void 0 ? _b : 0, media: mediaList, rooms: roomsWithPricing });
                return {
                    data: hotelProfile,
                    message: 'Hotel Profile fetched successfully',
                    status: helpers_1.HttpStatusCodes.OK,
                };
            }
            catch (error) {
                console.error('Hotel Profile Fetch Error:', error);
                return {
                    data: null,
                    message: `Error retrieving hotel profile, ${error}`,
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR,
                };
            }
        });
    }
    getHotelById(hotelId) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                // Fetch Hotel Base Information
                const [hotelBase] = yield database_1.database
                    .select()
                    .from(schema_1.hotels)
                    .where((0, drizzle_orm_1.eq)(schema_1.hotels.id, hotelId))
                    .execute();
                if (!hotelBase) {
                    return {
                        data: null,
                        message: 'Hotel not found',
                        status: helpers_1.HttpStatusCodes.NOT_FOUND,
                    };
                }
                return {
                    status: helpers_1.HttpStatusCodes.OK,
                    message: "Hotel Profile Data fetched successfully",
                    data: hotelBase
                };
            }
            catch (error) {
                console.error('Hotel Profile Fetch Error:', error);
                return {
                    data: null,
                    message: `Error retrieving hotel profile, ${error}`,
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR,
                };
            }
        });
    }
    // Update - Update Hotel
    updateHotel(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const hotelId = req.params.hotelId;
            const _b = req.body, { id, access_password, created_at } = _b, updateData = __rest(_b, ["id", "access_password", "created_at"]);
            if (((_a = req.user) === null || _a === void 0 ? void 0 : _a.role) !== RolesAndPermissions_1.UserRole.VIA_ADMIN) {
                STAFF_ONLY_FIELDS.forEach((field) => delete updateData[field]);
            }
            try {
                const [existingHotel] = yield database_1.database
                    .select()
                    .from(schema_1.hotels)
                    .where((0, drizzle_orm_1.eq)(schema_1.hotels.id, hotelId));
                if (!existingHotel) {
                    return {
                        data: null,
                        message: 'Hotel not found',
                        status: helpers_1.HttpStatusCodes.NOT_FOUND,
                    };
                }
                const updatedData = Object.assign(Object.assign(Object.assign(Object.assign({}, updateData), (updateData.check_in_time && {
                    check_in_time: new Date(updateData.check_in_time),
                })), (updateData.check_out_time && {
                    check_out_time: new Date(updateData.check_out_time),
                })), { updated_at: new Date() });
                const [updatedHotel] = yield database_1.database
                    .update(schema_1.hotels)
                    .set(updatedData)
                    .where((0, drizzle_orm_1.eq)(schema_1.hotels.id, hotelId))
                    .returning();
                return {
                    data: publicHotel(updatedHotel),
                    message: 'Hotel updated successfully',
                    status: helpers_1.HttpStatusCodes.OK,
                };
            }
            catch (error) {
                return {
                    data: null,
                    message: error instanceof Error ? error.message : 'An unknown error occurred',
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR,
                };
            }
        });
    }
    // Delete - Delete Specific Hotel (Soft Delete)
    deleteHotel(req) {
        return __awaiter(this, void 0, void 0, function* () {
            const hotelId = req.params.hotelId;
            try {
                const [deletedHotel] = yield database_1.database
                    .update(schema_1.hotels)
                    .set({
                    status: 'inactive',
                    updated_at: new Date(),
                })
                    .where((0, drizzle_orm_1.eq)(schema_1.hotels.id, hotelId))
                    .returning();
                if (!deletedHotel) {
                    return {
                        data: null,
                        message: 'Hotel not found',
                        status: helpers_1.HttpStatusCodes.NOT_FOUND,
                    };
                }
                return {
                    data: publicHotel(deletedHotel),
                    message: 'Hotel deleted successfully',
                    status: helpers_1.HttpStatusCodes.OK,
                };
            }
            catch (error) {
                return {
                    data: null,
                    message: error instanceof Error ? error.message : 'An unknown error occurred',
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR,
                };
            }
        });
    }
}
exports.hotelRepository = new Hotels();

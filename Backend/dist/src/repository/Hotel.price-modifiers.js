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
exports.priceModifierOperation = void 0;
const helpers_1 = require("../utils/helpers");
const database_1 = require("../utils/config/database");
const drizzle_orm_1 = require("drizzle-orm");
const schema_1 = require("../utils/config/schema");
class PriceModifierOperations {
    createPriceModifier(req) {
        return __awaiter(this, void 0, void 0, function* () {
            const roomTypeId = req.params.roomTypeId;
            try {
                const modifierData = {
                    roomTypeId: roomTypeId,
                    percentage: req.body.percentage,
                    start_date: new Date(req.body.start_date),
                    end_date: new Date(req.body.end_date)
                };
                const [createdModifier] = yield database_1.database
                    .insert(schema_1.priceModifiers)
                    .values(modifierData)
                    .returning();
                return {
                    data: createdModifier,
                    message: "Price modifier created successfully",
                    status: helpers_1.HttpStatusCodes.CREATED
                };
            }
            catch (error) {
                return {
                    data: null,
                    message: error instanceof Error ? error.message : 'An unknown error occurred',
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR
                };
            }
        });
    }
    getPriceModifiersByroomTypeId(req) {
        return __awaiter(this, void 0, void 0, function* () {
            const roomTypeId = req.params.roomTypeId;
            try {
                const modifiers = yield database_1.database
                    .select()
                    .from(schema_1.priceModifiers)
                    .where((0, drizzle_orm_1.eq)(schema_1.priceModifiers.roomTypeId, roomTypeId));
                return {
                    data: modifiers,
                    message: "Price modifiers fetched successfully",
                    status: helpers_1.HttpStatusCodes.OK
                };
            }
            catch (error) {
                return {
                    data: null,
                    message: error instanceof Error ? error.message : 'An unknown error occurred',
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR
                };
            }
        });
    }
    // Discounts guests can book right now, best first, one per hotel
    getHotDeals(_req) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const now = new Date();
                const rows = yield database_1.database
                    .select({
                    hotelId: schema_1.hotels.id,
                    hotelName: schema_1.hotels.name,
                    city: schema_1.hotels.city,
                    roomType: schema_1.room.type,
                    discountPercentage: schema_1.priceModifiers.percentage,
                    discountStartDate: schema_1.priceModifiers.start_date,
                    discountEndDate: schema_1.priceModifiers.end_date,
                    roomFee: schema_1.roomPricing.roomFee,
                    currency: schema_1.roomPricing.currency,
                    image: (0, drizzle_orm_1.sql) `(SELECT ${schema_1.hotelMedia.url} FROM ${schema_1.hotelMedia} WHERE ${schema_1.hotelMedia.hotel_id} = ${schema_1.hotels.id} AND ${schema_1.hotelMedia.media_type} = 'photo' LIMIT 1)`,
                })
                    .from(schema_1.priceModifiers)
                    .innerJoin(schema_1.room, (0, drizzle_orm_1.eq)(schema_1.priceModifiers.roomTypeId, schema_1.room.id))
                    .innerJoin(schema_1.roomPricing, (0, drizzle_orm_1.eq)(schema_1.roomPricing.roomTypeId, schema_1.room.id))
                    .innerJoin(schema_1.hotels, (0, drizzle_orm_1.eq)(schema_1.room.hotel_id, schema_1.hotels.id))
                    .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.hotels.status, 'active'), (0, drizzle_orm_1.gt)(schema_1.priceModifiers.percentage, '0'), (0, drizzle_orm_1.lte)(schema_1.priceModifiers.start_date, now), (0, drizzle_orm_1.gte)(schema_1.priceModifiers.end_date, now)))
                    .orderBy((0, drizzle_orm_1.desc)(schema_1.priceModifiers.percentage));
                const seen = new Set();
                const deals = rows
                    .filter((row) => !seen.has(row.hotelId) && seen.add(row.hotelId))
                    .map((row) => (Object.assign(Object.assign({}, row), { dealPrice: (Number(row.roomFee) * (1 - Number(row.discountPercentage) / 100)).toFixed(2) })));
                return {
                    data: deals,
                    message: "Price modifiers fetched successfully",
                    status: helpers_1.HttpStatusCodes.OK
                };
            }
            catch (error) {
                return {
                    data: null,
                    message: error instanceof Error ? error.message : 'An unknown error occurred',
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR
                };
            }
        });
    }
    updatePriceModifier(req) {
        return __awaiter(this, void 0, void 0, function* () {
            const { roomTypeId, discountId } = req.params;
            // The caller was checked against this room only, so the body must not name another.
            const _a = req.body, { id, roomTypeId: _otherRoom, created_at } = _a, updateData = __rest(_a, ["id", "roomTypeId", "created_at"]);
            try {
                const updatedData = Object.assign(Object.assign({}, updateData), { updated_at: new Date(), start_date: updateData.start_date ? new Date(updateData.start_date) : undefined, end_date: updateData.end_date ? new Date(updateData.end_date) : undefined });
                const [updatedModifier] = yield database_1.database
                    .update(schema_1.priceModifiers)
                    .set(updatedData)
                    .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.priceModifiers.roomTypeId, roomTypeId), (0, drizzle_orm_1.eq)(schema_1.priceModifiers.id, discountId)))
                    .returning();
                if (!updatedModifier) {
                    return {
                        data: null,
                        message: "Price modifier not found",
                        status: helpers_1.HttpStatusCodes.NOT_FOUND
                    };
                }
                return {
                    data: updatedModifier,
                    message: "Price modifier updated successfully",
                    status: helpers_1.HttpStatusCodes.OK
                };
            }
            catch (error) {
                return {
                    data: null,
                    message: error instanceof Error ? error.message : 'An unknown error occurred',
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR
                };
            }
        });
    }
    deletePriceModifier(req) {
        return __awaiter(this, void 0, void 0, function* () {
            const { roomTypeId, discountId } = req.params;
            try {
                const [deletedModifier] = yield database_1.database
                    .delete(schema_1.priceModifiers)
                    .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.priceModifiers.roomTypeId, roomTypeId), (0, drizzle_orm_1.eq)(schema_1.priceModifiers.id, discountId)))
                    .returning();
                if (!deletedModifier) {
                    return {
                        data: null,
                        message: "Price modifier not found",
                        status: helpers_1.HttpStatusCodes.NOT_FOUND
                    };
                }
                return {
                    data: deletedModifier,
                    message: "Price modifier deleted successfully",
                    status: helpers_1.HttpStatusCodes.OK
                };
            }
            catch (error) {
                return {
                    data: null,
                    message: error instanceof Error ? error.message : 'An unknown error occurred',
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR
                };
            }
        });
    }
}
exports.priceModifierOperation = new PriceModifierOperations();

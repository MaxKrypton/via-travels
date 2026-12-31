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
Object.defineProperty(exports, "__esModule", { value: true });
exports.HotelPricingAvailabilityRoutes = void 0;
const express_1 = require("express");
const Hotel_pricing_availability_1 = require("../services/Hotel.pricing-availability");
const partnerAuth_1 = require("../middleware/partnerAuth");
const Hotel_pricing_availability_2 = require("../repository/Hotel.pricing-availability");
const hotelAuthMiddleware_1 = require("../middleware/hotelAuthMiddleware");
const schema_1 = require("../utils/config/schema");
const RolesAndPermissions_1 = require("../middleware/RolesAndPermissions");
exports.HotelPricingAvailabilityRoutes = (0, express_1.Router)();
// Room Pricing Operations
exports.HotelPricingAvailabilityRoutes.get('/roomPricing/:roomTypeId', (req, res) => {
    return Hotel_pricing_availability_1.RoomOperationService.getRoomPricingByRoomId(req, res);
});
exports.HotelPricingAvailabilityRoutes.post('/roomPricing/:roomTypeId', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToRecord('roomTypeId', schema_1.room), (req, res) => {
    return Hotel_pricing_availability_1.RoomOperationService.createRoomPricing(req, res);
});
exports.HotelPricingAvailabilityRoutes.put('/roomPricing/:roomTypeId', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToRecord('roomTypeId', schema_1.room), (0, partnerAuth_1.handle)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const result = yield Hotel_pricing_availability_2.roomOperationsRepository.saveRoomTypePricing(req);
    return res.status(result.status).json(result);
})));
exports.HotelPricingAvailabilityRoutes.patch('/roomPricing/:roomTypeId/:pricingId', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToRecord('roomTypeId', schema_1.room), (req, res) => {
    return Hotel_pricing_availability_1.RoomOperationService.updateRoomPricing(req, res);
});
exports.HotelPricingAvailabilityRoutes.delete('/roomPricing/:roomTypeId/:pricingId', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToRecord('roomTypeId', schema_1.room), (req, res) => {
    return Hotel_pricing_availability_1.RoomOperationService.deleteRoomPricing(req, res);
});
// Room Availability
exports.HotelPricingAvailabilityRoutes.post('/roomAvailability/:roomTypeId', (req, res) => {
    return Hotel_pricing_availability_1.RoomOperationService.getRoomAvailability(req, res);
});

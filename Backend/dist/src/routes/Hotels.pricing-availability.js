"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HotelPricingAvailabilityRoutes = void 0;
const express_1 = require("express");
const Hotel_pricing_availability_1 = require("../services/Hotel.pricing-availability");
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

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HotelPriceModifiersRoutes = void 0;
const express_1 = require("express");
const Hotel_price_modifiers_1 = require("../services/Hotel.price-modifiers");
const hotelAuthMiddleware_1 = require("../middleware/hotelAuthMiddleware");
const schema_1 = require("../utils/config/schema");
const RolesAndPermissions_1 = require("../middleware/RolesAndPermissions");
exports.HotelPriceModifiersRoutes = (0, express_1.Router)();
exports.HotelPriceModifiersRoutes.post('/create/:roomTypeId', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToRecord('roomTypeId', schema_1.room), (req, res) => {
    return Hotel_price_modifiers_1.HotelPriceModifierService.createPriceModifier(req, res);
});
// Before '/:roomTypeId', or Express reads "hot-deals" as a room id.
exports.HotelPriceModifiersRoutes.get('/hot-deals', (req, res) => {
    return Hotel_price_modifiers_1.HotelPriceModifierService.getHotDeals(req, res);
});
exports.HotelPriceModifiersRoutes.get('/:roomTypeId', (req, res) => {
    return Hotel_price_modifiers_1.HotelPriceModifierService.getPriceModifiersByRoomTypeId(req, res);
});
exports.HotelPriceModifiersRoutes.patch('/update/:roomTypeId/:discountId', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToRecord('roomTypeId', schema_1.room), (req, res) => {
    return Hotel_price_modifiers_1.HotelPriceModifierService.updatePriceModifier(req, res);
});
exports.HotelPriceModifiersRoutes.delete('/delete/:roomTypeId/:discountId', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToRecord('roomTypeId', schema_1.room), (req, res) => {
    return Hotel_price_modifiers_1.HotelPriceModifierService.deletePriceModifier(req, res);
});

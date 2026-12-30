"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HotelRoomsRoutes = void 0;
const express_1 = require("express");
const Hotel_room_1 = require("../services/Hotel.room");
const hotelAuthMiddleware_1 = require("../middleware/hotelAuthMiddleware");
const RolesAndPermissions_1 = require("../middleware/RolesAndPermissions");
exports.HotelRoomsRoutes = (0, express_1.Router)();
exports.HotelRoomsRoutes.get('/:hotelId', (req, res) => {
    return Hotel_room_1.HotelRoomService.getRoomTypeByHotelId(req, res);
});
exports.HotelRoomsRoutes.get('/:hotelId/:roomTypeId', (req, res) => {
    return Hotel_room_1.HotelRoomService.getSpecificRoomType(req, res);
});
exports.HotelRoomsRoutes.post('/register/:hotelId', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToHotel, (req, res) => {
    return Hotel_room_1.HotelRoomService.createRoomType(req, res);
});
exports.HotelRoomsRoutes.patch('/update/:hotelId/:roomTypeId', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToHotel, (req, res) => {
    return Hotel_room_1.HotelRoomService.updateRoomTypeDetails(req, res);
});
exports.HotelRoomsRoutes.delete('/delete/:hotelId/:roomTypeId', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToHotel, (req, res) => {
    return Hotel_room_1.HotelRoomService.deleteRoomType(req, res);
});

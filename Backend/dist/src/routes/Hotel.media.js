"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.HotelMediaRoute = void 0;
// routes/hotelMedia.ts
const express_1 = require("express");
const Hotel_media_1 = require("../services/Hotel.media");
const multer_1 = require("../utils/config/multer");
const hotelAuthMiddleware_1 = require("../middleware/hotelAuthMiddleware");
const contentAwareImageMiddleware_1 = __importDefault(require("../middleware/contentAwareImageMiddleware"));
const schema_1 = require("../utils/config/schema");
const RolesAndPermissions_1 = require("../middleware/RolesAndPermissions");
exports.HotelMediaRoute = (0, express_1.Router)();
// Get all media for a hotel
exports.HotelMediaRoute.get('/hotel/:hotelId', (req, res) => {
    return Hotel_media_1.hotelMediaService.getHotelMedia(req, res);
});
// Upload media
exports.HotelMediaRoute.post('/upload/:hotelId', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToHotel, multer_1.upload.single('media'), (0, contentAwareImageMiddleware_1.default)({
    maxWidth: 1200,
    maxHeight: 1200,
    quality: 85
}), (req, res) => {
    return Hotel_media_1.hotelMediaService.uploadMedia(req, res);
});
// Update media details
exports.HotelMediaRoute.patch('/update/:mediaId', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToRecord('mediaId', schema_1.hotelMedia), (0, contentAwareImageMiddleware_1.default)({
    maxWidth: 1200,
    maxHeight: 1200,
    quality: 85
}), (req, res) => {
    return Hotel_media_1.hotelMediaService.updateMedia(req, res);
});
// Delete media
exports.HotelMediaRoute.delete('/delete/:mediaId', hotelAuthMiddleware_1.hotelAuthMiddleware, RolesAndPermissions_1.rolesAndPermissions.hotelManagerOrAdminPermitted, RolesAndPermissions_1.rolesAndPermissions.scopedToRecord('mediaId', schema_1.hotelMedia), (req, res) => {
    return Hotel_media_1.hotelMediaService.deleteMedia(req, res);
});

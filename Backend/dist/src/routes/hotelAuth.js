"use strict";
// Hotel-specific authentication routes
// Hotels login with their Hotel ID instead of email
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
const express_1 = __importDefault(require("express"));
const hotelAuthService_1 = require("../services/hotelAuthService");
const authMiddleware_1 = require("../middleware/authMiddleware");
const rateLimit_1 = require("../middleware/rateLimit");
const RolesAndPermissions_1 = require("../middleware/RolesAndPermissions");
const hotelAuthMiddleware_1 = require("../middleware/hotelAuthMiddleware");
const Router = express_1.default.Router();
const hotelAuthService = new hotelAuthService_1.HotelAuthenticationService();
/**
 * POST /hotel-auth/login
 * Hotel login with Hotel ID and password
 * Body: { hotel_id: string, password: string }
 */
Router.post('/login', rateLimit_1.authRateLimit, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    hotelAuthService.loginWithHotelId(req, res);
}));
/**
 * POST /hotel-auth/set-password
 * Set or update hotel password (admin only)
 * Body: { hotel_id: string, new_password: string }
 */
Router.post('/set-password', authMiddleware_1.authMiddleware, RolesAndPermissions_1.rolesAndPermissions.viaAdminOnly, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    hotelAuthService.setHotelPassword(req, res);
}));
/**
 * GET /hotel-auth/me
 * Get current hotel data (requires authentication)
 */
Router.get('/me', hotelAuthMiddleware_1.hotelAuthMiddleware, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    hotelAuthService.getHotelData(req, res);
}));
exports.default = Router;

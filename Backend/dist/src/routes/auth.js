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
exports.authRoutes = void 0;
const express_1 = __importDefault(require("express"));
const authService_1 = require("../services/authService");
const authMiddleware_1 = require("../middleware/authMiddleware");
const RolesAndPermissions_1 = require("../middleware/RolesAndPermissions");
const rateLimit_1 = require("../middleware/rateLimit");
// Create Express router
const Router = express_1.default.Router();
// create authService instance
const authService = new authService_1.AuthenticationService();
Router.post('/register', rateLimit_1.authRateLimit, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    authService.register("customer", req, res);
}));
/**
 * Create a platform administrator.
 *
 * This was previously public: anyone who found the URL could mint themselves a
 * `via-admin` account, which grants hotel registration, tourism-entry CRUD and
 * a bypass of every per-hotel scope check. It now requires an existing admin.
 */
Router.post('/register/via-admin', authMiddleware_1.authMiddleware, RolesAndPermissions_1.rolesAndPermissions.viaAdminOnly, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    authService.register("via-admin", req, res);
}));
Router.post('/login', rateLimit_1.authRateLimit, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    authService.login(req, res);
}));
Router.post('/forgot-password', rateLimit_1.authRateLimit, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    authService.forgotPassword(req, res);
}));
Router.get('/reset-password/:resetToken', (req, res) => authService.resetPasswordPage(req, res));
Router.post('/reset-password/:resetToken', rateLimit_1.authRateLimit, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    authService.resetPassword(req, res);
}));
Router.get('/verify-email/:verifyToken', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    authService.verifyEmail(req, res);
}));
Router.post('/verify-email/:verifyToken', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    authService.verifyEmail(req, res);
}));
Router.patch('/update-password', authMiddleware_1.authMiddleware, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    authService.updatePassword(req, res);
}));
Router.post('/logout', authMiddleware_1.authMiddleware, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    authService.logout(req, res);
}));
Router.get('/me', authMiddleware_1.authMiddleware, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    return res.status(200).json({
        success: true,
        message: 'Authenticated user fetched successfully',
        data: {
            user: req.user
        }
    });
}));
Router.delete('/me', authMiddleware_1.authMiddleware, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    authService.deleteAccount(req, res);
}));
// The former /test-email and /email-debug routes were removed.
//
//  - /test-email accepted any address and sent mail with no authentication:
//    an open relay, and a fast way to get the sending domain blacklisted.
//  - /email-debug returned prefixes and suffixes of the live Mailjet API keys
//    to anyone who asked.
//
// Mail configuration is reported (as booleans only) by GET /health.
exports.authRoutes = Router;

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
exports.optionalAuth = exports.authMiddleware = void 0;
const helpers_1 = require("../utils/helpers");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const User_1 = require("../repository/User");
const authMiddleware = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    try {
        const token = ((_a = req.headers.authorization) === null || _a === void 0 ? void 0 : _a.split(' ')[1]) || ((_b = req.cookies) === null || _b === void 0 ? void 0 : _b.access_token);
        if (!token) {
            return res.status(helpers_1.HttpStatusCodes.UNAUTHORIZED).json({
                message: "Access denied. No Token Provided"
            });
        }
        try {
            const decoded = jsonwebtoken_1.default.verify(token, helpers_1.SECRETS.ACCESS_TOKEN_SECRET);
            // Sessions issued before tokens carried a purpose stay valid until they expire (7 days).
            if (!decoded.email || (decoded.purpose && decoded.purpose !== 'access')) {
                return res.status(helpers_1.HttpStatusCodes.UNAUTHORIZED).json({ message: 'Invalid token' });
            }
            const authRepository = new User_1.AuthenticationRepository();
            const user = yield authRepository.findUserByEmailForAuth(decoded.email);
            if (!user) {
                return res.status(helpers_1.HttpStatusCodes.UNAUTHORIZED).json({ message: 'Invalid token' });
            }
            req.user = {
                id: user.id,
                email: user.email,
                role: user.role,
                email_verified: user.email_verified,
                username: user.username,
                preferred_currency: user.preferred_currency,
                preferred_language: user.preferred_language,
                phone_number: user.phone_number
            };
            next();
        }
        catch (jwtError) {
            return res.status(helpers_1.HttpStatusCodes.UNAUTHORIZED).json({ message: 'Invalid token' });
        }
    }
    catch (error) {
        return res.status(helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR).json({ message: 'An error occurred', error });
    }
});
exports.authMiddleware = authMiddleware;
/** Attaches the user when a valid session is sent, and carries on as a guest otherwise. */
const optionalAuth = (req, _res, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const token = (_a = req.headers.authorization) === null || _a === void 0 ? void 0 : _a.split(' ')[1];
        if (token) {
            const decoded = jsonwebtoken_1.default.verify(token, helpers_1.SECRETS.ACCESS_TOKEN_SECRET);
            if (decoded.email && (!decoded.purpose || decoded.purpose === 'access')) {
                const user = yield new User_1.AuthenticationRepository().findUserByEmailForAuth(decoded.email);
                if (user)
                    req.user = user;
            }
        }
    }
    catch (error) {
        // An expired session should not hide public content.
    }
    next();
});
exports.optionalAuth = optionalAuth;

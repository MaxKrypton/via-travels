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
exports.placeOrTeam = exports.partnerOnly = exports.handle = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const partnerAccess_1 = require("../services/partnerAccess");
const helpers_1 = require("../utils/helpers");
const authMiddleware_1 = require("./authMiddleware");
const RolesAndPermissions_1 = require("./RolesAndPermissions");
const readToken = (req) => {
    var _a, _b;
    try {
        return jsonwebtoken_1.default.verify((_b = (_a = req.headers.authorization) === null || _a === void 0 ? void 0 : _a.split(' ')[1]) !== null && _b !== void 0 ? _b : '', helpers_1.SECRETS.ACCESS_TOKEN_SECRET);
    }
    catch (_c) {
        return null;
    }
};
/** The signed-in hotel or place, or null when the session is wrong, expired or older than the password. */
const getPartner = (token) => __awaiter(void 0, void 0, void 0, function* () {
    const partner = (token === null || token === void 0 ? void 0 : token.type) === 'hotel' ? yield (0, partnerAccess_1.findPartner)('hotel', token.hotel_id)
        : (token === null || token === void 0 ? void 0 : token.type) === 'place' ? yield (0, partnerAccess_1.findPartner)('place', token.place_id)
            : null;
    return partner && token.mark === (0, partnerAccess_1.passwordMark)(partner.passwordHash) ? partner : null;
});
/** Passes errors to Express, so a failed query answers instead of hanging. */
const handle = (action) => (req, res, next) => {
    action(req, res).catch(next);
};
exports.handle = handle;
const partnerOnly = (req, res, next) => {
    getPartner(readToken(req))
        .then((partner) => {
        if (!partner)
            return res.status(401).json({ message: 'Please sign in again' });
        req.partner = partner;
        return next();
    })
        .catch(next);
};
exports.partnerOnly = partnerOnly;
/** The place itself, or the Via team. */
const placeOrTeam = (req, res, next) => {
    const token = readToken(req);
    if ((token === null || token === void 0 ? void 0 : token.type) !== 'place') {
        return (0, authMiddleware_1.authMiddleware)(req, res, () => {
            var _a;
            if (((_a = req.user) === null || _a === void 0 ? void 0 : _a.role) === RolesAndPermissions_1.UserRole.VIA_ADMIN)
                return next();
            return res.status(403).json({ message: 'You can only manage your own place' });
        });
    }
    return (0, exports.partnerOnly)(req, res, () => {
        var _a;
        if (((_a = req.partner) === null || _a === void 0 ? void 0 : _a.id) === req.params.placeId)
            return next();
        return res.status(403).json({ message: 'You can only manage your own place' });
    });
};
exports.placeOrTeam = placeOrTeam;

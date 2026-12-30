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
exports.rolesAndPermissions = exports.isOwnerOrAdmin = exports.managesHotel = exports.PrivilegeMiddleware = exports.UserRole = void 0;
const helpers_1 = require("../utils/helpers");
const drizzle_orm_1 = require("drizzle-orm");
const database_1 = require("../utils/config/database");
const schema_1 = require("../utils/config/schema");
var UserRole;
(function (UserRole) {
    UserRole["CUSTOMER"] = "customer";
    UserRole["HOTEL"] = "hotel";
    UserRole["HOTEL_MANAGER"] = "hotel-manager";
    UserRole["VIA_ADMIN"] = "via-admin";
})(UserRole || (exports.UserRole = UserRole = {}));
class PrivilegeMiddleware {
    customerPermitted(req, res, next) {
        var _a;
        if (((_a = req.user) === null || _a === void 0 ? void 0 : _a.role) === UserRole.CUSTOMER) {
            return next();
        }
        return res.status(helpers_1.HttpStatusCodes.UNAUTHORIZED).json({ message: 'Only guests can access this resource' });
    }
    customerNotPermitted(req, res, next) {
        var _a;
        if (((_a = req.user) === null || _a === void 0 ? void 0 : _a.role) === UserRole.CUSTOMER) {
            return res.status(helpers_1.HttpStatusCodes.UNAUTHORIZED).json({ message: 'Guests are not allowed to perform this action' });
        }
        return next();
    }
    hotelManagerPermitted(req, res, next) {
        var _a;
        if (((_a = req.user) === null || _a === void 0 ? void 0 : _a.role) === UserRole.HOTEL_MANAGER) {
            return next();
        }
        return res.status(helpers_1.HttpStatusCodes.UNAUTHORIZED).json({ message: 'Only hotel managers can access this resource' });
    }
    hotelManagerNotPermitted(req, res, next) {
        var _a;
        if (((_a = req.user) === null || _a === void 0 ? void 0 : _a.role) === UserRole.HOTEL_MANAGER) {
            return res.status(helpers_1.HttpStatusCodes.UNAUTHORIZED).json({ message: 'Hotel Managers are not allowed to perform this action' });
        }
        return next();
    }
    viaAdminOnly(req, res, next) {
        var _a;
        if (((_a = req.user) === null || _a === void 0 ? void 0 : _a.role) === UserRole.VIA_ADMIN) {
            return next();
        }
        return res.status(helpers_1.HttpStatusCodes.UNAUTHORIZED).json({ message: 'Only via-admins can access this resource' });
    }
    hotelManagerOrAdminPermitted(req, res, next) {
        var _a;
        const role = (_a = req.user) === null || _a === void 0 ? void 0 : _a.role;
        if (role === UserRole.HOTEL || role === UserRole.HOTEL_MANAGER || role === UserRole.VIA_ADMIN) {
            return next();
        }
        return res.status(helpers_1.HttpStatusCodes.UNAUTHORIZED).json({ message: 'Only hotel dashboards, hotel managers, or via-admins can access this resource' });
    }
    /**
     * Confirms the caller may act on the hotel named in the route.
     *
     * `hotelManagerOrAdminPermitted` only checks the caller's *role*, so any
     * authenticated hotel manager could update or delete any other property by
     * changing the id in the URL. This closes that: it must be their hotel.
     *
     * Chain it after the role check, e.g.
     *   authMiddleware, rolesAndPermissions.hotelManagerOrAdminPermitted,
     *   rolesAndPermissions.scopedToHotel
     */
    scopedToHotel(req, res, next) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            // A hotel dashboard may leave the id out: it can only ever mean its own property.
            const targetHotelId = req.params.hotelId || req.query.hotel_id || ((_a = req.body) === null || _a === void 0 ? void 0 : _a.hotel_id) || ((_b = req.hotel) === null || _b === void 0 ? void 0 : _b.id);
            return allowIfManagesHotel(req, res, next, targetHotelId);
        });
    }
    /**
     * Same check for routes that name a room, photo, post or video instead of a hotel:
     * looks up which hotel the record belongs to first.
     */
    scopedToRecord(param, table) {
        return (req, res, next) => __awaiter(this, void 0, void 0, function* () {
            try {
                const [record] = yield database_1.database
                    .select({ hotelId: table.hotel_id })
                    .from(table)
                    .where((0, drizzle_orm_1.eq)(table.id, req.params[param]))
                    .limit(1);
                if (!record)
                    return res.status(helpers_1.HttpStatusCodes.NOT_FOUND).json({ message: 'Not found' });
                return allowIfManagesHotel(req, res, next, record.hotelId);
            }
            catch (error) {
                return res.status(helpers_1.HttpStatusCodes.NOT_FOUND).json({ message: 'Not found' });
            }
        });
    }
}
exports.PrivilegeMiddleware = PrivilegeMiddleware;
/** Does this signed-in caller manage the hotel? Admins always do. */
const managesHotel = (req, hotelId) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    if (((_a = req.user) === null || _a === void 0 ? void 0 : _a.role) === UserRole.VIA_ADMIN)
        return true;
    // A hotel-dashboard token is already bound to one property.
    if ((_b = req.hotel) === null || _b === void 0 ? void 0 : _b.id)
        return req.hotel.id === hotelId;
    if (!((_c = req.user) === null || _c === void 0 ? void 0 : _c.id))
        return false;
    // A staff user must be linked to the property in hotel_management.
    const [link] = yield database_1.database
        .select({ id: schema_1.hotelManagement.id })
        .from(schema_1.hotelManagement)
        .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(schema_1.hotelManagement.user_id, req.user.id), (0, drizzle_orm_1.eq)(schema_1.hotelManagement.hotel_id, hotelId)))
        .limit(1);
    return !!link;
});
exports.managesHotel = managesHotel;
const allowIfManagesHotel = (req, res, next, hotelId) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    if (((_a = req.user) === null || _a === void 0 ? void 0 : _a.role) === UserRole.VIA_ADMIN)
        return next();
    if (!hotelId) {
        return res.status(helpers_1.HttpStatusCodes.BAD_REQUEST).json({ message: 'A hotel id is required' });
    }
    try {
        if (yield (0, exports.managesHotel)(req, hotelId))
            return next();
        return res.status(helpers_1.HttpStatusCodes.FORBIDDEN).json({ message: 'You can only manage your own property' });
    }
    catch (error) {
        console.error('[permissions] hotel scope check failed:', error);
        return res
            .status(helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR)
            .json({ message: 'Could not verify your access to this property' });
    }
});
/** True when the signed-in user owns the record, or is a Via admin. */
const isOwnerOrAdmin = (req, ownerId) => !!req.user && (req.user.role === UserRole.VIA_ADMIN || req.user.id === ownerId);
exports.isOwnerOrAdmin = isOwnerOrAdmin;
exports.rolesAndPermissions = new PrivilegeMiddleware();

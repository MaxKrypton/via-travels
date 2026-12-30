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
exports.ProfileRoute = void 0;
const express_1 = require("express");
const profile_1 = require("../repository/profile");
const profile_2 = require("../services/profile");
const multer_1 = require("../utils/config/multer");
const contentAwareImageMiddleware_1 = __importDefault(require("../middleware/contentAwareImageMiddleware"));
const authMiddleware_1 = require("../middleware/authMiddleware");
const RolesAndPermissions_1 = require("../middleware/RolesAndPermissions");
exports.ProfileRoute = (0, express_1.Router)();
const ownProfileOnly = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const ownerId = yield profile_1.profileRepository.getProfileOwnerId(req.params.profileId);
        if ((0, RolesAndPermissions_1.isOwnerOrAdmin)(req, ownerId))
            return next();
        return res.status(404).json({ message: 'Profile not found' });
    }
    catch (error) {
        return res.status(404).json({ message: 'Profile not found' });
    }
});
// get all user profiles
exports.ProfileRoute.get('/all-profiles', authMiddleware_1.authMiddleware, RolesAndPermissions_1.rolesAndPermissions.viaAdminOnly, (req, res) => {
    return profile_2.profileService.getAllProfile(req, res);
});
// get current user's profile
exports.ProfileRoute.get('/me', authMiddleware_1.authMiddleware, (req, res) => {
    return profile_2.profileService.getMyProfile(req, res);
});
// get a specific user profile
exports.ProfileRoute.get('/:profileId', authMiddleware_1.authMiddleware, ownProfileOnly, (req, res) => {
    return profile_2.profileService.getSpecificProfile(req, res);
});
// Register a user profile
exports.ProfileRoute.post('/register', authMiddleware_1.authMiddleware, multer_1.upload.single('profilePicture'), (0, contentAwareImageMiddleware_1.default)({
    maxWidth: 500,
    maxHeight: 500,
    quality: 85
}), (req, res) => {
    return profile_2.profileService.registerProfile(req, res);
});
// Update a user Profile
exports.ProfileRoute.patch('/me', authMiddleware_1.authMiddleware, multer_1.upload.single('profilePicture'), (0, contentAwareImageMiddleware_1.default)({
    maxWidth: 500,
    maxHeight: 500,
    quality: 85
}), (req, res) => {
    return profile_2.profileService.upsertMyProfile(req, res);
});
exports.ProfileRoute.patch('/update/:profileId', authMiddleware_1.authMiddleware, ownProfileOnly, multer_1.upload.single('profilePicture'), (0, contentAwareImageMiddleware_1.default)({
    maxWidth: 500,
    maxHeight: 500,
    quality: 85
}), (req, res) => {
    return profile_2.profileService.updateProfile(req, res);
});
// Delete a user Profile
exports.ProfileRoute.delete('/delete/:profileId', authMiddleware_1.authMiddleware, ownProfileOnly, (req, res) => {
    return profile_2.profileService.deleteProfile(req, res);
});

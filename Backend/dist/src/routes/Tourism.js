"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TourismRoutes = void 0;
const express_1 = require("express");
const Tourism_entries_1 = require("../repository/Tourism.entries");
const Places_1 = require("../repository/Places");
const authMiddleware_1 = require("../middleware/authMiddleware");
const rateLimit_1 = require("../middleware/rateLimit");
const RolesAndPermissions_1 = require("../middleware/RolesAndPermissions");
exports.TourismRoutes = (0, express_1.Router)();
// Public — browse attractions
exports.TourismRoutes.get('/entries', (req, res) => {
    Tourism_entries_1.tourismRepository.getAllEntries(req).then(r => res.status(r.status).json(r));
});
// Public — counts that someone looked at a place, without saying who. Only a few from one address count
// each hour, so a place cannot push up its own numbers by refreshing.
const countOnce = (0, rateLimit_1.rateLimit)('place-stats', {
    windowMs: 60 * 60000,
    max: 5,
    keyBy: (req) => { var _a; return `${req.ip}:${req.params.id}:${(_a = req.body) === null || _a === void 0 ? void 0 : _a.kind}`; },
});
exports.TourismRoutes.post('/entries/:id/seen', countOnce, (req, res) => {
    var _a;
    const kind = (_a = req.body) === null || _a === void 0 ? void 0 : _a.kind;
    if (!Places_1.STAT_KINDS.includes(kind))
        return res.status(400).json({ message: 'Unknown kind' });
    return Places_1.placeRepository.count(req.params.id, kind).then(() => res.sendStatus(204)).catch(() => res.sendStatus(404));
});
// Protected — generate itinerary
exports.TourismRoutes.post('/itinerary/generate', authMiddleware_1.authMiddleware, rateLimit_1.itineraryRateLimit, (req, res) => {
    Tourism_entries_1.tourismRepository.generateItinerary(req).then(r => res.status(r.status).json(r));
});
// Protected — get my saved itineraries
exports.TourismRoutes.get('/itinerary/saved', authMiddleware_1.authMiddleware, (req, res) => {
    Tourism_entries_1.tourismRepository.getSavedItineraries(req).then(r => res.status(r.status).json(r));
});
// Admin only — manage entries
exports.TourismRoutes.post('/entries', authMiddleware_1.authMiddleware, RolesAndPermissions_1.rolesAndPermissions.viaAdminOnly, (req, res) => {
    Tourism_entries_1.tourismRepository.createEntry(req).then(r => res.status(r.status).json(r));
});
exports.TourismRoutes.patch('/entries/:id', authMiddleware_1.authMiddleware, RolesAndPermissions_1.rolesAndPermissions.viaAdminOnly, (req, res) => {
    Tourism_entries_1.tourismRepository.updateEntry(req).then(r => res.status(r.status).json(r));
});
exports.TourismRoutes.delete('/entries/:id', authMiddleware_1.authMiddleware, RolesAndPermissions_1.rolesAndPermissions.viaAdminOnly, (req, res) => {
    Tourism_entries_1.tourismRepository.deleteEntry(req).then(r => res.status(r.status).json(r));
});

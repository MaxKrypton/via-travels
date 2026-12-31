import { Router, Request, Response } from 'express';
import { tourismRepository } from '../repository/Tourism.entries';
import { STAT_KINDS, placeRepository } from '../repository/Places';
import { authMiddleware } from '../middleware/authMiddleware';
import { itineraryRateLimit, rateLimit } from '../middleware/rateLimit';
import { rolesAndPermissions } from '../middleware/RolesAndPermissions';

export const TourismRoutes = Router();

// Public — browse attractions
TourismRoutes.get('/entries', (req: Request, res: Response) => {
  tourismRepository.getAllEntries(req).then(r => res.status(r.status).json(r));
});

// Public — counts that someone looked at a place, without saying who. Only a few from one address count
// each hour, so a place cannot push up its own numbers by refreshing.
const countOnce = rateLimit('place-stats', {
  windowMs: 60 * 60_000,
  max: 5,
  keyBy: (req) => `${req.ip}:${req.params.id}:${req.body?.kind}`,
});
TourismRoutes.post('/entries/:id/seen', countOnce, (req: Request, res: Response) => {
  const kind = req.body?.kind;
  if (!STAT_KINDS.includes(kind)) return res.status(400).json({ message: 'Unknown kind' });
  return placeRepository.count(req.params.id, kind).then(() => res.sendStatus(204)).catch(() => res.sendStatus(404));
});

// Protected — generate itinerary
TourismRoutes.post('/itinerary/generate', authMiddleware, itineraryRateLimit, (req: Request, res: Response) => {
  tourismRepository.generateItinerary(req).then(r => res.status(r.status).json(r));
});

// Protected — get my saved itineraries
TourismRoutes.get('/itinerary/saved', authMiddleware, (req: Request, res: Response) => {
  tourismRepository.getSavedItineraries(req).then(r => res.status(r.status).json(r));
});

// Admin only — manage entries
TourismRoutes.post('/entries', authMiddleware, rolesAndPermissions.viaAdminOnly, (req: Request, res: Response) => {
  tourismRepository.createEntry(req).then(r => res.status(r.status).json(r));
});

TourismRoutes.patch('/entries/:id', authMiddleware, rolesAndPermissions.viaAdminOnly, (req: Request, res: Response) => {
  tourismRepository.updateEntry(req).then(r => res.status(r.status).json(r));
});

TourismRoutes.delete('/entries/:id', authMiddleware, rolesAndPermissions.viaAdminOnly, (req: Request, res: Response) => {
  tourismRepository.deleteEntry(req).then(r => res.status(r.status).json(r));
});
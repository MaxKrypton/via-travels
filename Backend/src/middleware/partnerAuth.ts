import { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { findPartner, passwordMark, type Partner } from '../services/partnerAccess';
import { SECRETS } from '../utils/helpers';
import { authMiddleware } from './authMiddleware';
import { UserRole } from './RolesAndPermissions';

declare global {
  namespace Express {
    interface Request {
      partner?: Partner;
    }
  }
}

const readToken = (req: Request): any => {
  try {
    return jwt.verify(req.headers.authorization?.split(' ')[1] ?? '', SECRETS.ACCESS_TOKEN_SECRET);
  } catch {
    return null;
  }
};

/** The signed-in hotel or place, or null when the session is wrong, expired or older than the password. */
const getPartner = async (token: any): Promise<Partner | null> => {
  const partner =
    token?.type === 'hotel' ? await findPartner('hotel', token.hotel_id)
    : token?.type === 'place' ? await findPartner('place', token.place_id)
    : null;
  return partner && token.mark === passwordMark(partner.passwordHash) ? partner : null;
};

/** Passes errors to Express, so a failed query answers instead of hanging. */
export const handle = (action: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    action(req, res).catch(next);
  };

export const partnerOnly = (req: Request, res: Response, next: NextFunction) => {
  getPartner(readToken(req))
    .then((partner) => {
      if (!partner) return res.status(401).json({ message: 'Please sign in again' });
      req.partner = partner;
      return next();
    })
    .catch(next);
};

/** The place itself, or the Via team. */
export const placeOrTeam = (req: Request, res: Response, next: NextFunction) => {
  const token = readToken(req);
  if (token?.type !== 'place') {
    return authMiddleware(req, res, () => {
      if (req.user?.role === UserRole.VIA_ADMIN) return next();
      return res.status(403).json({ message: 'You can only manage your own place' });
    });
  }
  return partnerOnly(req, res, () => {
    if (req.partner?.id === req.params.placeId) return next();
    return res.status(403).json({ message: 'You can only manage your own place' });
  });
};

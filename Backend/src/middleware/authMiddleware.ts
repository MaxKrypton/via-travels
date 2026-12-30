import { NextFunction, Request, Response } from "express"
import { HttpStatusCodes, SECRETS } from "../utils/helpers";
import jwt from 'jsonwebtoken';
import { AuthenticationRepository } from "../repository/User";

// Extend the Express Request type to include a user property
declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        role: string;
        email_verified: boolean;
        username: string;
        preferred_language: string;
        preferred_currency: string;
        phone_number: string;
      };
    }
  }
}

export const authMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = req.headers.authorization?.split(' ')[1] || req.cookies?.access_token;
    if (!token) {
      return res.status(HttpStatusCodes.UNAUTHORIZED).json({
        message: "Access denied. No Token Provided"
      });
    }

    try {
      const decoded = jwt.verify(token, SECRETS.ACCESS_TOKEN_SECRET) as { email: string; purpose?: string };
      // Sessions issued before tokens carried a purpose stay valid until they expire (7 days).
      if (!decoded.email || (decoded.purpose && decoded.purpose !== 'access')) {
        return res.status(HttpStatusCodes.UNAUTHORIZED).json({ message: 'Invalid token' });
      }

      const authRepository = new AuthenticationRepository();
      const user = await authRepository.findUserByEmailForAuth(decoded.email);

      if (!user) {
        return res.status(HttpStatusCodes.UNAUTHORIZED).json({ message: 'Invalid token' });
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
    } catch (jwtError) {
      return res.status(HttpStatusCodes.UNAUTHORIZED).json({ message: 'Invalid token' });
    }
  } catch (error) {
    return res.status(HttpStatusCodes.INTERNAL_SERVER_ERROR).json({ message: 'An error occurred', error });
  }
};

/** Attaches the user when a valid session is sent, and carries on as a guest otherwise. */
export const optionalAuth = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (token) {
      const decoded = jwt.verify(token, SECRETS.ACCESS_TOKEN_SECRET) as { email?: string; purpose?: string };
      if (decoded.email && (!decoded.purpose || decoded.purpose === 'access')) {
        const user = await new AuthenticationRepository().findUserByEmailForAuth(decoded.email);
        if (user) req.user = user;
      }
    }
  } catch (error) {
    // An expired session should not hide public content.
  }
  next();
};

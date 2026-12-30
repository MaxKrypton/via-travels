import { NextFunction, Request, Response } from "express";
import { HttpStatusCodes } from "../utils/helpers";
import { and, eq } from "drizzle-orm";
import { database } from "../utils/config/database";
import { hotelManagement } from "../utils/config/schema";

export enum UserRole {
  CUSTOMER = 'customer',
  HOTEL = 'hotel',
  HOTEL_MANAGER = 'hotel-manager',
  VIA_ADMIN = 'via-admin',
}

export class PrivilegeMiddleware {
  customerPermitted(req: Request, res: Response, next: NextFunction) {
    if (req.user?.role === UserRole.CUSTOMER) {
      return next();
    }
    return res.status(HttpStatusCodes.UNAUTHORIZED).json({ message: 'Only guests can access this resource' });
  }

  customerNotPermitted(req: Request, res: Response, next: NextFunction) {
    if (req.user?.role === UserRole.CUSTOMER) {
      return res.status(HttpStatusCodes.UNAUTHORIZED).json({ message: 'Guests are not allowed to perform this action' });
    }
    return next();
  }

  hotelManagerPermitted(req: Request, res: Response, next: NextFunction) {
    if (req.user?.role === UserRole.HOTEL_MANAGER) {
      return next();
    }
    return res.status(HttpStatusCodes.UNAUTHORIZED).json({ message: 'Only hotel managers can access this resource' });
  }

  hotelManagerNotPermitted(req: Request, res: Response, next: NextFunction) {
    if (req.user?.role === UserRole.HOTEL_MANAGER) {
      return res.status(HttpStatusCodes.UNAUTHORIZED).json({ message: 'Hotel Managers are not allowed to perform this action' });
    }
    return next();
  }

  viaAdminOnly(req: Request, res: Response, next: NextFunction) {
    if (req.user?.role === UserRole.VIA_ADMIN) {
      return next();
    }
    return res.status(HttpStatusCodes.UNAUTHORIZED).json({ message: 'Only via-admins can access this resource' });
  }

  hotelManagerOrAdminPermitted(req: Request, res: Response, next: NextFunction) {
    const role = req.user?.role;
    if (role === UserRole.HOTEL || role === UserRole.HOTEL_MANAGER || role === UserRole.VIA_ADMIN) {
      return next();
    }
    return res.status(HttpStatusCodes.UNAUTHORIZED).json({ message: 'Only hotel dashboards, hotel managers, or via-admins can access this resource' });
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
  async scopedToHotel(req: Request, res: Response, next: NextFunction) {
    const targetHotelId = req.params.hotelId || (req.query.hotel_id as string) || req.body?.hotel_id;

    // Platform staff are not tenant-scoped.
    if (req.user?.role === UserRole.VIA_ADMIN) return next();

    if (!targetHotelId) {
      return res.status(HttpStatusCodes.BAD_REQUEST).json({ message: 'A hotel id is required' });
    }

    // A hotel-dashboard token is already bound to one property.
    if (req.hotel?.id) {
      if (req.hotel.id === targetHotelId) return next();
      return res
        .status(HttpStatusCodes.FORBIDDEN)
        .json({ message: 'You can only manage your own property' });
    }

    // A staff user must be linked to the property in hotel_management.
    const userId = req.user?.id;
    if (!userId) {
      return res.status(HttpStatusCodes.UNAUTHORIZED).json({ message: 'Not authenticated' });
    }

    try {
      const link = await database
        .select({ id: hotelManagement.id })
        .from(hotelManagement)
        .where(
          and(eq(hotelManagement.user_id, userId), eq(hotelManagement.hotel_id, targetHotelId)),
        )
        .limit(1);

      if (link.length === 0) {
        return res
          .status(HttpStatusCodes.FORBIDDEN)
          .json({ message: 'You can only manage your own property' });
      }
      return next();
    } catch (error) {
      console.error('[permissions] hotel scope check failed:', error);
      return res
        .status(HttpStatusCodes.INTERNAL_SERVER_ERROR)
        .json({ message: 'Could not verify your access to this property' });
    }
  }
}

export const rolesAndPermissions = new PrivilegeMiddleware();

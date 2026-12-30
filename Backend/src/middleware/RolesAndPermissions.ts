import { NextFunction, Request, Response } from "express";
import { HttpStatusCodes } from "../utils/helpers";
import { and, eq } from "drizzle-orm";
import { database } from "../utils/config/database";
import { hotelManagement, hotelMedia, hotelPosts, room, videos } from "../utils/config/schema";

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
    // A hotel dashboard may leave the id out: it can only ever mean its own property.
    const targetHotelId =
      req.params.hotelId || (req.query.hotel_id as string) || req.body?.hotel_id || req.hotel?.id;
    return allowIfManagesHotel(req, res, next, targetHotelId);
  }

  /**
   * Same check for routes that name a room, photo, post or video instead of a hotel:
   * looks up which hotel the record belongs to first.
   */
  scopedToRecord(param: string, table: typeof room | typeof hotelMedia | typeof hotelPosts | typeof videos) {
    return async (req: Request, res: Response, next: NextFunction) => {
      try {
        const [record] = await database
          .select({ hotelId: table.hotel_id })
          .from(table as typeof room)
          .where(eq(table.id, req.params[param]))
          .limit(1);
        if (!record) return res.status(HttpStatusCodes.NOT_FOUND).json({ message: 'Not found' });
        return allowIfManagesHotel(req, res, next, record.hotelId);
      } catch (error) {
        return res.status(HttpStatusCodes.NOT_FOUND).json({ message: 'Not found' });
      }
    };
  }
}

/** Does this signed-in caller manage the hotel? Admins always do. */
export const managesHotel = async (req: Request, hotelId: string): Promise<boolean> => {
  if (req.user?.role === UserRole.VIA_ADMIN) return true;
  // A hotel-dashboard token is already bound to one property.
  if (req.hotel?.id) return req.hotel.id === hotelId;
  if (!req.user?.id) return false;

  // A staff user must be linked to the property in hotel_management.
  const [link] = await database
    .select({ id: hotelManagement.id })
    .from(hotelManagement)
    .where(and(eq(hotelManagement.user_id, req.user.id), eq(hotelManagement.hotel_id, hotelId)))
    .limit(1);
  return !!link;
};

const allowIfManagesHotel = async (req: Request, res: Response, next: NextFunction, hotelId?: string) => {
  if (req.user?.role === UserRole.VIA_ADMIN) return next();
  if (!hotelId) {
    return res.status(HttpStatusCodes.BAD_REQUEST).json({ message: 'A hotel id is required' });
  }
  try {
    if (await managesHotel(req, hotelId)) return next();
    return res.status(HttpStatusCodes.FORBIDDEN).json({ message: 'You can only manage your own property' });
  } catch (error) {
    console.error('[permissions] hotel scope check failed:', error);
    return res
      .status(HttpStatusCodes.INTERNAL_SERVER_ERROR)
      .json({ message: 'Could not verify your access to this property' });
  }
};

/** True when the signed-in user owns the record, or is a Via admin. */
export const isOwnerOrAdmin = (req: Request, ownerId: string | null | undefined): boolean =>
  !!req.user && (req.user.role === UserRole.VIA_ADMIN || req.user.id === ownerId);

export const rolesAndPermissions = new PrivilegeMiddleware();

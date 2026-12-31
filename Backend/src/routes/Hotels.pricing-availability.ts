import { Router, Request, Response } from "express";
import { RoomOperationService } from "../services/Hotel.pricing-availability";
import { handle } from "../middleware/partnerAuth";
import { roomOperationsRepository } from "../repository/Hotel.pricing-availability";
import { MulterRequest } from "../utils/config/multer";
import { hotelAuthMiddleware } from "../middleware/hotelAuthMiddleware";
import { room } from "../utils/config/schema";
import { rolesAndPermissions } from "../middleware/RolesAndPermissions";
export const HotelPricingAvailabilityRoutes = Router();

// Room Pricing Operations
HotelPricingAvailabilityRoutes.get('/roomPricing/:roomTypeId', (req: Request, res: Response) => {
  return RoomOperationService.getRoomPricingByRoomId(req, res)
});

HotelPricingAvailabilityRoutes.post('/roomPricing/:roomTypeId', hotelAuthMiddleware, rolesAndPermissions.hotelManagerOrAdminPermitted, rolesAndPermissions.scopedToRecord('roomTypeId', room), (req: Request, res: Response) => {
  return RoomOperationService.createRoomPricing(req, res)
});

HotelPricingAvailabilityRoutes.put('/roomPricing/:roomTypeId', hotelAuthMiddleware, rolesAndPermissions.hotelManagerOrAdminPermitted, rolesAndPermissions.scopedToRecord('roomTypeId', room), handle(async (req, res) => {
  const result = await roomOperationsRepository.saveRoomTypePricing(req);
  return res.status(result.status).json(result);
}));

HotelPricingAvailabilityRoutes.patch('/roomPricing/:roomTypeId/:pricingId', hotelAuthMiddleware, rolesAndPermissions.hotelManagerOrAdminPermitted, rolesAndPermissions.scopedToRecord('roomTypeId', room), (req: Request, res: Response) => {
  return RoomOperationService.updateRoomPricing(req as MulterRequest, res)
});

HotelPricingAvailabilityRoutes.delete('/roomPricing/:roomTypeId/:pricingId', hotelAuthMiddleware, rolesAndPermissions.hotelManagerOrAdminPermitted, rolesAndPermissions.scopedToRecord('roomTypeId', room), (req: Request, res: Response) => {
  return RoomOperationService.deleteRoomPricing(req as MulterRequest, res)
});

// Room Availability
HotelPricingAvailabilityRoutes.post('/roomAvailability/:roomTypeId', (req: Request, res: Response) => {
  return RoomOperationService.getRoomAvailability(req, res)
});

import { Request } from "express";
import { HttpStatusCodes } from "../utils/helpers";
import { database } from "../utils/config/database";
import { eq, and, desc, gt, gte, lte, sql } from "drizzle-orm";
import { DataResponse } from "../utils/types";
import { hotelMedia, hotels, priceModifiers, room, roomPricing } from "../utils/config/schema";

// Define types using Drizzle's type inference
type NewPriceModifier = typeof priceModifiers.$inferInsert;
type PriceModifier = typeof priceModifiers.$inferSelect;

class PriceModifierOperations {
  async createPriceModifier(req: Request): Promise<DataResponse> {
    const roomTypeId = req.params.roomTypeId;
    try {
      const modifierData: NewPriceModifier = {
        roomTypeId: roomTypeId,
        percentage: req.body.percentage,
        start_date: new Date(req.body.start_date),
        end_date: new Date(req.body.end_date)
      };

      const [createdModifier] = await database
        .insert(priceModifiers)
        .values(modifierData)
        .returning();

      return {
        data: createdModifier,
        message: "Price modifier created successfully",
        status: HttpStatusCodes.CREATED
      };
    } catch (error) {
      return {
        data: null,
        message: error instanceof Error ? error.message : 'An unknown error occurred',
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR
      };
    }
  }

  async getPriceModifiersByroomTypeId(req: Request): Promise<DataResponse> {
    const roomTypeId = req.params.roomTypeId;

    try {
      const modifiers = await database
        .select()
        .from(priceModifiers)
        .where(eq(priceModifiers.roomTypeId, roomTypeId));

      return {
        data: modifiers,
        message: "Price modifiers fetched successfully",
        status: HttpStatusCodes.OK
      };
    } catch (error) {
      return {
        data: null,
        message: error instanceof Error ? error.message : 'An unknown error occurred',
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR
      };
    }
  }

  // Discounts guests can book right now, best first, one per hotel
  async getHotDeals(_req: Request): Promise<DataResponse> {
    try {
      const now = new Date();
      const rows = await database
        .select({
          hotelId: hotels.id,
          hotelName: hotels.name,
          city: hotels.city,
          roomType: room.type,
          discountPercentage: priceModifiers.percentage,
          discountStartDate: priceModifiers.start_date,
          discountEndDate: priceModifiers.end_date,
          roomFee: roomPricing.roomFee,
          currency: roomPricing.currency,
          image: sql<string | null>`(SELECT ${hotelMedia.url} FROM ${hotelMedia} WHERE ${hotelMedia.hotel_id} = ${hotels.id} AND ${hotelMedia.media_type} = 'photo' LIMIT 1)`,
        })
        .from(priceModifiers)
        .innerJoin(room, eq(priceModifiers.roomTypeId, room.id))
        .innerJoin(roomPricing, eq(roomPricing.roomTypeId, room.id))
        .innerJoin(hotels, eq(room.hotel_id, hotels.id))
        .where(
          and(
            eq(hotels.status, 'active'),
            gt(priceModifiers.percentage, '0'),
            lte(priceModifiers.start_date, now),
            gte(priceModifiers.end_date, now)
          )
        )
        .orderBy(desc(priceModifiers.percentage));

      const seen = new Set<string>();
      const deals = rows
        .filter((row) => !seen.has(row.hotelId) && seen.add(row.hotelId))
        .map((row) => ({
          ...row,
          dealPrice: (Number(row.roomFee) * (1 - Number(row.discountPercentage) / 100)).toFixed(2),
        }));

      return {
        data: deals,
        message: "Price modifiers fetched successfully",
        status: HttpStatusCodes.OK
      };
    } catch (error) {
      return {
        data: null,
        message: error instanceof Error ? error.message : 'An unknown error occurred',
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR
      };
    }
  }

  async updatePriceModifier(req: Request): Promise<DataResponse> {
    const { roomTypeId, discountId } = req.params;
    // The caller was checked against this room only, so the body must not name another.
    const { id, roomTypeId: _otherRoom, created_at, ...updateData } = req.body;

    try {
      const updatedData: Partial<NewPriceModifier> = {
        ...updateData,
        updated_at: new Date(),
        start_date: updateData.start_date ? new Date(updateData.start_date) : undefined,
        end_date: updateData.end_date ? new Date(updateData.end_date) : undefined
      };

      const [updatedModifier] = await database
        .update(priceModifiers)
        .set(updatedData)
        .where(
          and(
            eq(priceModifiers.roomTypeId, roomTypeId),
            eq(priceModifiers.id, discountId)
          )
        )
        .returning();

      if (!updatedModifier) {
        return {
          data: null,
          message: "Price modifier not found",
          status: HttpStatusCodes.NOT_FOUND
        };
      }

      return {
        data: updatedModifier,
        message: "Price modifier updated successfully",
        status: HttpStatusCodes.OK
      };
    } catch (error) {
      return {
        data: null,
        message: error instanceof Error ? error.message : 'An unknown error occurred',
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR
      };
    }
  }

  async deletePriceModifier(req: Request): Promise<DataResponse> {
    const { roomTypeId, discountId } = req.params;

    try {
      const [deletedModifier] = await database
        .delete(priceModifiers)
        .where(
          and(
            eq(priceModifiers.roomTypeId, roomTypeId),
            eq(priceModifiers.id, discountId)
          )
        )
        .returning();

      if (!deletedModifier) {
        return {
          data: null,
          message: "Price modifier not found",
          status: HttpStatusCodes.NOT_FOUND
        };
      }

      return {
        data: deletedModifier,
        message: "Price modifier deleted successfully",
        status: HttpStatusCodes.OK
      };
    } catch (error) {
      return {
        data: null,
        message: error instanceof Error ? error.message : 'An unknown error occurred',
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR
      };
    }
  }
}

export const priceModifierOperation = new PriceModifierOperations();

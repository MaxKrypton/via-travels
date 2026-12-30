// repository/reviews.ts
import { Request, Response } from "express";
import { HttpStatusCodes } from "../utils/helpers";
import { database } from "../utils/config/database";
import { DataResponse } from "../utils/types";
import { MulterRequest } from "../utils/config/multer";
import { reviews, userTable, hotels, userProfiles, bookings } from '../utils/config/schema';
import { and, desc, eq, inArray, lte } from "drizzle-orm";
import fileUpload from "./File.upload";

// Define types using Drizzle's type inference
type NewReview = typeof reviews.$inferInsert;
type Review = typeof reviews.$inferSelect;

class ReviewRepo {
  async createReview(
    req: MulterRequest,
    res: Response,
    reviewData: Omit<NewReview, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'mediaUrl'>
  ): Promise<DataResponse> {
    try {
      const user_ID = req.user?.id as string;

      // Only guests who actually completed a stay may review. Without this,
      // anyone could review any property, which makes ratings worthless and
      // invites paid review farms.
      const stay = await database
        .select({ id: bookings.id })
        .from(bookings)
        .where(
          and(
            eq(bookings.user_id, user_ID),
            eq(bookings.hotel_id, reviewData.hotel_id),
            inArray(bookings.status, ['confirmed', 'completed']),
            lte(bookings.check_in_date, new Date())
          )
        )
        .limit(1);

      if (stay.length === 0) {
        return {
          data: '',
          status: HttpStatusCodes.FORBIDDEN,
          message: "You can review a property once you have stayed there."
        };
      }

      // One review per guest per hotel; edit the existing one instead.
      const existing = await database
        .select({ id: reviews.id })
        .from(reviews)
        .where(and(eq(reviews.user_id, user_ID), eq(reviews.hotel_id, reviewData.hotel_id)))
        .limit(1);

      if (existing.length > 0) {
        return {
          data: existing[0],
          status: HttpStatusCodes.BAD_REQUEST,
          message: "You have already reviewed this property. Edit your existing review instead."
        };
      }

      let mediaUrl = null;
      if (req.file) {
         mediaUrl = await fileUpload.uploadFileToS3(req.file) as string;
        if (typeof mediaUrl !== 'string') {
          return {
            message: "Failed to upload media",
            data: '',
            status: HttpStatusCodes.INTERNAL_SERVER_ERROR
          };
        }
      }

      const data: NewReview = {
        user_id: user_ID,
        hotel_id: reviewData.hotel_id,
        rating: reviewData.rating,
        mediaUrl: mediaUrl,
        review_text: reviewData.review_text,
        created_at: new Date(),
        updated_at: new Date()
      };

      const createReview = await database
        .insert(reviews)
        .values(data)
        .returning();

      return {
        data: createReview[0],
        status: HttpStatusCodes.CREATED,
        message: "Review Created Successfully"
      };
    } catch (error) {
      return {
        data: '',
        message: error instanceof Error ? error.message : 'An unknown error occurred',
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR
      };
    }
  }

  async updateReview(
    req: Request,
    res: Response,
    reviewData: Partial<Pick<Review, 'rating' | 'review_text'>>
  ): Promise<DataResponse> {
    const review_id = req.params.reviewId;
    const userId = req.user?.id as string;
    try {
      const data: Partial<Review> = {
        ...reviewData,
        updated_at: new Date()
      };

      // Scoped to the author. Without the user_id predicate any authenticated
      // user could rewrite anyone's review by guessing its id.
      const updatedReview = await database
        .update(reviews)
        .set(data)
        .where(and(eq(reviews.id, review_id), eq(reviews.user_id, userId)))
        .returning()
        .then((rows) => rows[0]);

      if (!updatedReview) {
        return {
          data: '',
          status: HttpStatusCodes.NOT_FOUND,
          message: "Review not found, or it is not yours to edit"
        };
      }

      return {
        data: updatedReview,
        status: HttpStatusCodes.OK,
        message: "Review Updated Successfully"
      };
    } catch (error) {
      return {
        data: '',
        message: error as string,
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR
      };
    }
  }

  async getSingleReview(req: Request, res: Response): Promise<DataResponse> {
    try {
      const review_id = req.params.reviewId;
      const reviewData = await database
        .select({
          reviewId: reviews.id,
          userId: userTable.id,
          hotelId: hotels.id,
          rating: reviews.rating,
          mediaUrl: reviews.mediaUrl,
          reviewText: reviews.review_text,
          createdAt: reviews.created_at,
          updatedAt: reviews.updated_at
        })
        .from(reviews)
        .where(eq(reviews.id, review_id))
        .innerJoin(userTable, eq(reviews.user_id, userTable.id))
        .innerJoin(hotels, eq(reviews.hotel_id, hotels.id))

      return {
        data: reviewData,
        status: HttpStatusCodes.OK,
        message: "Review Retrieved Successfully"
      };
    } catch (error) {
      return {
        data: '',
        message: error as string,
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR
      };
    }
  }

  async getHotelReviews(req: Request, res: Response): Promise<DataResponse> {
    try {
      const hotelId = req.params.hotelId;
      const reviewData = await database
        .select({
          reviewId: reviews.id,
          userId: userTable.id,
          username: userTable.username,
          hotelId: hotels.id,
          rating: reviews.rating,
          mediaUrl: reviews.mediaUrl,
          reviewText: reviews.review_text,
          createdAt: reviews.created_at,
          updatedAt: reviews.updated_at
        })
        .from(reviews)
        .where(eq(reviews.hotel_id, hotelId))
        .innerJoin(userTable, eq(reviews.user_id, userTable.id))
        .innerJoin(hotels, eq(reviews.hotel_id, hotels.id))

      return {
        data: reviewData,
        status: HttpStatusCodes.OK,
        message: "Review Retrieved Successfully"
      };
    } catch (error) {
      return {
        data: '',
        message: error as string,
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR
      };
    }
  }
  async getAllReviews(req: Request, res: Response): Promise<DataResponse> {
    try {
      const reviewsData = await database
        .select({
          reviewId: reviews.id,
          userId: userTable.id,
          username: userTable.username,
          hotelId: hotels.id,
          rating: reviews.rating,
          mediaUrl: reviews.mediaUrl,
          reviewText: reviews.review_text,
          createdAt: reviews.created_at,
          updatedAt: reviews.updated_at
        })
        .from(reviews)
        .innerJoin(userTable, eq(reviews.user_id, userTable.id))
        .innerJoin(hotels, eq(reviews.hotel_id, hotels.id))

      return {
        data: reviewsData,
        status: HttpStatusCodes.OK,
        message: "Reviews Retrieved Successfully"
      };
    } catch (error) {
      return {
        data: '',
        message: error as string,
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR
      };
    }
  }

  async deleteReview(req: Request, res: Response): Promise<DataResponse> {
    const review_id = req.params.reviewId;
    const userId = req.user?.id as string;
    const isModerator = req.user?.role === 'via-admin';
    try {
      // Authors delete their own; via-admins may moderate any.
      const deletedReview = await database
        .delete(reviews)
        .where(
          isModerator
            ? eq(reviews.id, review_id)
            : and(eq(reviews.id, review_id), eq(reviews.user_id, userId))
        )
        .returning()
        .then((rows) => rows[0]);

      if (!deletedReview) {
        return {
          data: '',
          status: HttpStatusCodes.NOT_FOUND,
          message: "Review not found, or it is not yours to delete"
        };
      }

      return {
        data: deletedReview,
        status: HttpStatusCodes.OK,
        message: "Review Deleted Successfully"
      };
    } catch (error) {
      return {
        data: '',
        message: error as string,
        status: HttpStatusCodes.INTERNAL_SERVER_ERROR
      };
    }
  }
}

export const reviewRepository = new ReviewRepo();

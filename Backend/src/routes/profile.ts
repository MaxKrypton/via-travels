import { NextFunction, Request, Response, Router } from "express";
import { profileRepository } from "../repository/profile";
import { profileService } from "../services/profile";
import { MulterRequest, upload } from "../utils/config/multer";
import contentAwareImageMiddleware from "../middleware/contentAwareImageMiddleware";
import { authMiddleware } from "../middleware/authMiddleware";
import { isOwnerOrAdmin, rolesAndPermissions } from "../middleware/RolesAndPermissions";

export const ProfileRoute = Router();

const ownProfileOnly = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ownerId = await profileRepository.getProfileOwnerId(req.params.profileId);
    if (isOwnerOrAdmin(req, ownerId)) return next();
    return res.status(404).json({ message: 'Profile not found' });
  } catch (error) {
    return res.status(404).json({ message: 'Profile not found' });
  }
};

// get all user profiles
ProfileRoute.get('/all-profiles', authMiddleware, rolesAndPermissions.viaAdminOnly, (req: Request, res: Response) => {
  return profileService.getAllProfile(req, res);
});

// get current user's profile
ProfileRoute.get('/me', authMiddleware, (req: Request, res: Response) => {
  return profileService.getMyProfile(req, res);
});

// get a specific user profile
ProfileRoute.get('/:profileId', authMiddleware, ownProfileOnly, (req: Request, res: Response) => {
  return profileService.getSpecificProfile(req, res);
});

// Register a user profile
ProfileRoute.post('/register', authMiddleware, upload.single('profilePicture'), contentAwareImageMiddleware({
  maxWidth: 500,
  maxHeight: 500,
  quality: 85
}), (req: Request, res: Response) => {
  return profileService.registerProfile(req as MulterRequest, res);
});

// Update a user Profile
ProfileRoute.patch('/me', authMiddleware, upload.single('profilePicture'), contentAwareImageMiddleware({
  maxWidth: 500,
  maxHeight: 500,
  quality: 85
}), (req: Request, res: Response) => {
  return profileService.upsertMyProfile(req as MulterRequest, res);
});

ProfileRoute.patch('/update/:profileId', authMiddleware, ownProfileOnly, upload.single('profilePicture'), contentAwareImageMiddleware({
  maxWidth: 500,
  maxHeight: 500,
  quality: 85
}), (req: Request, res: Response) => {
  return profileService.updateProfile(req as MulterRequest, res);
});

// Delete a user Profile
ProfileRoute.delete('/delete/:profileId', authMiddleware, ownProfileOnly, (req: Request, res: Response) => {
  return profileService.deleteProfile(req, res);
});

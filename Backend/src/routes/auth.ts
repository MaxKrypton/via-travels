import express from 'express';
import { Request, Response } from 'express';
import { AuthenticationService } from '../services/authService';
import { authMiddleware } from '../middleware/authMiddleware';
import { rolesAndPermissions } from '../middleware/RolesAndPermissions';
import { authRateLimit } from '../middleware/rateLimit';
// Create Express router
const Router = express.Router();

// create authService instance
const authService = new AuthenticationService();

Router.post('/register', authRateLimit, async (req: Request, res: Response) => {
  authService.register("customer", req, res);
});

/**
 * Create a platform administrator.
 *
 * This was previously public: anyone who found the URL could mint themselves a
 * `via-admin` account, which grants hotel registration, tourism-entry CRUD and
 * a bypass of every per-hotel scope check. It now requires an existing admin.
 */
Router.post(
  '/register/via-admin',
  authMiddleware,
  rolesAndPermissions.viaAdminOnly,
  async (req: Request, res: Response) => {
    authService.register("via-admin", req, res);
  },
);

Router.post('/login', authRateLimit, async (req: Request, res: Response) => {
  authService.login(req, res);
});

Router.post('/forgot-password', authRateLimit, async (req: Request, res: Response) => {
  authService.forgotPassword(req, res);
});

Router.get('/reset-password/:resetToken', (req: Request, res: Response) => authService.resetPasswordPage(req, res));

Router.post('/reset-password/:resetToken', authRateLimit, async (req: Request, res: Response) => {
  authService.resetPassword(req, res);
});

Router.get('/verify-email/:verifyToken', async (req: Request, res: Response) => {
  authService.verifyEmail(req, res);
});

Router.post('/verify-email/:verifyToken', async (req: Request, res: Response) => {
  authService.verifyEmail(req, res);
});

Router.patch('/update-password', authMiddleware, async (req: Request, res: Response) => {
  authService.updatePassword(req, res);
});

Router.post('/logout', authMiddleware, async (req: Request, res: Response) => {
  authService.logout(req, res);
});

Router.get('/me', authMiddleware, async (req: Request, res: Response) => {
  return res.status(200).json({
    success: true,
    message: 'Authenticated user fetched successfully',
    data: {
      user: req.user
    }
  });
});

Router.delete('/me', authMiddleware, async (req: Request, res: Response) => {
  authService.deleteAccount(req, res);
});

// The former /test-email and /email-debug routes were removed.
//
//  - /test-email accepted any address and sent mail with no authentication:
//    an open relay, and a fast way to get the sending domain blacklisted.
//  - /email-debug returned prefixes and suffixes of the live Mailjet API keys
//    to anyone who asked.
//
// Mail configuration is reported (as booleans only) by GET /health.

export const authRoutes = Router;

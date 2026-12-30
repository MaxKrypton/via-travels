import express from 'express';
import { Request, Response } from 'express';
import { ComplaintService } from '../services/Client.complaints';
import { authMiddleware } from '../middleware/authMiddleware';
import { upload } from '../utils/config/multer';
const Router = express.Router();

Router.post('/send', authMiddleware, async (req: Request, res: Response) => {
  ComplaintService.sendComplaints(req, res);
});

Router.post('/glitch/send', authMiddleware, async (req: Request, res: Response) => {
  ComplaintService.softwareGlitchComplaints(req, res);
})

Router.post('/problem-report', authMiddleware, upload.array('screenshots', 3), async (req: Request, res: Response) => {
  ComplaintService.problemReport(req, res);
});

export const complaintsRoutes = Router;

import { Request, Response } from 'express';
import { HttpStatusCodes } from '../utils/helpers';
import { sendComplainsEmail } from '../repository/sendEmails';
import { complaintsDataType } from '../utils/types';
import { emailingOptions } from '../utils/EmailingTemplates';
import { softwareGlitchEmail } from '../repository/sendEmails';

export interface softwareGlitchComplaints {
  name?: string,
  email?: string,
  userRole?: string,
  issueDescription?: string,
  severity?: 'Low' | 'Medium' | 'High' | 'Critical'
}

export class Complaints {
  private getUploadedScreenshots(req: Request): Express.Multer.File[] {
    if (!req.files) return [];
    if (Array.isArray(req.files)) return req.files;
    return Object.values(req.files).flat();
  }

  private parseDeviceInfo(value: unknown): Record<string, unknown> | null {
    if (!value) return null;
    if (typeof value === 'object') return value as Record<string, unknown>;

    try {
      return JSON.parse(value as string);
    } catch (error) {
      return { details: value };
    }
  }

  async sendComplaints(req: Request, res: Response) {
    try {
      const userData = {
        email: req.user?.email as string,
        username: req.user?.username as string,
      }
      const { hotelName, subject, message }: complaintsDataType = req.body;

      await sendComplainsEmail({
        firstname: userData.username,
        complainerEmail: userData.email,
        hotelName,
        subject,
        message
      });
      return res.status(HttpStatusCodes.OK).json({ message: "Complaint sent successfully." });

    } catch (error) {
      console.error("Error sending complaint email:", error);
      return res.status(HttpStatusCodes.INTERNAL_SERVER_ERROR).json({ error: "Failed to send complaint." });
    }
  }

  async softwareGlitchComplaints(req: Request, res: Response) {
    try {
      const data = {
        email: req.user?.email as string,
        username: req.user?.username as string,
        role: req.user?.role as string
      }

      const severity = req.body.severity;
      const issueDescription = req.body.issueDescription;

      const glitchEmail = emailingOptions.softwareGlitchReport(data.username, data.email, data.role, issueDescription, severity);

      await softwareGlitchEmail({
        username: data.username as string,
        emailTemplate: glitchEmail
      });
      return res.status(HttpStatusCodes.OK).json({ message: "Software Glitch sent successfully." });
    } catch (error) {
      console.error("Error sending glitch report:", error);
      return res.status(HttpStatusCodes.INTERNAL_SERVER_ERROR).json({ error: "Failed to send complaint." });
    }
  }

  async problemReport(req: Request, res: Response) {
    try {
      const userData = {
        email: req.user?.email as string,
        username: req.user?.username as string,
      };

      const { hotelName, subject, message, problemType } = req.body;
      const deviceInfo = this.parseDeviceInfo(req.body.deviceInfo);
      const screenshots = this.getUploadedScreenshots(req);

      if (!problemType || !subject || !message) {
        return res.status(HttpStatusCodes.BAD_REQUEST).json({
          error: "Problem type, subject, and message are required.",
        });
      }

      const deviceDetails = deviceInfo
        ? Object.entries(deviceInfo)
          .map(([key, value]) => `${key}: ${value}`)
          .join('\n')
        : 'Not included';

      const screenshotDetails = screenshots.length
        ? screenshots.map((file) => `- ${file.originalname} (${Math.round(file.size / 1024)} KB)`).join('\n')
        : 'No screenshots attached';

      const reportMessage = [
        `Problem Type: ${problemType}`,
        `Hotel Name: ${hotelName || 'Not provided'}`,
        '',
        message,
        '',
        'Device Information:',
        deviceDetails,
        '',
        'Screenshots:',
        screenshotDetails,
      ].join('\n');

      await sendComplainsEmail({
        firstname: userData.username,
        complainerEmail: userData.email,
        hotelName: hotelName || 'General App Issue',
        subject: `[${problemType}] ${subject}`,
        message: reportMessage,
        attachments: screenshots.map((file) => ({
          filename: file.originalname,
          content: file.buffer,
          contentType: file.mimetype,
        })),
      });

      return res.status(HttpStatusCodes.OK).json({ message: "Problem report sent successfully." });
    } catch (error) {
      console.error("Error sending problem report:", error);
      return res.status(HttpStatusCodes.INTERNAL_SERVER_ERROR).json({ error: "Failed to submit problem report." });
    }
  }
}

export const ComplaintService = new Complaints();

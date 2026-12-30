"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ComplaintService = exports.Complaints = void 0;
const helpers_1 = require("../utils/helpers");
const sendEmails_1 = require("../repository/sendEmails");
const EmailingTemplates_1 = require("../utils/EmailingTemplates");
const sendEmails_2 = require("../repository/sendEmails");
class Complaints {
    getUploadedScreenshots(req) {
        if (!req.files)
            return [];
        if (Array.isArray(req.files))
            return req.files;
        return Object.values(req.files).flat();
    }
    parseDeviceInfo(value) {
        if (!value)
            return null;
        if (typeof value === 'object')
            return value;
        try {
            return JSON.parse(value);
        }
        catch (error) {
            return { details: value };
        }
    }
    sendComplaints(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const userData = {
                    email: (_a = req.user) === null || _a === void 0 ? void 0 : _a.email,
                    username: (_b = req.user) === null || _b === void 0 ? void 0 : _b.username,
                };
                const { hotelName, subject, message } = req.body;
                yield (0, sendEmails_1.sendComplainsEmail)({
                    firstname: userData.username,
                    complainerEmail: userData.email,
                    hotelName,
                    subject,
                    message
                });
                return res.status(helpers_1.HttpStatusCodes.OK).json({ message: "Complaint sent successfully." });
            }
            catch (error) {
                console.error("Error sending complaint email:", error);
                return res.status(helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR).json({ error: "Failed to send complaint." });
            }
        });
    }
    softwareGlitchComplaints(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                const data = {
                    email: (_a = req.user) === null || _a === void 0 ? void 0 : _a.email,
                    username: (_b = req.user) === null || _b === void 0 ? void 0 : _b.username,
                    role: (_c = req.user) === null || _c === void 0 ? void 0 : _c.role
                };
                const severity = req.body.severity;
                const issueDescription = req.body.issueDescription;
                const glitchEmail = EmailingTemplates_1.emailingOptions.softwareGlitchReport(data.username, data.email, data.role, issueDescription, severity);
                yield (0, sendEmails_2.softwareGlitchEmail)({
                    username: data.username,
                    emailTemplate: glitchEmail
                });
                return res.status(helpers_1.HttpStatusCodes.OK).json({ message: "Software Glitch sent successfully." });
            }
            catch (error) {
                console.error("Error sending glitch report:", error);
                return res.status(helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR).json({ error: "Failed to send complaint." });
            }
        });
    }
    problemReport(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const userData = {
                    email: (_a = req.user) === null || _a === void 0 ? void 0 : _a.email,
                    username: (_b = req.user) === null || _b === void 0 ? void 0 : _b.username,
                };
                const { hotelName, subject, message, problemType } = req.body;
                const deviceInfo = this.parseDeviceInfo(req.body.deviceInfo);
                const screenshots = this.getUploadedScreenshots(req);
                if (!problemType || !subject || !message) {
                    return res.status(helpers_1.HttpStatusCodes.BAD_REQUEST).json({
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
                yield (0, sendEmails_1.sendComplainsEmail)({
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
                return res.status(helpers_1.HttpStatusCodes.OK).json({ message: "Problem report sent successfully." });
            }
            catch (error) {
                console.error("Error sending problem report:", error);
                return res.status(helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR).json({ error: "Failed to submit problem report." });
            }
        });
    }
}
exports.Complaints = Complaints;
exports.ComplaintService = new Complaints();

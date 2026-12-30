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
exports.sendBookingPaymentLinkEmail = sendBookingPaymentLinkEmail;
exports.sendComplainsEmail = sendComplainsEmail;
exports.sendHotelManagementCredentials = sendHotelManagementCredentials;
exports.sendForgotPasswordEmail = sendForgotPasswordEmail;
exports.sendPasswordUpdateEmail = sendPasswordUpdateEmail;
exports.inviteViaAdmin = inviteViaAdmin;
exports.inviteHotelManager = inviteHotelManager;
exports.inviteCustomer = inviteCustomer;
exports.softwareGlitchEmail = softwareGlitchEmail;
exports.sendVerificationEmail = sendVerificationEmail;
exports.sendPasswordResetEmail = sendPasswordResetEmail;
const mailjet_1 = require("../repository/mailjet");
const nodemailer_1 = require("../repository/nodemailer");
const EmailingTemplates_1 = require("../utils/EmailingTemplates");
// Unified sender: tries Gmail (nodemailer) first, falls back to Mailjet
function sendEmailWithFallback(data) {
    return __awaiter(this, void 0, void 0, function* () {
        try {
            yield (0, nodemailer_1.sendEmailViaNodemailer)(data);
        }
        catch (nodemailerErr) {
            console.warn('⚠️  Gmail/Nodemailer failed, trying Mailjet fallback...', nodemailerErr);
            yield (0, mailjet_1.sendEmail)(data);
        }
    });
}
function sendBookingPaymentLinkEmail(_a) {
    return __awaiter(this, arguments, void 0, function* ({ email, firstname, hotelName, amount, currency, checkoutLink, checkInDate, checkOutDate, roomsBooked, guests, bookingId, }) {
        const guestName = firstname || "traveler";
        const formattedAmount = `${currency} ${Number(amount || 0).toLocaleString()}`;
        const checkIn = checkInDate.toDateString();
        const checkOut = checkOutDate.toDateString();
        const emailTemplate = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body {
          font-family: Arial, sans-serif;
          line-height: 1.6;
          color: #1f2933;
          margin: 0;
          padding: 0;
          background-color: #f5f7fa;
        }
        .container {
          max-width: 600px;
          margin: 0 auto;
          padding: 20px;
        }
        .header {
          background: linear-gradient(135deg, #1995AD 0%, #12677A 100%);
          color: #ffffff;
          padding: 28px 24px;
          border-radius: 12px 12px 0 0;
        }
        .header h1 {
          margin: 0;
          font-size: 26px;
        }
        .content {
          background-color: #ffffff;
          padding: 28px 24px;
          border-left: 1px solid #e5e7eb;
          border-right: 1px solid #e5e7eb;
        }
        .summary {
          background-color: #f0fafc;
          border: 1px solid #d5f0f5;
          border-radius: 10px;
          padding: 16px;
          margin: 20px 0;
        }
        .summary-row {
          margin: 6px 0;
        }
        .button {
          display: inline-block;
          padding: 14px 28px;
          background-color: #1995AD;
          color: #ffffff !important;
          text-decoration: none;
          border-radius: 8px;
          font-weight: bold;
          margin: 18px 0;
        }
        .link-text {
          word-break: break-all;
          color: #1995AD;
          background-color: #edf7f9;
          padding: 12px;
          border-radius: 8px;
          font-size: 13px;
        }
        .note {
          color: #6b7280;
          font-size: 14px;
        }
        .footer {
          background-color: #eef2f5;
          color: #6b7280;
          text-align: center;
          padding: 16px;
          border-radius: 0 0 12px 12px;
          font-size: 12px;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>Complete your hotel booking</h1>
        </div>
        <div class="content">
          <p>Hi ${guestName},</p>
          <p>Your booking${hotelName ? ` at <strong>${hotelName}</strong>` : ""} is almost ready. Use the payment link below to secure your reservation.</p>

          <div class="summary">
            ${bookingId ? `<div class="summary-row"><strong>Booking ID:</strong> ${bookingId}</div>` : ""}
            <div class="summary-row"><strong>Hotel:</strong> ${hotelName || "Selected hotel"}</div>
            <div class="summary-row"><strong>Dates:</strong> ${checkIn} to ${checkOut}</div>
            <div class="summary-row"><strong>Rooms:</strong> ${roomsBooked}</div>
            <div class="summary-row"><strong>Guests:</strong> ${guests}</div>
            <div class="summary-row"><strong>Amount:</strong> ${formattedAmount}</div>
          </div>

          <div style="text-align: center;">
            <a href="${checkoutLink}" class="button">Pay securely</a>
          </div>

          <p class="note">If the button does not open, copy and paste this link into your browser:</p>
          <div class="link-text">${checkoutLink}</div>

          <p class="note">For your security, complete payment soon before the checkout session expires.</p>
          <p>Best regards,<br><strong>The Via Travels Team</strong></p>
        </div>
        <div class="footer">
          <p>&copy; ${new Date().getFullYear()} Via Travels. All rights reserved.</p>
        </div>
      </div>
    </body>
    </html>
  `;
        yield sendEmailWithFallback({
            to: email,
            toName: firstname || email,
            subject: 'Complete your Via Travels booking payment',
            htmlPart: emailTemplate,
            textPart: `Complete your booking payment here: ${checkoutLink}`,
        });
    });
}
function sendComplainsEmail(_a) {
    return __awaiter(this, arguments, void 0, function* ({ firstname, complainerEmail, hotelName, subject, message, attachments }) {
        // Get the complaint email template
        const complainsEmails = EmailingTemplates_1.emailingOptions.clientComplains(firstname, complainerEmail, hotelName, subject, message);
        const viaEmail = "atnestly@gmail.com";
        try {
            yield sendEmailWithFallback({
                to: viaEmail,
                toName: "Hotel Complaints Team",
                subject: subject,
                htmlPart: complainsEmails,
                attachments,
            });
        }
        catch (error) {
            console.error('Error sending complaint email:', error);
            throw new Error('Failed to send complaint email');
        }
    });
}
function sendHotelManagementCredentials(_a) {
    return __awaiter(this, arguments, void 0, function* ({ username, password, managerEmail, subject }) {
        // Get the credentials email template
        const emailTemplateFormat = EmailingTemplates_1.emailingOptions.temporaryHotelAdminLoginPassword(username, password);
        try {
            yield sendEmailWithFallback({
                to: managerEmail,
                toName: "Hotel Manager",
                subject: subject || 'Hotel Management Credentials',
                htmlPart: emailTemplateFormat,
            });
        }
        catch (error) {
            console.error('Error sending credentials email:', error);
            throw new Error('Failed to send credentials email');
        }
    });
}
function sendForgotPasswordEmail(_a) {
    return __awaiter(this, arguments, void 0, function* ({ firstname, password, email }) {
        const emailTemplate = EmailingTemplates_1.emailingOptions.forgotPassword(firstname, password);
        try {
            yield sendEmailWithFallback({
                to: email,
                toName: firstname || "User",
                subject: 'Via Password Reset',
                htmlPart: emailTemplate,
            });
        }
        catch (error) {
            console.error('Error sending password reset email:', error);
            throw new Error('Failed to send password reset email');
        }
    });
}
function sendPasswordUpdateEmail(_a) {
    return __awaiter(this, arguments, void 0, function* ({ firstname, password, email }) {
        const emailTemplate = EmailingTemplates_1.emailingOptions.updatePassword(firstname, password);
        try {
            yield sendEmailWithFallback({
                to: email,
                toName: firstname || "User",
                subject: 'Via Password Updated',
                htmlPart: emailTemplate,
            });
        }
        catch (error) {
            console.error('Error sending password update email:', error);
            throw new Error('Failed to send password update email');
        }
    });
}
function inviteViaAdmin(_a) {
    return __awaiter(this, arguments, void 0, function* ({ inviteeUsername, inviteeEmail, emailTemplate }) {
        // Get the credentials email template
        try {
            yield sendEmailWithFallback({
                to: inviteeEmail,
                toName: inviteeUsername,
                subject: 'Via Admin Credentials',
                htmlPart: emailTemplate,
            });
        }
        catch (error) {
            console.error('Error sending credentials email:', error);
            throw new Error('Failed to send credentials email');
        }
    });
}
function inviteHotelManager(_a) {
    return __awaiter(this, arguments, void 0, function* ({ inviteeUsername, inviteeEmail, emailTemplate }) {
        // Get the credentials email template
        try {
            yield sendEmailWithFallback({
                to: inviteeEmail,
                toName: inviteeUsername,
                subject: 'Hotel Management Credentials',
                htmlPart: emailTemplate,
            });
        }
        catch (error) {
            console.error('Error sending credentials email:', error);
            throw new Error('Failed to send credentials email');
        }
    });
}
function inviteCustomer(_a) {
    return __awaiter(this, arguments, void 0, function* ({ inviteeUsername, inviteeEmail, emailTemplate }) {
        // Get the credentials email template
        try {
            yield sendEmailWithFallback({
                to: inviteeEmail,
                toName: inviteeUsername,
                subject: 'Customer Login Credentials',
                htmlPart: emailTemplate,
            });
        }
        catch (error) {
            console.error('Error sending credentials email:', error);
            throw new Error('Failed to send credentials email');
        }
    });
}
function softwareGlitchEmail(_a) {
    return __awaiter(this, arguments, void 0, function* ({ username, emailTemplate }) {
        // Get the credentials email template
        const viaEmail = "atnestly@gmail.com";
        try {
            yield sendEmailWithFallback({
                to: viaEmail,
                toName: username,
                subject: '[Action Needed]: Software Glitch Reported',
                htmlPart: emailTemplate,
            });
        }
        catch (error) {
            console.error('Error sending credentials email:', error);
            throw new Error('Failed to send credentials email');
        }
    });
}
function sendVerificationEmail(_a) {
    return __awaiter(this, arguments, void 0, function* ({ firstname, email, verificationLink }) {
        // Create beautiful HTML email template
        const emailTemplate = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body {
          font-family: Arial, sans-serif;
          line-height: 1.6;
          color: #333;
          margin: 0;
          padding: 0;
        }
        .container {
          max-width: 600px;
          margin: 0 auto;
          padding: 20px;
        }
        .header {
          background: linear-gradient(135deg, #1995AD 0%, #13677c 100%);
          color: white;
          padding: 30px 20px;
          text-align: center;
          border-radius: 10px 10px 0 0;
        }
        .header h1 {
          margin: 0;
          font-size: 28px;
        }
        .content {
          padding: 30px;
          background-color: #f9f9f9;
          border-left: 3px solid #1995AD;
          border-right: 3px solid #1995AD;
        }
        .button {
          display: inline-block;
          padding: 15px 40px;
          background-color: #1995AD;
          color: white !important;
          text-decoration: none;
          border-radius: 8px;
          margin: 20px 0;
          font-weight: bold;
          font-size: 16px;
        }
        .footer {
          padding: 20px;
          text-align: center;
          color: #666;
          font-size: 12px;
          background-color: #f0f0f0;
          border-radius: 0 0 10px 10px;
        }
        .link-text {
          word-break: break-all;
          color: #1995AD;
          font-size: 12px;
          background-color: #e8f4f8;
          padding: 10px;
          border-radius: 5px;
          margin: 10px 0;
        }
        .warning {
          background-color: #fff3cd;
          border-left: 4px solid #ffc107;
          padding: 12px;
          margin: 15px 0;
          border-radius: 4px;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>🏨 Welcome to Nestly!</h1>
        </div>
        <div class="content">
          <h2>Hi ${firstname},</h2>
          <p>Thank you for registering with <strong>Nestly</strong> - Your trusted hotel booking platform!</p>
          <p>Please verify your email address by clicking the button below:</p>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${verificationLink}" class="button">✅ Verify Email Address</a>
          </div>

          <p style="text-align: center; color: #666; font-size: 14px;">Or copy and paste this link:</p>
          <div class="link-text">${verificationLink}</div>

          <div class="warning">
            <strong>⚠️ Important:</strong> This verification link will expire in <strong>24 hours</strong>.
          </div>

          <p style="margin-top: 30px;">If you didn't create a Nestly account, please ignore this email.</p>

          <p>Best regards,<br><strong>The Nestly Team</strong></p>
        </div>
        <div class="footer">
          <p>&copy; ${new Date().getFullYear()} Nestly. All rights reserved.</p>
        </div>
      </div>
    </body>
    </html>
  `;
        // Send via Gmail first, fall back to Mailjet
        try {
            yield sendEmailWithFallback({
                to: email,
                toName: firstname,
                subject: '✉️ Verify Your Nestly Email Address',
                htmlPart: emailTemplate,
            });
            console.log('✅ Verification email sent to:', email);
        }
        catch (error) {
            console.error('❌ Failed to send verification email:', error);
            throw new Error('Failed to send verification email');
        }
    });
}
function sendPasswordResetEmail(_a) {
    return __awaiter(this, arguments, void 0, function* ({ firstname, email, resetLink }) {
        yield sendEmailWithFallback({
            to: email,
            toName: firstname,
            subject: 'Reset your Via Travels password',
            htmlPart: `<p>Someone asked to reset the password for this Via Travels account.</p>
      <p><a href="${resetLink}">Choose a new password</a>. The link works for 15 minutes.</p>
      <p>If it wasn't you, ignore this email and your password stays the same.</p>`,
        });
    });
}

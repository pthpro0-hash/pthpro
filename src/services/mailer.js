const nodemailer = require("nodemailer");
const { ensureFileExists, toNodeMailerAttachment } = require("../lib/attachments");

function createTransporter(smtpConfig) {
  return nodemailer.createTransport({
    host: smtpConfig.host,
    port: smtpConfig.port,
    secure: smtpConfig.secure,
    auth: {
      user: smtpConfig.user,
      pass: smtpConfig.pass,
    },
  });
}

async function sendSequential({ transporter, smtpFrom, preview, onResult }) {
  for (const recipient of preview.recipients) {
    try {
      for (const attachment of preview.attachments) {
        ensureFileExists(attachment.storedPath);
      }
      await transporter.sendMail({
        from: smtpFrom,
        to: recipient.email,
        subject: preview.subject,
        text: preview.body,
        attachments: preview.attachments.map(toNodeMailerAttachment),
      });
      onResult({
        email: recipient.email,
        success: true,
      });
    } catch (error) {
      onResult({
        email: recipient.email,
        success: false,
        error: error.message || "unknown error",
      });
    }
  }
}

module.exports = {
  createTransporter,
  sendSequential,
};

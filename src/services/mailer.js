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
  return sendSequentialSubset({
    transporter,
    smtpFrom,
    preview,
    recipients: preview.recipients,
    onResult,
  });
}

async function sendSequentialSubset({
  transporter,
  smtpFrom,
  preview,
  recipients,
  onResult,
}) {
  const attachments = preview.attachments || [];
  const targetRecipients = recipients || [];
  const reportResult = (result) => {
    if (typeof onResult !== "function") {
      return;
    }
    try {
      onResult(result);
    } catch (_error) {
      // Ignore callback failures so one bad observer does not stop the batch.
    }
  };

  for (const recipient of targetRecipients) {
    try {
      for (const attachment of attachments) {
        ensureFileExists(attachment.storedPath);
      }
      await transporter.sendMail({
        from: smtpFrom,
        to: recipient.email,
        subject: preview.subject,
        text: preview.body,
        attachments: attachments.map(toNodeMailerAttachment),
      });
      reportResult({
        email: recipient.email,
        success: true,
      });
    } catch (error) {
      reportResult({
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
  sendSequentialSubset,
};

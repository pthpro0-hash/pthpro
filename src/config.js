const path = require("path");
const dotenv = require("dotenv");

dotenv.config();

function toBool(value, fallback = false) {
  if (value === undefined) return fallback;
  return String(value).toLowerCase() === "true";
}

function getConfig() {
  return {
    port: Number(process.env.PORT || 3000),
    smtp: {
      host: process.env.SMTP_HOST || "",
      port: Number(process.env.SMTP_PORT || 587),
      secure: toBool(process.env.SMTP_SECURE, false),
      user: process.env.SMTP_USER || "",
      pass: process.env.SMTP_PASS || "",
      from: process.env.SMTP_FROM || "",
    },
    storageDir: path.join(process.cwd(), "storage"),
  };
}

function validateSmtpConfig(smtp) {
  const required = ["host", "port", "user", "pass", "from"];
  const missing = required.filter((key) => !smtp[key]);
  if (missing.length) {
    throw new Error(
      `.env SMTP 설정이 누락되었습니다: ${missing
        .map((item) => `SMTP_${item.toUpperCase()}`)
        .join(", ")}`
    );
  }
}

module.exports = {
  getConfig,
  validateSmtpConfig,
};

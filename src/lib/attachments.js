const path = require("path");
const fs = require("fs");

const MAX_ATTACHMENTS = 3;

function assertAttachmentLimit(totalCount) {
  if (totalCount > MAX_ATTACHMENTS) {
    throw new Error(`첨부파일은 최대 ${MAX_ATTACHMENTS}개까지 가능합니다.`);
  }
}

function ensureFileExists(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`첨부파일을 찾을 수 없습니다: ${filePath}`);
  }
}

function toNodeMailerAttachment(file) {
  return {
    filename: file.originalName,
    path: file.storedPath,
    contentType: file.mimeType,
  };
}

function sanitizeFilename(filename) {
  return path.basename(filename).replace(/[^\w.\-() ]/g, "_");
}

module.exports = {
  MAX_ATTACHMENTS,
  assertAttachmentLimit,
  ensureFileExists,
  toNodeMailerAttachment,
  sanitizeFilename,
};

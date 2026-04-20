const {
  parseRecipientsText,
  parseRecipientsCsvBuffer,
  buildRecipientSet,
} = require("../lib/recipients");
const { assertAttachmentLimit } = require("../lib/attachments");

function buildPreviewPayload({
  recipientsText,
  csvBuffer,
  subject,
  body,
  uploadedAttachments,
  selectedLibraryAttachments,
}) {
  if (!String(subject || "").trim()) {
    throw new Error("제목은 필수입니다.");
  }
  if (!String(body || "").trim()) {
    throw new Error("본문은 필수입니다.");
  }

  const textRecipients = parseRecipientsText(recipientsText);
  const { rows: csvRecipients, missingEmailHeader } =
    parseRecipientsCsvBuffer(csvBuffer);
  if (missingEmailHeader) {
    throw new Error("CSV에 email 컬럼이 필요합니다.");
  }

  const recipientSet = buildRecipientSet({
    textRecipients,
    csvRecipients,
  });
  if (!recipientSet.recipients.length) {
    throw new Error("유효한 수신자가 없습니다.");
  }
  if (recipientSet.recipients.length > 500) {
    throw new Error("수신자는 최대 500명까지 가능합니다.");
  }

  const attachments = [
    ...(uploadedAttachments || []),
    ...(selectedLibraryAttachments || []),
  ];
  assertAttachmentLimit(attachments.length);

  return {
    subject: String(subject).trim(),
    body: String(body).trim(),
    recipients: recipientSet.recipients,
    attachments,
    stats: {
      inputCount: recipientSet.inputCount,
      uniqueCount: recipientSet.recipients.length,
      duplicateCount: recipientSet.duplicateCount,
      invalidCount: recipientSet.invalidCount,
    },
  };
}

module.exports = { buildPreviewPayload };

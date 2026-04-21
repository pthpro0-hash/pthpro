const {
  parseRecipientsText,
  parseRecipientsCsvBuffer,
  buildRecipientSet,
} = require("../lib/recipients");
const { assertAttachmentLimit } = require("../lib/attachments");
const {
  computeTodayPlannedCount,
  getNextRunAt,
} = require("../lib/gmailBatchPolicy");

function buildPreviewPayload({
  recipientsText,
  csvBuffer,
  subject,
  body,
  sendMode,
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
  const normalizedSendMode = sendMode === "auto-batch" ? "auto-batch" : "immediate";
  const todayPlannedCount =
    normalizedSendMode === "auto-batch"
      ? computeTodayPlannedCount({ remainingCount: recipientSet.recipients.length })
      : 0;

  return {
    subject: String(subject).trim(),
    body: String(body).trim(),
    sendMode: normalizedSendMode,
    recipients: recipientSet.recipients,
    attachments,
    batch:
      normalizedSendMode === "auto-batch"
        ? {
            todayPlannedCount,
            remainingAfterToday: recipientSet.recipients.length - todayPlannedCount,
            nextRunAt: getNextRunAt(new Date()).toISOString(),
          }
        : null,
    stats: {
      inputCount: recipientSet.inputCount,
      uniqueCount: recipientSet.recipients.length,
      duplicateCount: recipientSet.duplicateCount,
      invalidCount: recipientSet.invalidCount,
    },
  };
}

module.exports = { buildPreviewPayload };

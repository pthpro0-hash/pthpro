const { parse } = require("csv-parse/sync");
const { isValidEmail, normalizeEmail } = require("./email");

function parseRecipientsText(text) {
  if (!text) {
    return [];
  }
  return String(text)
    .split(/[\n,;]+/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((email) => ({ email }));
}

function parseRecipientsCsvBuffer(buffer) {
  if (!buffer || !buffer.length) {
    return { rows: [], missingEmailHeader: false };
  }
  const records = parse(buffer, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    bom: true,
  });
  if (!records.length) {
    return { rows: [], missingEmailHeader: false };
  }

  const firstRecord = records[0];
  const emailKey = Object.keys(firstRecord).find(
    (key) => String(key).trim().toLowerCase() === "email"
  );
  const nameKey = Object.keys(firstRecord).find(
    (key) => String(key).trim().toLowerCase() === "name"
  );
  if (!emailKey) {
    return { rows: [], missingEmailHeader: true };
  }

  const rows = records.map((record) => ({
    name: nameKey ? String(record[nameKey] || "").trim() : "",
    email: String(record[emailKey] || "").trim(),
  }));
  return { rows, missingEmailHeader: false };
}

function buildRecipientSet({ textRecipients, csvRecipients }) {
  const merged = [...(textRecipients || []), ...(csvRecipients || [])];

  const uniqueMap = new Map();
  let invalidCount = 0;
  let duplicateCount = 0;

  for (const recipient of merged) {
    const email = normalizeEmail(recipient.email);
    if (!isValidEmail(email)) {
      invalidCount += 1;
      continue;
    }
    if (uniqueMap.has(email)) {
      duplicateCount += 1;
      continue;
    }
    uniqueMap.set(email, {
      email,
      name: recipient.name ? String(recipient.name).trim() : "",
    });
  }

  return {
    recipients: Array.from(uniqueMap.values()),
    invalidCount,
    duplicateCount,
    inputCount: merged.length,
  };
}

module.exports = {
  parseRecipientsText,
  parseRecipientsCsvBuffer,
  buildRecipientSet,
};

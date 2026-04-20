const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(raw) {
  if (!raw) {
    return "";
  }
  return String(raw).trim().toLowerCase();
}

function isValidEmail(raw) {
  const normalized = normalizeEmail(raw);
  if (!normalized) {
    return false;
  }
  return EMAIL_REGEX.test(normalized);
}

module.exports = {
  normalizeEmail,
  isValidEmail,
};

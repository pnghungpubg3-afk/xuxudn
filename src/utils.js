const crypto = require("crypto");

const RESERVED_SLUGS = new Set([
  "auth",
  "api",
  "dashboard",
  "logout",
  "health",
  "assets",
  "favicon.ico",
]);

function normalizeUsername(value = "") {
  return String(value).trim().toLowerCase();
}

function validUsername(value) {
  return /^[a-z0-9][a-z0-9_-]{2,29}$/.test(value) && !RESERVED_SLUGS.has(value);
}

function makeApiKey() {
  return `dhz_${crypto.randomBytes(24).toString("base64url")}`;
}

function hashApiKey(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function makePaymentCode() {
  return `DHZ${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
}

function cleanText(value, maxLength) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, maxLength);
}

function validHexColor(value) {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

function formatMoney(value) {
  return new Intl.NumberFormat("vi-VN").format(Number(value || 0)) + " ₫";
}

module.exports = {
  RESERVED_SLUGS,
  normalizeUsername,
  validUsername,
  makeApiKey,
  hashApiKey,
  makePaymentCode,
  cleanText,
  validHexColor,
  formatMoney,
};

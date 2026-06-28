function toAmount(raw) {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.round(raw);
  if (!raw) return null;

  const normalized = String(raw)
    .replace(/\s/g, "")
    .replace(/(?:vnd|vnđ|đ|dong)/gi, "")
    .replace(/[,.](?=\d{3}(?:\D|$))/g, "")
    .replace(/[^\d-]/g, "");
  const value = Number(normalized);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

function firstMatch(text, patterns) {
  for (const pattern of patterns) {
    const found = text.match(pattern);
    if (found?.[1]) return found[1].trim();
  }
  return "";
}

function parseBankMessage(payload = {}) {
  const raw = String(payload.message || payload.sms || payload.body || "").trim();
  const explicitAmount = toAmount(payload.amount);
  const explicitDirection = String(payload.direction || payload.type || "").toLowerCase();
  const isDebit =
    ["debit", "out", "outgoing", "chi"].includes(explicitDirection) ||
    /(?:ghi\s*n[oợ]|debit)/i.test(raw) ||
    /(?:gd|giao dich|giao dịch|phat sinh|phát sinh|so tien|số tiền)\s*[:.]?\s*-\s*[\d.,]+/i.test(
      raw,
    );

  const amountRaw = firstMatch(raw, [
    /(?:so tien|số tiền|amount|phat sinh|phát sinh|ghi co|ghi có|credit)[\s:+-]*([+]?\s*[\d.,]+\s*(?:vnd|vnđ|đ)?)/i,
    /(?:\+|nhan|nhận)\s*([\d.,]+)\s*(?:vnd|vnđ|đ)/i,
    /([+]?\s*[\d.,]+)\s*(?:vnd|vnđ|đ)/i,
  ]);

  const content =
    String(payload.content || payload.description || "").trim() ||
    firstMatch(raw, [
      /(?:noi dung|nội dung|nd|content|remark|mo ta|mô tả)[\s:.-]+(.+?)(?:\s+(?:so du|số dư|balance|luc|lúc|ma gd|mã gd)[:\s]|$)/i,
    ]) ||
    raw;

  const transactionRef =
    String(payload.transaction_ref || payload.transactionId || payload.reference || "").trim() ||
    firstMatch(raw, [
      /(?:ma gd|mã gd|ref|reference|transaction id|ft)[\s:.-]*([a-z0-9_-]{5,})/i,
    ]);

  return {
    raw,
    amount: explicitAmount || toAmount(amountRaw),
    content: content.slice(0, 500),
    transactionRef: transactionRef.slice(0, 120) || null,
    direction: isDebit ? "debit" : "credit",
  };
}

module.exports = { parseBankMessage, toAmount };

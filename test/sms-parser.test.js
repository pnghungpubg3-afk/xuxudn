const test = require("node:test");
const assert = require("node:assert/strict");
const { parseBankMessage, toAmount } = require("../src/sms-parser");

test("đọc số tiền kiểu Việt Nam", () => {
  assert.equal(toAmount("50.000 VND"), 50000);
  assert.equal(toAmount("1,250,000đ"), 1250000);
});

test("đọc SMS MB Bank phổ biến", () => {
  const parsed = parseBankMessage({
    message:
      "TK 1234 | GD: +50,000VND 10:30 28/06 | ND: DHZABC123 cam on | So du: 1,000,000VND | Ma GD: FT26001",
  });
  assert.equal(parsed.amount, 50000);
  assert.match(parsed.content, /DHZABC123/i);
  assert.equal(parsed.transactionRef, "FT26001");
});

test("ưu tiên dữ liệu có cấu trúc từ Shortcut", () => {
  const parsed = parseBankMessage({
    amount: 100000,
    content: "DHZXYZ999 loi nhan",
    transaction_ref: "BANK-001",
  });
  assert.equal(parsed.amount, 100000);
  assert.equal(parsed.content, "DHZXYZ999 loi nhan");
  assert.equal(parsed.transactionRef, "BANK-001");
});

test("nhận diện giao dịch tiền ra", () => {
  const parsed = parseBankMessage({
    message: "TK 1234 | GD: -50,000VND | ND: Thanh toan | Ma GD: FT26002",
  });
  assert.equal(parsed.direction, "debit");
});

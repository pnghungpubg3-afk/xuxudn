const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const ejs = require("ejs");

const views = path.join(__dirname, "..", "views");
const base = {
  csrfToken: "test-csrf",
  currentUser: null,
  flash: null,
  appUrl: "http://localhost:3000",
  currentYear: 2026,
  formatMoney: (value) => `${new Intl.NumberFormat("vi-VN").format(Number(value))} ₫`,
};
const user = {
  id: "1",
  username: "xuxu",
  email: "xuxu@example.com",
  display_name: "Xu Xu",
  bio: "Cảm ơn mọi người!",
  avatar_url: "",
  bank_code: "MB",
  bank_name: "MB Bank",
  bank_account: "0123456789",
  bank_owner: "NGUYEN VAN A",
  theme_color: "#7c3aed",
  api_key_preview: "dhz_abcd…1234",
  created_at: new Date(),
};

async function render(template, locals) {
  return ejs.renderFile(path.join(views, `${template}.ejs`), { ...base, ...locals });
}

test("render các trang công khai", async () => {
  const home = await render("home", { title: "Trang chủ" });
  assert.match(home, /Một đường link nhỏ/);

  const donate = await render("donate", {
    title: "Ủng hộ Xu Xu",
    user,
    total: { count: 1, amount: 50000 },
    donations: [
      {
        donor_name: "Hùng",
        amount: 50000,
        message: "Cố lên!",
        created_at: new Date(),
      },
    ],
  });
  assert.match(donate, /Tạo mã QR ủng hộ/);
});

test("render các trang tài khoản", async () => {
  const accountLocals = {
    currentUser: { id: "1", username: "xuxu", displayName: "Xu Xu" },
  };
  const login = await render("login", { title: "Đăng nhập", next: "/dashboard" });
  assert.match(login, /Chào bạn trở lại/);

  const register = await render("register", { title: "Đăng ký" });
  assert.match(register, /Tạo góc nhỏ/);

  const dashboard = await render("dashboard", {
    ...accountLocals,
    title: "Dashboard",
    user,
    donations: [],
    stats: { donation_count: 0, total_amount: 0, month_amount: 0 },
  });
  assert.match(dashboard, /Ủng hộ gần đây/);

  const settings = await render("settings", {
    ...accountLocals,
    title: "Cài đặt",
    user,
    newApiKey: null,
    webhookUrl: "http://localhost:3000/api/webhooks/sms",
  });
  assert.match(settings, /Kết nối Phím tắt iPhone/);
});

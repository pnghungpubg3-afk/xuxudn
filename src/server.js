require("dotenv").config();

const path = require("path");
const crypto = require("crypto");
const express = require("express");
const session = require("express-session");
const connectPgSimple = require("connect-pg-simple");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const { pool, initializeDatabase } = require("./db");
const { parseBankMessage } = require("./sms-parser");
const {
  normalizeUsername,
  validUsername,
  makeApiKey,
  hashApiKey,
  makePaymentCode,
  cleanText,
  validHexColor,
  formatMoney,
} = require("./utils");

const app = express();
const PgSession = connectPgSimple(session);
const PORT = Number(process.env.PORT || 3000);
const APP_URL = String(process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/$/, "");

if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "..", "views"));
app.locals.formatMoney = formatMoney;
app.locals.appUrl = APP_URL;
app.locals.currentYear = new Date().getFullYear();

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "https:", "https://img.vietqr.io"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
      },
    },
  }),
);
app.use(express.urlencoded({ extended: false, limit: "50kb" }));
app.use(express.json({ limit: "50kb" }));
app.use("/assets", express.static(path.join(__dirname, "..", "public"), { maxAge: "7d" }));

app.use(
  session({
    store: new PgSession({
      pool,
      tableName: "user_sessions",
      createTableIfMissing: true,
    }),
    name: "donatehz.sid",
    secret: process.env.SESSION_SECRET || "dev-secret-change-this-before-production",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 1000 * 60 * 60 * 24 * 14,
    },
  }),
);

app.use((req, res, next) => {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(24).toString("hex");
  res.locals.csrfToken = req.session.csrfToken;
  res.locals.currentUser = req.session.user || null;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  next();
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
const publicIntentLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

function requireAuth(req, res, next) {
  if (!req.session.user) return res.redirect("/auth/login?next=/dashboard");
  next();
}

function requireCsrf(req, res, next) {
  if (!req.body?._csrf || req.body._csrf !== req.session.csrfToken) {
    return res.status(403).render("error", {
      title: "Phiên làm việc không hợp lệ",
      message: "Vui lòng tải lại trang và thử lại.",
      status: 403,
    });
  }
  next();
}

function flash(req, type, message) {
  req.session.flash = { type, message };
}

async function getUserById(id) {
  const result = await pool.query(
    `SELECT id, username, email, display_name, bio, avatar_url, bank_code, bank_name,
            bank_account, bank_owner, theme_color, api_key_preview, created_at
       FROM users WHERE id = $1`,
    [id],
  );
  return result.rows[0] || null;
}

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, service: "donatehz" });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.get("/", (req, res) => {
  if (req.session.user) return res.redirect("/dashboard");
  res.render("home", { title: "DonateHz — Nhận donate theo cách của bạn" });
});

app.get("/auth/login", (req, res) => {
  if (req.session.user) return res.redirect("/dashboard");
  res.render("login", {
    title: "Đăng nhập",
    next: String(req.query.next || "/dashboard").startsWith("/")
      ? String(req.query.next || "/dashboard")
      : "/dashboard",
  });
});

app.post("/auth/login", authLimiter, requireCsrf, async (req, res, next) => {
  try {
    const identity = cleanText(req.body.identity, 255).toLowerCase();
    const result = await pool.query(
      `SELECT id, username, display_name, password_hash
         FROM users WHERE username = $1 OR LOWER(email) = $1`,
      [identity],
    );
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(String(req.body.password || ""), user.password_hash))) {
      flash(req, "error", "Tài khoản hoặc mật khẩu chưa đúng.");
      return res.redirect("/auth/login");
    }

    req.session.user = {
      id: String(user.id),
      username: user.username,
      displayName: user.display_name,
    };
    const nextUrl = String(req.body.next || "/dashboard");
    res.redirect(nextUrl.startsWith("/") && !nextUrl.startsWith("//") ? nextUrl : "/dashboard");
  } catch (error) {
    next(error);
  }
});

app.get("/auth/register", (req, res) => {
  if (req.session.user) return res.redirect("/dashboard");
  res.render("register", { title: "Tạo tài khoản" });
});

app.post("/auth/register", authLimiter, requireCsrf, async (req, res, next) => {
  try {
    const username = normalizeUsername(req.body.username);
    const email = cleanText(req.body.email, 255).toLowerCase();
    const displayName = cleanText(req.body.display_name, 80);
    const password = String(req.body.password || "");

    if (!validUsername(username)) {
      flash(req, "error", "Tên đường dẫn cần 3–30 ký tự: chữ thường, số, gạch ngang hoặc gạch dưới.");
      return res.redirect("/auth/register");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      flash(req, "error", "Email chưa hợp lệ.");
      return res.redirect("/auth/register");
    }
    if (displayName.length < 2) {
      flash(req, "error", "Tên hiển thị cần ít nhất 2 ký tự.");
      return res.redirect("/auth/register");
    }
    if (password.length < 8) {
      flash(req, "error", "Mật khẩu cần ít nhất 8 ký tự.");
      return res.redirect("/auth/register");
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      `INSERT INTO users (username, email, password_hash, display_name)
       VALUES ($1, $2, $3, $4)
       RETURNING id, username, display_name`,
      [username, email, passwordHash, displayName],
    );
    const user = result.rows[0];
    req.session.user = {
      id: String(user.id),
      username: user.username,
      displayName: user.display_name,
    };
    flash(req, "success", "Tài khoản đã sẵn sàng. Hãy thêm thông tin ngân hàng.");
    res.redirect("/dashboard/settings");
  } catch (error) {
    if (error.code === "23505") {
      flash(req, "error", "Tên đường dẫn hoặc email này đã được sử dụng.");
      return res.redirect("/auth/register");
    }
    next(error);
  }
});

app.post("/auth/logout", requireCsrf, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie("donatehz.sid");
    res.redirect("/");
  });
});

app.get("/dashboard", requireAuth, async (req, res, next) => {
  try {
    const [user, donationResult, statsResult] = await Promise.all([
      getUserById(req.session.user.id),
      pool.query(
        `SELECT id, donor_name, amount, message, source, status, created_at
           FROM donations WHERE user_id = $1
           ORDER BY created_at DESC LIMIT 50`,
        [req.session.user.id],
      ),
      pool.query(
        `SELECT COUNT(*)::int AS donation_count,
                COALESCE(SUM(amount) FILTER (WHERE status = 'confirmed'), 0)::bigint AS total_amount,
                COALESCE(SUM(amount) FILTER (
                  WHERE status = 'confirmed' AND created_at >= date_trunc('month', NOW())
                ), 0)::bigint AS month_amount
           FROM donations WHERE user_id = $1`,
        [req.session.user.id],
      ),
    ]);
    if (!user) return req.session.destroy(() => res.redirect("/auth/login"));

    res.render("dashboard", {
      title: "Tổng quan",
      user,
      donations: donationResult.rows,
      stats: statsResult.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

app.get("/dashboard/settings", requireAuth, async (req, res, next) => {
  try {
    const user = await getUserById(req.session.user.id);
    res.render("settings", {
      title: "Cài đặt",
      user,
      newApiKey: req.session.newApiKey || null,
      webhookUrl: `${APP_URL}/api/webhooks/sms`,
    });
    delete req.session.newApiKey;
  } catch (error) {
    next(error);
  }
});

app.post("/dashboard/settings/profile", requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const displayName = cleanText(req.body.display_name, 80);
    const bio = cleanText(req.body.bio, 280);
    const avatarUrl = cleanText(req.body.avatar_url, 1000);
    const bankCode = cleanText(req.body.bank_code, 20).toUpperCase();
    const bankName = cleanText(req.body.bank_name, 80);
    const bankAccount = cleanText(req.body.bank_account, 40);
    const bankOwner = cleanText(req.body.bank_owner, 120).toUpperCase();
    const themeColor = String(req.body.theme_color || "");

    if (displayName.length < 2 || !validHexColor(themeColor)) {
      flash(req, "error", "Tên hiển thị hoặc màu chủ đạo chưa hợp lệ.");
      return res.redirect("/dashboard/settings");
    }
    if (avatarUrl && !/^https:\/\//i.test(avatarUrl)) {
      flash(req, "error", "Ảnh đại diện cần là một đường dẫn HTTPS.");
      return res.redirect("/dashboard/settings");
    }

    await pool.query(
      `UPDATE users SET display_name = $1, bio = $2, avatar_url = $3,
          bank_code = $4, bank_name = $5, bank_account = $6, bank_owner = $7,
          theme_color = $8, updated_at = NOW()
        WHERE id = $9`,
      [
        displayName,
        bio,
        avatarUrl,
        bankCode,
        bankName,
        bankAccount,
        bankOwner,
        themeColor,
        req.session.user.id,
      ],
    );
    req.session.user.displayName = displayName;
    flash(req, "success", "Đã lưu hồ sơ và thông tin nhận tiền.");
    res.redirect("/dashboard/settings");
  } catch (error) {
    next(error);
  }
});

app.post("/dashboard/settings/api-key", requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const apiKey = makeApiKey();
    await pool.query(
      `UPDATE users SET api_key_hash = $1, api_key_preview = $2, updated_at = NOW() WHERE id = $3`,
      [hashApiKey(apiKey), `${apiKey.slice(0, 8)}…${apiKey.slice(-4)}`, req.session.user.id],
    );
    req.session.newApiKey = apiKey;
    flash(req, "success", "Đã tạo khóa mới. Khóa cũ ngừng hoạt động.");
    res.redirect("/dashboard/settings");
  } catch (error) {
    next(error);
  }
});

app.post("/dashboard/donations/:id/delete", requireAuth, requireCsrf, async (req, res, next) => {
  try {
    await pool.query("DELETE FROM donations WHERE id = $1 AND user_id = $2", [
      req.params.id,
      req.session.user.id,
    ]);
    flash(req, "success", "Đã xóa giao dịch khỏi danh sách.");
    res.redirect("/dashboard");
  } catch (error) {
    next(error);
  }
});

app.post("/api/public/:username/intents", publicIntentLimiter, async (req, res, next) => {
  try {
    const username = normalizeUsername(req.params.username);
    const userResult = await pool.query(
      `SELECT id, username, display_name, bank_code, bank_name, bank_account, bank_owner
         FROM users WHERE username = $1`,
      [username],
    );
    const user = userResult.rows[0];
    if (!user) return res.status(404).json({ ok: false, error: "Không tìm thấy trang donate." });
    if (!user.bank_account || !user.bank_code) {
      return res.status(409).json({ ok: false, error: "Chủ trang chưa cấu hình tài khoản ngân hàng." });
    }

    const donorName = cleanText(req.body.donor_name, 80) || "Người bạn ẩn danh";
    const message = cleanText(req.body.message, 240);
    const amount = Number(req.body.amount);
    if (!Number.isSafeInteger(amount) || amount < 1000 || amount > 500000000) {
      return res.status(422).json({ ok: false, error: "Số tiền cần từ 1.000đ đến 500.000.000đ." });
    }

    let paymentCode;
    let intent;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      paymentCode = makePaymentCode();
      try {
        const result = await pool.query(
          `INSERT INTO donation_intents
             (user_id, payment_code, donor_name, amount, message, expires_at)
           VALUES ($1, $2, $3, $4, $5, NOW() + INTERVAL '30 minutes')
           RETURNING payment_code, amount, expires_at`,
          [user.id, paymentCode, donorName, amount, message],
        );
        intent = result.rows[0];
        break;
      } catch (error) {
        if (error.code !== "23505") throw error;
      }
    }
    if (!intent) throw new Error("Không tạo được mã thanh toán duy nhất.");

    const transferContent = `${paymentCode} ${donorName}`.slice(0, 50);
    const qrParams = new URLSearchParams({
      amount: String(amount),
      addInfo: transferContent,
      accountName: user.bank_owner,
    });
    const qrUrl = `https://img.vietqr.io/image/${encodeURIComponent(user.bank_code)}-${encodeURIComponent(
      user.bank_account,
    )}-compact2.png?${qrParams.toString()}`;

    res.status(201).json({
      ok: true,
      intent: {
        code: paymentCode,
        amount,
        transferContent,
        expiresAt: intent.expires_at,
        qrUrl,
        bank: {
          name: user.bank_name,
          account: user.bank_account,
          owner: user.bank_owner,
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/public/:username/intents/:code", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT i.status, i.amount, i.expires_at
         FROM donation_intents i
         JOIN users u ON u.id = i.user_id
        WHERE u.username = $1 AND i.payment_code = $2`,
      [normalizeUsername(req.params.username), cleanText(req.params.code, 20).toUpperCase()],
    );
    if (!result.rows[0]) return res.status(404).json({ ok: false });
    res.json({ ok: true, intent: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

app.get("/api/public/:username/donations", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT d.donor_name, d.amount, d.message, d.created_at
         FROM donations d
         JOIN users u ON u.id = d.user_id
        WHERE u.username = $1 AND d.status = 'confirmed'
        ORDER BY d.created_at DESC LIMIT 20`,
      [normalizeUsername(req.params.username)],
    );
    res.json({ ok: true, donations: result.rows });
  } catch (error) {
    next(error);
  }
});

app.post("/api/webhooks/sms", webhookLimiter, async (req, res, next) => {
  const authorization = String(req.get("authorization") || "");
  const apiKey = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!apiKey) return res.status(401).json({ ok: false, error: "Thiếu Bearer API key." });

  const client = await pool.connect();
  try {
    const userResult = await client.query(
      "SELECT id, username FROM users WHERE api_key_hash = $1",
      [hashApiKey(apiKey)],
    );
    const user = userResult.rows[0];
    if (!user) return res.status(401).json({ ok: false, error: "API key không hợp lệ." });

    const parsed = parseBankMessage(req.body);
    if (parsed.direction === "debit") {
      return res.status(422).json({
        ok: false,
        error: "Đây có vẻ là giao dịch tiền ra nên hệ thống đã bỏ qua.",
      });
    }
    if (!parsed.amount) {
      return res.status(422).json({
        ok: false,
        error: "Không đọc được số tiền. Hãy gửi trường amount từ Phím tắt.",
        parsed,
      });
    }

    await client.query("BEGIN");
    if (parsed.transactionRef) {
      const duplicate = await client.query(
        "SELECT id, status FROM donations WHERE user_id = $1 AND transaction_ref = $2",
        [user.id, parsed.transactionRef],
      );
      if (duplicate.rows[0]) {
        await client.query("ROLLBACK");
        return res.json({ ok: true, duplicate: true, donation: duplicate.rows[0] });
      }
    }

    const paymentCode = parsed.content.match(/\bDHZ[A-F0-9]{10}\b/i)?.[0]?.toUpperCase() || null;
    let intent = null;
    if (paymentCode) {
      const intentResult = await client.query(
        `SELECT id, donor_name, amount, message
           FROM donation_intents
          WHERE user_id = $1 AND payment_code = $2 AND status = 'pending'
          FOR UPDATE`,
        [user.id, paymentCode],
      );
      intent = intentResult.rows[0] || null;
    }

    const status = intent && Number(parsed.amount) < Number(intent.amount) ? "review" : "confirmed";
    const donationResult = await client.query(
      `INSERT INTO donations
         (user_id, intent_id, donor_name, amount, message, bank_message,
          transaction_ref, source, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'iphone_shortcut', $8)
       RETURNING id, donor_name, amount, message, status, created_at`,
      [
        user.id,
        intent?.id || null,
        intent?.donor_name || "Người ủng hộ",
        parsed.amount,
        intent?.message || cleanText(parsed.content, 240),
        parsed.raw,
        parsed.transactionRef,
        status,
      ],
    );

    if (intent) {
      await client.query(
        `UPDATE donation_intents SET status = $1, confirmed_at = NOW() WHERE id = $2`,
        [status, intent.id],
      );
    }
    await client.query("COMMIT");

    res.status(201).json({
      ok: true,
      matchedIntent: Boolean(intent),
      paymentCode,
      donation: donationResult.rows[0],
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.code === "23505") return res.json({ ok: true, duplicate: true });
    next(error);
  } finally {
    client.release();
  }
});

app.get("/:username", async (req, res, next) => {
  try {
    const username = normalizeUsername(req.params.username);
    if (!validUsername(username)) return next();

    const userResult = await pool.query(
      `SELECT id, username, display_name, bio, avatar_url, bank_code, bank_name,
              bank_account, bank_owner, theme_color
         FROM users WHERE username = $1`,
      [username],
    );
    const user = userResult.rows[0];
    if (!user) {
      return res.status(404).render("error", {
        title: "Không tìm thấy trang",
        message: `Chưa có ai sử dụng đường dẫn /${username}.`,
        status: 404,
      });
    }

    const donations = await pool.query(
      `SELECT donor_name, amount, message, created_at
         FROM donations
        WHERE user_id = $1 AND status = 'confirmed'
        ORDER BY created_at DESC LIMIT 20`,
      [user.id],
    );
    const total = await pool.query(
      `SELECT COUNT(*)::int AS count, COALESCE(SUM(amount), 0)::bigint AS amount
         FROM donations WHERE user_id = $1 AND status = 'confirmed'`,
      [user.id],
    );

    res.render("donate", {
      title: `Ủng hộ ${user.display_name}`,
      user,
      donations: donations.rows,
      total: total.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

app.use((_req, res) => {
  res.status(404).render("error", {
    title: "Không tìm thấy",
    message: "Trang bạn tìm không tồn tại hoặc đã được di chuyển.",
    status: 404,
  });
});

app.use((error, req, res, _next) => {
  console.error(error);
  if (res.headersSent) return;
  if (req.path.startsWith("/api/")) {
    return res.status(500).json({ ok: false, error: "Có lỗi máy chủ. Vui lòng thử lại." });
  }
  res.status(500).render("error", {
    title: "Có lỗi xảy ra",
    message: "Máy chủ vừa gặp một trục trặc nhỏ. Vui lòng thử lại sau.",
    status: 500,
  });
});

async function seedDemoUser() {
  const username = normalizeUsername(process.env.DEMO_USERNAME);
  const password = process.env.DEMO_PASSWORD;
  if (!username || !password || !validUsername(username)) return;

  const exists = await pool.query("SELECT id FROM users WHERE username = $1", [username]);
  if (exists.rows[0]) return;

  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query(
    `INSERT INTO users
      (username, email, password_hash, display_name, bio, bank_code, bank_name, bank_account, bank_owner)
     VALUES ($1, $2, $3, 'Tài khoản khách', 'Trang demo của DonateHz ✨', 'MB', 'MB Bank', '0000000000', 'TAI KHOAN DEMO')`,
    [username, `${username}@example.local`, passwordHash],
  );
  console.log(`Đã tạo tài khoản demo: ${username}`);
}

async function start() {
  if (!process.env.DATABASE_URL) throw new Error("Thiếu biến môi trường DATABASE_URL.");
  if (
    process.env.NODE_ENV === "production" &&
    String(process.env.SESSION_SECRET || "").length < 32
  ) {
    throw new Error("SESSION_SECRET production cần ít nhất 32 ký tự.");
  }
  await initializeDatabase();
  await seedDemoUser();
  app.listen(PORT, () => {
    console.log(`DonateHz đang chạy tại ${APP_URL}`);
  });
}

if (require.main === module) {
  start().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { app, start };

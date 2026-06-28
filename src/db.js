const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.NODE_ENV === "production" && process.env.DATABASE_SSL === "true"
      ? { rejectUnauthorized: false }
      : false,
});

const schema = `
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username VARCHAR(30) NOT NULL UNIQUE,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(80) NOT NULL,
  bio VARCHAR(280) NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  bank_code VARCHAR(20) NOT NULL DEFAULT 'MB',
  bank_name VARCHAR(80) NOT NULL DEFAULT 'MB Bank',
  bank_account VARCHAR(40) NOT NULL DEFAULT '',
  bank_owner VARCHAR(120) NOT NULL DEFAULT '',
  theme_color VARCHAR(7) NOT NULL DEFAULT '#7c3aed',
  api_key_hash CHAR(64),
  api_key_preview VARCHAR(16),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS donation_intents (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payment_code VARCHAR(20) NOT NULL UNIQUE,
  donor_name VARCHAR(80) NOT NULL DEFAULT 'Người bạn ẩn danh',
  amount BIGINT NOT NULL CHECK (amount >= 1000),
  message VARCHAR(240) NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS donations (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  intent_id BIGINT REFERENCES donation_intents(id) ON DELETE SET NULL,
  donor_name VARCHAR(80) NOT NULL DEFAULT 'Người bạn ẩn danh',
  amount BIGINT NOT NULL CHECK (amount > 0),
  message VARCHAR(240) NOT NULL DEFAULT '',
  bank_message TEXT NOT NULL DEFAULT '',
  transaction_ref VARCHAR(120),
  source VARCHAR(30) NOT NULL DEFAULT 'iphone_shortcut',
  status VARCHAR(20) NOT NULL DEFAULT 'confirmed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS donations_user_transaction_ref_idx
  ON donations(user_id, transaction_ref)
  WHERE transaction_ref IS NOT NULL AND transaction_ref <> '';
CREATE INDEX IF NOT EXISTS donations_user_created_idx ON donations(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS intents_user_status_idx ON donation_intents(user_id, status, created_at DESC);
`;

async function initializeDatabase() {
  await pool.query(schema);
}

module.exports = { pool, initializeDatabase };

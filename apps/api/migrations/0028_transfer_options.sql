-- 0028_transfer_options.sql — способы перевода пользователя (T13a).
-- corridor проверяется реестром в коде (domain/corridors.ts), без CHECK: новые страны — без миграции.
CREATE TABLE IF NOT EXISTS transfer_options (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES users(id),
  corridor        TEXT    NOT NULL,                -- id направления, валюты берутся из реестра
  name            TEXT    NOT NULL,                -- enc1: str
  rate_source     TEXT    NOT NULL,                -- enc1: str, 'manual' | 'bank:<id>'
  manual_rate     TEXT,                            -- enc1: str, десятичная строка
  rate_on         TEXT,                            -- 'YYYY-MM-DD', когда проверен ручной курс
  fee_side        TEXT CHECK (fee_side IN ('send','receive')), -- NULL — комиссия не указана
  fee_pct         TEXT,                            -- enc1: str, десятичная строка
  fee_min_minor   INTEGER,                         -- enc1: num, в валюте стороны комиссии
  fee_fixed_minor INTEGER,                         -- enc1: num, в валюте стороны комиссии
  fee_checked_on  TEXT,                            -- 'YYYY-MM-DD'; NULL — комиссия не указана (это не 0)
  source_key      TEXT,                            -- 'tma:<client_id>'
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_transfer_options_user ON transfer_options(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_transfer_options_user_key
  ON transfer_options(user_id, source_key) WHERE source_key IS NOT NULL;

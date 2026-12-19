-- ============================================================
--  GTAmod中文组 PHP 版 · SQLite 结构（本地开发 / 无 MySQL 环境）
--  与 MySQL 版字段完全一致，仅类型与自增写法不同
-- ============================================================

CREATE TABLE IF NOT EXISTS users (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  username       TEXT NOT NULL UNIQUE,
  email          TEXT NOT NULL UNIQUE,
  password       TEXT NOT NULL,
  avatar         TEXT,
  bio            TEXT,
  signature      TEXT,
  role           TEXT NOT NULL DEFAULT 'user',
  points         INTEGER NOT NULL DEFAULT 0,
  level_override INTEGER DEFAULT NULL,
  status         TEXT NOT NULL DEFAULT 'active',
  ban_reason     TEXT,
  topic_count    INTEGER NOT NULL DEFAULT 0,
  reply_count    INTEGER NOT NULL DEFAULT 0,
  resource_count INTEGER NOT NULL DEFAULT 0,
  last_login_at  TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS orgs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  slug          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL UNIQUE,
  kind          TEXT NOT NULL DEFAULT 'studio',
  avatar        TEXT,
  cover         TEXT,
  cover_pos     TEXT NOT NULL DEFAULT 'center',
  intro         TEXT,
  about         TEXT,
  notice        TEXT,
  website       TEXT,
  location      TEXT,
  contact       TEXT,
  tags          TEXT,
  color         TEXT NOT NULL DEFAULT '#7c5cff',
  founded       TEXT,
  status        TEXT NOT NULL DEFAULT 'pending',
  reject_reason TEXT,
  owner_id      INTEGER NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  approved_at   TEXT
);

CREATE TABLE IF NOT EXISTS org_members (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id     INTEGER NOT NULL,
  user_id    INTEGER NOT NULL,
  role       TEXT NOT NULL DEFAULT 'member',
  title      TEXT,
  status     TEXT NOT NULL DEFAULT 'active',
  invited_by INTEGER,
  joined_at  TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (org_id, user_id)
);

CREATE TABLE IF NOT EXISTS resource_categories (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT NOT NULL UNIQUE,
  slug           TEXT NOT NULL UNIQUE,
  icon           TEXT NOT NULL DEFAULT '📦',
  description    TEXT,
  color          TEXT NOT NULL DEFAULT '#7c5cff',
  background     TEXT NOT NULL DEFAULT '',
  sort           INTEGER NOT NULL DEFAULT 0,
  resource_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS boards (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE,
  slug        TEXT NOT NULL UNIQUE,
  icon        TEXT NOT NULL DEFAULT '💬',
  description TEXT,
  color       TEXT NOT NULL DEFAULT '#22d3ee',
  background  TEXT NOT NULL DEFAULT '',
  sort        INTEGER NOT NULL DEFAULT 0,
  topic_count INTEGER NOT NULL DEFAULT 0,
  post_count  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS resources (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  title          TEXT NOT NULL,
  summary        TEXT,
  content        TEXT,
  cover_image    TEXT,
  banner_image   TEXT,
  category_id    INTEGER NOT NULL,
  user_id        INTEGER NOT NULL,
  org_id         INTEGER,
  file_path      TEXT,
  file_name      TEXT,
  file_size      INTEGER NOT NULL DEFAULT 0,
  file_type      TEXT,
  external_url   TEXT,
  file_sha256    TEXT,
  changelog      TEXT,
  mirror_urls    TEXT,
  demo_video     TEXT,
  comments_locked INTEGER NOT NULL DEFAULT 0,
  pinned         INTEGER NOT NULL DEFAULT 0,
  version        TEXT,
  license        TEXT,
  points         INTEGER NOT NULL DEFAULT 0,
  tags           TEXT,
  status         TEXT NOT NULL DEFAULT 'pending',
  reject_reason  TEXT,
  is_featured    INTEGER NOT NULL DEFAULT 0,
  download_count INTEGER NOT NULL DEFAULT 0,
  view_count     INTEGER NOT NULL DEFAULT 0,
  like_count     INTEGER NOT NULL DEFAULT 0,
  comment_count  INTEGER NOT NULL DEFAULT 0,
  rating_sum     INTEGER NOT NULL DEFAULT 0,
  rating_count   INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_res_status_created ON resources (status, created_at);
CREATE INDEX IF NOT EXISTS idx_res_status_category ON resources (status, category_id);

CREATE TABLE IF NOT EXISTS resource_comments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  resource_id INTEGER NOT NULL,
  user_id     INTEGER NOT NULL,
  parent_id   INTEGER,
  content     TEXT NOT NULL,
  images      TEXT,
  rating      INTEGER,
  status      TEXT NOT NULL DEFAULT 'visible',
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_rc_resource_status ON resource_comments (resource_id, status, created_at);

CREATE TABLE IF NOT EXISTS downloads (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  resource_id INTEGER NOT NULL,
  user_id     INTEGER NOT NULL,
  points      INTEGER NOT NULL DEFAULT 0,
  ip          TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_dl_user_res ON downloads (user_id, resource_id);

CREATE TABLE IF NOT EXISTS favorites (
  user_id     INTEGER NOT NULL,
  resource_id INTEGER NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (user_id, resource_id)
);

CREATE TABLE IF NOT EXISTS topic_favorites (
  user_id    INTEGER NOT NULL,
  topic_id   INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (user_id, topic_id)
);

CREATE TABLE IF NOT EXISTS topics (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id      INTEGER NOT NULL,
  user_id       INTEGER NOT NULL,
  org_id        INTEGER,
  title         TEXT NOT NULL,
  content       TEXT NOT NULL,
  tags          TEXT,
  status        TEXT NOT NULL DEFAULT 'published',
  pinned        INTEGER NOT NULL DEFAULT 0,
  digest        INTEGER NOT NULL DEFAULT 0,
  locked        INTEGER NOT NULL DEFAULT 0,
  views         INTEGER NOT NULL DEFAULT 0,
  like_count    INTEGER NOT NULL DEFAULT 0,
  reply_count   INTEGER NOT NULL DEFAULT 0,
  last_reply_at TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_topics_board_status ON topics (board_id, status);
CREATE INDEX IF NOT EXISTS idx_topics_user_status ON topics (user_id, status);

CREATE TABLE IF NOT EXISTS replies (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id   INTEGER NOT NULL,
  user_id    INTEGER NOT NULL,
  reply_to   INTEGER,
  content    TEXT NOT NULL,
  images     TEXT,
  floor      INTEGER NOT NULL DEFAULT 1,
  like_count INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL DEFAULT 'visible',
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_replies_topic_floor ON replies (topic_id, floor);

CREATE TABLE IF NOT EXISTS likes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL,
  target_type TEXT NOT NULL,
  target_id   INTEGER NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (user_id, target_type, target_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  actor_id   INTEGER NOT NULL DEFAULT 0,
  type       TEXT NOT NULL DEFAULT 'system',
  title      TEXT NOT NULL,
  content    TEXT,
  link       TEXT,
  is_read    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_notify_user ON notifications (user_id, is_read, id);

CREATE TABLE IF NOT EXISTS follows (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  follower_id INTEGER NOT NULL,
  followee_id INTEGER NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (follower_id, followee_id)
);

CREATE INDEX IF NOT EXISTS idx_follow_followee ON follows (followee_id);

CREATE TABLE IF NOT EXISTS org_follows (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  org_id     INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (user_id, org_id)
);

CREATE INDEX IF NOT EXISTS idx_org_follows_org ON org_follows (org_id);

CREATE TABLE IF NOT EXISTS org_announcements (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id     INTEGER NOT NULL,
  user_id    INTEGER NOT NULL,
  title      TEXT NOT NULL,
  content    TEXT NOT NULL,
  pinned     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_org_ann_org ON org_announcements (org_id, pinned, id);

CREATE TABLE IF NOT EXISTS announcements (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT NOT NULL,
  content    TEXT NOT NULL,
  level      TEXT NOT NULL DEFAULT 'info',
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS point_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  amount     INTEGER NOT NULL,
  balance    INTEGER NOT NULL DEFAULT 0,
  reason     TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS checkins (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  day        TEXT NOT NULL,
  points     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (user_id, day)
);

CREATE TABLE IF NOT EXISTS admin_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id   INTEGER NOT NULL,
  admin_name TEXT,
  action     TEXT NOT NULL,
  target     TEXT,
  detail     TEXT,
  ip         TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS settings (
  skey   TEXT PRIMARY KEY,
  svalue TEXT
);

CREATE TABLE IF NOT EXISTS password_resets (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  token      TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at    TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pages (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  slug            TEXT NOT NULL UNIQUE,
  title           TEXT NOT NULL,
  summary         TEXT,
  content         TEXT,
  content_format  TEXT NOT NULL DEFAULT 'markdown',
  custom_css      TEXT,
  seo_title       TEXT,
  seo_description TEXT,
  seo_keywords    TEXT,
  status          TEXT NOT NULL DEFAULT 'draft',
  password_hash   TEXT,
  pinned          INTEGER NOT NULL DEFAULT 0,
  view_count      INTEGER NOT NULL DEFAULT 0,
  author_id       INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS icon_library (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  label      TEXT NOT NULL,
  keywords   TEXT,
  kind       TEXT NOT NULL DEFAULT 'svg',
  payload    TEXT,
  sort       INTEGER NOT NULL DEFAULT 0,
  enabled    INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS stickers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  label      TEXT NOT NULL,
  group_name TEXT NOT NULL DEFAULT '默认',
  keywords   TEXT,
  url        TEXT NOT NULL,
  ext        TEXT NOT NULL DEFAULT 'png',
  size       INTEGER NOT NULL DEFAULT 0,
  width      INTEGER NOT NULL DEFAULT 0,
  height     INTEGER NOT NULL DEFAULT 0,
  sort       INTEGER NOT NULL DEFAULT 0,
  enabled    INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS background_packs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE,
  label       TEXT NOT NULL,
  hint        TEXT,
  accent      TEXT NOT NULL DEFAULT '#7c5cff',
  ratio       REAL NOT NULL DEFAULT 1.7778,
  bg          TEXT NOT NULL,
  cut         TEXT,
  cut_left    REAL NOT NULL DEFAULT 50,
  cut_top     REAL NOT NULL DEFAULT 0,
  cut_h       REAL NOT NULL DEFAULT 100,
  cut_origin  TEXT NOT NULL DEFAULT '50% 60%',
  stage_top   REAL NOT NULL DEFAULT 0,
  sort        INTEGER NOT NULL DEFAULT 0,
  enabled     INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS vcs_packages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL,
  object_key  TEXT NOT NULL,
  filename    TEXT NOT NULL DEFAULT '',
  size        INTEGER NOT NULL DEFAULT 0,
  mime        TEXT NOT NULL DEFAULT '',
  enabled     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS download_stats (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL,
  target_id   INTEGER NOT NULL,
  visitor     TEXT NOT NULL,
  day         TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (target_type, target_id, visitor, day)
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket      TEXT NOT NULL,
  window_key  TEXT NOT NULL,
  hits        INTEGER NOT NULL DEFAULT 0,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (bucket, window_key)
);

CREATE TABLE IF NOT EXISTS reports (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type   TEXT NOT NULL,
  target_id     INTEGER NOT NULL,
  target_ref    TEXT,
  reporter_id   INTEGER NOT NULL,
  reason        TEXT NOT NULL,
  detail        TEXT,
  status        TEXT NOT NULL DEFAULT 'pending',
  handler_id    INTEGER,
  handler_name  TEXT,
  handle_action TEXT,
  handle_note   TEXT,
  ip            TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  handled_at    TEXT
);

CREATE INDEX IF NOT EXISTS idx_reports_status ON reports (status, created_at);
CREATE INDEX IF NOT EXISTS idx_reports_target ON reports (target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_reports_reporter ON reports (reporter_id);

CREATE TABLE IF NOT EXISTS user_library_items (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL,
  kind          TEXT NOT NULL,
  storage_key   TEXT NOT NULL,
  display_name  TEXT NOT NULL,
  original_name TEXT NOT NULL DEFAULT '',
  ext           TEXT NOT NULL DEFAULT '',
  size          INTEGER NOT NULL DEFAULT 0,
  width         INTEGER NOT NULL DEFAULT 0,
  height        INTEGER NOT NULL DEFAULT 0,
  source        TEXT NOT NULL DEFAULT 'upload',
  source_id     TEXT NOT NULL DEFAULT '',
  sha256        TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_library_user ON user_library_items (user_id, deleted_at, created_at);
CREATE INDEX IF NOT EXISTS idx_library_key ON user_library_items (user_id, storage_key);

CREATE TABLE IF NOT EXISTS email_codes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT NOT NULL,
  code_hash  TEXT NOT NULL,
  ip_hash    TEXT NOT NULL DEFAULT '',
  tries      INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  used_at    TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_codes_email ON email_codes (email);
CREATE INDEX IF NOT EXISTS idx_email_codes_created ON email_codes (created_at);

CREATE TABLE IF NOT EXISTS resource_subscriptions (
  user_id       INTEGER NOT NULL,
  resource_id   INTEGER NOT NULL,
  notify_site   INTEGER NOT NULL DEFAULT 1,
  notify_email  INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (user_id, resource_id)
);
CREATE INDEX IF NOT EXISTS idx_res_sub_resource ON resource_subscriptions (resource_id);

CREATE TABLE IF NOT EXISTS resource_updates (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  resource_id    INTEGER NOT NULL,
  version        TEXT,
  changelog      TEXT,
  changed_fields TEXT NOT NULL DEFAULT '',
  created_by     INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_res_updates_resource ON resource_updates (resource_id, id);

CREATE TABLE IF NOT EXISTS mail_queue (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kind          TEXT NOT NULL DEFAULT 'resource_update',
  user_id       INTEGER NOT NULL DEFAULT 0,
  to_email      TEXT NOT NULL,
  resource_id   INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'pending',
  attempts      INTEGER NOT NULL DEFAULT 0,
  available_at  TEXT NOT NULL,
  sent_at       TEXT,
  last_error    TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mailq_due ON mail_queue (status, available_at);
CREATE INDEX IF NOT EXISTS idx_mailq_user_res ON mail_queue (user_id, resource_id, status);
CREATE INDEX IF NOT EXISTS idx_mailq_user_sent ON mail_queue (user_id, kind, status, sent_at);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL,
  selector     TEXT NOT NULL UNIQUE,
  token_hash   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_expires ON auth_tokens (expires_at);

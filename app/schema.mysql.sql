-- ============================================================
--  GTAmod中文组 PHP 版 · MySQL 结构
--  字符集 utf8mb4，引擎 InnoDB，不使用外键（应用层维护关联）
-- ============================================================

CREATE TABLE IF NOT EXISTS users (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username       VARCHAR(50)  NOT NULL,
  email          VARCHAR(120) NOT NULL,
  password       VARCHAR(255) NOT NULL,
  avatar         VARCHAR(255) DEFAULT NULL,
  bio            VARCHAR(255) DEFAULT NULL,
  signature      VARCHAR(255) DEFAULT NULL,
  role           VARCHAR(20)  NOT NULL DEFAULT 'user',
  points         INT          NOT NULL DEFAULT 0,
  level_override INT UNSIGNED DEFAULT NULL,
  status         VARCHAR(20)  NOT NULL DEFAULT 'active',
  ban_reason     VARCHAR(255) DEFAULT NULL,
  topic_count    INT NOT NULL DEFAULT 0,
  reply_count    INT NOT NULL DEFAULT 0,
  resource_count INT NOT NULL DEFAULT 0,
  last_login_at  DATETIME DEFAULT NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_username (username),
  UNIQUE KEY uk_email (email),
  KEY idx_role (role),
  KEY idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS resource_categories (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name           VARCHAR(50) NOT NULL,
  slug           VARCHAR(50) NOT NULL,
  icon           VARCHAR(16) NOT NULL DEFAULT '📦',
  description    VARCHAR(255) DEFAULT NULL,
  color          VARCHAR(20) NOT NULL DEFAULT '#7c5cff',
  background     VARCHAR(500) NOT NULL DEFAULT '',
  sort           INT NOT NULL DEFAULT 0,
  resource_count INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uk_slug (slug),
  UNIQUE KEY uk_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS boards (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(50) NOT NULL,
  slug        VARCHAR(50) NOT NULL,
  icon        VARCHAR(16) NOT NULL DEFAULT '💬',
  description VARCHAR(255) DEFAULT NULL,
  color       VARCHAR(20) NOT NULL DEFAULT '#22d3ee',
  background  VARCHAR(500) NOT NULL DEFAULT '',
  sort        INT NOT NULL DEFAULT 0,
  topic_count INT NOT NULL DEFAULT 0,
  post_count  INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uk_slug (slug),
  UNIQUE KEY uk_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orgs (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug          VARCHAR(40)  NOT NULL,
  name          VARCHAR(60)  NOT NULL,
  kind          VARCHAR(20)  NOT NULL DEFAULT 'studio',
  avatar        VARCHAR(255) DEFAULT NULL,
  cover         VARCHAR(255) DEFAULT NULL,
  cover_pos     VARCHAR(10)  NOT NULL DEFAULT 'center',
  intro         VARCHAR(255) DEFAULT NULL,
  about         TEXT,
  notice        VARCHAR(500) DEFAULT NULL,
  website       VARCHAR(255) DEFAULT NULL,
  location      VARCHAR(100) DEFAULT NULL,
  contact       VARCHAR(120) DEFAULT NULL,
  tags          VARCHAR(255) DEFAULT NULL,
  color         VARCHAR(20)  NOT NULL DEFAULT '#7c5cff',
  founded       VARCHAR(20)  DEFAULT NULL,
  status        VARCHAR(20)  NOT NULL DEFAULT 'pending',
  reject_reason VARCHAR(255) DEFAULT NULL,
  owner_id      INT UNSIGNED NOT NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  approved_at   DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_slug (slug),
  UNIQUE KEY uk_name (name),
  KEY idx_status (status),
  KEY idx_owner (owner_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS org_members (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id     INT UNSIGNED NOT NULL,
  user_id    INT UNSIGNED NOT NULL,
  role       VARCHAR(20) NOT NULL DEFAULT 'member',
  title      VARCHAR(40) DEFAULT NULL,
  status     VARCHAR(20) NOT NULL DEFAULT 'active',
  invited_by INT UNSIGNED DEFAULT NULL,
  joined_at  DATETIME DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_org_user (org_id, user_id),
  KEY idx_user (user_id),
  KEY idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS resources (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  title          VARCHAR(200) NOT NULL,
  summary        VARCHAR(500) DEFAULT NULL,
  content        MEDIUMTEXT,
  cover_image    VARCHAR(300) DEFAULT NULL,
  banner_image   VARCHAR(300) DEFAULT NULL,
  category_id    INT UNSIGNED NOT NULL,
  user_id        INT UNSIGNED NOT NULL,
  org_id         INT UNSIGNED DEFAULT NULL,
  file_path      VARCHAR(255) DEFAULT NULL,
  file_name      VARCHAR(255) DEFAULT NULL,
  file_size      BIGINT NOT NULL DEFAULT 0,
  file_type      VARCHAR(20) DEFAULT NULL,
  external_url   VARCHAR(500) DEFAULT NULL,
  file_sha256    VARCHAR(64) DEFAULT NULL,
  changelog      TEXT,
  mirror_urls    TEXT,
  demo_video     MEDIUMTEXT,
  comments_locked TINYINT NOT NULL DEFAULT 0,
  pinned         TINYINT NOT NULL DEFAULT 0,
  version        VARCHAR(50) DEFAULT NULL,
  license        VARCHAR(80) DEFAULT NULL,
  points         INT NOT NULL DEFAULT 0,
  tags           VARCHAR(255) DEFAULT NULL,
  status         VARCHAR(20) NOT NULL DEFAULT 'pending',
  reject_reason  VARCHAR(255) DEFAULT NULL,
  is_featured    TINYINT NOT NULL DEFAULT 0,
  download_count INT NOT NULL DEFAULT 0,
  view_count     INT NOT NULL DEFAULT 0,
  like_count     INT NOT NULL DEFAULT 0,
  comment_count  INT NOT NULL DEFAULT 0,
  rating_sum     INT NOT NULL DEFAULT 0,
  rating_count   INT NOT NULL DEFAULT 0,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_status (status),
  KEY idx_category (category_id),
  KEY idx_user (user_id),
  KEY idx_created (created_at),
  KEY idx_res_status_created (status, created_at),
  KEY idx_res_status_category (status, category_id),
  FULLTEXT KEY ft_resources (title, summary, tags) WITH PARSER ngram
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS resource_comments (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  resource_id INT UNSIGNED NOT NULL,
  user_id     INT UNSIGNED NOT NULL,
  parent_id   INT UNSIGNED DEFAULT NULL,
  content     TEXT NOT NULL,
  images      TEXT NULL,
  rating      TINYINT DEFAULT NULL,
  status      VARCHAR(20) NOT NULL DEFAULT 'visible',
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_resource (resource_id),
  KEY idx_rc_resource_status (resource_id, status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS downloads (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  resource_id INT UNSIGNED NOT NULL,
  user_id     INT UNSIGNED NOT NULL,
  points      INT NOT NULL DEFAULT 0,
  ip          VARCHAR(64) DEFAULT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user (user_id),
  KEY idx_resource (resource_id),
  KEY idx_dl_user_res (user_id, resource_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS favorites (
  user_id     INT UNSIGNED NOT NULL,
  resource_id INT UNSIGNED NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, resource_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS topic_favorites (
  user_id    INT UNSIGNED NOT NULL,
  topic_id   INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, topic_id),
  KEY idx_topic_fav_topic (topic_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS topics (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  board_id      INT UNSIGNED NOT NULL,
  user_id       INT UNSIGNED NOT NULL,
  org_id        INT UNSIGNED DEFAULT NULL,
  title         VARCHAR(255) NOT NULL,
  content       MEDIUMTEXT NOT NULL,
  tags          TEXT DEFAULT NULL,
  status        VARCHAR(20) NOT NULL DEFAULT 'published',
  pinned        TINYINT NOT NULL DEFAULT 0,
  digest        TINYINT NOT NULL DEFAULT 0,
  locked        TINYINT NOT NULL DEFAULT 0,
  views         INT NOT NULL DEFAULT 0,
  like_count    INT NOT NULL DEFAULT 0,
  reply_count   INT NOT NULL DEFAULT 0,
  last_reply_at DATETIME DEFAULT NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_board (board_id),
  KEY idx_created (created_at),
  KEY idx_last (last_reply_at),
  KEY idx_topics_board_status (board_id, status),
  KEY idx_topics_user_status (user_id, status),
  FULLTEXT KEY ft_topics (title, content) WITH PARSER ngram
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS replies (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  topic_id   INT UNSIGNED NOT NULL,
  user_id    INT UNSIGNED NOT NULL,
  reply_to   INT UNSIGNED DEFAULT NULL,
  content    TEXT NOT NULL,
  images     TEXT NULL,
  floor      INT NOT NULL DEFAULT 1,
  like_count INT NOT NULL DEFAULT 0,
  status     VARCHAR(20) NOT NULL DEFAULT 'visible',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_topic (topic_id),
  KEY idx_replies_topic_floor (topic_id, floor)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS likes (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  target_type VARCHAR(20) NOT NULL,
  target_id   INT UNSIGNED NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_like (user_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  actor_id   INT UNSIGNED NOT NULL DEFAULT 0,
  type       VARCHAR(20) NOT NULL DEFAULT 'system',
  title      VARCHAR(200) NOT NULL,
  content    VARCHAR(500) DEFAULT NULL,
  link       VARCHAR(255) DEFAULT NULL,
  is_read    TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user (user_id, is_read),
  KEY idx_actor (actor_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS follows (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  follower_id INT UNSIGNED NOT NULL,
  followee_id INT UNSIGNED NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_follow (follower_id, followee_id),
  KEY idx_follow_followee (followee_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS org_follows (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  org_id     INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_org_follow (user_id, org_id),
  KEY idx_org_follows_org (org_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS org_announcements (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  org_id     INT UNSIGNED NOT NULL,
  user_id    INT UNSIGNED NOT NULL,
  title      VARCHAR(120) NOT NULL,
  content    TEXT NOT NULL,
  pinned     TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_org_ann (org_id, pinned, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS announcements (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  title      VARCHAR(200) NOT NULL,
  content    TEXT NOT NULL,
  level      VARCHAR(20) NOT NULL DEFAULT 'info',
  active     TINYINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS point_logs (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  amount     INT NOT NULL,
  balance    INT NOT NULL DEFAULT 0,
  reason     VARCHAR(200) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS checkins (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  day        DATE NOT NULL,
  points     INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_checkin (user_id, day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_logs (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_id   INT UNSIGNED NOT NULL,
  admin_name VARCHAR(50) DEFAULT NULL,
  action     VARCHAR(80) NOT NULL,
  target     VARCHAR(120) DEFAULT NULL,
  detail     VARCHAR(500) DEFAULT NULL,
  ip         VARCHAR(64) DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS settings (
  skey   VARCHAR(64) NOT NULL,
  svalue TEXT,
  PRIMARY KEY (skey)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_resets (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  token      VARCHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at    DATETIME DEFAULT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_token (token),
  KEY idx_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pages (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug            VARCHAR(40) NOT NULL,
  title           VARCHAR(200) NOT NULL,
  summary         VARCHAR(500) DEFAULT NULL,
  content         LONGTEXT,
  content_format  VARCHAR(16) NOT NULL DEFAULT 'markdown',
  custom_css      LONGTEXT,
  seo_title       VARCHAR(200) DEFAULT NULL,
  seo_description VARCHAR(500) DEFAULT NULL,
  seo_keywords    VARCHAR(500) DEFAULT NULL,
  status          VARCHAR(16) NOT NULL DEFAULT 'draft',
  password_hash   VARCHAR(255) DEFAULT NULL,
  pinned          TINYINT(1) NOT NULL DEFAULT 0,
  view_count      INT UNSIGNED NOT NULL DEFAULT 0,
  author_id       INT UNSIGNED NOT NULL DEFAULT 0,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS icon_library (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name       VARCHAR(40) NOT NULL,
  label      VARCHAR(60) NOT NULL,
  keywords   VARCHAR(200) DEFAULT NULL,
  kind       VARCHAR(10) NOT NULL DEFAULT 'svg',
  payload    LONGTEXT,
  sort       INT NOT NULL DEFAULT 0,
  enabled    TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stickers (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name       VARCHAR(40) NOT NULL,
  label      VARCHAR(60) NOT NULL,
  group_name VARCHAR(40) NOT NULL DEFAULT '默认',
  keywords   VARCHAR(200) DEFAULT NULL,
  url        VARCHAR(200) NOT NULL,
  ext        VARCHAR(10) NOT NULL DEFAULT 'png',
  size       INT UNSIGNED NOT NULL DEFAULT 0,
  width      INT UNSIGNED NOT NULL DEFAULT 0,
  height     INT UNSIGNED NOT NULL DEFAULT 0,
  sort       INT NOT NULL DEFAULT 0,
  enabled    TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_sticker_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS background_packs (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(40) NOT NULL,
  label       VARCHAR(60) NOT NULL,
  hint        VARCHAR(200) DEFAULT NULL,
  accent      VARCHAR(20) NOT NULL DEFAULT '#7c5cff',
  ratio       DECIMAL(8,4) NOT NULL DEFAULT 1.7778,
  bg          VARCHAR(300) NOT NULL,
  cut         VARCHAR(300) DEFAULT NULL,
  cut_left    DECIMAL(6,3) NOT NULL DEFAULT 50,
  cut_top     DECIMAL(6,3) NOT NULL DEFAULT 0,
  cut_h       DECIMAL(6,3) NOT NULL DEFAULT 100,
  cut_origin  VARCHAR(24) NOT NULL DEFAULT '50% 60%',
  stage_top   DECIMAL(6,3) NOT NULL DEFAULT 0,
  sort        INT NOT NULL DEFAULT 0,
  enabled     TINYINT(1) NOT NULL DEFAULT 1,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_bg_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vcs_packages (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  title       VARCHAR(120) NOT NULL,
  object_key  VARCHAR(300) NOT NULL,
  filename    VARCHAR(200) NOT NULL DEFAULT '',
  size        BIGINT NOT NULL DEFAULT 0,
  mime        VARCHAR(120) NOT NULL DEFAULT '',
  enabled     TINYINT(1) NOT NULL DEFAULT 0,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_vcs_enabled (enabled)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS download_stats (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  target_type VARCHAR(16) NOT NULL,
  target_id   INT UNSIGNED NOT NULL,
  visitor     VARCHAR(80) NOT NULL,
  day         CHAR(10) NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_dl_stat (target_type, target_id, visitor, day),
  KEY idx_dl_stat_target (target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket      VARCHAR(80) NOT NULL,
  window_key  VARCHAR(24) NOT NULL,
  hits        INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at  DATETIME NOT NULL,
  PRIMARY KEY (bucket, window_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reports (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  target_type   VARCHAR(20) NOT NULL,
  target_id     INT UNSIGNED NOT NULL,
  target_ref    VARCHAR(120) DEFAULT NULL,
  reporter_id   INT UNSIGNED NOT NULL,
  reason        VARCHAR(40) NOT NULL,
  detail        VARCHAR(500) DEFAULT NULL,
  status        VARCHAR(20) NOT NULL DEFAULT 'pending',
  handler_id    INT UNSIGNED DEFAULT NULL,
  handler_name  VARCHAR(50) DEFAULT NULL,
  handle_action VARCHAR(20) DEFAULT NULL,
  handle_note   VARCHAR(500) DEFAULT NULL,
  ip            VARCHAR(45) DEFAULT NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  handled_at    DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_reports_status (status, created_at),
  KEY idx_reports_target (target_type, target_id),
  KEY idx_reports_reporter (reporter_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_library_items (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id       INT UNSIGNED NOT NULL,
  kind          VARCHAR(10) NOT NULL,
  storage_key   VARCHAR(500) NOT NULL,
  display_name  VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NOT NULL DEFAULT '',
  ext           VARCHAR(16) NOT NULL DEFAULT '',
  size          BIGINT UNSIGNED NOT NULL DEFAULT 0,
  width         INT UNSIGNED NOT NULL DEFAULT 0,
  height        INT UNSIGNED NOT NULL DEFAULT 0,
  source        VARCHAR(24) NOT NULL DEFAULT 'upload',
  source_id     VARCHAR(64) NOT NULL DEFAULT '',
  sha256        VARCHAR(64) NOT NULL DEFAULT '',
  created_at    DATETIME NOT NULL,
  updated_at    DATETIME NOT NULL,
  deleted_at    DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_library_user (user_id, deleted_at, created_at),
  KEY idx_library_key (user_id, storage_key(191))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS email_codes (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  email      VARCHAR(120) NOT NULL,
  code_hash  VARCHAR(255) NOT NULL,
  ip_hash    VARCHAR(64) NOT NULL DEFAULT '',
  tries      INT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  used_at    DATETIME DEFAULT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_email_codes_email (email),
  KEY idx_email_codes_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS resource_subscriptions (
  user_id       INT UNSIGNED NOT NULL,
  resource_id   INT UNSIGNED NOT NULL,
  notify_site   TINYINT NOT NULL DEFAULT 1,
  notify_email  TINYINT NOT NULL DEFAULT 0,
  created_at    DATETIME NOT NULL,
  updated_at    DATETIME NOT NULL,
  PRIMARY KEY (user_id, resource_id),
  KEY idx_res_sub_resource (resource_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS resource_updates (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  resource_id    INT UNSIGNED NOT NULL,
  version        VARCHAR(50) DEFAULT NULL,
  changelog      TEXT,
  changed_fields VARCHAR(255) NOT NULL DEFAULT '',
  created_by     INT UNSIGNED NOT NULL DEFAULT 0,
  created_at     DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_res_updates_resource (resource_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mail_queue (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  kind          VARCHAR(30) NOT NULL DEFAULT 'resource_update',
  user_id       INT UNSIGNED NOT NULL DEFAULT 0,
  to_email      VARCHAR(200) NOT NULL,
  resource_id   INT UNSIGNED NOT NULL DEFAULT 0,
  status        VARCHAR(16) NOT NULL DEFAULT 'pending',
  attempts      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  available_at  DATETIME NOT NULL,
  sent_at       DATETIME DEFAULT NULL,
  last_error    VARCHAR(255) DEFAULT NULL,
  created_at    DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_mailq_due (status, available_at),
  KEY idx_mailq_user_res (user_id, resource_id, status),
  KEY idx_mailq_user_sent (user_id, kind, status, sent_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS auth_tokens (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      INT UNSIGNED NOT NULL,
  selector     VARCHAR(32) NOT NULL,
  token_hash   VARCHAR(64) NOT NULL,
  expires_at   DATETIME NOT NULL,
  created_at   DATETIME NOT NULL,
  last_used_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_auth_tokens_selector (selector),
  KEY idx_auth_tokens_user (user_id),
  KEY idx_auth_tokens_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

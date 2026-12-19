<?php
/**
 * 组织账号（机构 / 工作室 / 团队）
 *
 * 设计要点：
 * · 组织不是登录账号，没有密码；它是「可被成员代表」的主体，登录的始终是个人账号。
 * · 一个用户可以加入多个组织，在组织内的身份由 org_members.role 决定：
 *     owner  负责人（创建者，唯一）
 *     admin  管理员（可改资料、审成员、以组织名义发布）
 *     editor 编辑（可管理组织公告、以组织名义发布，不可改资料与成员）
 *     member 成员（只能以组织名义发布）
 * · 内容署名：resources.org_id / topics.org_id 指向组织，user_id 仍是实际发布的人，
 *   前台按「组织为主 + 由 @成员 发布」展示，责任可追溯。
 */
class Orgs
{
    /** 组织类型 */
    public const KINDS = [
        'studio'    => '工作室',
        'team'      => '团队',
        'community' => '社区',
        'media'     => '媒体',
        'other'     => '其他',
    ];

    public const ROLES = ['owner', 'admin', 'editor', 'member'];

    /**
     * 组织表是否就绪。建表/补列失败时整站降级成「没有组织」，
     * 而不是让所有带 orgs 联表的查询把首页、资源库、论坛一起带崩。
     */
    private static bool $ready = false;

    public static function ready(): bool { return self::$ready; }

    /** 内容查询的组织联表片段；未就绪时返回空串，查询退化成个人署名 */
    public static function join(string $alias): string
    {
        return self::$ready ? "LEFT JOIN orgs o ON o.id = {$alias}.org_id AND o.status = 'active'" : '';
    }

    /** 与 join() 配套的组织字段；未就绪时给出同名 NULL 列，map() 里的 empty() 判断照常成立 */
    public static function orgCols(): string
    {
        return self::$ready
            ? 'o.name AS org_name, o.slug AS org_slug, o.avatar AS org_avatar, o.color AS org_color, o.kind AS org_kind'
            : 'NULL AS org_name, NULL AS org_slug, NULL AS org_avatar, NULL AS org_color, NULL AS org_kind';
    }

    public const STATUS_LABEL = [
        'pending'   => '待审核',
        'active'    => '已认证',
        'rejected'  => '已驳回',
        'suspended' => '已停用',
        'dissolved' => '已解散',
    ];

    /* ---------------- 建表 / 升级 ---------------- */

    /** 幂等建表：老站升级无需重装（与 Icons::ensureTable 同一套路） */
    public static function ensureSchema(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;

        try {
            DB::conn();                       // 先连一次，driver 才是真实值（sqlite / mysql）
            $driver = DB::driver();
            if ($driver === 'sqlite') {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS orgs (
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
)");
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS org_members (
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
)");
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS org_follows (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  org_id     INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (user_id, org_id)
)");
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_org_follows_org ON org_follows (org_id)');
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS org_announcements (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id     INTEGER NOT NULL,
  user_id    INTEGER NOT NULL,
  title      TEXT NOT NULL,
  content    TEXT NOT NULL,
  pinned     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
)");
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_org_ann_org ON org_announcements (org_id, pinned, id)');
            } else {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS orgs (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS org_members (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS org_follows (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  org_id     INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_org_follow (user_id, org_id),
  KEY idx_org_follows_org (org_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS org_announcements (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }

            // 内容归属：老库补列（新库 schema.sql 里已有）
            self::ensureColumn('resources', 'org_id', $driver === 'sqlite' ? 'INTEGER' : 'INT UNSIGNED NULL');
            self::ensureColumn('topics', 'org_id', $driver === 'sqlite' ? 'INTEGER' : 'INT UNSIGNED NULL');
            // 组织头图裁切位置（top / center / bottom），老库补列
            self::ensureColumn('orgs', 'cover_pos', $driver === 'sqlite' ? 'TEXT' : 'VARCHAR(10) NULL');

            // 补列可能因库权限失败，这里再确认一次；不通过就不启用组织署名，
            // 让内容查询退化成个人署名，而不是整站 500
            DB::conn()->query('SELECT org_id FROM resources LIMIT 1');
            DB::conn()->query('SELECT org_id FROM topics LIMIT 1');
            self::$ready = true;
        } catch (Throwable $t) {
            app_log('orgs ensure failed: ' . $t->getMessage());
        }
    }

    /** 缺列时补上；已经存在则静默跳过 */
    private static function ensureColumn(string $table, string $column, string $type): void
    {
        try {
            DB::conn()->query("SELECT {$column} FROM {$table} LIMIT 1");
            return;                            // 查得到 = 列已存在
        } catch (Throwable $t) {
            // 继续往下补列
        }
        try {
            DB::conn()->exec("ALTER TABLE {$table} ADD COLUMN {$column} {$type}");
        } catch (Throwable $t) {
            app_log("orgs alter {$table}.{$column} failed: " . $t->getMessage());
        }
    }

    /* ---------------- 基础读取 ---------------- */

    public static function find(int $id): ?array
    {
        self::ensureSchema();
        return DB::one('SELECT * FROM orgs WHERE id = ?', [$id]);
    }

    public static function findBySlug(string $slug): ?array
    {
        self::ensureSchema();
        return DB::one('SELECT * FROM orgs WHERE slug = ?', [$slug]);
    }

    public static function kindLabel(string $kind): string
    {
        return self::KINDS[$kind] ?? '其他';
    }

    public static function roleLabel(string $role): string
    {
        return ['owner' => '负责人', 'admin' => '管理员', 'editor' => '编辑', 'member' => '成员'][$role] ?? '成员';
    }

    public static function slugOk(string $slug): bool
    {
        return (bool) preg_match('/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/', $slug);
    }

    /** 输出给前端的组织结构（不含成员与统计，按需另取） */
    public static function map(array $o, ?array $owner = null): array
    {
        if ($owner === null && !empty($o['owner_id'])) {
            $owner = DB::one('SELECT id, username, avatar FROM users WHERE id = ?', [(int) $o['owner_id']]);
        }
        return [
            'id'          => (int) $o['id'],
            'slug'        => $o['slug'],
            'name'        => $o['name'],
            'kind'        => $o['kind'],
            'kindLabel'   => self::kindLabel((string) $o['kind']),
            'avatar'      => $o['avatar'],
            'cover'       => $o['cover'],
            'coverPos'    => in_array(($o['cover_pos'] ?? ''), ['top', 'center', 'bottom'], true) ? $o['cover_pos'] : 'center',
            'intro'       => $o['intro'],
            'about'       => $o['about'],
            'notice'      => $o['notice'],
            'website'     => $o['website'],
            'location'    => $o['location'],
            'contact'     => $o['contact'],
            'tags'        => self::tagsToArray($o['tags'] ?? ''),
            'color'       => $o['color'] ?: '#7c5cff',
            'founded'     => $o['founded'],
            'status'      => $o['status'],
            'statusLabel' => self::STATUS_LABEL[$o['status']] ?? $o['status'],
            'rejectReason' => $o['reject_reason'],
            'createdAt'   => $o['created_at'],
            'approvedAt'  => $o['approved_at'],
            'owner'       => $owner ? [
                'id'       => (int) $owner['id'],
                'username' => $owner['username'],
                'avatar'   => $owner['avatar'],
            ] : null,
        ];
    }

    public static function tagsToArray(?string $tags): array
    {
        if (!$tags) return [];
        $out = [];
        foreach (preg_split('/[,，]/u', $tags) ?: [] as $t) {
            $t = trim($t);
            if ($t !== '' && !in_array($t, $out, true)) $out[] = $t;
        }
        return array_slice($out, 0, 6);
    }

    /* ---------------- 成员与权限 ---------------- */

    /** 该用户在组织内的身份（仅 active 成员） */
    public static function roleOf(int $orgId, int $userId): ?string
    {
        if ($orgId <= 0 || $userId <= 0) return null;
        $role = DB::val(
            "SELECT role FROM org_members WHERE org_id = ? AND user_id = ? AND status = 'active'",
            [$orgId, $userId]
        );
        return $role === null ? null : (string) $role;
    }

    public static function isManager(?string $role): bool
    {
        return $role === 'owner' || $role === 'admin';
    }

    /** 编辑及以上（负责人 / 管理员 / 编辑）：可管理组织公告 */
    public static function isEditor(?string $role): bool
    {
        return in_array($role, ['owner', 'admin', 'editor'], true);
    }

    /** 是否能发布 / 编辑 / 删除组织公告（站内管理员视同负责人） */
    public static function canAnnounce(?array $user, int $orgId): bool
    {
        if (!$user) return false;
        if (($user['role'] ?? '') === 'admin') return true;
        return self::isEditor(self::roleOf($orgId, (int) $user['id']));
    }

    /** 站内管理员在组织事务上视同负责人（可在后台处理） */
    public static function canManage(?array $user, int $orgId): bool
    {
        if (!$user) return false;
        if (($user['role'] ?? '') === 'admin') return true;
        return self::isManager(self::roleOf($orgId, (int) $user['id']));
    }

    public static function canPublish(?array $user, array $org): bool
    {
        if (!$user) return false;
        if ($org['status'] !== 'active') return false;
        return self::roleOf((int) $org['id'], (int) $user['id']) !== null;
    }

    public static function memberRow(int $orgId, int $userId): ?array
    {
        return DB::one('SELECT * FROM org_members WHERE org_id = ? AND user_id = ?', [$orgId, $userId]);
    }

    /** 成员列表：负责人 → 管理员 → 成员，组内按加入时间 */
    public static function members(int $orgId, bool $onlyActive = true): array
    {
        $sql = "SELECT m.*, u.username, u.avatar, u.points, u.bio, u.role AS user_role
                FROM org_members m JOIN users u ON u.id = m.user_id
                WHERE m.org_id = ?";
        if ($onlyActive) $sql .= " AND m.status = 'active'";
        $sql .= " ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END ASC, m.id ASC";
        $rows = DB::all($sql, [$orgId]);
        $out = [];
        foreach ($rows as $r) {
            $out[] = [
                'userId'    => (int) $r['user_id'],
                'username'  => $r['username'],
                'avatar'    => $r['avatar'],
                'bio'       => $r['bio'],
                'points'    => (int) $r['points'],
                'role'      => $r['role'],
                'roleLabel' => self::roleLabel((string) $r['role']),
                'title'     => $r['title'],
                'status'    => $r['status'],
                'joinedAt'  => $r['joined_at'] ?: $r['created_at'],
            ];
        }
        return $out;
    }

    /* ---------------- 关注（用户 → 组织账号） ---------------- */

    /** 是否已关注该组织；表未就绪时按未关注处理 */
    public static function isFollowing(int $userId, int $orgId): bool
    {
        if ($userId <= 0 || $orgId <= 0) return false;
        try {
            self::ensureSchema();
            return (bool) DB::val(
                'SELECT 1 FROM org_follows WHERE user_id = ? AND org_id = ?',
                [$userId, $orgId]
            );
        } catch (Throwable $e) {
            return false;
        }
    }

    public static function followerCount(int $orgId): int
    {
        if ($orgId <= 0) return 0;
        try {
            self::ensureSchema();
            return (int) DB::val('SELECT COUNT(*) FROM org_follows WHERE org_id = ?', [$orgId]);
        } catch (Throwable $e) {
            return 0;
        }
    }

    /** 关注（幂等）：已存在时直接返回，不抛唯一键冲突 */
    public static function follow(int $userId, int $orgId): void
    {
        self::ensureSchema();
        if (self::isFollowing($userId, $orgId)) return;
        try {
            DB::insert('org_follows', [
                'user_id'    => $userId,
                'org_id'     => $orgId,
                'created_at' => now_str(),
            ]);
        } catch (Throwable $e) {
            // 并发双击可能同时通过上面的 exists 检查，唯一键冲突按已关注处理
            if (!self::isFollowing($userId, $orgId)) throw $e;
        }
    }

    /** 取消关注（幂等） */
    public static function unfollow(int $userId, int $orgId): void
    {
        self::ensureSchema();
        DB::exec('DELETE FROM org_follows WHERE user_id = ? AND org_id = ?', [$userId, $orgId]);
    }

    /** 组织粉丝列表（用户账号） */
    public static function followerList(int $orgId, int $size, int $offset): array
    {
        self::ensureSchema();
        $rows = DB::all(
            'SELECT u.id, u.username, u.avatar, u.points, u.bio, u.signature, f.created_at
             FROM org_follows f JOIN users u ON u.id = f.user_id
             WHERE f.org_id = ?
             ORDER BY f.id DESC LIMIT ' . (int) $size . ' OFFSET ' . (int) $offset,
            [$orgId]
        );
        $out = [];
        foreach ($rows as $r) {
            $out[] = [
                'type'      => 'user',
                'username'  => (string) $r['username'],
                'avatar'    => $r['avatar'],
                'points'    => (int) $r['points'],
                'bio'       => $r['bio'],
                'signature' => $r['signature'],
                'level'     => level_of((int) $r['points'], $r['level_override'] ?? null),
                'at'        => (string) $r['created_at'],
            ];
        }
        return $out;
    }

    /* ---------------- 统计 ---------------- */

    /** 组织的内容与成员规模（实时统计，避免计数器不同步） */
    public static function stats(int $orgId): array
    {
        self::ensureSchema();
        return [
            'members'       => (int) DB::val("SELECT COUNT(*) FROM org_members WHERE org_id = ? AND status = 'active'", [$orgId]),
            'resources'     => (int) DB::val("SELECT COUNT(*) FROM resources WHERE org_id = ? AND status = 'approved'", [$orgId]),
            'topics'        => (int) DB::val("SELECT COUNT(*) FROM topics WHERE org_id = ? AND status = 'published'", [$orgId]),
            'downloads'     => (int) DB::val("SELECT COALESCE(SUM(download_count),0) FROM resources WHERE org_id = ? AND status = 'approved'", [$orgId]),
            'announcements' => (int) DB::val('SELECT COUNT(*) FROM org_announcements WHERE org_id = ?', [$orgId]),
        ];
    }

    /** 供发布页使用：我可以用哪些组织名义发布 */
    public static function publishable(?array $user): array
    {
        if (!$user) return [];
        self::ensureSchema();
        $rows = DB::all(
            "SELECT o.*, m.role, m.title FROM org_members m JOIN orgs o ON o.id = m.org_id
             WHERE m.user_id = ? AND m.status = 'active' AND o.status = 'active'
             ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END, o.name ASC",
            [(int) $user['id']]
        );
        $out = [];
        foreach ($rows as $r) {
            $out[] = [
                'id'     => (int) $r['id'],
                'slug'   => $r['slug'],
                'name'   => $r['name'],
                'avatar' => $r['avatar'],
                'color'  => $r['color'],
                'kindLabel' => self::kindLabel((string) $r['kind']),
                'role'   => $r['role'],
                'roleLabel' => self::roleLabel((string) $r['role']),
            ];
        }
        return $out;
    }
}

<?php
/**
 * 站内消息中心
 *
 * 消息仍然是 notifications 表里的一行，type 记的是原始事件（reply / comment / like / mention / follow / system）。
 * 「箱子」（左侧栏分类）只是查询时的归并规则，集中写在 MAP 里 ——
 * 历史通知一条都不用改，以后新增事件类型只要往 MAP 里加一项即可。
 */
class Messages
{
    /** 左侧栏的顺序与文案 */
    public const BOXES = [
        'all'     => '我的消息',
        'reply'   => '回复我的',
        'mention' => '@我的',
        'like'    => '收到的赞',
        'follow'  => '新粉丝',
        'system'  => '系统通知',
    ];

    /** 箱子 → 命中的 type；不在任何列表里的 type 一律归到 system */
    private const MAP = [
        'reply'   => ['reply', 'comment'],
        'mention' => ['mention'],
        'like'    => ['like'],
        'follow'  => ['follow'],
    ];

    /** 每个箱子的图标（后台图标库的名字） */
    public const ICONS = [
        'all'     => 'bell',
        'reply'   => 'chat',
        'mention' => 'at',
        'like'    => 'heart',
        'follow'  => 'userPlus',
        'system'  => 'info',
    ];

    /** 老库补表补列：follows 表 + notifications.actor_id */
    public static function ensureSchema(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;

        try {
            if (DB::driver() === 'sqlite') {
                DB::conn()->exec(
                    "CREATE TABLE IF NOT EXISTS follows (
                        id          INTEGER PRIMARY KEY AUTOINCREMENT,
                        follower_id INTEGER NOT NULL,
                        followee_id INTEGER NOT NULL,
                        created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
                        UNIQUE (follower_id, followee_id)
                    )"
                );
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_follow_followee ON follows (followee_id)');

                $cols = [];
                foreach (DB::all('PRAGMA table_info(notifications)') as $c) $cols[] = (string) ($c['name'] ?? '');
                if (!in_array('actor_id', $cols, true)) {
                    DB::conn()->exec('ALTER TABLE notifications ADD COLUMN actor_id INTEGER NOT NULL DEFAULT 0');
                }
            } else {
                DB::conn()->exec(
                    "CREATE TABLE IF NOT EXISTS follows (
                        id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
                        follower_id INT UNSIGNED NOT NULL,
                        followee_id INT UNSIGNED NOT NULL,
                        created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        PRIMARY KEY (id),
                        UNIQUE KEY uk_follow (follower_id, followee_id),
                        KEY idx_follow_followee (followee_id)
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
                );
                if (!DB::val("SHOW COLUMNS FROM notifications LIKE 'actor_id'")) {
                    DB::conn()->exec('ALTER TABLE notifications ADD COLUMN actor_id INT UNSIGNED NOT NULL DEFAULT 0 AFTER user_id');
                }
            }
        } catch (Throwable $e) {
            app_log('ensure_messages_schema failed: ' . $e->getMessage());
        }
    }

    /** 规范化箱子名，非法值一律当「全部」 */
    public static function box(?string $box): string
    {
        $b = (string) $box;
        return isset(self::BOXES[$b]) ? $b : 'all';
    }

    /** 箱子对应的 where 片段（带前导 AND）。取值全部来自常量，不接受外部拼接 */
    public static function where(string $box): string
    {
        if ($box === 'all') return '';

        if ($box === 'system') {
            $known = [];
            foreach (self::MAP as $types) $known = array_merge($known, $types);
            return ' AND type NOT IN (' . self::quoteList($known) . ')';
        }

        $types = self::MAP[$box] ?? [];
        if (!$types) return '';
        return ' AND type IN (' . self::quoteList($types) . ')';
    }

    private static function quoteList(array $vals): string
    {
        return implode(',', array_map(static fn($v) => "'" . str_replace("'", '', (string) $v) . "'", $vals));
    }

    /** 各箱子未读数（含 all 汇总） */
    public static function unread(int $uid): array
    {
        $out = array_fill_keys(array_keys(self::BOXES), 0);
        foreach (DB::all(
            'SELECT type, COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0 GROUP BY type',
            [$uid]
        ) as $r) {
            $box = self::boxOf((string) $r['type']);
            $n = (int) $r['c'];
            $out[$box] += $n;
            $out['all'] += $n;
        }
        return $out;
    }

    /** 单个 type 属于哪个箱子 */
    public static function boxOf(string $type): string
    {
        foreach (self::MAP as $box => $types) {
            if (in_array($type, $types, true)) return $box;
        }
        return 'system';
    }

    /** 某个箱子的总条数（含已读） */
    public static function total(int $uid, string $box, bool $onlyUnread = false): int
    {
        $sql = 'SELECT COUNT(*) FROM notifications WHERE user_id = ?' . self::where($box);
        if ($onlyUnread) $sql .= ' AND is_read = 0';
        return (int) DB::val($sql, [$uid]);
    }

    /** 某个箱子的消息列表，连带触发者信息一次查出来 */
    public static function rows(int $uid, string $box, int $size, int $offset, bool $onlyUnread = false): array
    {
        $sql = 'SELECT n.id, n.type, n.title, n.content, n.link, n.is_read, n.actor_id, n.created_at,
                       u.username AS actor_name, u.avatar AS actor_avatar, u.points AS actor_points
                FROM notifications n
                LEFT JOIN users u ON u.id = n.actor_id
                WHERE n.user_id = ?' . self::where($box);
        if ($onlyUnread) $sql .= ' AND n.is_read = 0';
        $sql .= ' ORDER BY n.id DESC LIMIT ' . (int) $size . ' OFFSET ' . (int) $offset;

        $items = [];
        foreach (DB::all($sql, [$uid]) as $r) {
            $items[] = self::item($r);
        }
        return $items;
    }

    /** 统一成前端用的结构 */
    public static function item(array $r): array
    {
        $actorId = (int) ($r['actor_id'] ?? 0);
        return [
            'id'        => (int) $r['id'],
            'type'      => (string) $r['type'],
            'box'       => self::boxOf((string) $r['type']),
            'title'     => (string) $r['title'],
            'content'   => (string) ($r['content'] ?? ''),
            'link'      => (string) ($r['link'] ?? ''),
            'read'      => (bool) $r['is_read'],
            'createdAt' => (string) $r['created_at'],
            'actor'     => $actorId > 0 && !empty($r['actor_name']) ? [
                'id'       => $actorId,
                'username' => (string) $r['actor_name'],
                'avatar'   => $r['actor_avatar'] ?? null,
                'points'   => (int) ($r['actor_points'] ?? 0),
            ] : null,
        ];
    }

    /**
     * 标记已读：给 id 就只读那一条，否则整箱（all 就是全部）
     * 返回真正被改动的行数
     */
    public static function markRead(int $uid, int $id = 0, string $box = 'all'): int
    {
        if ($id > 0) {
            return DB::exec(
                'UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ? AND is_read = 0',
                [$id, $uid]
            );
        }
        return DB::exec(
            'UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0' . self::where($box),
            [$uid]
        );
    }

    /* ---------------- 关注关系 ---------------- */

    public static function isFollowing(int $from, int $to): bool
    {
        if ($from <= 0 || $to <= 0) return false;
        try {
            return (bool) DB::val('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?', [$from, $to]);
        } catch (Throwable $e) {
            return false;
        }
    }

    /** 返回 [粉丝数, 关注数]（关注数含已关注且可用的组织账号）；表不存在时给 0，用户主页不至于打不开 */
    public static function followCounts(int $uid): array
    {
        try {
            $followers = (int) DB::val('SELECT COUNT(*) FROM follows WHERE followee_id = ?', [$uid]);
            $following = (int) DB::val('SELECT COUNT(*) FROM follows WHERE follower_id = ?', [$uid]);
            if (class_exists('Orgs')) {
                try {
                    Orgs::ensureSchema();
                    $following += (int) DB::val(
                        "SELECT COUNT(*) FROM org_follows f JOIN orgs o ON o.id = f.org_id
                         WHERE f.user_id = ? AND o.status = 'active'",
                        [$uid]
                    );
                } catch (Throwable $e) {
                    // 老库缺 org_follows 时只统计个人关注
                }
            }
            return [$followers, $following];
        } catch (Throwable $e) {
            return [0, 0];
        }
    }

    /** 关注列表（$dir = 'following' 同时包含已关注的组织账号，返回项带 type=user|org） */
    public static function followList(int $uid, string $dir, int $size, int $offset): array
    {
        $size = max(0, $size);
        $offset = max(0, $offset);

        if ($dir === 'following') {
            try {
                if (class_exists('Orgs')) Orgs::ensureSchema();
                $rows = DB::all(
                    "SELECT 'user' AS acct_type, u.username AS username, u.username AS name, NULL AS slug,
                            u.avatar AS avatar, u.points AS points, u.bio AS bio, u.signature AS signature,
                            NULL AS kind, NULL AS color, f.created_at AS created_at
                     FROM follows f JOIN users u ON u.id = f.followee_id
                     WHERE f.follower_id = ?
                     UNION ALL
                     SELECT 'org' AS acct_type, NULL AS username, o.name AS name, o.slug AS slug,
                            o.avatar AS avatar, 0 AS points, o.intro AS bio, NULL AS signature,
                            o.kind AS kind, o.color AS color, f.created_at AS created_at
                     FROM org_follows f JOIN orgs o ON o.id = f.org_id
                     WHERE f.user_id = ? AND o.status = 'active'
                     ORDER BY created_at DESC
                     LIMIT " . $size . ' OFFSET ' . $offset,
                    [$uid, $uid]
                );
                $items = [];
                foreach ($rows as $r) {
                    if (($r['acct_type'] ?? 'user') === 'org') {
                        $items[] = [
                            'type'      => 'org',
                            'slug'      => (string) $r['slug'],
                            'name'      => (string) $r['name'],
                            'avatar'    => $r['avatar'] ?: null,
                            'intro'     => (string) ($r['bio'] ?? ''),
                            'kindLabel' => Orgs::kindLabel((string) ($r['kind'] ?: 'other')),
                            'color'     => (string) ($r['color'] ?: '#7c5cff'),
                            'at'        => (string) $r['created_at'],
                        ];
                    } else {
                        $items[] = [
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
                }
                return $items;
            } catch (Throwable $e) {
                // 老库缺 org_follows 时退回只列个人账号
            }
        }

        $mine = $dir === 'following' ? 'follower_id' : 'followee_id';
        $other = $dir === 'following' ? 'followee_id' : 'follower_id';

        $rows = DB::all(
            "SELECT u.id, u.username, u.avatar, u.points, u.bio, u.signature, f.created_at
             FROM follows f JOIN users u ON u.id = f.{$other}
             WHERE f.{$mine} = ?
             ORDER BY f.id DESC LIMIT " . $size . ' OFFSET ' . $offset,
            [$uid]
        );

        $items = [];
        foreach ($rows as $r) {
            $items[] = [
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
        return $items;
    }

    public static function followTotal(int $uid, string $dir): int
    {
        $col = $dir === 'following' ? 'follower_id' : 'followee_id';
        $n = (int) DB::val("SELECT COUNT(*) FROM follows WHERE {$col} = ?", [$uid]);
        if ($dir === 'following') {
            try {
                if (class_exists('Orgs')) Orgs::ensureSchema();
                $n += (int) DB::val(
                    "SELECT COUNT(*) FROM org_follows f JOIN orgs o ON o.id = f.org_id
                     WHERE f.user_id = ? AND o.status = 'active'",
                    [$uid]
                );
            } catch (Throwable $e) {
                // 老库未建 org_follows 时只统计个人关注
            }
        }
        return $n;
    }
}

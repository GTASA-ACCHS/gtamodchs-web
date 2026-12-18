<?php
/**
 * 资源订阅与更新通知
 *
 * · resource_subscriptions：用户订阅资源更新，每个订阅各自选择站内消息 / 邮件渠道（默认仅站内）
 * · resource_updates：每次「实质更新」留存一条版本记录（版本号 / 更新日志 / 时间），资源详情页可看历史
 * · mail_queue：邮件通知的发送队列（由 MailQueue 处理，避免保存请求被 SMTP 拖慢）
 *
 * 实质更新字段（任一变化才算更新、才写入历史并通知订阅者）：
 *   version / changelog / content / external_url / demo_video / mirror_urls / 下载文件相关
 * 只改标题、简介、标签、封面、积分等元数据不通知。
 */
final class ResourceSubscriptions
{
    /** 可触发更新通知的实质字段 */
    public const SUBSTANTIVE_FIELDS = [
        'version', 'changelog', 'content', 'external_url', 'demo_video', 'mirror_urls',
        'file_path', 'file_name', 'file_size', 'file_sha256',
    ];

    /** 站内通知合并窗口（秒）：同一资源短时间多次更新只留一条并更新为最新 */
    public const SITE_MERGE_WINDOW = 600;

    /** 邮件合并窗口（秒）：同一资源 10 分钟内多次更新合并为一封 */
    public const MAIL_MERGE_WINDOW = 600;

    /** 每用户每天的「资源更新」邮件上限 */
    public const DAILY_MAIL_LIMIT = 10;

    /** 单用户最多订阅资源数 */
    public const MAX_PER_USER = 500;

    /** 幂等建表（老站升级无需手动 SQL），完成后写 settings 标记 */
    public static function ensureSchema(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;
        try {
            if (Settings::get('db.resource_subs_v1', '') === '1') return;
            $driver = DB::driver();
            if ($driver === 'sqlite') {
                DB::conn()->exec('CREATE TABLE IF NOT EXISTS resource_subscriptions (
                    user_id       INTEGER NOT NULL,
                    resource_id   INTEGER NOT NULL,
                    notify_site   INTEGER NOT NULL DEFAULT 1,
                    notify_email  INTEGER NOT NULL DEFAULT 0,
                    created_at    TEXT NOT NULL,
                    updated_at    TEXT NOT NULL,
                    PRIMARY KEY (user_id, resource_id)
                )');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_res_sub_resource ON resource_subscriptions (resource_id)');
                DB::conn()->exec('CREATE TABLE IF NOT EXISTS resource_updates (
                    id             INTEGER PRIMARY KEY AUTOINCREMENT,
                    resource_id    INTEGER NOT NULL,
                    version        TEXT,
                    changelog      TEXT,
                    changed_fields TEXT NOT NULL DEFAULT \'\',
                    created_by     INTEGER NOT NULL DEFAULT 0,
                    created_at     TEXT NOT NULL
                )');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_res_updates_resource ON resource_updates (resource_id, id)');
                DB::conn()->exec('CREATE TABLE IF NOT EXISTS mail_queue (
                    id            INTEGER PRIMARY KEY AUTOINCREMENT,
                    kind          TEXT NOT NULL DEFAULT \'resource_update\',
                    user_id       INTEGER NOT NULL DEFAULT 0,
                    to_email      TEXT NOT NULL,
                    resource_id   INTEGER NOT NULL DEFAULT 0,
                    status        TEXT NOT NULL DEFAULT \'pending\',
                    attempts      INTEGER NOT NULL DEFAULT 0,
                    available_at  TEXT NOT NULL,
                    sent_at       TEXT,
                    last_error    TEXT,
                    created_at    TEXT NOT NULL
                )');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_mailq_due ON mail_queue (status, available_at)');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_mailq_user_res ON mail_queue (user_id, resource_id, status)');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_mailq_user_sent ON mail_queue (user_id, kind, status, sent_at)');
            } else {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS resource_subscriptions (
                    user_id       INT UNSIGNED NOT NULL,
                    resource_id   INT UNSIGNED NOT NULL,
                    notify_site   TINYINT NOT NULL DEFAULT 1,
                    notify_email  TINYINT NOT NULL DEFAULT 0,
                    created_at    DATETIME NOT NULL,
                    updated_at    DATETIME NOT NULL,
                    PRIMARY KEY (user_id, resource_id),
                    KEY idx_res_sub_resource (resource_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS resource_updates (
                    id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
                    resource_id    INT UNSIGNED NOT NULL,
                    version        VARCHAR(50) DEFAULT NULL,
                    changelog      TEXT,
                    changed_fields VARCHAR(255) NOT NULL DEFAULT '',
                    created_by     INT UNSIGNED NOT NULL DEFAULT 0,
                    created_at     DATETIME NOT NULL,
                    PRIMARY KEY (id),
                    KEY idx_res_updates_resource (resource_id, id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS mail_queue (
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
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
            Settings::put('db.resource_subs_v1', '1');
        } catch (Throwable $e) {
            app_log('ensure_resource_subs_schema failed: ' . $e->getMessage());
        }
    }

    /** 站点是否开启了 SMTP 邮件服务 */
    public static function mailAvailable(): bool
    {
        return Settings::bool('smtp.enabled');
    }

    /** 该用户能否开启邮件通知（SMTP 开启 + 账号有有效邮箱） */
    public static function canEmail(?array $user): bool
    {
        return self::mailAvailable() && $user && filter_var((string) ($user['email'] ?? ''), FILTER_VALIDATE_EMAIL);
    }

    public static function find(int $userId, int $resourceId): ?array
    {
        if ($userId <= 0 || $resourceId <= 0) return null;
        try {
            return DB::one('SELECT * FROM resource_subscriptions WHERE user_id = ? AND resource_id = ?', [$userId, $resourceId]);
        } catch (Throwable $e) {
            return null;
        }
    }

    /** 资源当前订阅人数 */
    public static function countForResource(int $resourceId): int
    {
        if ($resourceId <= 0) return 0;
        try {
            return (int) DB::val('SELECT COUNT(*) FROM resource_subscriptions WHERE resource_id = ?', [$resourceId]);
        } catch (Throwable $e) {
            return 0;
        }
    }

    /**
     * 订阅或修改通知渠道。
     * 至少选一个渠道；选择邮件时要求站点开启 SMTP 且账号有有效邮箱。
     * 返回 ['subscription' => ['site' => bool, 'email' => bool], 'subscriberCount' => int]
     */
    public static function subscribe(int $userId, int $resourceId, bool $site, bool $email): array
    {
        if (!$site && !$email) fail('请至少选择一种通知方式');
        $r = DB::one('SELECT id, status FROM resources WHERE id = ?', [$resourceId]);
        if (!$r || $r['status'] !== 'approved') fail('资源不存在或未公开', 404);

        $user = DB::one('SELECT id, email, status FROM users WHERE id = ?', [$userId]);
        if (!$user || ($user['status'] ?? '') !== 'active') fail('账号状态异常，无法订阅', 403);
        if ($email && !filter_var((string) ($user['email'] ?? ''), FILTER_VALIDATE_EMAIL)) {
            fail('账号未绑定有效邮箱，无法开启邮件通知', 400);
        }

        $now = now_str();
        $exists = self::find($userId, $resourceId);
        if ($exists) {
            DB::update('resource_subscriptions', [
                'notify_site'  => $site ? 1 : 0,
                'notify_email' => $email ? 1 : 0,
                'updated_at'   => $now,
            ], 'user_id = ? AND resource_id = ?', [$userId, $resourceId]);
            // 改为不接收邮件：撤掉尚未发出的旧邮件
            if (!$email) {
                DB::exec("DELETE FROM mail_queue WHERE kind = ? AND user_id = ? AND resource_id = ? AND status = 'pending'",
                    [MailQueue::KIND_RESOURCE_UPDATE, $userId, $resourceId]);
            }
        } else {
            $mine = (int) DB::val('SELECT COUNT(*) FROM resource_subscriptions WHERE user_id = ?', [$userId]);
            if ($mine >= self::MAX_PER_USER) fail('订阅数量已达上限（' . self::MAX_PER_USER . ' 个），请先取消一些订阅', 400);
            DB::insert('resource_subscriptions', [
                'user_id'      => $userId,
                'resource_id'  => $resourceId,
                'notify_site'  => $site ? 1 : 0,
                'notify_email' => $email ? 1 : 0,
                'created_at'   => $now,
                'updated_at'   => $now,
            ]);
        }

        return [
            'subscription'    => ['site' => $site, 'email' => $email],
            'subscriberCount' => self::countForResource($resourceId),
        ];
    }

    /** 取消订阅 */
    public static function unsubscribe(int $userId, int $resourceId): array
    {
        DB::exec('DELETE FROM resource_subscriptions WHERE user_id = ? AND resource_id = ?', [$userId, $resourceId]);
        DB::exec("DELETE FROM mail_queue WHERE kind = ? AND user_id = ? AND resource_id = ? AND status = 'pending'",
            [MailQueue::KIND_RESOURCE_UPDATE, $userId, $resourceId]);
        return ['subscriberCount' => self::countForResource($resourceId)];
    }

    /**
     * 资源更新时调用：判断实质更新 → 写入更新历史 → 站内通知 / 邮件入队。
     * 只有更新前后都是已上架（approved）才通知，作者本人不收自己的更新通知。
     *
     * @param array $old         更新前的资源行
     * @param array $new         更新后的资源行（合并后的完整字段）
     * @param array $changedKeys 本次实际发生值变化的字段名
     * @param int   $actorId     操作者用户 id
     */
    public static function onResourceUpdated(array $old, array $new, array $changedKeys, int $actorId = 0): array
    {
        $empty = ['recorded' => false, 'updateId' => 0, 'notifiedSite' => 0, 'queuedMail' => 0, 'notified' => 0, 'subscribers' => 0];
        $substantive = array_values(array_intersect(self::SUBSTANTIVE_FIELDS, $changedKeys));
        if (!$substantive) return $empty;
        if (($old['status'] ?? '') !== 'approved' || ($new['status'] ?? $old['status'] ?? '') !== 'approved') return $empty;

        $rid = (int) ($new['id'] ?? $old['id'] ?? 0);
        if ($rid <= 0) return $empty;

        $version = trim((string) ($new['version'] ?? ''));
        $changelog = (string) ($new['changelog'] ?? '');
        $updateId = 0;
        try {
            $updateId = DB::insert('resource_updates', [
                'resource_id'    => $rid,
                'version'        => $version !== '' ? mb_substr($version, 0, 50, 'UTF-8') : null,
                'changelog'      => $changelog !== '' ? $changelog : null,
                'changed_fields' => implode(',', $substantive),
                'created_by'     => $actorId,
                'created_at'     => now_str(),
            ]);
        } catch (Throwable $e) {
            app_log('resource_updates insert failed: ' . $e->getMessage());
            return $empty;
        }

        $title = self::updateTitle($new);
        $summary = self::updateSummary($new, $substantive, 140);
        $link = '/resource.html?id=' . $rid . '#updates';
        $authorId = (int) ($new['user_id'] ?? $old['user_id'] ?? 0);

        $subs = [];
        try {
            $subs = DB::all(
                'SELECT s.user_id, s.notify_site, s.notify_email, u.email, u.status AS user_status
                 FROM resource_subscriptions s
                 JOIN users u ON u.id = s.user_id
                 WHERE s.resource_id = ?',
                [$rid]
            );
        } catch (Throwable $e) {
            app_log('resource_subscriptions query failed: ' . $e->getMessage());
        }

        $siteSent = 0;
        $queuedMail = 0;
        $notifiedUsers = [];
        $mailOn = self::mailAvailable();

        foreach ($subs as $s) {
            $uid = (int) $s['user_id'];
            if ($uid <= 0 || $uid === $authorId || ($s['user_status'] ?? '') !== 'active') continue;

            if ((int) $s['notify_site'] === 1) {
                self::pushSiteNotification($uid, $title, $summary, $link);
                $siteSent++;
                $notifiedUsers[$uid] = true;
            }

            if ((int) $s['notify_email'] === 1 && $mailOn && filter_var((string) ($s['email'] ?? ''), FILTER_VALIDATE_EMAIL)) {
                try {
                    if (MailQueue::enqueueResourceUpdate($uid, (string) $s['email'], $rid)) {
                        $queuedMail++;
                        $notifiedUsers[$uid] = true;
                    }
                } catch (Throwable $e) {
                    app_log('mail_queue enqueue failed: ' . $e->getMessage());
                }
            }
        }

        if ($queuedMail > 0) {
            try { MailQueue::schedule(10, 8.0); } catch (Throwable $e) {}
        }

        return [
            'recorded'     => true,
            'updateId'     => $updateId,
            'notifiedSite' => $siteSent,
            'queuedMail'   => $queuedMail,
            'notified'     => count($notifiedUsers),
            'subscribers'  => count($subs),
        ];
    }

    /** 站内通知：同一资源 10 分钟内只保留一条更新通知（更新为最新内容并重新标为未读） */
    private static function pushSiteNotification(int $uid, string $title, string $content, string $link): void
    {
        try {
            $recent = DB::one(
                'SELECT id FROM notifications WHERE user_id = ? AND type = ? AND link = ? AND created_at >= ? ORDER BY id DESC LIMIT 1',
                [$uid, 'resource_update', $link, date('Y-m-d H:i:s', time() - self::SITE_MERGE_WINDOW)]
            );
            if ($recent) {
                DB::update('notifications', [
                    'title'      => mb_substr($title, 0, 200, 'UTF-8'),
                    'content'    => mb_substr($content, 0, 500, 'UTF-8'),
                    'is_read'    => 0,
                    'created_at' => now_str(),
                ], 'id = ?', [(int) $recent['id']]);
                return;
            }
        } catch (Throwable $e) {
            // 查询失败时退回普通 notify()
        }
        notify($uid, 'resource_update', $title, $content, $link);
    }

    /** 站内通知 / 邮件标题： 《资源名》有更新（v1.2） */
    public static function updateTitle(array $r): string
    {
        $title = trim((string) ($r['title'] ?? '资源'));
        $t = '《' . mb_substr($title, 0, 80, 'UTF-8') . '》有更新';
        $ver = trim((string) ($r['version'] ?? ''));
        if ($ver !== '') $t .= '（' . mb_substr($ver, 0, 24, 'UTF-8') . '）';
        return mb_substr($t, 0, 190, 'UTF-8');
    }

    /** 通知正文：优先更新日志纯文本摘要，没有日志时按变化字段生成说明 */
    public static function updateSummary(array $r, array $substantive = [], int $len = 140): string
    {
        $cl = plain_text((string) ($r['changelog'] ?? ''), $len);
        if ($cl !== '') return $cl;

        $labels = [
            'version'     => '版本号',
            'changelog'   => '更新日志',
            'content'     => '详细说明',
            'external_url'=> '外链地址',
            'demo_video'  => '演示视频',
            'mirror_urls' => '备用链接',
            'file_path'   => '下载文件',
            'file_name'   => '下载文件',
            'file_size'   => '下载文件',
            'file_sha256' => '下载文件',
        ];
        $names = [];
        foreach ($substantive as $f) {
            if ($f === 'changelog') continue;
            $names[$labels[$f] ?? $f] = true;
        }
        $ver = trim((string) ($r['version'] ?? ''));
        if ($ver !== '') $names = ['新版本 ' . mb_substr($ver, 0, 24, 'UTF-8') => true] + $names;
        if (!$names) return '资源内容有更新，点击查看最新版本';
        return mb_substr('更新了' . implode('、', array_keys($names)), 0, $len, 'UTF-8');
    }

    /** 某资源的更新历史（新 → 旧） */
    public static function updatesForResource(int $resourceId, int $limit = 12): array
    {
        if ($resourceId <= 0) return [];
        $limit = max(1, min(50, $limit));
        try {
            $rows = DB::all(
                'SELECT id, version, changelog, changed_fields, created_by, created_at FROM resource_updates WHERE resource_id = ? ORDER BY id DESC LIMIT ' . $limit,
                [$resourceId]
            );
        } catch (Throwable $e) {
            return [];
        }
        $out = [];
        foreach ($rows as $r) {
            $fields = array_values(array_filter(explode(',', (string) ($r['changed_fields'] ?? ''))));
            $out[] = [
                'id'            => (int) $r['id'],
                'version'       => (string) ($r['version'] ?? ''),
                'changelog'     => (string) ($r['changelog'] ?? ''),
                'changedFields' => $fields,
                'createdAt'     => (string) $r['created_at'],
            ];
        }
        return $out;
    }

    /**
     * 我的订阅列表。
     * 返回 ['items' => [...], 'total' => int]；每一项含资源基础信息、渠道与最近一次更新摘要。
     */
    public static function listForUser(int $userId, int $limit = 12, int $offset = 0): array
    {
        $limit = max(1, min(60, $limit));
        $offset = max(0, $offset);
        $total = (int) DB::val(
            'SELECT COUNT(*) FROM resource_subscriptions s JOIN resources r ON r.id = s.resource_id WHERE s.user_id = ?',
            [$userId]
        );
        $rows = DB::all(
            "SELECT s.notify_site, s.notify_email, s.created_at AS subscribed_at, s.updated_at AS sub_updated_at,
                    r.id, r.title, r.summary, r.cover_image, r.version, r.points, r.status, r.updated_at, r.comments_locked,
                    c.name AS cat_name, c.icon AS cat_icon, c.slug AS cat_slug, c.color AS cat_color,
                    u.username AS author_name, u.avatar AS author_avatar
             FROM resource_subscriptions s
             JOIN resources r ON r.id = s.resource_id
             JOIN resource_categories c ON c.id = r.category_id
             LEFT JOIN users u ON u.id = r.user_id
             WHERE s.user_id = ?
             ORDER BY s.updated_at DESC, s.created_at DESC, r.id DESC
             LIMIT " . $limit . ' OFFSET ' . $offset,
            [$userId]
        );

        $items = [];
        $ids = [];
        foreach ($rows as $r) {
            $rid = (int) $r['id'];
            $ids[] = $rid;
            $items[$rid] = [
                'id'             => $rid,
                'title'          => (string) $r['title'],
                'summary'        => (string) ($r['summary'] ?? ''),
                'coverImageKey'  => (string) ($r['cover_image'] ?? ''),
                'version'        => (string) ($r['version'] ?? ''),
                'points'         => (int) $r['points'],
                'status'         => (string) $r['status'],
                'updatedAt'      => (string) ($r['updated_at'] ?? ''),
                'subscribedAt'   => (string) $r['subscribed_at'],
                'notifySite'     => (int) $r['notify_site'] === 1,
                'notifyEmail'    => (int) $r['notify_email'] === 1,
                'category'       => [
                    'name'  => (string) ($r['cat_name'] ?? ''),
                    'icon'  => (string) ($r['cat_icon'] ?? ''),
                    'slug'  => (string) ($r['cat_slug'] ?? ''),
                    'color' => (string) ($r['cat_color'] ?? '#7c5cff'),
                ],
                'author'         => [
                    'username' => (string) ($r['author_name'] ?? '已注销'),
                    'avatar'   => $r['author_avatar'] ?? null,
                ],
                'latestUpdate'   => null,
            ];
        }

        if ($ids) {
            $ph = implode(',', array_fill(0, count($ids), '?'));
            $ups = DB::all(
                "SELECT ru.* FROM resource_updates ru
                 JOIN (SELECT resource_id, MAX(id) AS mid FROM resource_updates WHERE resource_id IN ($ph) GROUP BY resource_id) x ON x.mid = ru.id",
                $ids
            );
            foreach ($ups as $u) {
                $rid = (int) $u['resource_id'];
                if (!isset($items[$rid])) continue;
                $items[$rid]['latestUpdate'] = [
                    'id'        => (int) $u['id'],
                    'version'   => (string) ($u['version'] ?? ''),
                    'excerpt'   => plain_text((string) ($u['changelog'] ?? ''), 80),
                    'createdAt' => (string) $u['created_at'],
                ];
            }
        }

        return ['items' => array_values($items), 'total' => $total];
    }

    /** 关闭全部资源更新邮件（保留站内订阅）；返回受影响的订阅数 */
    public static function mailOffAll(int $userId): int
    {
        if ($userId <= 0) return 0;
        $n = DB::exec('UPDATE resource_subscriptions SET notify_email = 0, updated_at = ? WHERE user_id = ? AND notify_email = 1', [now_str(), $userId]);
        DB::exec("DELETE FROM mail_queue WHERE kind = ? AND user_id = ? AND status = 'pending'", [MailQueue::KIND_RESOURCE_UPDATE, $userId]);
        return $n;
    }

    /* ---------------- 邮件退订 token（HMAC，免登录一键退订） ---------------- */

    private static function key(): string
    {
        static $cached = null;
        if ($cached !== null) return $cached;
        $dir = ROOT . '/storage';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        $file = $dir . '/resource-sub.key';
        $raw = is_file($file) ? trim((string) @file_get_contents($file)) : '';
        if (strlen($raw) < 32) {
            $lock = @fopen($dir . '/resource-sub.lock', 'c');
            if ($lock) @flock($lock, LOCK_EX);
            try {
                $raw = is_file($file) ? trim((string) @file_get_contents($file)) : '';
                if (strlen($raw) < 32) {
                    $raw = bin2hex(random_bytes(32));
                    $tmp = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
                    if (@file_put_contents($tmp, $raw, LOCK_EX) !== false) {
                        @chmod($tmp, 0600);
                        if (!@rename($tmp, $file)) @unlink($tmp);
                    }
                }
            } finally {
                if ($lock) { @flock($lock, LOCK_UN); @fclose($lock); }
            }
            $raw = is_file($file) ? trim((string) @file_get_contents($file)) : '';
        }
        if (strlen($raw) < 32) {
            // 文件写入失败时的退化密钥（站点路径 + 数据库名派生，不依赖外部配置）
            $raw = hash('sha256', ROOT . '|resource-sub|' . (string) ($GLOBALS['__cfg']['db']['name'] ?? 'gtamod'));
        }
        return $cached = $raw;
    }

    /** 生成退订 token：$resourceId = 0 表示关闭全部资源更新邮件 */
    public static function unsubscribeToken(int $userId, int $resourceId = 0): string
    {
        $sig = substr(hash_hmac('sha256', $userId . ':' . $resourceId, self::key()), 0, 32);
        return $userId . '.' . $resourceId . '.' . $sig;
    }

    /** 校验 token，返回 ['userId' => int, 'resourceId' => int]；无效返回 null */
    public static function parseUnsubscribeToken(string $token): ?array
    {
        if (!preg_match('/^(\d+)\.(\d+)\.([a-f0-9]{32})$/', trim($token), $m)) return null;
        $uid = (int) $m[1];
        $rid = (int) $m[2];
        if ($uid <= 0) return null;
        $expect = substr(hash_hmac('sha256', $uid . ':' . $rid, self::key()), 0, 32);
        if (!hash_equals($expect, $m[3])) return null;
        return ['userId' => $uid, 'resourceId' => $rid];
    }

    /**
     * 执行邮件退订（仅关闭邮件渠道，站内订阅保留；两个渠道都没了则删除该订阅）。
     * $resourceId > 0 只退订该资源邮件；= 0 关闭全部资源更新邮件。
     */
    public static function unsubscribeEmail(int $userId, int $resourceId): void
    {
        if ($userId <= 0) return;
        if ($resourceId > 0) {
            $row = self::find($userId, $resourceId);
            if ($row) {
                if ((int) $row['notify_site'] === 0) {
                    DB::exec('DELETE FROM resource_subscriptions WHERE user_id = ? AND resource_id = ?', [$userId, $resourceId]);
                } elseif ((int) $row['notify_email'] === 1) {
                    DB::exec('UPDATE resource_subscriptions SET notify_email = 0, updated_at = ? WHERE user_id = ? AND resource_id = ?', [now_str(), $userId, $resourceId]);
                }
            }
            DB::exec("DELETE FROM mail_queue WHERE kind = ? AND user_id = ? AND resource_id = ? AND status = 'pending'",
                [MailQueue::KIND_RESOURCE_UPDATE, $userId, $resourceId]);
        } else {
            DB::exec('UPDATE resource_subscriptions SET notify_email = 0, updated_at = ? WHERE user_id = ? AND notify_email = 1', [now_str(), $userId]);
            DB::exec('DELETE FROM resource_subscriptions WHERE user_id = ? AND notify_site = 0 AND notify_email = 0', [$userId]);
            DB::exec("DELETE FROM mail_queue WHERE kind = ? AND user_id = ? AND status = 'pending'", [MailQueue::KIND_RESOURCE_UPDATE, $userId]);
        }
    }

    /** 资源被删除时清理订阅、更新历史与未发/历史队列记录 */
    public static function purgeResource(int $resourceId): void
    {
        if ($resourceId <= 0) return;
        try {
            DB::exec('DELETE FROM resource_subscriptions WHERE resource_id = ?', [$resourceId]);
            DB::exec('DELETE FROM resource_updates WHERE resource_id = ?', [$resourceId]);
            DB::exec('DELETE FROM mail_queue WHERE resource_id = ?', [$resourceId]);
        } catch (Throwable $e) {
            app_log('resource_subscriptions purge failed: ' . $e->getMessage());
        }
    }
}

<?php
/**
 * 站内私信（进阶版：会话列表 + 双向聊天气泡）
 *
 * 一张表 messages：每条是一个方向的消息。会话 = 两个用户之间的消息集合。
 * 与系统通知（notifications 表）解耦，仅在顶部未读红点处合并计数。
 */
class DmController
{
    /** 幂等建表 */
    public static function ensureSchema(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;
        try {
            $driver = DB::driver();
            if ($driver === 'sqlite') {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS messages (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id    INTEGER NOT NULL,
  receiver_id  INTEGER NOT NULL,
  content      TEXT NOT NULL,
  is_read      INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
)");
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_dm_pair ON messages(sender_id, receiver_id)');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_dm_recv_unread ON messages(receiver_id, is_read, id)');
            } else {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS messages (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sender_id    INT UNSIGNED NOT NULL,
  receiver_id  INT UNSIGNED NOT NULL,
  content      TEXT NOT NULL,
  is_read      TINYINT(1) NOT NULL DEFAULT 0,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_dm_pair (sender_id, receiver_id),
  KEY idx_dm_recv_unread (receiver_id, is_read, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $t) {
            app_log('dm schema ensure failed: ' . $t->getMessage());
        }
    }

    /* ---------- 发送 ---------- */

    public static function send(array $p): void
    {
        require_login();
        self::ensureSchema();
        $me = current_user();
        $uid = (int) $me['id'];

        $d = json_input();
        $receiverName = trim((string) ($d['receiver'] ?? ''));
        $content = trim((string) ($d['content'] ?? ''));

        if ($receiverName === '' || $content === '') fail('收件人和内容都不能为空');
        if (mb_strlen($content) > 500) fail('私信内容不能超过 500 字');

        // 敏感词过滤
        if (Settings::bool('sensitive.enabled') && Settings::get('sensitive.words', '')) {
            $filtered = sensitive_filter($content);
            // block 模式：命中词就拒绝
            if ($filtered === null) fail('内容包含不允许的词语，请修改后再发送');
            $content = $filtered;
        }
        // 基础净化
        $content = str_replace(["\r\n", "\r"], "\n", $content);
        if (trim($content) === '') fail('内容不能为空');

        // 找到收件人
        $receiver = DB::one('SELECT id, username FROM users WHERE username = ?', [$receiverName]);
        if (!$receiver) fail('收件人不存在', 404);
        $rid = (int) $receiver['id'];
        if ($rid === $uid) fail('不能给自己发私信');
        if (($receiver['status'] ?? '') === 'banned') fail('该账号已被封禁');

        // 限流：同一收件人每分钟最多 10 条
        if (!RateLimit::hit("dm:{$uid}:to:{$rid}", 10, 'minute')) {
            fail('发私信过快，稍后再试', 429);
        }

        $id = DB::insert('messages', [
            'sender_id'   => $uid,
            'receiver_id' => $rid,
            'content'     => $content,
            'is_read'     => 0,
            'created_at'  => date('Y-m-d H:i:s'),
        ]);

        audit_log('dm.send', 'dm:' . $id, '→' . $receiverName);

        json_out(['ok' => true, 'message' => self::formatMessage(['id' => $id, 'sender_id' => $uid, 'receiver_id' => $rid, 'content' => $content, 'is_read' => 0, 'created_at' => date('Y-m-d H:i:s'), '_sender' => public_user($me)])]);
    }

    /* ---------- 会话列表（左侧栏） ---------- */

    public static function conversations(array $p): void
    {
        require_login();
        self::ensureSchema();
        $me = current_user();
        $uid = (int) $me['id'];

        // 全量拉取跟我有关的消息（通常数量不会很大），在 PHP 里按对方分组
        $rows = DB::all(
            'SELECT * FROM messages WHERE sender_id = ? OR receiver_id = ? ORDER BY id ASC',
            [$uid, $uid]
        );

        // 按「对方」分组，取最新一条
        $byOther = [];   // otherId => latest row
        foreach ($rows as $m) {
            $otherId = (int) ((int) $m['sender_id'] === $uid ? $m['receiver_id'] : $m['sender_id']);
            $byOther[$otherId] = $m;   // 自然按 id 升序覆盖，留下最后一条
        }

        // 按最新消息 id 倒序
        uasort($byOther, static fn($a, $b) => (int) $b['id'] <=> (int) $a['id']);

        $result = [];
        foreach ($byOther as $otherId => $m) {
            $other = DB::one('SELECT id, username, role, avatar, status FROM users WHERE id = ?', [$otherId]);
            if (!$other || ($other['status'] ?? '') === 'banned') continue;
            $unread = (int) DB::val('SELECT COUNT(*) FROM messages WHERE sender_id = ? AND receiver_id = ? AND is_read = 0', [$otherId, $uid]);

            $result[] = [
                'other'    => public_user($other),
                'lastMsg'  => self::formatMessage($m),
                'unread'   => $unread,
            ];
        }

        json_out(['items' => $result]);
    }

    /* ---------- 与某人的消息历史（右侧聊天区） ---------- */

    public static function history(array $p): void
    {
        require_login();
        self::ensureSchema();
        $me = current_user();
        $uid = (int) $me['id'];

        $otherName = s_inp('with');
        if ($otherName === '') fail('缺少对话对象');
        $other = DB::one('SELECT id, username, role, avatar FROM users WHERE username = ?', [$otherName]);
        if (!$other) fail('用户不存在', 404);
        $oid = (int) $other['id'];
        if ($oid === $uid) fail('不能和自己对话');

        // 分页
        $page = max(1, i_inp('page', 1));
        $size = 50;
        $offset = ($page - 1) * $size;

        $total = (int) DB::val(
            'SELECT COUNT(*) FROM messages WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)',
            [$uid, $oid, $oid, $uid]
        );

        $rows = DB::all(
            'SELECT * FROM messages WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?) ORDER BY id ASC LIMIT ? OFFSET ?',
            [$uid, $oid, $oid, $uid, $size, $offset]
        );

        $messages = array_map(self::formatMessage(...), $rows);

        json_out([
            'messages' => $messages,
            'other'    => public_user($other),
            'total'    => $total,
            'page'     => $page,
            'pages'    => (int) ceil($total / $size),
        ]);
    }

    /* ---------- 标已读 ---------- */

    public static function read(array $p): void
    {
        require_login();
        self::ensureSchema();
        $me = current_user();
        $uid = (int) $me['id'];
        $d = json_input();
        $otherName = trim((string) ($d['with'] ?? ''));

        if ($otherName === '') fail('缺少对话对象');
        $other = DB::one('SELECT id FROM users WHERE username = ?', [$otherName]);
        if (!$other) fail('用户不存在', 404);

        DB::exec(
            'UPDATE messages SET is_read = 1 WHERE sender_id = ? AND receiver_id = ? AND is_read = 0',
            [(int) $other['id'], $uid]
        );
        json_out(['ok' => true]);
    }

    /* ---------- 未读数 ---------- */

    public static function unread(array $p): void
    {
        require_login();
        self::ensureSchema();
        $me = current_user();
        $uid = (int) $me['id'];
        $n = (int) DB::val('SELECT COUNT(*) FROM messages WHERE receiver_id = ? AND is_read = 0', [$uid]);
        json_out(['unread' => $n]);
    }

    /* ---------- 搜索用户（私信搜索框，登录可见） ---------- */

    public static function searchUsers(array $p): void
    {
        require_login();
        $me = current_user();
        $uid = (int) $me['id'];

        $q = trim(s_inp('q', 64));
        $q = trim(ltrim($q, '@'));
        if ($q === '') {
            json_out(['items' => [], 'query' => '']);
        }
        if (mb_strlen($q) > 32) $q = mb_substr($q, 0, 32);

        // 用 ! 做 LIKE 转义符（SQLite / MySQL 都支持 ESCAPE），避免用户名里的 _ % 被当通配符
        $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $q);
        $like = '%' . $escaped . '%';
        $prefix = $escaped . '%';

        $rows = DB::all(
            "SELECT id, username, role, avatar, bio FROM users
             WHERE id <> ? AND COALESCE(status, 'active') <> 'banned'
               AND LOWER(username) LIKE LOWER(?) ESCAPE '!'
             ORDER BY CASE
                 WHEN LOWER(username) = LOWER(?) THEN 0
                 WHEN LOWER(username) LIKE LOWER(?) ESCAPE '!' THEN 1
                 ELSE 2
             END, username ASC
             LIMIT 10",
            [$uid, $like, $q, $prefix]
        );

        $items = array_map(static function (array $u): array {
            $bio = trim((string) ($u['bio'] ?? ''));
            return [
                'id'       => (int) $u['id'],
                'username' => (string) $u['username'],
                'avatar'   => $u['avatar'] ? (string) $u['avatar'] : null,
                'role'     => (string) ($u['role'] ?: 'user'),
                'bio'      => $bio === '' ? '' : mb_substr($bio, 0, 60),
            ];
        }, $rows);

        json_out(['items' => $items, 'query' => $q]);
    }

    /* ---------- 辅助 ---------- */

    private static function formatMessage(array $m): array
    {
        $out = [
            'id'         => (int) $m['id'],
            'senderId'   => (int) $m['sender_id'],
            'receiverId' => (int) $m['receiver_id'],
            'content'    => (string) $m['content'],
            'isRead'     => (bool) ($m['is_read'] ?? false),
            'createdAt'  => (string) $m['created_at'],
        ];
        return $out;
    }
}

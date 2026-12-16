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

        // 找到所有跟我有关的对方用户，以及最新一条消息
        // SQLite / MySQL 兼容的写法：子查询先按 pair 分组取 max id，再 join 拿完整消息行
        $sql = "
            SELECT m.*,
                   u.username AS other_username,
                   u.role      AS other_role,
                   u.avatar    AS other_avatar,
                   other_unread.cnt AS unread_count
            FROM messages m
            INNER JOIN (
                SELECT MAX(id) AS mid
                FROM messages
                WHERE sender_id = ? OR receiver_id = ?
                GROUP BY CASE
                    WHEN sender_id = ? THEN receiver_id
                    ELSE sender_id
                END
            ) AS latest ON m.id = latest.mid
            INNER JOIN users u ON u.id = CASE
                WHEN m.sender_id = ? THEN m.receiver_id
                ELSE m.sender_id
            END
            LEFT JOIN (
                SELECT receiver_id AS uid, COUNT(*) AS cnt
                FROM messages
                WHERE receiver_id = ? AND is_read = 0
                GROUP BY receiver_id, sender_id
            ) AS other_unread ON other_unread.uid = ? AND other_unread.cnt = 0 OR other_unread.uid = m.sender_id AND m.receiver_id = ? AND other_unread.cnt = other_unread.cnt
        ";

        // 简化版：先查出所有对方用户，再分别取最新一条消息
        // 这个写法不依赖数据库具体的 GROUP BY 行为，SQLite/MySQL 都能工作
        $rows = DB::all("
            SELECT m.*
            FROM messages m
            WHERE m.id IN (
                SELECT MAX(id) FROM messages
                WHERE sender_id = ? OR receiver_id = ?
                GROUP BY CASE
                    WHEN sender_id = ? THEN receiver_id
                    ELSE sender_id
                END
            )
            ORDER BY m.id DESC
        ", [$uid, $uid, $uid]);

        $result = [];
        foreach ($rows as $m) {
            $otherId = (int) ((int) $m['sender_id'] === $uid ? $m['receiver_id'] : $m['sender_id']);
            $other = DB::one('SELECT id, username, role, avatar FROM users WHERE id = ?', [$otherId]);
            if (!$other) continue;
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

        $otherName = trim((string) ($p['with'] ?? ''));
        if ($otherName === '') fail('缺少对话对象');
        $other = DB::one('SELECT id, username, role, avatar FROM users WHERE username = ?', [$otherName]);
        if (!$other) fail('用户不存在', 404);
        $oid = (int) $other['id'];
        if ($oid === $uid) fail('不能和自己对话');

        // 分页
        $page = max(1, (int) ($p['page'] ?? 1));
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

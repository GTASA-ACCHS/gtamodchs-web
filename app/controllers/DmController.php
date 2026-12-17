<?php
/**
 * 站内私信（个人账号 ↔ 个人账号 / 组织账号）
 *
 * 账号统一由 Accounts 解析：个人引用 = 用户名（兼容旧链接），组织引用 = org:slug。
 * messages 表按 (sender_type, sender_id) / (receiver_type, receiver_id) 记录双方账号，
 * 老数据的 sender_type / receiver_type 默认 'user'，原有个人私信完全兼容。
 *
 * 权限口径：
 *   · 默认身份 = 当前登录的个人账号；as=org:slug 仅该组织在任负责人/管理员可用，且组织 active
 *   · 目标账号必须可用（个人非封禁 / 组织 active），否则统一 403「该账号当前不可用」
 *   · 不能给自己 / 自己掌管的账号（本人、自己管理的组织）发私信或查看会话，统一 400
 */
class DmController
{
    /** 幂等建表 + 老库补列（v1.9.7：组织账号收私信） */
    public static function ensureSchema(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;
        try {
            DB::conn();
            $driver = DB::driver();
            if ($driver === 'sqlite') {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS messages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_type   TEXT NOT NULL DEFAULT 'user',
  sender_id     INTEGER NOT NULL,
  receiver_type TEXT NOT NULL DEFAULT 'user',
  receiver_id   INTEGER NOT NULL,
  actor_id      INTEGER,
  content       TEXT NOT NULL,
  msg_type      TEXT NOT NULL DEFAULT 'text',
  image_key     TEXT,
  status        TEXT NOT NULL DEFAULT 'visible',
  recalled_at   TEXT,
  is_read       INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
)");
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_dm_pair ON messages(sender_id, receiver_id)');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_dm_recv_unread ON messages(receiver_id, is_read, id)');
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS dm_blocks (
  blocker_type TEXT NOT NULL DEFAULT 'user',
  blocker_id   INTEGER NOT NULL,
  blocked_type TEXT NOT NULL DEFAULT 'user',
  blocked_id   INTEGER NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (blocker_type, blocker_id, blocked_type, blocked_id)
)");
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_dm_blocks_blocked ON dm_blocks(blocked_type, blocked_id)');
            } else {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS messages (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sender_type   VARCHAR(8) NOT NULL DEFAULT 'user',
  sender_id     INT UNSIGNED NOT NULL,
  receiver_type VARCHAR(8) NOT NULL DEFAULT 'user',
  receiver_id   INT UNSIGNED NOT NULL,
  actor_id      INT UNSIGNED DEFAULT NULL,
  content       TEXT NOT NULL,
  msg_type      VARCHAR(10) NOT NULL DEFAULT 'text',
  image_key     VARCHAR(255) DEFAULT NULL,
  status        VARCHAR(16) NOT NULL DEFAULT 'visible',
  recalled_at   DATETIME DEFAULT NULL,
  is_read       TINYINT(1) NOT NULL DEFAULT 0,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_dm_pair (sender_id, receiver_id),
  KEY idx_dm_recv_unread (receiver_id, is_read, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS dm_blocks (
  blocker_type VARCHAR(8) NOT NULL DEFAULT 'user',
  blocker_id   INT UNSIGNED NOT NULL,
  blocked_type VARCHAR(8) NOT NULL DEFAULT 'user',
  blocked_id   INT UNSIGNED NOT NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (blocker_type, blocker_id, blocked_type, blocked_id),
  KEY idx_dm_blocks_blocked (blocked_type, blocked_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
            // 老库直接 ADD COLUMN 补类型与操作者（不影响旧消息，旧行按 user 处理）
            self::ensureColumn('sender_type', $driver === 'sqlite' ? "TEXT NOT NULL DEFAULT 'user'" : "VARCHAR(8) NOT NULL DEFAULT 'user'");
            self::ensureColumn('receiver_type', $driver === 'sqlite' ? "TEXT NOT NULL DEFAULT 'user'" : "VARCHAR(8) NOT NULL DEFAULT 'user'");
            self::ensureColumn('actor_id', $driver === 'sqlite' ? 'INTEGER' : 'INT UNSIGNED NULL');
            // F 批：消息类型 / 图片 / 撤回与隐藏状态
            self::ensureColumn('msg_type', $driver === 'sqlite' ? "TEXT NOT NULL DEFAULT 'text'" : "VARCHAR(10) NOT NULL DEFAULT 'text'");
            self::ensureColumn('image_key', $driver === 'sqlite' ? 'TEXT' : 'VARCHAR(255) DEFAULT NULL');
            self::ensureColumn('status', $driver === 'sqlite' ? "TEXT NOT NULL DEFAULT 'visible'" : "VARCHAR(16) NOT NULL DEFAULT 'visible'");
            self::ensureColumn('recalled_at', $driver === 'sqlite' ? 'TEXT' : 'DATETIME DEFAULT NULL');
            // 私信正文加密：把旧明文消息逐条加密（迁移完成后只读一次设置缓存）
            DmCrypto::migrateLegacy();
        } catch (Throwable $t) {
            app_log('dm schema ensure failed: ' . $t->getMessage());
        }
    }

    private static function ensureColumn(string $column, string $type): void
    {
        try {
            if (DB::driver() === 'sqlite') {
                $cols = [];
                foreach (DB::all('PRAGMA table_info(messages)') as $c) $cols[] = (string) ($c['name'] ?? '');
                if (in_array($column, $cols, true)) return;
            } else {
                foreach (DB::all('SHOW COLUMNS FROM messages') as $c) {
                    if ((string) ($c['Field'] ?? '') === $column) return;
                }
            }
            DB::conn()->exec("ALTER TABLE messages ADD COLUMN {$column} {$type}");
        } catch (Throwable $t) {
            app_log("dm alter messages.{$column} failed: " . $t->getMessage());
        }
    }

    /* ---------- 前端加密公钥（Web Crypto 用） ---------- */

    public static function crypto(array $p): void
    {
        self::ensureSchema();
        $pub = DmCrypto::publicKeyB64();
        if ($pub === null) fail('私信加密暂不可用，请稍后重试', 503);
        json_out([
            'v'         => 1,
            'alg'       => 'RSA-OAEP-SHA1+A256GCM',
            'publicKey' => $pub,
        ]);
    }

    /* ---------- 身份解析 ---------- */

    /**
     * 当前操作身份：不传或传本人 → 个人账号；as=org:slug → 必须是该组织 owner/admin 且组织 active。
     */
    private static function identity(array $me, string $asRef): array
    {
        $asRef = trim($asRef);
        $parsed = Accounts::parseRef($asRef);

        if ($asRef === '' || $parsed['type'] === '' ||
            ($parsed['type'] === Accounts::TYPE_USER && $parsed['value'] === (string) $me['username'])) {
            $acc = Accounts::findUser((string) $me['username']);
            if (!$acc) fail('当前账号不存在', 401);
            if (!$acc['available']) fail('该账号当前不可用', 403);
            return $acc;
        }
        if ($parsed['type'] === Accounts::TYPE_USER) {
            fail('无权使用该账号身份', 403);
        }

        $org = Accounts::findOrg($parsed['value']);
        if (!$org) fail('组织不存在', 404);
        $role = Orgs::roleOf((int) $org['id'], (int) $me['id']);
        if (!in_array($role, ['owner', 'admin'], true)) {
            fail('无权使用该组织身份', 403);
        }
        if (!$org['available']) fail('该账号当前不可用', 403);
        return $org;
    }

    /** 目标账号是否就是当前登录者的「自己」或自己掌管的账号 */
    private static function assertNotSelf(array $me, array $from, array $to): void
    {
        if ($to['key'] === $from['key'] || Accounts::controlledBy($me, $to)) {
            fail('不能给自己发私信');
        }
    }

    /* ---------- 发送 ---------- */

    public static function send(array $p): void
    {
        $me = require_login();
        self::ensureSchema();
        $uid = (int) $me['id'];
        $d = json_input();

        $from = self::identity($me, trim((string) ($d['as'] ?? '')));
        $receiverRef = trim((string) ($d['receiver'] ?? ''));
        $msgType = (($d['type'] ?? 'text') === 'image') ? 'image' : 'text';
        $rawContent = trim((string) ($d['content'] ?? ''));
        $imageKey = trim((string) ($d['image'] ?? ''));

        if ($receiverRef === '') fail('收件人不能为空');
        if ($msgType === 'image') {
            if ($imageKey === '' || strlen($imageKey) > 255 || str_contains($imageKey, '..') || str_contains($imageKey, "\0")) {
                fail('图片参数无效');
            }
            if (!Storage::isImageKey($imageKey) || !preg_match('/\.(png|jpe?g|webp|gif|avif)$/i', $imageKey)) {
                fail('仅支持发送站内上传的图片');
            }
            $content = '';
        } else {
            // 新客户端发来 enc:v1: 密文：先解密成明文再做长度 / 敏感词校验，入库前统一重新加密
            $content = DmCrypto::isEncrypted($rawContent) ? DmCrypto::decrypt($rawContent) : $rawContent;
            if ($content === null) fail('消息解密失败，请刷新页面后重试', 400);
            $content = trim($content);
            if ($content === '') fail('收件人和内容都不能为空');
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
            $imageKey = '';
        }

        // 数据库只存密文：文字消息在这里统一加密（图片消息正文为空串不加密）
        $storedContent = '';
        if ($msgType !== 'image') {
            $enc = DmCrypto::encrypt($content);
            if ($enc === null) {
                // 极少数未启用 openssl 扩展的主机：降级为明文入库，保证私信仍可用；可用但加密失败则直接报错
                if (DmCrypto::available()) fail('消息加密失败，请稍后重试', 500);
                $storedContent = $content;
            } else {
                $storedContent = $enc;
            }
        }

        $to = Accounts::requireAccount($receiverRef);
        if (!$to['available']) fail('该账号当前不可用', 403);
        self::assertNotSelf($me, $from, $to);

        // 拉黑校验：被对方拉黑则拒收；自己拉黑对方时需先取消拉黑
        if (self::isBlocked($to, $from)) fail('对方已拒绝接收你的私信', 403);
        if (self::isBlocked($from, $to)) fail('你已拉黑对方，请先取消拉黑后再发送', 403);

        // 限流：同一操作者用同一身份发给同一收件账号，每分钟最多 10 条
        if (!RateLimit::hit("dm:{$uid}:{$from['key']}:to:{$to['key']}", 10, 'minute')) {
            fail('发私信过快，稍后再试', 429);
        }

        $now = date('Y-m-d H:i:s');
        $id = DB::insert('messages', [
            'sender_type'   => $from['type'],
            'sender_id'     => (int) $from['id'],
            'receiver_type' => $to['type'],
            'receiver_id'   => (int) $to['id'],
            'actor_id'      => $uid,
            'content'       => $storedContent,
            'msg_type'      => $msgType,
            'image_key'     => $msgType === 'image' ? $imageKey : null,
            'status'        => 'visible',
            'is_read'       => 0,
            'created_at'    => $now,
        ]);

        audit_log('dm.send', 'dm:' . $id, $from['ref'] . ' → ' . $to['ref'] . ($msgType === 'image' ? '（图片）' : ''));

        $row = [
            'id'            => $id,
            'sender_type'   => $from['type'],
            'sender_id'     => (int) $from['id'],
            'receiver_type' => $to['type'],
            'receiver_id'   => (int) $to['id'],
            'content'       => $storedContent,
            'msg_type'      => $msgType,
            'image_key'     => $msgType === 'image' ? $imageKey : null,
            'status'        => 'visible',
            'is_read'       => 0,
            'created_at'    => $now,
        ];
        json_out(['ok' => true, 'message' => self::formatMessage($row, $from, $to)]);
    }

    /* ---------- 会话列表（左侧栏；支持 as=org:slug 组织收件箱） ---------- */

    public static function conversations(array $p): void
    {
        $me = require_login();
        self::ensureSchema();
        $from = self::identity($me, s_inp('as', 80));

        $rows = DB::all(
            'SELECT * FROM messages
             WHERE (sender_type = ? AND sender_id = ?) OR (receiver_type = ? AND receiver_id = ?)
             ORDER BY id ASC',
            [$from['type'], (int) $from['id'], $from['type'], (int) $from['id']]
        );

        // 按「对方账号」分组，保留最后一条
        $byOther = [];
        foreach ($rows as $m) {
            $st = self::typeVal($m['sender_type'] ?? 'user');
            $rt = self::typeVal($m['receiver_type'] ?? 'user');
            $fromIsSender = ($st === $from['type'] && (int) $m['sender_id'] === (int) $from['id']);
            $oType = $fromIsSender ? $rt : $st;
            $oId = $fromIsSender ? (int) $m['receiver_id'] : (int) $m['sender_id'];
            $byOther[$oType . ':' . $oId] = ['type' => $oType, 'id' => $oId, 'last' => $m];
        }
        uasort($byOther, static fn($a, $b) => (int) $b['last']['id'] <=> (int) $a['last']['id']);

        $result = [];
        foreach ($byOther as $item) {
            $other = Accounts::findById($item['type'], $item['id']);
            if (!$other || !$other['available']) continue;
            $unread = (int) DB::val(
                'SELECT COUNT(*) FROM messages
                 WHERE sender_type = ? AND sender_id = ? AND receiver_type = ? AND receiver_id = ? AND is_read = 0',
                [$other['type'], (int) $other['id'], $from['type'], (int) $from['id']]
            );
            $result[] = [
                'other'         => Accounts::publicAccount($other),
                'lastMsg'       => self::formatMessage($item['last'], $from, $other),
                'unread'        => $unread,
                'blocked'       => self::isBlocked($from, $other),
                'blockedByOther'=> self::isBlocked($other, $from),
            ];
        }

        json_out(['items' => $result, 'account' => Accounts::publicAccount($from)]);
    }

    /* ---------- 与某账号的消息历史 ---------- */

    public static function history(array $p): void
    {
        $me = require_login();
        self::ensureSchema();
        $from = self::identity($me, s_inp('as', 80));

        $otherRef = s_inp('with', 120);
        if ($otherRef === '') fail('缺少对话对象');
        $other = Accounts::requireAccount($otherRef);
        if (!$other['available']) fail('该账号当前不可用', 403);
        self::assertNotSelf($me, $from, $other);

        $pairSql = '((sender_type = ? AND sender_id = ? AND receiver_type = ? AND receiver_id = ?)
                  OR (sender_type = ? AND sender_id = ? AND receiver_type = ? AND receiver_id = ?))';
        $pairParams = [
            $from['type'], (int) $from['id'], $other['type'], (int) $other['id'],
            $other['type'], (int) $other['id'], $from['type'], (int) $from['id'],
        ];

        // F 批：默认返回最新 50 条；before=<消息id> 向上加载更早的 50 条
        $size = 50;
        $before = i_inp('before', 0);
        if ($before > 0) {
            $rows = DB::all(
                "SELECT * FROM messages WHERE {$pairSql} AND id < ? ORDER BY id DESC LIMIT 51",
                array_merge($pairParams, [$before])
            );
        } else {
            $rows = DB::all(
                "SELECT * FROM messages WHERE {$pairSql} ORDER BY id DESC LIMIT 51",
                $pairParams
            );
        }
        $hasMore = count($rows) > $size;
        if ($hasMore) array_pop($rows);
        $rows = array_reverse($rows);
        $messages = array_map(static fn($m) => self::formatMessage($m, $from, $other), $rows);

        $total = (int) DB::val("SELECT COUNT(*) FROM messages WHERE {$pairSql}", $pairParams);
        json_out([
            'messages'       => $messages,
            'other'          => Accounts::publicAccount($other),
            'account'        => Accounts::publicAccount($from),
            'total'          => $total,
            'hasMore'        => $hasMore,
            'blocked'        => self::isBlocked($from, $other),
            'blockedByOther' => self::isBlocked($other, $from),
        ]);
    }

    /* ---------- 标已读 ---------- */

    public static function read(array $p): void
    {
        $me = require_login();
        self::ensureSchema();
        $d = json_input();
        $from = self::identity($me, trim((string) ($d['as'] ?? '')));
        $otherRef = trim((string) ($d['with'] ?? ''));

        if ($otherRef === '') fail('缺少对话对象');
        $other = Accounts::requireAccount($otherRef);
        if (!$other['available']) fail('该账号当前不可用', 403);
        self::assertNotSelf($me, $from, $other);

        DB::exec(
            'UPDATE messages SET is_read = 1
             WHERE sender_type = ? AND sender_id = ? AND receiver_type = ? AND receiver_id = ? AND is_read = 0',
            [$other['type'], (int) $other['id'], $from['type'], (int) $from['id']]
        );
        json_out(['ok' => true]);
    }

    /* ---------- 撤回消息（发送 2 分钟内） ---------- */

    public static function recall(array $p): void
    {
        $me = require_login();
        self::ensureSchema();
        $d = json_input();
        $from = self::identity($me, trim((string) ($d['as'] ?? '')));
        $id = (int) ($d['id'] ?? 0);
        if ($id <= 0) fail('缺少消息编号');

        $m = DB::one('SELECT * FROM messages WHERE id = ?', [$id]);
        if (!$m) fail('消息不存在', 404);
        $st = self::typeVal($m['sender_type'] ?? 'user');
        if ($st !== $from['type'] || (int) $m['sender_id'] !== (int) $from['id']) {
            fail('只能撤回自己发送的消息', 403);
        }
        $status = (string) ($m['status'] ?? 'visible');
        if ($status !== 'visible') fail('该消息已撤回或已被处理', 409);
        $ts = strtotime((string) ($m['created_at'] ?? ''));
        if ($ts <= 0 || time() - $ts > 120) fail('发送超过 2 分钟，无法撤回');

        DB::exec("UPDATE messages SET status = 'recalled', recalled_at = ? WHERE id = ?", [date('Y-m-d H:i:s'), $id]);
        json_out(['ok' => true]);
    }

    /* ---------- 拉黑 / 取消拉黑 ---------- */

    public static function block(array $p): void
    {
        $me = require_login();
        self::ensureSchema();
        $d = json_input();
        $from = self::identity($me, trim((string) ($d['as'] ?? '')));
        $otherRef = trim((string) ($d['with'] ?? ''));
        if ($otherRef === '') fail('缺少对话对象');
        $other = Accounts::requireAccount($otherRef);
        if (!$other['available']) fail('该账号当前不可用', 403);
        self::assertNotSelf($me, $from, $other);

        $exists = DB::val(
            'SELECT 1 FROM dm_blocks WHERE blocker_type = ? AND blocker_id = ? AND blocked_type = ? AND blocked_id = ?',
            [$from['type'], (int) $from['id'], $other['type'], (int) $other['id']]
        );
        if (!$exists) {
            DB::insert('dm_blocks', [
                'blocker_type' => $from['type'],
                'blocker_id'   => (int) $from['id'],
                'blocked_type' => $other['type'],
                'blocked_id'   => (int) $other['id'],
                'created_at'   => date('Y-m-d H:i:s'),
            ]);
        }
        audit_log('dm.block', $from['ref'] . ' → ' . $other['ref']);
        json_out(['ok' => true, 'blocked' => true]);
    }

    public static function unblock(array $p): void
    {
        $me = require_login();
        self::ensureSchema();
        $d = json_input();
        $from = self::identity($me, trim((string) ($d['as'] ?? '')));
        $otherRef = trim((string) ($d['with'] ?? ''));
        if ($otherRef === '') fail('缺少对话对象');
        $other = Accounts::requireAccount($otherRef);
        self::assertNotSelf($me, $from, $other);

        DB::exec(
            'DELETE FROM dm_blocks WHERE blocker_type = ? AND blocker_id = ? AND blocked_type = ? AND blocked_id = ?',
            [$from['type'], (int) $from['id'], $other['type'], (int) $other['id']]
        );
        json_out(['ok' => true, 'blocked' => false]);
    }

    /** 某个账号是否拉黑了另一个账号 */
    public static function isBlocked(array $blocker, array $blocked): bool
    {
        try {
            return (bool) DB::val(
                'SELECT 1 FROM dm_blocks WHERE blocker_type = ? AND blocker_id = ? AND blocked_type = ? AND blocked_id = ?',
                [
                    self::typeVal($blocker['type'] ?? 'user'), (int) ($blocker['id'] ?? 0),
                    self::typeVal($blocked['type'] ?? 'user'), (int) ($blocked['id'] ?? 0),
                ]
            );
        } catch (Throwable $e) {
            return false;
        }
    }

    /* ---------- 未读数 ---------- */

    public static function unread(array $p): void
    {
        $me = require_login();
        self::ensureSchema();
        $as = s_inp('as', 80);
        if ($as !== '') {
            $from = self::identity($me, $as);
            json_out(['unread' => self::unreadForAccount($from)]);
        }
        json_out(['unread' => self::unreadForUser((int) $me['id'])]);
    }

    /** 单个账号收件箱未读（message 指向该账号且未读） */
    public static function unreadForAccount(array $account): int
    {
        return (int) DB::val(
            'SELECT COUNT(*) FROM messages WHERE receiver_type = ? AND receiver_id = ? AND is_read = 0 AND status = \'visible\'',
            [$account['type'], (int) $account['id']]
        );
    }

    /** 登录用户的私信总未读：个人收件 + 自己任负责人/管理员的可用组织收件 */
    public static function unreadForUser(int $uid): int
    {
        self::ensureSchema();
        $n = (int) DB::val(
            "SELECT COUNT(*) FROM messages WHERE receiver_type = 'user' AND receiver_id = ? AND is_read = 0 AND status = 'visible'",
            [$uid]
        );
        try {
            if (class_exists('Orgs')) Orgs::ensureSchema();
            $n += (int) DB::val(
                "SELECT COUNT(*) FROM messages
                 WHERE receiver_type = 'org' AND is_read = 0 AND status = 'visible' AND receiver_id IN (
                   SELECT m.org_id FROM org_members m JOIN orgs o ON o.id = m.org_id
                   WHERE m.user_id = ? AND m.status = 'active'
                     AND m.role IN ('owner', 'admin') AND o.status = 'active'
                 )",
                [$uid]
            );
        } catch (Throwable $e) {}
        return $n;
    }

    /* ---------- 当前可用的私信身份（个人 + 可管理的组织） ---------- */

    public static function accounts(array $p): void
    {
        $me = require_login();
        self::ensureSchema();
        $uid = (int) $me['id'];
        $items = [];

        $personal = Accounts::findUser((string) $me['username']);
        if ($personal) {
            $items[] = array_merge(Accounts::publicAccount($personal), [
                'as'       => '',
                'identity' => '个人',
                'unread'   => self::unreadForAccount($personal),
            ]);
        }

        Orgs::ensureSchema();
        $orgs = DB::all(
            "SELECT o.*, m.role AS my_role FROM org_members m JOIN orgs o ON o.id = m.org_id
             WHERE m.user_id = ? AND m.status = 'active' AND o.status = 'active'
               AND m.role IN ('owner', 'admin')
             ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, o.name ASC",
            [$uid]
        );
        foreach ($orgs as $o) {
            $acc = Accounts::fromOrg($o);
            $items[] = array_merge(Accounts::publicAccount($acc), [
                'as'              => $acc['ref'],
                'identity'        => '组织',
                'memberRole'      => (string) ($o['my_role'] ?: 'admin'),
                'memberRoleLabel' => Orgs::roleLabel((string) ($o['my_role'] ?: 'admin')),
                'unread'          => self::unreadForAccount($acc),
            ]);
        }
        json_out(['items' => $items]);
    }

    /* ---------- 搜索账号（登录可见；混排个人与组织，用于私信搜索框） ---------- */

    public static function searchAccounts(array $p): void
    {
        $me = require_login();
        self::ensureSchema();
        $uid = (int) $me['id'];

        $q = trim(s_inp('q', 64));
        $q = trim(ltrim($q, '@'));
        if (preg_match('/^org:(.+)$/i', $q, $m)) $q = trim($m[1]);
        if ($q === '') json_out(['items' => [], 'query' => '']);
        if (mb_strlen($q) > 32) $q = mb_substr($q, 0, 32);

        // ! 作 LIKE 转义符，避免用户名 / slug 里的 _ % 被当通配符
        $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $q);
        $like = '%' . $escaped . '%';
        $ql = mb_strtolower($q, 'UTF-8');

        $rankedUsers = [];
        $userRows = DB::all(
            "SELECT id, username, role, avatar, bio, signature, status, points FROM users
             WHERE id <> ? AND COALESCE(status, 'active') = 'active'
               AND LOWER(username) LIKE LOWER(?) ESCAPE '!'
             ORDER BY username ASC LIMIT 12",
            [$uid, $like]
        );
        foreach ($userRows as $u) {
            $acc = Accounts::fromUser($u);
            if (!Accounts::controlledBy($me, $acc)) {
                $rankedUsers[] = ['rank' => self::refRank($acc, $ql), 'acc' => $acc];
            }
        }
        usort($rankedUsers, static fn($a, $b) => $a['rank'] <=> $b['rank']);
        $rankedUsers = array_slice($rankedUsers, 0, 8);

        $rankedOrgs = [];
        Orgs::ensureSchema();
        $orgRows = DB::all(
            "SELECT o.* FROM orgs o
             WHERE o.status = 'active'
               AND (LOWER(o.name) LIKE LOWER(?) ESCAPE '!' OR LOWER(o.slug) LIKE LOWER(?) ESCAPE '!')
               AND NOT EXISTS (
                 SELECT 1 FROM org_members m
                 WHERE m.org_id = o.id AND m.user_id = ? AND m.status = 'active' AND m.role IN ('owner', 'admin')
               )
             ORDER BY o.name ASC LIMIT 20",
            [$like, $like, $uid]
        );
        foreach ($orgRows as $o) {
            $acc = Accounts::fromOrg($o);
            if (!Accounts::controlledBy($me, $acc)) {
                $rankedOrgs[] = ['rank' => self::refRank($acc, $ql), 'acc' => $acc];
            }
        }
        usort($rankedOrgs, static fn($a, $b) => $a['rank'] <=> $b['rank']);
        $rankedOrgs = array_slice($rankedOrgs, 0, 6);

        $ranked = array_merge($rankedUsers, $rankedOrgs);
        usort($ranked, static function ($a, $b) {
            if ($a['rank'] !== $b['rank']) return $a['rank'] <=> $b['rank'];
            return strcmp(mb_strtolower((string) $a['acc']['name'], 'UTF-8'), mb_strtolower((string) $b['acc']['name'], 'UTF-8'));
        });

        json_out([
            'items' => array_map(static fn($x) => Accounts::publicAccount($x['acc']), $ranked),
            'query' => $q,
        ]);
    }

    /** 保留旧接口：仅搜个人账号（/api/dm/users），新前端走 /api/dm/search */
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
             WHERE id <> ? AND COALESCE(status, 'active') = 'active'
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

    private static function typeVal($v): string
    {
        return $v === Accounts::TYPE_ORG ? Accounts::TYPE_ORG : Accounts::TYPE_USER;
    }

    /** 搜索排序：精确命中用户名/名称/slug = 0，前缀 = 1，其他 = 2 */
    private static function refRank(array $acc, string $ql): int
    {
        $handles = [];
        if ($acc['type'] === Accounts::TYPE_ORG) {
            $handles[] = $acc['slug'] ?? '';
            $handles[] = $acc['name'] ?? '';
        } else {
            $handles[] = $acc['username'] ?? '';
        }
        $best = 2;
        foreach ($handles as $h) {
            $h = mb_strtolower((string) $h, 'UTF-8');
            if ($h === '') continue;
            if ($h === $ql) return 0;
            if (str_starts_with($h, $ql)) $best = 1;
        }
        return $best;
    }

    /**
     * 统一消息结构：保留旧字段 senderId / receiverId，新增账号类型与引用 / key，
     * 前端拿 senderKey 与当前身份 key 比较即可判断是否「我的消息」。
     */
    private static function formatMessage(array $m, array $a, array $b): array
    {
        $aType = self::typeVal($a['type'] ?? 'user');
        $aId = (int) ($a['id'] ?? 0);
        $st = self::typeVal($m['sender_type'] ?? 'user');
        $sid = (int) ($m['sender_id'] ?? 0);
        $senderIsA = ($st === $aType && $sid === $aId);
        $sender = $senderIsA ? $a : $b;
        $receiver = $senderIsA ? $b : $a;

        $status = (string) ($m['status'] ?? 'visible');
        if (!in_array($status, ['visible', 'recalled', 'hidden'], true)) $status = 'visible';
        $msgType = (($m['msg_type'] ?? 'text') === 'image') ? 'image' : 'text';
        $imageKey = (string) ($m['image_key'] ?? '');
        $hidden = $status !== 'visible';
        $createdAt = (string) ($m['created_at'] ?? '');
        $ts = strtotime($createdAt);
        $recallable = $senderIsA && $status === 'visible' && $ts > 0 && (time() - $ts) <= 120;

        return [
            'id'           => (int) ($m['id'] ?? 0),
            'senderType'   => self::typeVal($sender['type'] ?? 'user'),
            'senderId'     => (int) ($sender['id'] ?? 0),
            'senderRef'    => (string) ($sender['ref'] ?? ''),
            'senderKey'    => (string) ($sender['key'] ?? ''),
            'receiverType' => self::typeVal($receiver['type'] ?? 'user'),
            'receiverId'   => (int) ($receiver['id'] ?? 0),
            'receiverRef'  => (string) ($receiver['ref'] ?? ''),
            'receiverKey'  => (string) ($receiver['key'] ?? ''),
            'content'      => $hidden ? '' : DmCrypto::decryptOrRaw((string) ($m['content'] ?? '')),
            'msgType'      => $msgType,
            'imageUrl'     => (!$hidden && $msgType === 'image' && $imageKey !== '') ? UploadController::imageUrl($imageKey) : '',
            'status'       => $status,
            'recallable'   => $recallable,
            'isRead'       => (bool) ($m['is_read'] ?? false),
            'createdAt'    => $createdAt,
        ];
    }
}

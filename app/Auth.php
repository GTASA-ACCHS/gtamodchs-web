<?php
/**
 * 会话与权限
 */

const REMEMBER_COOKIE = 'nebula_remember';
const REMEMBER_DAYS = 7;

/** 当前请求是否走 HTTPS（含反代） */
function auth_is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}

function session_boot(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $secure = auth_is_https();
    // 会话文件保留 7 天：勾选「7 天内免登录」时持久会话 Cookie 才能持续命中同一会话
    if ((int) ini_get('session.gc_maxlifetime') < REMEMBER_DAYS * 86400) {
        @ini_set('session.gc_maxlifetime', (string) (REMEMBER_DAYS * 86400));
    }
    session_name('nebula_sid');
    session_set_cookie_params([
        'lifetime' => 0,
        'path'     => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure'   => $secure,
    ]);
    @session_start();
}

/** 当前用户（每请求缓存一次，并校验封禁状态） */
function current_user(bool $fresh = false): ?array
{
    static $cache = false;
    if (!$fresh && $cache !== false) return $cache;

    $uid = (int) ($_SESSION['uid'] ?? 0);
    if (!$uid) {
        // 会话 Cookie 已丢失（如关闭浏览器重开）时，尝试用「记住登录」Cookie 自动恢复
        $u = remember_login();
        if ($u) {
            $cache = $u;
            return $u;
        }
        $cache = null;
        return null;
    }
    $u = DB::one('SELECT * FROM users WHERE id = ?', [$uid]);
    if (!$u || $u['status'] !== 'active') {
        unset($_SESSION['uid']);
        $cache = null;
        return null;
    }
    $cache = $u;
    return $u;
}

function login_user(int $uid, bool $remember = false): void
{
    session_regenerate_id(true);
    $_SESSION['uid'] = $uid;
    DB::exec('UPDATE users SET last_login_at = ? WHERE id = ?', [now_str(), $uid]);
    try {
        if ($remember) {
            remember_issue($uid);
        } else {
            remember_revoke_current();
        }
    } catch (Throwable $e) {
        app_log('remember on login failed: ' . $e->getMessage());
    }
}

function logout_user(): void
{
    try {
        remember_revoke_current();
    } catch (Throwable $e) {
        app_log('remember on logout failed: ' . $e->getMessage());
    }
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $p = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $p['path'], $p['domain'], $p['secure'], $p['httponly']);
    }
    @session_destroy();
}

/* ============================================================
   记住登录（7 天免登录）
   Cookie 保存 selector:validator，库里只存 validator 的 SHA-256；
   关闭浏览器后会话 Cookie 丢失，current_user() 会用该 Cookie 自动恢复登录。
   ============================================================ */

/** 幂等建表：auth_tokens（老站升级无需手动 SQL） */
function ensure_auth_tokens_schema(): void
{
    static $done = false;
    if ($done || !empty($GLOBALS['__need_install'])) return;
    $done = true;
    try {
        if (Settings::get('db.auth_tokens_v1', '') === '1') return;
        if (DB::driver() === 'sqlite') {
            DB::conn()->exec('CREATE TABLE IF NOT EXISTS auth_tokens (
                id           INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id      INTEGER NOT NULL,
                selector     TEXT NOT NULL UNIQUE,
                token_hash   TEXT NOT NULL,
                expires_at   TEXT NOT NULL,
                created_at   TEXT NOT NULL,
                last_used_at TEXT
            )');
            DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens (user_id)');
            DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_auth_tokens_expires ON auth_tokens (expires_at)');
        } else {
            DB::conn()->exec('CREATE TABLE IF NOT EXISTS auth_tokens (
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
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
        }
        Settings::put('db.auth_tokens_v1', '1');
    } catch (Throwable $e) {
        $done = false;
        app_log('ensure_auth_tokens_schema failed: ' . $e->getMessage());
    }
}

function remember_cookie_set(string $value, int $expires): void
{
    setcookie(REMEMBER_COOKIE, $value, [
        'expires'  => $expires,
        'path'     => '/',
        'secure'   => auth_is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function remember_cookie_clear(): void
{
    setcookie(REMEMBER_COOKIE, '', [
        'expires'  => time() - 86400,
        'path'     => '/',
        'secure'   => auth_is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    unset($_COOKIE[REMEMBER_COOKIE]);
}

/** 解析当前请求的记住登录 Cookie；格式不对返回 null */
function remember_cookie_parts(): ?array
{
    $raw = $_COOKIE[REMEMBER_COOKIE] ?? '';
    if (!is_string($raw) || $raw === '' || strpos($raw, ':') === false) return null;
    [$selector, $validator] = explode(':', $raw, 2);
    if (!preg_match('/^[a-f0-9]{24}$/', $selector) || !preg_match('/^[a-f0-9]{64}$/', $validator)) return null;
    return [$selector, $validator];
}

/** 把当前会话 Cookie 延长到指定时间（让浏览器重启后仍直接带着同一个会话 ID） */
function persist_session_cookie(int $expires): void
{
    if (session_status() !== PHP_SESSION_ACTIVE) return;
    setcookie(session_name(), session_id(), [
        'expires'  => $expires,
        'path'     => '/',
        'secure'   => auth_is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

/** 作废当前浏览器携带的记住登录 token；$clearCookie 为 true 时同时清掉浏览器 Cookie */
function remember_revoke_current(bool $clearCookie = true): void
{
    ensure_auth_tokens_schema();
    $parts = remember_cookie_parts();
    if ($parts) {
        try {
            DB::exec('DELETE FROM auth_tokens WHERE selector = ?', [$parts[0]]);
        } catch (Throwable $e) {
            app_log('remember revoke failed: ' . $e->getMessage());
        }
    }
    if ($clearCookie && isset($_COOKIE[REMEMBER_COOKIE])) {
        remember_cookie_clear();
    }
}

/** 清掉某个用户的全部记住登录（封禁 / 重置密码 / 改密时调用） */
function remember_forget_all(int $uid): void
{
    if ($uid <= 0) return;
    try {
        ensure_auth_tokens_schema();
        DB::exec('DELETE FROM auth_tokens WHERE user_id = ?', [$uid]);
    } catch (Throwable $e) {
        app_log('remember_forget_all failed: ' . $e->getMessage());
    }
}

/** 签发新的记住登录 token 并写 Cookie / 延长会话 Cookie */
function remember_issue(int $uid): void
{
    ensure_auth_tokens_schema();
    // 同一浏览器重新登录（或换账号）时先删掉旧的 token，避免堆积
    remember_revoke_current(false);

    $selector = bin2hex(random_bytes(12));
    $validator = bin2hex(random_bytes(32));
    $expires = time() + REMEMBER_DAYS * 86400;

    DB::insert('auth_tokens', [
        'user_id'      => $uid,
        'selector'     => $selector,
        'token_hash'   => hash('sha256', $validator),
        'expires_at'   => date('Y-m-d H:i:s', $expires),
        'created_at'   => now_str(),
        'last_used_at' => null,
    ]);

    // 清理过期与多余 token：每个账号最多保留 10 个登录设备
    try {
        DB::exec('DELETE FROM auth_tokens WHERE user_id = ? AND expires_at <= ?', [$uid, now_str()]);
        $extra = DB::all('SELECT id FROM auth_tokens WHERE user_id = ? ORDER BY id DESC LIMIT 50 OFFSET 10', [$uid]);
        if ($extra) {
            $ids = array_map(static fn($r) => (int) $r['id'], $extra);
            DB::exec('DELETE FROM auth_tokens WHERE id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')', $ids);
        }
    } catch (Throwable $e) {
        app_log('remember prune failed: ' . $e->getMessage());
    }

    remember_cookie_set($selector . ':' . $validator, $expires);
    persist_session_cookie($expires);
}

/**
 * 用记住登录 Cookie 恢复登录；成功返回用户行并写入 $_SESSION['uid']。
 * 校验通过后有效期滑动顺延 7 天（不换 token，避免多标签并发请求互相踢掉）。
 */
function remember_login(): ?array
{
    $parts = remember_cookie_parts();
    if (!$parts) {
        if (isset($_COOKIE[REMEMBER_COOKIE])) remember_cookie_clear();
        return null;
    }

    try {
        ensure_auth_tokens_schema();
        [$selector, $validator] = $parts;
        $row = DB::one('SELECT * FROM auth_tokens WHERE selector = ? LIMIT 1', [$selector]);
        if (!$row) {
            remember_cookie_clear();
            return null;
        }

        $expiresTs = strtotime((string) $row['expires_at']);
        if ($expiresTs === false || $expiresTs <= time()) {
            DB::exec('DELETE FROM auth_tokens WHERE id = ?', [(int) $row['id']]);
            remember_cookie_clear();
            return null;
        }
        if (!hash_equals((string) $row['token_hash'], hash('sha256', $validator))) {
            // 仅忽略本次并清 Cookie，不删库记录，避免影响其它标签页
            remember_cookie_clear();
            return null;
        }

        $uid = (int) $row['user_id'];
        $u = DB::one('SELECT * FROM users WHERE id = ?', [$uid]);
        if (!$u || $u['status'] !== 'active') {
            remember_forget_all($uid);
            remember_cookie_clear();
            return null;
        }

        $newExpires = time() + REMEMBER_DAYS * 86400;
        DB::exec(
            'UPDATE auth_tokens SET last_used_at = ?, expires_at = ? WHERE id = ?',
            [now_str(), date('Y-m-d H:i:s', $newExpires), (int) $row['id']]
        );
        remember_cookie_set($selector . ':' . $validator, $newExpires);

        if (session_status() === PHP_SESSION_ACTIVE) {
            @session_regenerate_id(true);
            persist_session_cookie($newExpires);
        }
        $_SESSION['uid'] = $uid;
        return $u;
    } catch (Throwable $e) {
        app_log('remember_login failed: ' . $e->getMessage());
        return null;
    }
}

function require_login(): array
{
    $u = current_user();
    if (!$u) fail('请先登录', 401);
    return $u;
}

function is_staff(?array $u): bool
{
    return $u && in_array($u['role'], ['admin', 'moderator'], true);
}

function is_admin(?array $u): bool
{
    return $u && $u['role'] === 'admin';
}

function require_staff(): array
{
    $u = require_login();
    if (!is_staff($u)) fail('权限不足', 403);
    return $u;
}

function require_admin(): array
{
    $u = require_login();
    if (!is_admin($u)) fail('权限不足', 403);
    return $u;
}

function can_manage(?array $u, int $ownerId): bool
{
    return is_staff($u) || ($u && (int) $u['id'] === $ownerId);
}

/** 用户对象（输出给前端，与 Node 版字段一致） */
function public_user(?array $u): ?array
{
    if (!$u) return null;
    return [
        'id'            => (int) $u['id'],
        'username'      => $u['username'],
        'email'         => $u['email'] ?? null,
        'avatar'        => $u['avatar'],
        'bio'           => $u['bio'],
        'signature'     => $u['signature'],
        'role'          => $u['role'],
        'points'        => (int) $u['points'],
        'status'        => $u['status'],
        'topicCount'    => (int) ($u['topic_count'] ?? 0),
        'replyCount'    => (int) ($u['reply_count'] ?? 0),
        'resourceCount' => (int) ($u['resource_count'] ?? 0),
        'createdAt'     => $u['created_at'] ?? null,
        'levelOverride' => (int) ($u['level_override'] ?? 0) ?: null,
        'level'         => level_of($u['points'] ?? 0, $u['level_override'] ?? null),
    ];
}

/** 精简作者信息（列表/详情用） */
function author_brief(?array $u): array
{
    if (!$u) return ['id' => 0, 'username' => '已注销', 'avatar' => null, 'role' => 'user', 'points' => 0, 'signature' => null];
    return [
        'id'        => (int) $u['id'],
        'username'  => $u['username'],
        'avatar'    => $u['avatar'],
        'role'      => $u['role'],
        'points'        => (int) $u['points'],
        'levelOverride' => (int) ($u['level_override'] ?? 0) ?: null,
        'signature'     => $u['signature'] ?? null,
    ];
}

function audit_log(string $action, string $target = '', string $detail = ''): void
{
    $u = current_user();
    try {
        DB::insert('admin_logs', [
            'admin_id'   => (int) ($u['id'] ?? 0),
            'admin_name' => $u['username'] ?? '',
            'action'     => mb_substr($action, 0, 80),
            'target'     => mb_substr($target, 0, 120),
            'detail'     => mb_substr($detail, 0, 500),
            'ip'         => client_ip(),
            'created_at' => now_str(),
        ]);
    } catch (Throwable $t) {
        app_log('audit failed: ' . $t->getMessage());
    }
}

/**
 * 站内通知
 *
 * @param int    $actorId 触发者（0 = 系统）。消息中心靠它显示头像、区分「谁做的」
 * @param bool   $dedupe  同一个人对同一个对象反复操作时，只保留最新一条，别刷屏
 */
function notify(int $userId, string $type, string $title, string $content = '', string $link = '', int $actorId = 0, bool $dedupe = false): void
{
    if ($userId <= 0) return;
    try {
        if ($dedupe && $actorId > 0) {
            DB::exec(
                'DELETE FROM notifications WHERE user_id = ? AND type = ? AND actor_id = ? AND link = ?',
                [$userId, $type, $actorId, mb_substr($link, 0, 255)]
            );
        }
        // 正文保留 [sticker:标识] 原标记，由消息中心前端渲染为表情图
        DB::insert('notifications', [
            'user_id'    => $userId,
            'actor_id'   => $actorId,
            'type'       => $type,
            'title'      => mb_substr($title, 0, 200),
            'content'    => mb_substr($content, 0, 500),
            'link'       => mb_substr($link, 0, 255),
            'is_read'    => 0,
            'created_at' => now_str(),
        ]);
    } catch (Throwable $t) {
        app_log('notify failed: ' . $t->getMessage());
    }
}

/**
 * 解析正文里的 @用户名 并逐个通知。
 * 用户名规则与注册一致（3–20 位字母数字下划线或中文），前面不能是同类字符，避免把邮箱当成提及。
 *
 * @param array  $actor       触发者（含 id / username）
 * @param array  $skipUserIds 已经通过别的方式收到通知的人，避免一件事通知两遍
 * @param string $context     场景名（帖子 / 回复 / 资源 / 资源评论），用于通知标题
 */
function notify_mentions(string $text, array $actor, string $link, array $skipUserIds = [], string $context = '内容'): void
{
    if ($text === '') return;
    if (!preg_match_all('/(?<![a-zA-Z0-9_.])@([a-zA-Z0-9_\x{4e00}-\x{9fa5}]{3,20})/u', $text, $m)) return;

    $names = array_slice(array_values(array_unique($m[1])), 0, 8);   // 一条内容最多提醒 8 人，防刷
    if (!$names) return;

    $actorId = (int) ($actor['id'] ?? 0);
    $skip = array_map('intval', $skipUserIds);
    $skip[] = $actorId;

    try {
        // 大小写不敏感匹配，SQLite/MySQL 行为一致（用户手输 @Devil / @devil 都能命中）
        $lower = array_map(static fn($n) => mb_strtolower($n, 'UTF-8'), $names);
        $in = implode(',', array_fill(0, count($lower), '?'));
        $rows = DB::all("SELECT id, username FROM users WHERE LOWER(username) IN ({$in}) AND status = 'active'", $lower);
    } catch (Throwable $t) {
        app_log('mention lookup failed: ' . $t->getMessage());
        return;
    }

    $brief = mb_substr(trim(preg_replace('/\s+/u', ' ', $text) ?? ''), 0, 60, 'UTF-8');
    $scene = $context !== '' ? '在' . $context . '中 @ 了你' : '@ 了你';

    foreach ($rows as $r) {
        $uid = (int) $r['id'];
        if (in_array($uid, $skip, true)) continue;
        notify($uid, 'mention', $scene, $brief, $link, $actorId, true);
        // 亲自被 @ 的人要不要额外加积分，交给积分体系管；这里只负责把消息送到
    }
}

/** 积分变动（同时写流水） */
function add_points(int $userId, int $amount, string $reason, bool $force = false): void
{
    if ($userId <= 0 || $amount === 0) return;

    // 积分体系关闭后不再发放；$force 用于后台调分等不受开关影响的操作
    if (!$force && !Settings::bool('points.enabled', true)) return;
    try {
        // CASE 为标准 SQL，MySQL / SQLite 均支持
        DB::exec('UPDATE users SET points = CASE WHEN points + ? < 0 THEN 0 ELSE points + ? END WHERE id = ?',
            [$amount, $amount, $userId]);
        $balance = (int) DB::val('SELECT points FROM users WHERE id = ?', [$userId]);
        DB::insert('point_logs', [
            'user_id'    => $userId,
            'amount'     => $amount,
            'balance'    => $balance,
            'reason'     => mb_substr($reason, 0, 200),
            'created_at' => now_str(),
        ]);
    } catch (Throwable $t) {
        app_log('add_points failed: ' . $t->getMessage());
    }
}

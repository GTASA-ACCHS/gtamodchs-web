<?php
/**
 * 会话与权限
 */

function session_boot(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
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

function login_user(int $uid): void
{
    session_regenerate_id(true);
    $_SESSION['uid'] = $uid;
    DB::exec('UPDATE users SET last_login_at = ? WHERE id = ?', [now_str(), $uid]);
}

function logout_user(): void
{
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $p = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $p['path'], $p['domain'], $p['secure'], $p['httponly']);
    }
    @session_destroy();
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
        'level'         => level_of($u['points'] ?? 0),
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
        'points'    => (int) $u['points'],
        'signature' => $u['signature'] ?? null,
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

<?php
/**
 * 用户：资料 / 通知 / 积分 / 收藏
 */
class UserController
{
    public static function profile(array $u, ?array $viewer): array
    {
        $uid = (int) $u['id'];
        $checkinDays = (int) DB::val('SELECT COUNT(*) FROM checkins WHERE user_id = ?', [$uid]);
        $likesReceived = (int) DB::val(
            'SELECT (SELECT COALESCE(SUM(like_count),0) FROM resources WHERE user_id = ?)
                  + (SELECT COALESCE(SUM(like_count),0) FROM topics WHERE user_id = ?)',
            [$uid, $uid]
        );
        $downloads = (int) DB::val('SELECT COUNT(*) FROM downloads WHERE user_id = ?', [$uid]);
        $isMe = $viewer && (int) $viewer['id'] === $uid;
        $isAdmin = $viewer && $viewer['role'] === 'admin';

        // 所属组织：个人主页上「组织身份」与个人身份的区别所在
        // 组织表未就绪（老库迁移失败）时直接跳过，个人主页仍能打开
        $orgRows = !Orgs::ready() ? [] : DB::all(
            "SELECT o.slug, o.name, o.avatar, o.color, o.kind, m.role, m.title
             FROM org_members m JOIN orgs o ON o.id = m.org_id
             WHERE m.user_id = ? AND m.status = 'active' AND o.status = 'active'
             ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, o.id ASC
             LIMIT 8",
            [$uid]
        );
        $orgs = [];
        foreach ($orgRows as $o) {
            $orgs[] = [
                'slug'      => $o['slug'],
                'name'      => $o['name'],
                'avatar'    => $o['avatar'],
                'color'     => $o['color'] ?: '#7c5cff',
                'kindLabel' => Orgs::kindLabel((string) $o['kind']),
                'role'      => $o['role'],
                'roleLabel' => Orgs::roleLabel((string) $o['role']),
                'title'     => $o['title'],
            ];
        }

        [$followers, $followingCount] = Messages::followCounts($uid);

        $out = [
            'id'            => $uid,
            'username'      => $u['username'],
            'avatar'        => $u['avatar'],
            'bio'           => $u['bio'],
            'signature'     => $u['signature'],
            'role'          => $u['role'],
            'points'        => (int) $u['points'],
            'levelOverride' => (int) ($u['level_override'] ?? 0) ?: null,
            'level'         => level_of($u['points'], $u['level_override'] ?? null),
            'topicCount'    => (int) $u['topic_count'],
            'replyCount'    => (int) $u['reply_count'],
            'resourceCount' => (int) $u['resource_count'],
            'createdAt'     => $u['created_at'],
            'checkinDays'   => $checkinDays,
            'likesReceived' => $likesReceived,
            'downloadCount' => $downloads,
            'orgs'          => $orgs,
            'followers'     => $followers,
            'followingCount' => $followingCount,
            'isFollowing'   => ($viewer && (int) $viewer['id'] !== $uid)
                ? Messages::isFollowing((int) $viewer['id'], $uid)
                : false,
            'isMe'          => $isMe,
        ];
        if ($isMe || $isAdmin) $out['email'] = $u['email'];
        return $out;
    }

    public static function me(array $p): void
    {
        $u = require_login();
        json_out(['user' => self::profile($u, $u)]);
    }

    public static function updateMe(array $p): void
    {
        $u = require_login();
        $data = [];
        if (inp('bio') !== null) $data['bio'] = s_inp('bio', 200);
        if (inp('signature') !== null) $data['signature'] = s_inp('signature', 100);
        if (!$data) fail('没有需要更新的内容');
        DB::update('users', $data, 'id = ?', [(int) $u['id']]);
        json_out(['ok' => true]);
    }

    public static function avatar(array $p): void
    {
        $u = require_login();
        if (empty($_FILES['avatar']) || ($_FILES['avatar']['error'] ?? 0) !== UPLOAD_ERR_OK) {
            fail('请选择头像图片');
        }
        $f = $_FILES['avatar'];
        if ($f['size'] > 60 * 1024 * 1024) fail('头像不能超过 60MB');
        $ext = safe_ext($f['name']);
        if (!in_array($ext, ResourceController::IMAGE_EXT, true)) fail('头像仅支持 PNG / JPG / WEBP / GIF');

        $dir = upload_dir('avatars');
        $name = random_name() . '.' . $ext;
        if (!@move_uploaded_file($f['tmp_name'], $dir . '/' . $name)) fail('头像保存失败，请检查 uploads 目录权限', 500);

        $old = $u['avatar'];
        DB::update('users', ['avatar' => 'avatars/' . $name], 'id = ?', [(int) $u['id']]);
        if ($old && str_starts_with($old, 'avatars/')) {
            $abs = ROOT . '/uploads/' . $old;
            if (is_file($abs)) @unlink($abs);
        }
        json_out(['avatar' => 'avatars/' . $name]);
    }

    public static function password(array $p): void
    {
        $u = require_login();
        $oldPwd = (string) inp('oldPassword', '');
        $newPwd = (string) inp('newPassword', '');
        if (!password_verify($oldPwd, $u['password'])) fail('原密码不正确');
        if (strlen($newPwd) < 8 || !preg_match('/[a-zA-Z]/', $newPwd) || !preg_match('/\d/', $newPwd)) {
            fail('新密码需 8 位以上且含字母与数字');
        }
        DB::update('users', ['password' => password_hash($newPwd, PASSWORD_BCRYPT)], 'id = ?', [(int) $u['id']]);
        // 改密后作废全部「记住登录」，其它设备下次需重新登录
        remember_forget_all((int) $u['id']);
        json_out(['ok' => true]);
    }

    public static function notifications(array $p): void
    {
        $u = require_login();
        [$page, $size, $offset] = page_params(20, 60);
        $uid = (int) $u['id'];
        $total = (int) DB::val('SELECT COUNT(*) FROM notifications WHERE user_id = ?', [$uid]);
        $rows = DB::all(
            'SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ' . (int) $size . ' OFFSET ' . (int) $offset,
            [$uid]
        );
        $items = [];
        foreach ($rows as $n) {
            $items[] = [
                'id'        => (int) $n['id'],
                'type'      => $n['type'],
                'title'     => $n['title'],
                'content'   => $n['content'],
                'link'      => $n['link'],
                'read'      => (bool) $n['is_read'],
                'createdAt' => $n['created_at'],
            ];
        }
        json_out(['items' => $items, 'total' => $total, 'page' => $page, 'pageSize' => $size, 'pages' => max(1, (int) ceil($total / $size))]);
    }

    public static function readNotifications(array $p): void
    {
        $u = require_login();
        $id = i_inp('id', 0);
        if ($id) {
            DB::exec('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [$id, (int) $u['id']]);
        } else {
            DB::exec('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [(int) $u['id']]);
        }
        json_out(['ok' => true]);
    }

    /* ---------------- 消息中心 ---------------- */

    /**
     * 消息列表。box 决定左侧栏的哪一栏，unread=1 时只看未读。
     * 一次请求同时带回六个箱子的未读数，省得前端再发一轮。
     */
    public static function messages(array $p): void
    {
        $u = require_login();
        $uid = (int) $u['id'];
        [$page, $size, $offset] = page_params(20, 60);
        $box = Messages::box($_GET['box'] ?? null);
        $unreadOnly = !empty($_GET['unread']);

        $total = Messages::total($uid, $box, $unreadOnly);

        $boxes = [];
        foreach (Messages::BOXES as $key => $label) {
            $boxes[] = ['key' => $key, 'label' => $label, 'icon' => Messages::ICONS[$key] ?? 'bell'];
        }

        json_out([
            'items'    => Messages::rows($uid, $box, $size, $offset, $unreadOnly),
            'total'    => $total,
            'page'     => $page,
            'pageSize' => $size,
            'pages'    => max(1, (int) ceil($total / $size)),
            'box'      => $box,
            'boxes'    => $boxes,
            'unread'   => Messages::unread($uid),
        ]);
    }

    /** 标记已读：{id} 单条；{box} 整箱；都不传就是全部 */
    public static function readMessages(array $p): void
    {
        $u = require_login();
        $uid = (int) $u['id'];
        $id = i_inp('id', 0);
        $box = Messages::box(inp('box') !== null ? (string) inp('box') : 'all');

        $n = Messages::markRead($uid, $id, $box);
        json_out(['ok' => true, 'changed' => $n, 'unread' => Messages::unread($uid)]);
    }

    /* ---------------- 关注 ---------------- */

    /**
     * @ 提及补全：按用户名搜索可提及的活跃用户（仅登录用户，限频防枚举）
     * 返回前缀/精确命中优先，最多 8 条
     */
    public static function search(array $p): void
    {
        require_installed();
        $me = require_login();
        $uid = (int) $me['id'];
        if (!RateLimit::hit("mention:{$uid}", 60, 'minute')) fail('搜索太频繁，请稍后再试', 429);

        $q = trim(s_inp('q', 32));
        $q = trim(ltrim($q, '@'));
        if (mb_strlen($q, 'UTF-8') > 32) $q = mb_substr($q, 0, 32, 'UTF-8');

        if ($q === '') {
            // 刚输入 @ 还没输前缀：先给最近登录 / 新注册的活跃用户候选
            $rows = DB::all(
                "SELECT id, username, avatar, role FROM users
                 WHERE id <> ? AND COALESCE(status, 'active') = 'active'
                 ORDER BY CASE WHEN last_login_at IS NULL THEN 1 ELSE 0 END, last_login_at DESC, id DESC
                 LIMIT 8",
                [$uid]
            );
        } else {
            // 用 ! 做 LIKE 转义符（SQLite / MySQL 都支持 ESCAPE），避免用户名里的 _ % 被当通配符
            $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $q);
            $like = '%' . $escaped . '%';
            $prefix = $escaped . '%';

            $rows = DB::all(
                "SELECT id, username, avatar, role FROM users
                 WHERE id <> ? AND COALESCE(status, 'active') = 'active'
                   AND LOWER(username) LIKE LOWER(?) ESCAPE '!'
                 ORDER BY CASE
                     WHEN LOWER(username) = LOWER(?) THEN 0
                     WHEN LOWER(username) LIKE LOWER(?) ESCAPE '!' THEN 1
                     ELSE 2
                 END, username ASC
                 LIMIT 8",
                [$uid, $like, $q, $prefix]
            );
        }

        $items = [];
        foreach ($rows as $r) {
            $items[] = [
                'id'       => (int) $r['id'],
                'username' => (string) $r['username'],
                'avatar'   => $r['avatar'] ? (string) $r['avatar'] : null,
                'role'     => (string) ($r['role'] ?: 'user'),
            ];
        }
        json_out(['items' => $items]);
    }

    /**
     * 关注（POST）/ 取关（DELETE）。
     * 做成幂等而不是"切换"：双击、网络重试都不会把状态点反。
     */
    public static function follow(array $p): void
    {
        $me = require_login();
        $target = self::targetUser((string) ($p['username'] ?? ''));
        $uid = (int) $me['id'];
        $tid = (int) $target['id'];
        $want = ($_SERVER['REQUEST_METHOD'] ?? 'POST') !== 'DELETE';

        if ($uid === $tid) fail('不能关注自己');
        if (($target['status'] ?? 'active') !== 'active') fail('该账号当前不可关注', 403);

        $exists = (bool) DB::val('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?', [$uid, $tid]);

        if ($want && !$exists) {
            DB::insert('follows', [
                'follower_id' => $uid,
                'followee_id' => $tid,
                'created_at'  => now_str(),
            ]);
            // 同一个人反复关注不该刷出一串消息
            notify($tid, 'follow', '关注了你', '', '/user.html?u=' . urlencode($me['username']), $uid, true);
        } elseif (!$want && $exists) {
            DB::exec('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?', [$uid, $tid]);
        }

        [$followers, $followingCount] = Messages::followCounts($tid);
        json_out([
            'ok'             => true,
            'type'           => 'user',
            'following'      => $want,
            'followers'      => $followers,
            'followingCount' => $followingCount,
        ]);
    }

    /** 粉丝列表 */
    public static function followers(array $p): void
    {
        require_installed();
        $target = self::targetUser((string) ($p['username'] ?? ''));
        [$page, $size, $offset] = page_params(24, 60);
        $uid = (int) $target['id'];
        $total = Messages::followTotal($uid, 'followers');
        json_out([
            'items' => Messages::followList($uid, 'followers', $size, $offset),
            'total' => $total, 'page' => $page, 'pageSize' => $size,
            'pages' => max(1, (int) ceil($total / $size)),
        ]);
    }

    /** 关注列表 */
    public static function following(array $p): void
    {
        require_installed();
        $target = self::targetUser((string) ($p['username'] ?? ''));
        [$page, $size, $offset] = page_params(24, 60);
        $uid = (int) $target['id'];
        $total = Messages::followTotal($uid, 'following');
        json_out([
            'items' => Messages::followList($uid, 'following', $size, $offset),
            'total' => $total, 'page' => $page, 'pageSize' => $size,
            'pages' => max(1, (int) ceil($total / $size)),
        ]);
    }

    private static function targetUser(string $name): array
    {
        $name = trim($name);
        if ($name === '') fail('缺少用户名');
        $row = DB::one('SELECT id, username, status FROM users WHERE username = ?', [$name]);
        if (!$row) fail('用户不存在', 404);
        return $row;
    }

    public static function points(array $p): void
    {
        $u = require_login();
        [$page, $size, $offset] = page_params(20, 60);
        $uid = (int) $u['id'];
        $total = (int) DB::val('SELECT COUNT(*) FROM point_logs WHERE user_id = ?', [$uid]);
        $rows = DB::all(
            'SELECT * FROM point_logs WHERE user_id = ? ORDER BY id DESC LIMIT ' . (int) $size . ' OFFSET ' . (int) $offset,
            [$uid]
        );
        $items = [];
        foreach ($rows as $r) {
            $items[] = [
                'id' => (int) $r['id'], 'amount' => (int) $r['amount'], 'balance' => (int) $r['balance'],
                'reason' => $r['reason'], 'createdAt' => $r['created_at'],
            ];
        }
        json_out([
            'balance' => (int) DB::val('SELECT points FROM users WHERE id = ?', [$uid]),
            'items' => $items, 'total' => $total, 'page' => $page, 'pageSize' => $size,
            'pages' => max(1, (int) ceil($total / $size)),
        ]);
    }

    public static function favorites(array $p): void
    {
        $u = require_login();
        [$page, $size, $offset] = page_params(12, 60);
        $uid = (int) $u['id'];

        // type=topic：收藏的帖子；默认：收藏的资源
        if (s_inp('type', 10) === 'topic') {
            ForumController::ensureTopicFavorites();
            $total = (int) DB::val(
                "SELECT COUNT(*) FROM topic_favorites f JOIN topics t ON t.id = f.topic_id WHERE f.user_id = ? AND t.status = 'published'",
                [$uid]
            );
            $rows = DB::all(
                "SELECT t.*, b.name AS board_name, b.slug AS board_slug, b.icon AS board_icon, b.color AS board_color,
                        u.username AS author_username, u.avatar AS author_avatar, f.created_at AS fav_at
                 FROM topic_favorites f
                 JOIN topics t ON t.id = f.topic_id
                 LEFT JOIN boards b ON b.id = t.board_id
                 LEFT JOIN users u ON u.id = t.user_id
                 WHERE f.user_id = ? AND t.status = 'published'
                 ORDER BY f.created_at DESC LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
                [$uid]
            );
            $items = [];
            foreach ($rows as $t) {
                $items[] = [
                    'id'          => (int) $t['id'],
                    'title'       => $t['title'],
                    'excerpt'     => plain_text($t['content'], 120),
                    'views'       => (int) $t['views'],
                    'likes'       => (int) $t['like_count'],
                    'replies'     => (int) $t['reply_count'],
                    'createdAt'   => $t['created_at'],
                    'favoritedAt' => $t['fav_at'],
                    'board'       => [
                        'id'    => (int) $t['board_id'],
                        'name'  => $t['board_name'] ?? '',
                        'slug'  => $t['board_slug'] ?? '',
                        'icon'  => $t['board_icon'] ?? 'chat',
                        'color' => $t['board_color'] ?? '#22d3ee',
                    ],
                    'author'      => ['username' => $t['author_username'] ?? '已注销', 'avatar' => $t['author_avatar'] ?? null],
                ];
            }
            json_out(['items' => $items, 'total' => $total, 'page' => $page, 'pageSize' => $size, 'pages' => max(1, (int) ceil($total / $size))]);
        }

        $total = (int) DB::val(
            "SELECT COUNT(*) FROM favorites f JOIN resources r ON r.id = f.resource_id WHERE f.user_id = ? AND r.status = 'approved'",
            [$uid]
        );
        $rows = DB::all(
            "SELECT r.*, c.name AS cat_name, c.icon AS cat_icon, c.slug AS cat_slug, c.color AS cat_color,
                    u.username AS author_name, u.avatar AS author_avatar, f.created_at AS fav_at
             FROM favorites f
             JOIN resources r ON r.id = f.resource_id
             JOIN resource_categories c ON c.id = r.category_id
             LEFT JOIN users u ON u.id = r.user_id
             WHERE f.user_id = ? AND r.status = 'approved'
             ORDER BY f.created_at DESC LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            [$uid]
        );
        $items = [];
        foreach ($rows as $r) {
            $items[] = [
                'id'       => (int) $r['id'],
                'title'    => $r['title'],
                'summary'  => $r['summary'],
                'points'   => (int) $r['points'],
                'downloads' => (int) $r['download_count'],
                'rating'   => (int) $r['rating_count'] > 0 ? round((int) $r['rating_sum'] / (int) $r['rating_count'], 1) : 0,
                'category' => ['name' => $r['cat_name'], 'icon' => $r['cat_icon'], 'slug' => $r['cat_slug'], 'color' => $r['cat_color']],
                'author'   => ['username' => $r['author_name'] ?? '已注销', 'avatar' => $r['author_avatar'] ?? null],
                'favoritedAt' => $r['fav_at'],
                'createdAt'   => $r['created_at'],
            ];
        }
        json_out(['items' => $items, 'total' => $total, 'page' => $page, 'pageSize' => $size, 'pages' => max(1, (int) ceil($total / $size))]);
    }

    public static function myResources(array $p): void
    {
        $u = require_login();
        [$page, $size, $offset] = page_params(12, 60);
        $uid = (int) $u['id'];
        $total = (int) DB::val('SELECT COUNT(*) FROM resources WHERE user_id = ?', [$uid]);
        $orgCols = Orgs::orgCols();
        $orgJoin = Orgs::join('r');
        $rows = DB::all(
            "SELECT r.*, c.name AS cat_name, c.icon AS cat_icon, {$orgCols}
             FROM resources r JOIN resource_categories c ON c.id = r.category_id
             {$orgJoin}
             WHERE r.user_id = ? ORDER BY r.id DESC LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            [$uid]
        );
        $items = [];
        foreach ($rows as $r) {
            $items[] = [
                'id' => (int) $r['id'], 'title' => $r['title'], 'summary' => $r['summary'],
                'status' => $r['status'], 'points' => (int) $r['points'],
                'downloads' => (int) $r['download_count'], 'views' => (int) $r['view_count'],
                'rejectReason' => $r['reject_reason'],
                'category' => ['name' => $r['cat_name'], 'icon' => $r['cat_icon']],
                'org' => empty($r['org_name']) ? null : ['name' => $r['org_name'], 'slug' => $r['org_slug']],
                'createdAt' => $r['created_at'],
            ];
        }
        json_out(['items' => $items, 'total' => $total, 'page' => $page, 'pageSize' => $size, 'pages' => max(1, (int) ceil($total / $size))]);
    }

    public static function myDownloads(array $p): void
    {
        $u = require_login();
        [$page, $size, $offset] = page_params(12, 60);
        $uid = (int) $u['id'];
        $total = (int) DB::val('SELECT COUNT(*) FROM downloads WHERE user_id = ?', [$uid]);
        $rows = DB::all(
            "SELECT d.*, r.title, r.points, u.username AS author
             FROM downloads d
             JOIN resources r ON r.id = d.resource_id
             LEFT JOIN users u ON u.id = r.user_id
             WHERE d.user_id = ? ORDER BY d.id DESC LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            [$uid]
        );
        $items = [];
        foreach ($rows as $d) {
            $items[] = [
                'id' => (int) $d['id'], 'resourceId' => (int) $d['resource_id'],
                'title' => $d['title'], 'author' => $d['author'] ?? '已注销',
                'points' => (int) $d['points'], 'createdAt' => $d['created_at'],
            ];
        }
        json_out(['items' => $items, 'total' => $total, 'page' => $page, 'pageSize' => $size, 'pages' => max(1, (int) ceil($total / $size))]);
    }

    /** 他人主页 */
    public static function show(array $p): void
    {
        require_installed();
        $name = $p['username'] ?? '';
        $u = DB::one("SELECT * FROM users WHERE username = ? AND status = 'active'", [$name]);
        if (!$u) fail('用户不存在', 404);
        json_out(['user' => self::profile($u, current_user())]);
    }

    public static function userResources(array $p): void
    {
        require_installed();
        $name = $p['username'] ?? '';
        $u = DB::one('SELECT id FROM users WHERE username = ?', [$name]);
        if (!$u) fail('用户不存在', 404);
        [$page, $size, $offset] = page_params(12, 60);
        $uid = (int) $u['id'];

        $total = (int) DB::val("SELECT COUNT(*) FROM resources WHERE user_id = ? AND status = 'approved'", [$uid]);
        $rows = DB::all(
            "SELECT r.*, c.name AS cat_name, c.icon AS cat_icon, c.color AS cat_color, c.slug AS cat_slug
             FROM resources r JOIN resource_categories c ON c.id = r.category_id
             WHERE r.user_id = ? AND r.status = 'approved'
             ORDER BY r.created_at DESC LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            [$uid]
        );
        $items = [];
        foreach ($rows as $r) {
            $items[] = [
                'id' => (int) $r['id'], 'title' => $r['title'], 'summary' => $r['summary'],
                'points' => (int) $r['points'], 'downloads' => (int) $r['download_count'],
                'rating' => (int) $r['rating_count'] > 0 ? round((int) $r['rating_sum'] / (int) $r['rating_count'], 1) : 0,
                'tags' => $r['tags'] ? array_map('trim', explode(',', $r['tags'])) : [],
                'category' => ['name' => $r['cat_name'], 'icon' => $r['cat_icon'], 'color' => $r['cat_color'], 'slug' => $r['cat_slug']],
                'author' => ['username' => $name],
                'createdAt' => $r['created_at'],
            ];
        }
        json_out(['items' => $items, 'total' => $total, 'page' => $page, 'pageSize' => $size, 'pages' => max(1, (int) ceil($total / $size))]);
    }

    public static function userTopics(array $p): void
    {
        require_installed();
        $name = $p['username'] ?? '';
        $u = DB::one('SELECT id FROM users WHERE username = ?', [$name]);
        if (!$u) fail('用户不存在', 404);
        [$page, $size, $offset] = page_params(15, 60);
        $uid = (int) $u['id'];

        $total = (int) DB::val("SELECT COUNT(*) FROM topics WHERE user_id = ? AND status = 'published'", [$uid]);
        $rows = DB::all(
            "SELECT t.*, b.name AS board_name, b.slug AS board_slug, b.icon AS board_icon
             FROM topics t JOIN boards b ON b.id = t.board_id
             WHERE t.user_id = ? AND t.status = 'published'
             ORDER BY COALESCE(t.last_reply_at, t.created_at) DESC LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            [$uid]
        );
        $items = [];
        foreach ($rows as $t) {
            $items[] = [
                'id' => (int) $t['id'], 'title' => $t['title'], 'views' => (int) $t['views'],
                'replies' => (int) $t['reply_count'], 'likes' => (int) $t['like_count'],
                'board' => ['name' => $t['board_name'], 'slug' => $t['board_slug'], 'icon' => $t['board_icon']],
                'createdAt' => $t['created_at'], 'lastReplyAt' => $t['last_reply_at'] ?: $t['created_at'],
            ];
        }
        json_out(['items' => $items, 'total' => $total, 'page' => $page, 'pageSize' => $size, 'pages' => max(1, (int) ceil($total / $size))]);
    }
}

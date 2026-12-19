<?php
/**
 * 管理后台：概览 / 用户 / 资源审核 / 帖子 / 分类板块 / 公告 / 日志
 */
class AdminController
{
    /* ---------------- 概览 ---------------- */
    public static function stats(array $p): void
    {
        require_staff();
        $todayStart = date('Y-m-d 00:00:00');
        $pendingReports = 0;
        try {
            ReportController::ensureSchema();
            $pendingReports = (int) DB::val("SELECT COUNT(*) FROM reports WHERE status = 'pending'");
        } catch (Throwable $e) {}

        $totals = [
            'users'            => (int) DB::val('SELECT COUNT(*) FROM users'),
            'usersToday'       => (int) DB::val('SELECT COUNT(*) FROM users WHERE created_at >= ?', [$todayStart]),
            'resources'        => (int) DB::val("SELECT COUNT(*) FROM resources WHERE status = 'approved'"),
            'pendingResources' => (int) DB::val("SELECT COUNT(*) FROM resources WHERE status = 'pending'"),
            'topics'           => (int) DB::val("SELECT COUNT(*) FROM topics WHERE status = 'published'"),
            'replies'          => (int) DB::val("SELECT COUNT(*) FROM replies WHERE status = 'visible'"),
            'downloads'        => (int) DB::val('SELECT COUNT(*) FROM downloads'),
            'downloadTotal'    => (int) DB::val('SELECT COALESCE(SUM(download_count), 0) FROM resources'),
            'pointsIssued'     => (int) DB::val('SELECT COALESCE(SUM(amount), 0) FROM point_logs WHERE amount > 0'),
            'bannedUsers'      => (int) DB::val("SELECT COUNT(*) FROM users WHERE status = 'banned'"),
            'pendingReports'   => $pendingReports,
        ];

        $days = [];
        for ($i = 6; $i >= 0; $i--) {
            $key = date('Y-m-d', strtotime("-{$i} days"));
            $start = $key . ' 00:00:00';
            $end = date('Y-m-d 00:00:00', strtotime("-{$i} days +1 day"));
            $days[] = [
                'day'       => substr($key, 5),
                'users'     => (int) DB::val('SELECT COUNT(*) FROM users WHERE created_at >= ? AND created_at < ?', [$start, $end]),
                'downloads' => (int) DB::val('SELECT COUNT(*) FROM downloads WHERE created_at >= ? AND created_at < ?', [$start, $end]),
                'topics'    => (int) DB::val('SELECT COUNT(*) FROM topics WHERE created_at >= ? AND created_at < ?', [$start, $end]),
            ];
        }

        $cats = DB::all(
            "SELECT c.name, c.icon, c.color, COUNT(r.id) AS cnt
             FROM resource_categories c
             LEFT JOIN resources r ON r.category_id = c.id AND r.status = 'approved'
             GROUP BY c.id, c.name, c.icon, c.color
             ORDER BY c.sort ASC, c.id ASC"
        );
        $categories = [];
        foreach ($cats as $c) $categories[] = ['name' => $c['name'], 'icon' => $c['icon'], 'color' => $c['color'], 'c' => (int) $c['cnt']];

        $recentUsers = DB::all('SELECT id, username, avatar, role, points, status, created_at FROM users ORDER BY id DESC LIMIT 6');

        $pendingList = DB::all(
            "SELECT r.id, r.title, r.points, r.created_at, u.username
             FROM resources r LEFT JOIN users u ON u.id = r.user_id
             WHERE r.status = 'pending' ORDER BY r.id DESC LIMIT 6"
        );

        json_out([
            'totals'      => $totals,
            'days'        => $days,
            'categories'  => $categories,
            'recentUsers' => $recentUsers,
            'pendingList' => $pendingList,
            'today'       => today_str(),
        ]);
    }

    /* ---------------- 运营看板 ---------------- */
    /**
     * 运营数据看板：按天趋势（浏览/下载/新增用户/帖子/回复/资源）、环比、热门排行
     * GET admin/analytics?days=7|30|90
     */
    public static function analytics(array $p): void
    {
        require_staff();
        $days = (int) i_inp('days', 7);
        if (!in_array($days, [7, 30, 90], true)) $days = 7;

        $today = date('Y-m-d');
        $start = date('Y-m-d', strtotime('-' . ($days - 1) . ' days'));
        $startTs = $start . ' 00:00:00';
        $endTs = date('Y-m-d 00:00:00', strtotime('+1 day'));

        // 上一周期（等长，用于环比）
        $prevStart = date('Y-m-d', strtotime($start . ' -' . $days . ' days'));
        $prevStartTs = $prevStart . ' 00:00:00';
        $prevEndTs = $startTs;

        ViewStats::ensureTable();

        // 逐天桶
        $series = [];
        for ($t = strtotime($start); $t <= strtotime($today); $t += 86400) {
            $d = date('Y-m-d', $t);
            $series[$d] = [
                'day'       => substr($d, 5),
                'date'      => $d,
                'views'     => 0,
                'visitors'  => 0,
                'downloads' => 0,
                'users'     => 0,
                'topics'    => 0,
                'replies'   => 0,
                'resources' => 0,
            ];
        }
        $fill = function (array $rows, string $col) use (&$series) {
            foreach ($rows as $r) {
                $d = (string) ($r['day'] ?? '');
                if (isset($series[$d])) $series[$d][$col] = (int) ($r['c'] ?? 0);
            }
        };

        // 浏览（view_stats 已按 访客+内容+天 去重）
        $vrows = DB::all(
            'SELECT day, COUNT(*) AS c, COUNT(DISTINCT visitor) AS uv FROM view_stats WHERE day >= ? AND day <= ? GROUP BY day',
            [$start, $today]
        );
        foreach ($vrows as $r) {
            $d = (string) ($r['day'] ?? '');
            if (!isset($series[$d])) continue;
            $series[$d]['views'] = (int) ($r['c'] ?? 0);
            $series[$d]['visitors'] = (int) ($r['uv'] ?? 0);
        }

        $fill(DB::all('SELECT DATE(created_at) AS day, COUNT(*) AS c FROM downloads WHERE created_at >= ? AND created_at < ? GROUP BY DATE(created_at)', [$startTs, $endTs]), 'downloads');
        $fill(DB::all('SELECT DATE(created_at) AS day, COUNT(*) AS c FROM users WHERE created_at >= ? AND created_at < ? GROUP BY DATE(created_at)', [$startTs, $endTs]), 'users');
        $fill(DB::all('SELECT DATE(created_at) AS day, COUNT(*) AS c FROM topics WHERE created_at >= ? AND created_at < ? GROUP BY DATE(created_at)', [$startTs, $endTs]), 'topics');
        $fill(DB::all("SELECT DATE(created_at) AS day, COUNT(*) AS c FROM replies WHERE status = 'visible' AND created_at >= ? AND created_at < ? GROUP BY DATE(created_at)", [$startTs, $endTs]), 'replies');
        $fill(DB::all('SELECT DATE(created_at) AS day, COUNT(*) AS c FROM resources WHERE created_at >= ? AND created_at < ? GROUP BY DATE(created_at)', [$startTs, $endTs]), 'resources');

        $sum = function (string $col) use ($series): int {
            $s = 0;
            foreach ($series as $d) $s += (int) $d[$col];
            return $s;
        };
        $rangeVisitors = (int) DB::val('SELECT COUNT(DISTINCT visitor) FROM view_stats WHERE day >= ? AND day <= ?', [$start, $today]);

        $totals = [
            'views'     => $sum('views'),
            'visitors'  => $rangeVisitors,
            'downloads' => $sum('downloads'),
            'users'     => $sum('users'),
            'topics'    => $sum('topics'),
            'replies'   => $sum('replies'),
            'resources' => $sum('resources'),
        ];

        $prev = [
            'views'     => (int) DB::val('SELECT COUNT(*) FROM view_stats WHERE day >= ? AND day < ?', [$prevStart, $start]),
            'visitors'  => (int) DB::val('SELECT COUNT(DISTINCT visitor) FROM view_stats WHERE day >= ? AND day < ?', [$prevStart, $start]),
            'downloads' => (int) DB::val('SELECT COUNT(*) FROM downloads WHERE created_at >= ? AND created_at < ?', [$prevStartTs, $prevEndTs]),
            'users'     => (int) DB::val('SELECT COUNT(*) FROM users WHERE created_at >= ? AND created_at < ?', [$prevStartTs, $prevEndTs]),
            'topics'    => (int) DB::val('SELECT COUNT(*) FROM topics WHERE created_at >= ? AND created_at < ?', [$prevStartTs, $prevEndTs]),
            'replies'   => (int) DB::val("SELECT COUNT(*) FROM replies WHERE status = 'visible' AND created_at >= ? AND created_at < ?", [$prevStartTs, $prevEndTs]),
            'resources' => (int) DB::val('SELECT COUNT(*) FROM resources WHERE created_at >= ? AND created_at < ?', [$prevStartTs, $prevEndTs]),
        ];

        // 热门资源 TOP 10（期间浏览量）
        $topResources = [];
        $tRows = DB::all(
            "SELECT v.target_id AS id, COUNT(*) AS views
             FROM view_stats v
             WHERE v.target_type = 'resource' AND v.day >= ? AND v.day <= ?
             GROUP BY v.target_id ORDER BY views DESC LIMIT 10",
            [$start, $today]
        );
        if ($tRows) {
            $ids = array_map(fn($r) => (int) $r['id'], $tRows);
            $in = implode(',', array_fill(0, count($ids), '?'));
            $info = DB::all(
                "SELECT r.id, r.title, r.download_count, u.username AS author
                 FROM resources r LEFT JOIN users u ON u.id = r.user_id WHERE r.id IN ($in)",
                $ids
            );
            $byId = [];
            foreach ($info as $x) $byId[(int) $x['id']] = $x;
            foreach ($tRows as $r) {
                $x = $byId[(int) $r['id']] ?? null;
                if (!$x) continue;
                $topResources[] = [
                    'id'        => (int) $x['id'],
                    'title'     => (string) $x['title'],
                    'views'     => (int) $r['views'],
                    'downloads' => (int) ($x['download_count'] ?? 0),
                    'author'    => (string) ($x['author'] ?? '已注销'),
                ];
            }
        }

        // 热门帖子 TOP 10（期间浏览量）
        $topTopics = [];
        $pRows = DB::all(
            "SELECT v.target_id AS id, COUNT(*) AS views
             FROM view_stats v
             WHERE v.target_type = 'topic' AND v.day >= ? AND v.day <= ?
             GROUP BY v.target_id ORDER BY views DESC LIMIT 10",
            [$start, $today]
        );
        if ($pRows) {
            $ids = array_map(fn($r) => (int) $r['id'], $pRows);
            $in = implode(',', array_fill(0, count($ids), '?'));
            $info = DB::all(
                "SELECT t.id, t.title, t.views AS total_views, t.reply_count, b.name AS board, u.username AS author
                 FROM topics t
                 LEFT JOIN boards b ON b.id = t.board_id
                 LEFT JOIN users u ON u.id = t.user_id
                 WHERE t.id IN ($in)",
                $ids
            );
            $byId = [];
            foreach ($info as $x) $byId[(int) $x['id']] = $x;
            foreach ($pRows as $r) {
                $x = $byId[(int) $r['id']] ?? null;
                if (!$x) continue;
                $topTopics[] = [
                    'id'      => (int) $x['id'],
                    'title'   => (string) $x['title'],
                    'views'   => (int) $r['views'],
                    'replies' => (int) ($x['reply_count'] ?? 0),
                    'board'   => (string) ($x['board'] ?? ''),
                    'author'  => (string) ($x['author'] ?? '已注销'),
                ];
            }
        }

        // 板块活跃排行（期间：新帖 + 新回复）
        $topicCnt = [];
        foreach (DB::all('SELECT board_id, COUNT(*) AS c FROM topics WHERE created_at >= ? AND created_at < ? GROUP BY board_id', [$startTs, $endTs]) as $r) {
            $topicCnt[(int) $r['board_id']] = (int) $r['c'];
        }
        $replyCnt = [];
        foreach (DB::all("SELECT t.board_id AS board_id, COUNT(*) AS c FROM replies r JOIN topics t ON t.id = r.topic_id WHERE r.status = 'visible' AND r.created_at >= ? AND r.created_at < ? GROUP BY t.board_id", [$startTs, $endTs]) as $r) {
            $replyCnt[(int) $r['board_id']] = (int) $r['c'];
        }
        $topBoards = [];
        foreach (DB::all('SELECT id, name, icon, color FROM boards ORDER BY sort ASC, id ASC') as $b) {
            $bid = (int) $b['id'];
            $tp = $topicCnt[$bid] ?? 0;
            $rp = $replyCnt[$bid] ?? 0;
            if ($tp + $rp <= 0) continue;
            $topBoards[] = [
                'id'       => $bid,
                'name'     => (string) $b['name'],
                'icon'     => (string) $b['icon'],
                'color'    => (string) $b['color'],
                'topics'   => $tp,
                'replies'  => $rp,
                'activity' => $tp + $rp,
            ];
        }
        usort($topBoards, fn($a, $b) => ($b['activity'] <=> $a['activity']) ?: ($a['id'] <=> $b['id']));
        $topBoards = array_slice($topBoards, 0, 8);

        json_out([
            'days'         => $days,
            'range'        => ['start' => $start, 'end' => $today],
            'series'       => array_values($series),
            'totals'       => $totals,
            'prev'         => $prev,
            'topResources' => $topResources,
            'topTopics'    => $topTopics,
            'topBoards'    => $topBoards,
        ]);
    }

    /* ---------------- 用户 ---------------- */
    public static function users(array $p): void
    {
        require_staff();
        [$page, $size, $offset] = page_params(15, 100);
        $q = s_inp('q', 60);
        $role = s_inp('role', 20);
        $status = s_inp('status', 20);
        $sort = s_inp('sort', 20) ?: 'newest';
        $active = s_inp('active', 20);      // 7d / 30d / never
        $registered = s_inp('registered', 20); // 7d / 30d / 90d
        $minPoints = i_inp('minPoints', -1);
        $hasContent = s_inp('hasContent', 10); // resource / topic / none

        $where = ['1 = 1'];
        $params = [];
        if ($q !== '') {
            $where[] = '(username LIKE ? OR email LIKE ? OR id = ?)';
            $like = '%' . $q . '%';
            array_push($params, $like, $like, (int) $q);
        }
        if ($role !== '') { $where[] = 'role = ?'; $params[] = $role; }
        if ($status !== '') { $where[] = 'status = ?'; $params[] = $status; }
        if ($minPoints >= 0) { $where[] = 'points >= ?'; $params[] = $minPoints; }
        if ($active === '7d') { $where[] = "last_login_at >= datetime('now','localtime','-7 days')"; }
        elseif ($active === '30d') { $where[] = "last_login_at >= datetime('now','localtime','-30 days')"; }
        elseif ($active === 'never') { $where[] = 'last_login_at IS NULL'; }
        if ($registered === '7d') { $where[] = "created_at >= datetime('now','localtime','-7 days')"; }
        elseif ($registered === '30d') { $where[] = "created_at >= datetime('now','localtime','-30 days')"; }
        elseif ($registered === '90d') { $where[] = "created_at >= datetime('now','localtime','-90 days')"; }
        if ($hasContent === 'resource') { $where[] = 'resource_count > 0'; }
        elseif ($hasContent === 'topic') { $where[] = 'topic_count > 0'; }
        elseif ($hasContent === 'none') { $where[] = 'resource_count = 0 AND topic_count = 0'; }
        $whereSql = implode(' AND ', $where);

        $orderBy = match ($sort) {
            'oldest'    => 'id ASC',
            'points'    => 'points DESC',
            'resources' => 'resource_count DESC',
            'topics'    => 'topic_count DESC',
            'active'    => 'last_login_at DESC',
            default     => 'id DESC',
        };

        $total = (int) DB::val("SELECT COUNT(*) FROM users WHERE $whereSql", $params);
        $rows = DB::all(
            "SELECT id, username, email, avatar, bio, signature, role, points, level_override, status, ban_reason,
                    topic_count, reply_count, resource_count, created_at, last_login_at
             FROM users WHERE $whereSql ORDER BY $orderBy LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            $params
        );

        $items = [];
        foreach ($rows as $u) {
            $items[] = [
                'id' => (int) $u['id'], 'username' => $u['username'], 'email' => $u['email'],
                'avatar' => $u['avatar'], 'bio' => $u['bio'], 'signature' => $u['signature'],
                'role' => $u['role'], 'points' => (int) $u['points'],
                'status' => $u['status'], 'banReason' => $u['ban_reason'],
                'topicCount' => (int) $u['topic_count'], 'replyCount' => (int) $u['reply_count'],
                'resourceCount' => (int) $u['resource_count'],
                'createdAt' => $u['created_at'], 'lastLoginAt' => $u['last_login_at'],
                'levelOverride' => (int) ($u['level_override'] ?? 0) ?: null,
                'level' => level_of($u['points'], $u['level_override'] ?? null),
            ];
        }
        json_out(['items' => $items, 'total' => $total, 'page' => $page, 'pageSize' => $size, 'pages' => max(1, (int) ceil($total / $size))]);
    }

    /* ---------------- 用户等级 ---------------- */
    /** 等级规则 + 当前手动指定名单（后台编辑页用） */
    public static function levels(array $p): void
    {
        require_admin();

        $map = Levels::overrides();
        $list = [];
        if ($map) {
            $ids = array_keys($map);
            $ph = implode(',', array_fill(0, count($ids), '?'));
            foreach (DB::all("SELECT id, username, points FROM users WHERE id IN ($ph) ORDER BY id DESC", $ids) as $u) {
                $uid = (int) $u['id'];
                $lv = (int) $map[$uid];
                $list[] = [
                    'id' => $uid, 'username' => $u['username'], 'points' => (int) $u['points'],
                    'level' => $lv, 'levelName' => Levels::of(0, $lv)['name'],
                ];
            }
        }
        json_out(['levels' => Levels::config(), 'overrides' => $list]);
    }

    /** 保存等级规则（整表覆盖） */
    public static function saveLevels(array $p): void
    {
        require_admin();
        $raw = inp('levels', []);
        if (!is_array($raw)) fail('参数格式不正确');
        if (count($raw) < 1 || count($raw) > 30) fail('等级数量需在 1 到 30 之间');

        $levels = Levels::setConfig($raw);
        audit_log('levels.save', '', count($levels) . ' 个等级');
        json_out(['ok' => true, 'levels' => $levels]);
    }

    /** 批量指定 / 取消用户等级：level = 0 或空表示按积分自动 */
    public static function setUserLevel(array $p): void
    {
        require_admin();
        $ids = inp('ids', []);
        if (!is_array($ids)) fail('参数格式不正确');
        $ids = array_values(array_unique(array_filter(array_map('intval', $ids), fn($v) => $v > 0)));
        if (!$ids) fail('请先选择用户');
        if (count($ids) > 200) fail('单次最多处理 200 个用户');

        $raw = inp('level', null);
        $lv = ($raw === null || $raw === '' || (int) $raw === 0) ? null : (int) $raw;
        if ($lv !== null) {
            $valid = false;
            foreach (Levels::config() as $l) {
                if ($l['lv'] === $lv) { $valid = true; break; }
            }
            if (!$valid) fail('等级不合法');
        }

        $n = 0;
        foreach ($ids as $uid) {
            if (!DB::val('SELECT 1 FROM users WHERE id = ?', [$uid])) continue;
            Levels::setOverride($uid, $lv);
            $n++;
        }
        audit_log('levels.override', '', $n . ' 人 → ' . ($lv === null ? '按积分自动' : 'Lv' . $lv));
        json_out(['ok' => true, 'affected' => $n]);
    }

    /**
     * 手动添加账号：管理员直接建号
     * 不走注册开关与注册限流，校验规则与前台注册保持一致，初始积分单独记明细
     */
    public static function createUser(array $p): void
    {
        require_admin();

        $username = trim(s_inp('username', 24));
        $email = strtolower(trim(s_inp('email', 120)));
        $password = (string) inp('password', '');
        $role = s_inp('role', 20) ?: 'user';
        $status = s_inp('status', 20) ?: 'active';
        $points = max(0, i_inp('points', 0));
        $bio = s_inp('bio', 200);
        $signature = s_inp('signature', 200);

        if (!preg_match('/^[a-zA-Z0-9_\x{4e00}-\x{9fa5}]{3,20}$/u', $username)) {
            fail('用户名需 3-20 位，仅限中英文、数字、下划线');
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail('邮箱格式不正确');
        if (strlen($password) < 8 || strlen($password) > 64) fail('密码长度需 8-64 位');
        if (!preg_match('/[a-zA-Z]/', $password) || !preg_match('/\d/', $password)) fail('密码需同时包含字母与数字');
        if (!in_array($role, ['user', 'moderator', 'admin'], true)) fail('角色不合法');
        if (!in_array($status, ['active', 'banned'], true)) fail('状态不合法');

        if (DB::val('SELECT 1 FROM users WHERE username = ?', [$username])) fail('用户名已被占用', 409);
        if (DB::val('SELECT 1 FROM users WHERE email = ?', [$email])) fail('邮箱已被占用', 409);

        try {
            $uid = DB::insert('users', [
                'username'   => $username,
                'email'      => $email,
                'password'   => password_hash($password, PASSWORD_BCRYPT),
                'role'       => $role,
                'points'     => 0,
                'status'     => $status,
                'ban_reason' => $status === 'banned' ? '由管理员创建并预先封禁' : null,
                'bio'        => $bio !== '' ? $bio : null,
                'signature'  => $signature !== '' ? $signature : null,
                'created_at' => now_str(),
            ]);
        } catch (Throwable $t) {
            // 唯一索引兜底：并发下先查后插仍可能撞车
            fail('用户名或邮箱已被占用', 409);
        }

        // 初始积分走 add_points，账号的积分明细里能看到来源（$force = true：后台操作不受积分开关影响）
        if ($points > 0) add_points($uid, $points, '管理员创建账号时设置', true);

        audit_log('user.create', 'user:' . $uid, $username . ' / ' . $role);
        $u = DB::one('SELECT * FROM users WHERE id = ?', [$uid]);
        json_out(['user' => public_user($u)], 201);
    }

    /** 用户详情：基础资料 + 账号状态 + 发布记录 + 资源关联 + 注册与活跃信息 */
    public static function userDetail(array $p): void
    {
        require_staff();
        $id = (int) ($p['id'] ?? 0);
        $u = DB::one('SELECT * FROM users WHERE id = ?', [$id]);
        if (!$u) fail('用户不存在', 404);

        $resources = DB::all(
            "SELECT r.id, r.title, r.status, r.points, r.download_count, r.created_at, c.name AS category
             FROM resources r LEFT JOIN resource_categories c ON c.id = r.category_id
             WHERE r.user_id = ? ORDER BY r.id DESC LIMIT 20", [$id]
        );
        $topics = DB::all(
            "SELECT t.id, t.title, t.status, t.views, t.reply_count, t.created_at, b.name AS board
             FROM topics t LEFT JOIN boards b ON b.id = t.board_id
             WHERE t.user_id = ? ORDER BY t.id DESC LIMIT 20", [$id]
        );
        $recentPoints = DB::all(
            'SELECT amount, balance, reason, created_at FROM point_logs WHERE user_id = ? ORDER BY id DESC LIMIT 10', [$id]
        );
        $checkins = DB::val('SELECT COUNT(*) FROM checkins WHERE user_id = ?', [$id]);

        json_out([
            'user' => [
                'id' => (int) $u['id'], 'username' => $u['username'], 'email' => $u['email'],
                'avatar' => $u['avatar'], 'bio' => $u['bio'], 'signature' => $u['signature'],
                'role' => $u['role'], 'points' => (int) $u['points'], 'status' => $u['status'],
                'banReason' => $u['ban_reason'], 'createdAt' => $u['created_at'],
                'lastLoginAt' => $u['last_login_at'],
                'levelOverride' => (int) ($u['level_override'] ?? 0) ?: null,
                'level' => level_of($u['points'], $u['level_override'] ?? null),
                'topicCount' => (int) $u['topic_count'], 'replyCount' => (int) $u['reply_count'],
                'resourceCount' => (int) $u['resource_count'],
            ],
            'resources' => $resources,
            'topics' => $topics,
            'pointLogs' => $recentPoints,
            'checkinDays' => (int) $checkins,
        ]);
    }

    public static function updateUser(array $p): void
    {
        $me = require_staff();
        $id = (int) ($p['id'] ?? 0);
        $u = DB::one('SELECT * FROM users WHERE id = ?', [$id]);
        if (!$u) fail('用户不存在', 404);

        $admin = is_admin($me);
        $data = [];

        // 基础资料：用户名 / 邮箱 / 简介 / 签名，管理员可改，需保证唯一
        if (inp('username') !== null) {
            if (!$admin) fail('仅管理员可修改用户名', 403);
            $v = s_inp('username', 40);
            if (mb_strlen($v, 'UTF-8') < 2) fail('用户名至少 2 个字');
            if (!preg_match('/^[\w\x{4e00}-\x{9fa5}\-\.]+$/u', $v)) fail('用户名包含不支持的字符');
            if (DB::val('SELECT 1 FROM users WHERE username = ? AND id <> ?', [$v, $id])) fail('用户名已被占用');
            $data['username'] = $v;
        }
        if (inp('email') !== null) {
            if (!$admin) fail('仅管理员可修改邮箱', 403);
            $v = s_inp('email', 120);
            if (!filter_var($v, FILTER_VALIDATE_EMAIL)) fail('邮箱格式不正确');
            if (DB::val('SELECT 1 FROM users WHERE email = ? AND id <> ?', [$v, $id])) fail('邮箱已被占用');
            $data['email'] = $v;
        }
        foreach (['bio' => 200, 'signature' => 200] as $field => $max) {
            if (inp($field) !== null) $data[$field] = s_inp($field, $max);
        }
        if (inp('avatar') !== null) {
            if (!$admin) fail('仅管理员可修改头像', 403);
            $av = trim((string) inp('avatar'));
            if ($av === (string) ($u['avatar'] ?? '')) {
                // 未修改：跳过校验，兼容历史头像路径
            } elseif ($av === '') {
                $data['avatar'] = null;
            } elseif (preg_match('~^(?:avatars|images)/[A-Za-z0-9._/-]+$~', $av) && !str_contains($av, '..')) {
                $data['avatar'] = $av;
            } else {
                fail('头像格式不正确，请重新上传');
            }
        }

        if (inp('role') !== null) {
            if (!$admin) fail('仅管理员可修改角色', 403);
            $role = s_inp('role', 20);
            if (!in_array($role, ['user', 'moderator', 'admin'], true)) fail('角色不合法');
            if ((int) $u['id'] === (int) $me['id'] && $role !== $u['role']) fail('不能修改自己的角色');
            if ($u['role'] === 'admin' && $role !== 'admin') {
                $admins = (int) DB::val("SELECT COUNT(*) FROM users WHERE role = 'admin' AND status = 'active'");
                if ($admins <= 1) fail('至少保留一名管理员');
            }
            $data['role'] = $role;
        }

        if (inp('status') !== null) {
            $status = s_inp('status', 20);
            if (!in_array($status, ['active', 'banned'], true)) fail('状态不合法');
            if ((int) $u['id'] === (int) $me['id']) fail('不能封禁自己');
            if ($u['role'] === 'admin' && !$admin) fail('仅管理员可操作管理员账号', 403);
            $data['status'] = $status;
            if ($status === 'banned') {
                $data['ban_reason'] = s_inp('banReason', 200) ?: '违反社区规则';
            } else {
                $data['ban_reason'] = null;
            }
        }

        if (inp('points') !== null) {
            if (!$admin) fail('仅管理员可调整积分', 403);
            $data['points'] = max(0, i_inp('points', (int) $u['points']));
        }

        if (inp('password') !== null) {
            if (!$admin) fail('仅管理员可重置密码', 403);
            $pwd = (string) inp('password', '');
            if (strlen($pwd) < 8) fail('密码至少 8 位');
            $data['password'] = password_hash($pwd, PASSWORD_BCRYPT);
        }

        if (!$data) fail('没有需要更新的内容');
        DB::update('users', $data, 'id = ?', [$id]);
        // 封禁或由管理员重置密码后，立即作废该用户的全部「记住登录」
        if (($data['status'] ?? '') === 'banned' || isset($data['password'])) {
            remember_forget_all($id);
        }

        $oldAvatar = (string) ($u['avatar'] ?? '');
        $newAvatar = array_key_exists('avatar', $data) ? (string) ($data['avatar'] ?? '') : $oldAvatar;
        if ($newAvatar !== $oldAvatar && $oldAvatar !== '' && str_starts_with($oldAvatar, 'avatars/')) {
            $abs = ROOT . '/uploads/' . $oldAvatar;
            if (is_file($abs)) @unlink($abs);
        }

        if (($data['status'] ?? '') === 'banned') {
            notify($id, 'system', '账号已被封禁', $data['ban_reason'] ?? '违反社区规则', '/');
        }
        audit_log('user.update', 'user:' . $id, json_encode(array_keys($data), JSON_UNESCAPED_UNICODE));
        json_out(['ok' => true]);
    }

    public static function deleteUser(array $p): void
    {
        $me = require_admin();
        $id = (int) ($p['id'] ?? 0);
        $u = DB::one('SELECT * FROM users WHERE id = ?', [$id]);
        if (!$u) fail('用户不存在', 404);
        if ((int) $u['id'] === (int) $me['id']) fail('不能删除自己的账号');
        if ($u['role'] === 'admin') {
            $admins = (int) DB::val("SELECT COUNT(*) FROM users WHERE role = 'admin'");
            if ($admins <= 1) fail('至少保留一名管理员');
        }

        // 清理该用户的资源文件与全部关联数据
        $resRows = DB::all('SELECT * FROM resources WHERE user_id = ?', [$id]);
        foreach ($resRows as $r) {
            if (!empty($r['file_path'])) {
                // 本地文件与对象存储对象都要清，否则远端会留下孤儿文件
                Storage::deleteByPath($r['file_path']);
            }
            DB::exec('DELETE FROM resource_comments WHERE resource_id = ?', [(int) $r['id']]);
            DB::exec('DELETE FROM downloads WHERE resource_id = ?', [(int) $r['id']]);
            DB::exec('DELETE FROM favorites WHERE resource_id = ?', [(int) $r['id']]);
            DB::exec("DELETE FROM likes WHERE target_type = 'resource' AND target_id = ?", [(int) $r['id']]);
            ViewStats::purge('resource', (int) $r['id']);
        }

        $topicIds = DB::all('SELECT id FROM topics WHERE user_id = ?', [$id]);
        foreach ($topicIds as $t) {
            DB::exec('DELETE FROM replies WHERE topic_id = ?', [(int) $t['id']]);
            DB::exec("DELETE FROM likes WHERE target_type = 'topic' AND target_id = ?", [(int) $t['id']]);
            ViewStats::purge('topic', (int) $t['id']);
        }

        DB::exec('DELETE FROM resources WHERE user_id = ?', [$id]);
        DB::exec('DELETE FROM topics WHERE user_id = ?', [$id]);
        DB::exec('DELETE FROM replies WHERE user_id = ?', [$id]);
        DB::exec('DELETE FROM resource_comments WHERE user_id = ?', [$id]);
        DB::exec('DELETE FROM downloads WHERE user_id = ?', [$id]);
        DB::exec('DELETE FROM favorites WHERE user_id = ?', [$id]);
        DB::exec("DELETE FROM likes WHERE user_id = ?", [$id]);
        DB::exec('DELETE FROM notifications WHERE user_id = ?', [$id]);
        DB::exec('DELETE FROM point_logs WHERE user_id = ?', [$id]);
        DB::exec('DELETE FROM checkins WHERE user_id = ?', [$id]);
        DB::exec('DELETE FROM users WHERE id = ?', [$id]);
        Levels::removeUser($id);

        audit_log('user.delete', 'user:' . $id, $u['username']);
        json_out(['ok' => true]);
    }

    /* ---------------- 组织审核 ---------------- */
    /** 组织列表：默认看待审的，可切状态 / 搜索 */
    public static function orgs(array $p): void
    {
        require_staff();
        Orgs::ensureSchema();
        [$page, $size, $offset] = page_params(20, 100);
        $status = s_inp('status', 20) ?: 'pending';
        $q = s_inp('q', 60);

        $where = ['1 = 1'];
        $params = [];
        if ($status !== 'all') {
            $where[] = 'o.status = ?';
            $params[] = $status;
        }
        if ($q !== '') {
            $where[] = '(o.name LIKE ? OR o.slug LIKE ? OR u.username LIKE ?)';
            $like = '%' . $q . '%';
            array_push($params, $like, $like, $like);
        }
        $whereSql = implode(' AND ', $where);

        $total = (int) DB::val("SELECT COUNT(*) FROM orgs o LEFT JOIN users u ON u.id = o.owner_id WHERE $whereSql", $params);
        $rows = DB::all(
            "SELECT o.*, u.username AS owner_name, u.avatar AS owner_avatar,
                    (SELECT COUNT(*) FROM org_members m WHERE m.org_id = o.id AND m.status = 'active') AS member_count,
                    (SELECT COUNT(*) FROM resources r WHERE r.org_id = o.id AND r.status = 'approved') AS resource_count,
                    (SELECT COUNT(*) FROM topics t WHERE t.org_id = o.id AND t.status = 'published') AS topic_count
             FROM orgs o LEFT JOIN users u ON u.id = o.owner_id
             WHERE $whereSql ORDER BY o.id DESC LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            $params
        );

        $items = [];
        foreach ($rows as $r) {
            $item = Orgs::map($r, ['id' => (int) $r['owner_id'], 'username' => $r['owner_name'], 'avatar' => $r['owner_avatar']]);
            $item['stats'] = [
                'members'   => (int) $r['member_count'],
                'resources' => (int) $r['resource_count'],
                'topics'    => (int) $r['topic_count'],
            ];
            $items[] = $item;
        }

        $counts = ['pending' => 0, 'active' => 0, 'rejected' => 0, 'suspended' => 0, 'dissolved' => 0, 'all' => 0];
        foreach (DB::all('SELECT status, COUNT(*) AS c FROM orgs GROUP BY status') as $row) {
            $counts[$row['status']] = (int) $row['c'];
            $counts['all'] += (int) $row['c'];
        }

        json_out([
            'items'    => $items,
            'total'    => $total,
            'page'     => $page,
            'pageSize' => $size,
            'pages'    => max(1, (int) ceil($total / $size)),
            'counts'   => $counts,
        ]);
    }

    /** 审核：通过 / 驳回 */
    public static function reviewOrg(array $p): void
    {
        $me = require_admin();
        Orgs::ensureSchema();
        $id = (int) ($p['id'] ?? 0);
        $org = Orgs::find($id);
        if (!$org) fail('组织不存在', 404);

        $status = s_inp('status', 20);
        if (!in_array($status, ['active', 'rejected'], true)) fail('审核结果不合法');
        $reason = s_inp('reason', 200);

        if ($status === 'active') {
            DB::update('orgs', [
                'status' => 'active', 'reject_reason' => null, 'approved_at' => now_str(), 'updated_at' => now_str(),
            ], 'id = ?', [$id]);
            notify((int) $org['owner_id'], 'system', '组织已通过审核', '「' . $org['name'] . '」已认证，可以开始以组织名义发布内容了', '/org.html?o=' . $org['slug']);
        } else {
            if ($reason === '') $reason = '资料不完整，请补充组织简介与联系方式后重新提交';
            DB::update('orgs', [
                'status' => 'rejected', 'reject_reason' => $reason, 'updated_at' => now_str(),
            ], 'id = ?', [$id]);
            notify((int) $org['owner_id'], 'system', '组织申请未通过', '「' . $org['name'] . '」：' . $reason, '/user.html#orgs');
        }

        audit_log('org.review', 'org:' . $id, $status . ' / ' . $me['username'] . ($reason ? ' / ' . $reason : ''));
        json_out(['ok' => true]);
    }

    /** 停用 / 恢复 / 改状态说明 */
    public static function updateOrg(array $p): void
    {
        require_admin();
        Orgs::ensureSchema();
        $id = (int) ($p['id'] ?? 0);
        $org = Orgs::find($id);
        if (!$org) fail('组织不存在', 404);

        $data = [];
        if (inp('status') !== null) {
            $status = s_inp('status', 20);
            if (!in_array($status, ['active', 'suspended', 'pending'], true)) fail('状态不合法');
            $data['status'] = $status;
            if ($status === 'active' && !$org['approved_at']) $data['approved_at'] = now_str();
            if ($status === 'active') $data['reject_reason'] = null;
            notify((int) $org['owner_id'], 'system', '组织状态有变动', '「' . $org['name'] . '」当前状态：' . (Orgs::STATUS_LABEL[$status] ?? $status), '/org.html?o=' . $org['slug']);
        }
        if (inp('reason') !== null) $data['reject_reason'] = s_inp('reason', 200) ?: null;

        // 组织资料编辑（与前台负责人编辑保持同一套校验）
        if (inp('name') !== null) {
            $v = s_inp('name', 60);
            if (mb_strlen($v, 'UTF-8') < 2) fail('组织名称至少 2 个字');
            if (DB::val('SELECT 1 FROM orgs WHERE name = ? AND id <> ?', [$v, $id])) fail('该组织名称已被使用');
            $data['name'] = $v;
        }
        if (inp('kind') !== null) {
            $v = s_inp('kind', 20);
            if (!isset(Orgs::KINDS[$v])) fail('组织类型不合法');
            $data['kind'] = $v;
        }
        if (inp('intro') !== null) {
            $v = s_inp('intro', 255);
            if (mb_strlen($v, 'UTF-8') < 10) fail('组织简介至少 10 个字');
            $data['intro'] = $v;
        }
        if (inp('about') !== null) $data['about'] = s_inp('about', 8000) ?: null;
        if (inp('notice') !== null) $data['notice'] = s_inp('notice', 500) ?: null;
        if (inp('website') !== null) {
            $v = trim(s_inp('website', 255));
            if ($v !== '' && !preg_match('~^https?://~i', $v)) $v = 'https://' . $v;
            $data['website'] = $v !== '' ? mb_substr($v, 0, 255, 'UTF-8') : null;
        }
        if (inp('location') !== null) $data['location'] = s_inp('location', 100) ?: null;
        if (inp('contact') !== null) $data['contact'] = s_inp('contact', 120) ?: null;
        if (inp('tags') !== null) {
            $tags = Orgs::tagsToArray(s_inp('tags', 255));
            $data['tags'] = $tags ? implode(',', $tags) : null;
        }
        if (inp('color') !== null) {
            $color = s_inp('color', 20);
            $data['color'] = preg_match('/^#[0-9a-fA-F]{6}$/', $color) ? $color : '#7c5cff';
        }
        if (inp('founded') !== null) $data['founded'] = s_inp('founded', 20) ?: null;

        if (inp('avatar') !== null) {
            $av = trim((string) inp('avatar'));
            if ($av === (string) ($org['avatar'] ?? '')) {
                // 未修改：跳过校验，兼容历史头像路径
            } elseif ($av === '') $data['avatar'] = null;
            elseif (self::validOrgImagePath($av, 'avatar')) $data['avatar'] = $av;
            else fail('头像需为本站上传图片（orgs/avatar/…）或 http(s) 图片链接');
        }
        if (inp('cover') !== null) {
            $cv = trim((string) inp('cover'));
            if ($cv === (string) ($org['cover'] ?? '')) {
                // 未修改：跳过校验，兼容历史头图路径（如旧 demo/…）
            } elseif ($cv === '') $data['cover'] = null;
            elseif (self::validOrgImagePath($cv, 'cover')) $data['cover'] = $cv;
            else fail('头图需为本站上传图片（orgs/cover/…）或 http(s) 图片链接');
        }
        if (inp('coverPos') !== null) {
            $pos = s_inp('coverPos', 10);
            $data['cover_pos'] = in_array($pos, ['top', 'center', 'bottom'], true) ? $pos : 'center';
        }
        if (!$data) fail('没有需要更新的内容');
        $data['updated_at'] = now_str();

        DB::update('orgs', $data, 'id = ?', [$id]);

        // 换图 / 移除后清掉本站旧文件（外链图不管）
        foreach ([['avatar', 'orgs/avatar/'], ['cover', 'orgs/cover/']] as [$field, $prefix]) {
            $oldPath = (string) ($org[$field] ?? '');
            $newPath = array_key_exists($field, $data) ? (string) ($data[$field] ?? '') : $oldPath;
            if ($oldPath !== '' && $oldPath !== $newPath && str_starts_with($oldPath, $prefix)) {
                $abs = ROOT . '/uploads/' . $oldPath;
                if (is_file($abs)) @unlink($abs);
            }
        }
        audit_log('org.admin_update', 'org:' . $id, json_encode($data, JSON_UNESCAPED_UNICODE));
        json_out(['ok' => true]);
    }

    /** 组织头像 / 头图路径校验：本站上传路径（orgs/avatar|cover/…）或外链 http(s) */
    private static function validOrgImagePath(string $v, string $kind): bool
    {
        if (preg_match('~^https?://~i', $v)) {
            return mb_strlen($v, 'UTF-8') <= 255 && filter_var($v, FILTER_VALIDATE_URL) !== false;
        }
        $prefix = $kind === 'cover' ? 'orgs/cover/' : 'orgs/avatar/';
        return str_starts_with($v, $prefix) && preg_match('~^orgs/(?:cover|avatar)/[A-Za-z0-9._-]+$~', $v) === 1;
    }

    /** 后台上传：用户头像 / 组织头像 / 组织头图（本地 uploads，字段格式与前台一致） */
    public static function uploadAsset(array $p): void
    {
        require_admin();
        $kind = s_inp('kind', 20);
        $map = [
            'user-avatar' => ['dir' => 'avatars', 'prefix' => 'avatars/'],
            'org-avatar'  => ['dir' => 'orgs/avatar', 'prefix' => 'orgs/avatar/'],
            'org-cover'   => ['dir' => 'orgs/cover', 'prefix' => 'orgs/cover/'],
        ];
        if (!isset($map[$kind])) fail('上传类型不合法');
        if (empty($_FILES['file']) || !is_array($_FILES['file'])) fail('请选择图片', 400);
        $f = $_FILES['file'];
        $err = (int) ($f['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($err !== UPLOAD_ERR_OK) fail('图片上传失败（错误码 ' . $err . '）', 400);
        if ((int) ($f['size'] ?? 0) <= 0) fail('图片文件为空', 400);
        if ((int) $f['size'] > 10 * 1024 * 1024) fail('图片不能超过 10MB', 400);
        $tmp = (string) ($f['tmp_name'] ?? '');
        if ($tmp === '' || !is_file($tmp)) fail('上传文件无效', 400);
        $info = @getimagesize($tmp);
        $typeMap = [
            IMAGETYPE_PNG  => 'png',
            IMAGETYPE_JPEG => 'jpg',
            IMAGETYPE_WEBP => 'webp',
            IMAGETYPE_GIF  => 'gif',
        ];
        if (defined('IMAGETYPE_AVIF')) $typeMap[IMAGETYPE_AVIF] = 'avif';
        $ext = $info ? ($typeMap[(int) ($info[2] ?? 0)] ?? null) : null;
        if (!$ext) fail('仅支持 PNG / JPG / WEBP / GIF / AVIF 图片', 400);
        $dir = upload_dir($map[$kind]['dir']);
        $name = random_name() . '.' . $ext;
        if (!@move_uploaded_file($tmp, $dir . '/' . $name)) fail('图片保存失败，请检查 uploads 目录写入权限', 500);
        $path = $map[$kind]['prefix'] . $name;
        audit_log('admin.upload', $kind, $path);
        json_out(['ok' => true, 'path' => $path, 'url' => 'uploads/' . $path]);
    }

    /* ---------------- 资源审核 ---------------- */
    public static function resources(array $p): void
    {
        require_staff();
        [$page, $size, $offset] = page_params(15, 100);
        $status = s_inp('status', 20) ?: 'pending';
        $q = s_inp('q', 60);
        $categoryId = i_inp('categoryId', 0);
        $featured = s_inp('featured', 10);   // 1 / 0
        $hasFile = s_inp('hasFile', 10);    // 1 / 0
        $authorId = i_inp('authorId', 0);
        $sort = s_inp('sort', 20) ?: 'newest';

        $where = ['1 = 1'];
        $params = [];
        if ($status !== 'all') { $where[] = 'r.status = ?'; $params[] = $status; }
        if ($q !== '') {
            $where[] = '(r.title LIKE ? OR u.username LIKE ?)';
            $like = '%' . $q . '%';
            array_push($params, $like, $like);
        }
        if ($categoryId > 0) { $where[] = 'r.category_id = ?'; $params[] = $categoryId; }
        if ($featured === '1') { $where[] = 'r.is_featured = 1'; }
        elseif ($featured === '0') { $where[] = 'r.is_featured = 0'; }
        if ($hasFile === '1') { $where[] = "r.file_path IS NOT NULL AND r.file_path <> ''"; }
        elseif ($hasFile === '0') { $where[] = "(r.file_path IS NULL OR r.file_path = '')"; }
        if ($authorId > 0) { $where[] = 'r.user_id = ?'; $params[] = $authorId; }
        $whereSql = implode(' AND ', $where);

        $orderBy = match ($sort) {
            'downloads' => 'r.pinned DESC, r.download_count DESC',
            'views'     => 'r.pinned DESC, r.view_count DESC',
            'oldest'    => 'r.pinned DESC, r.id ASC',
            default     => 'r.pinned DESC, r.id DESC',
        };

        $total = (int) DB::val("SELECT COUNT(*) FROM resources r LEFT JOIN users u ON u.id = r.user_id WHERE $whereSql", $params);
        $rows = DB::all(
            "SELECT r.*, u.username, u.avatar, c.name AS cat_name, c.icon AS cat_icon,
                    o.name AS org_name, o.slug AS org_slug
             FROM resources r
             LEFT JOIN users u ON u.id = r.user_id
             LEFT JOIN orgs o ON o.id = r.org_id
             JOIN resource_categories c ON c.id = r.category_id
             WHERE $whereSql ORDER BY $orderBy LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            $params
        );

        $items = [];
        foreach ($rows as $r) {
            $items[] = [
                'id' => (int) $r['id'], 'title' => $r['title'], 'summary' => $r['summary'],
                'categoryId' => (int) $r['category_id'], 'content' => $r['content'],
                'version' => $r['version'], 'license' => $r['license'],
                'tags' => $r['tags'], 'userId' => (int) $r['user_id'],
                'orgId' => (int) ($r['org_id'] ?? 0),
                'org' => empty($r['org_name']) ? null : ['name' => $r['org_name'], 'slug' => $r['org_slug']],
                'status' => $r['status'], 'points' => (int) $r['points'],
                'fileName' => $r['file_name'], 'fileSize' => (int) $r['file_size'],
                'fileType' => (string) ($r['file_type'] ?? ''),
                'hasFile' => !empty($r['file_path']), 'externalUrl' => $r['external_url'],
                'sha256' => (string) ($r['file_sha256'] ?? ''),
                'changelog' => (string) ($r['changelog'] ?? ''),
                'mirrorUrlsRaw' => (string) ($r['mirror_urls'] ?? ''),
                'mirrorUrls' => parse_mirror_urls($r['mirror_urls'] ?? ''),
                'coverImage' => UploadController::imageUrl((string) ($r['cover_image'] ?? '')),
                'bannerImage' => UploadController::imageUrl((string) ($r['banner_image'] ?? '')),
                'coverImageKey' => (string) ($r['cover_image'] ?? ''),
                'bannerImageKey' => (string) ($r['banner_image'] ?? ''),
                'demoVideo' => (string) ($r['demo_video'] ?? ''),
                'demoVideos' => ResourceController::parseVideoList((string) ($r['demo_video'] ?? '')),
                'downloads' => (int) $r['download_count'], 'views' => (int) $r['view_count'],
                'featured' => (bool) $r['is_featured'], 'pinned' => !empty($r['pinned']),
                'commentsLocked' => !empty($r['comments_locked']), 'rejectReason' => $r['reject_reason'],
                'createdAt' => $r['created_at'],
                'author' => ['username' => $r['username'] ?? '已注销', 'avatar' => $r['avatar'] ?? null],
                'category' => ['name' => $r['cat_name'], 'icon' => $r['cat_icon']],
            ];
        }
        json_out(['items' => $items, 'total' => $total, 'page' => $page, 'pageSize' => $size, 'pages' => max(1, (int) ceil($total / $size))]);
    }

    /**
     * 后台查看/下载资源文件：供管理员/版主在内容管理（含待审核）里审核用户上传的文件。
     * 跳过前台积分扣减与人机验证，不写下载记录/计数。
     * ?inline=1 时在安全类型范围内内联预览，其余一律按附件下载。
     */
    public static function resourceFile(array $p): void
    {
        require_staff();
        $id = (int) ($p['id'] ?? 0);
        $r = DB::one('SELECT * FROM resources WHERE id = ?', [$id]);
        if (!$r) fail('资源不存在', 404);
        if (empty($r['file_path'])) fail('该资源没有上传文件', 404);

        $ext = strtolower((string) ($r['file_type'] ?: safe_ext((string) $r['file_path'])));
        // 仅安全类型允许内联预览，防 SVG/HTML 在本站域内执行脚本
        $inlineSafe = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'pdf', 'txt', 'md', 'mp4', 'webm', 'mp3', 'wav'];
        $inline = b_inp('inline') && in_array($ext, $inlineSafe, true);

        $downloadName = Storage::sanitizeFilename((string) ($r['file_name'] ?? ''), 160);
        if ($downloadName === '') {
            $downloadName = Storage::sanitizeFilename(trim(str_replace(['/', '\\'], '_', (string) $r['title'])) . ($ext !== '' ? '.' . $ext : ''), 160);
        }
        if ($downloadName === '') $downloadName = 'resource' . ($ext !== '' ? '.' . $ext : '');

        if (Storage::isRemote() && Storage::isRemoteKey((string) $r['file_path'])) {
            $url = Storage::downloadUrl((string) $r['file_path'], 600, $inline ? '' : $downloadName);
            header('Cache-Control: no-store');
            header('Location: ' . $url, true, 302);
            exit;
        }

        $abs = realpath(ROOT . '/uploads/' . $r['file_path']);
        $base = realpath(ROOT . '/uploads');
        if (!$abs || !$base || strpos($abs, $base) !== 0 || !is_file($abs)) fail('文件已丢失', 404);

        if (function_exists('set_time_limit')) @set_time_limit(0);
        while (ob_get_level() > 0) @ob_end_clean();

        $mimeMap = [
            'pdf' => 'application/pdf', 'zip' => 'application/zip', 'rar' => 'application/vnd.rar',
            '7z' => 'application/x-7z-compressed', 'exe' => 'application/vnd.microsoft.portable-executable',
            'txt' => 'text/plain; charset=utf-8', 'md' => 'text/markdown; charset=utf-8',
            'png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg',
            'gif' => 'image/gif', 'webp' => 'image/webp', 'bmp' => 'image/bmp',
            'svg' => 'image/svg+xml', 'mp4' => 'video/mp4', 'webm' => 'video/webm',
            'mp3' => 'audio/mpeg', 'wav' => 'audio/wav',
        ];
        $disp = Storage::attachmentDisposition($downloadName);
        if ($inline) $disp = (string) preg_replace('/^attachment/', 'inline', $disp);

        header('Content-Type: ' . ($mimeMap[$ext] ?? 'application/octet-stream'));
        header('Content-Length: ' . filesize($abs));
        header('Content-Disposition: ' . $disp);
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: private, no-store');
        readfile($abs);
        exit;
    }

    /**
     * 后台资源嗅探：按文件头尾结构/魔数/内嵌特征判断真实类型，扩展名仅作参考。
     * 供管理员在「编辑资源」弹窗中审核用户上传文件，只读返回结果，不修改资源状态。
     */
    public static function resourceProbe(array $p): void
    {
        require_staff();
        $id = (int) ($p['id'] ?? 0);
        $r = DB::one('SELECT * FROM resources WHERE id = ?', [$id]);
        if (!$r) fail('资源不存在', 404);
        if (empty($r['file_path'])) {
            json_out(['ok' => false, 'error' => '该资源是外链资源，没有上传文件可嗅探']);
        }
        $probe = FileSniffer::sniffResource($r);
        if (empty($probe['ok'])) {
            json_out(['ok' => false, 'error' => (string) ($probe['error'] ?? '嗅探失败')]);
        }
        json_out(['ok' => true, 'probe' => $probe]);
    }

    /** 后台直接创建资源（仅管理员）：外链或已有对象键，文件请走前台上传流程 */
    public static function createResource(array $p): void
    {
        $me = require_admin();
        if (!is_admin($me)) fail('仅管理员可创建资源', 403);

        $title = s_inp('title', 100);
        $summary = s_inp('summary', 300);
        $content = s_inp('content', 30000);
        $categoryId = i_inp('categoryId');
        $authorId = i_inp('authorId', (int) $me['id']);
        $orgId = max(0, i_inp('orgId', 0));
        $points = max(0, min(999, i_inp('points', 0)));
        $externalUrl = s_inp('externalUrl', 500);
        $objectKey = s_inp('objectKey', 300);
        $status = s_inp('status', 20) ?: 'approved';
        $featured = b_inp('featured') ? 1 : 0;
        $pinned = b_inp('pinned') ? 1 : 0;
        $commentsLocked = b_inp('commentsLocked') ? 1 : 0;
        $changelog = s_inp('changelog', 10000);
        try {
            $mirrorUrls = normalize_mirror_urls((string) ($_REQUEST['mirrorUrls'] ?? ''));
        } catch (Throwable $e) {
            fail($e->getMessage());
        }
        $coverImage = ResourceController::normalizeImage(inp('coverImage'), '封面图');
        $bannerImage = ResourceController::normalizeImage(inp('bannerImage'), '横幅图');
        $demoVideo = ResourceController::normalizeVideoList((string) (inp('demoVideo') ?? ''), '演示视频');

        if (mb_strlen($title, 'UTF-8') < 4) fail('标题至少 4 个字');
        if (mb_strlen($summary, 'UTF-8') < 10) fail('简介至少 10 个字');
        if (!DB::val('SELECT 1 FROM resource_categories WHERE id = ?', [$categoryId])) fail('请选择正确的分类');
        if (!DB::val('SELECT 1 FROM users WHERE id = ?', [$authorId])) fail('作者不存在');
        self::assertOrgPublisher($orgId, $authorId);
        if (!in_array($status, ['approved', 'pending', 'hidden'], true)) fail('状态不合法');
        if ($externalUrl !== '' && !preg_match('#^https?://#i', $externalUrl)) fail('外链地址需以 http(s):// 开头');

        $filePath = null;
        $fileName = null;
        if ($objectKey !== '' && Storage::isRemote() && self::isRemoteKey($objectKey)) {
            $filePath = $objectKey;
            $fileName = s_inp('objectName', 200) ?: basename($objectKey);
        } elseif ($externalUrl === '') {
            fail('请填写外链地址或提供对象存储键');
        }

        $rid = DB::insert('resources', [
            'title' => $title, 'summary' => $summary, 'content' => $content,
            'category_id' => $categoryId, 'user_id' => $authorId,
            'org_id' => $orgId > 0 ? $orgId : null,
            'file_path' => $filePath, 'file_name' => $fileName,
            'external_url' => $externalUrl ?: null,
            'changelog' => $changelog !== '' ? sensitive_filter($changelog) : null,
            'mirror_urls' => $mirrorUrls !== '' ? $mirrorUrls : null,
            'cover_image' => $coverImage !== '' ? $coverImage : null,
            'banner_image' => $bannerImage !== '' ? $bannerImage : null,
            'demo_video' => $demoVideo !== '' ? $demoVideo : null,
            'version' => s_inp('version', 40), 'license' => s_inp('license', 60),
            'points' => $points, 'tags' => s_inp('tags', 200),
            'status' => $status, 'is_featured' => $featured, 'pinned' => $pinned, 'comments_locked' => $commentsLocked,
            'created_at' => now_str(), 'updated_at' => now_str(),
        ]);
        if ($status === 'approved') {
            DB::exec('UPDATE resource_categories SET resource_count = resource_count + 1 WHERE id = ?', [$categoryId]);
            DB::exec('UPDATE users SET resource_count = resource_count + 1 WHERE id = ?', [$authorId]);
        }
        audit_log('resource.create', 'resource:' . $rid, $title);
        json_out(['ok' => true, 'id' => (int) $rid], 201);
    }

    /** 校验后台表单提交的组织署名：组织须已认证，发布人须为该组织有效成员 */
    private static function assertOrgPublisher(int $orgId, int $authorId): void
    {
        if ($orgId <= 0) return;
        $org = Orgs::find($orgId);
        if (!$org || ($org['status'] ?? '') !== 'active') fail('所选组织不可用，请刷新后重试');
        if (!Orgs::roleOf($orgId, $authorId)) fail('所选发布人不是该组织成员');
    }

    /** 后台对象键合法性校验（与前台上传保持一致） */
    private static function isRemoteKey(string $key): bool
    {
        $key = trim($key);
        return $key !== '' && !str_contains($key, '..') && !str_starts_with($key, '/') && preg_match('#^[\w\-/\.]+$#', $key) === 1;
    }

    public static function reviewResource(array $p): void
    {
        $me = require_staff();
        $id = (int) ($p['id'] ?? 0);
        $r = DB::one('SELECT * FROM resources WHERE id = ?', [$id]);
        if (!$r) fail('资源不存在', 404);

        $action = s_inp('action', 20);
        $reason = s_inp('reason', 200);

        if ($action === 'approve') {
            if ($r['status'] === 'approved') fail('该资源已通过审核');
            DB::update('resources', ['status' => 'approved', 'reject_reason' => null, 'updated_at' => now_str()], 'id = ?', [$id]);
            DB::exec('UPDATE resource_categories SET resource_count = resource_count + 1 WHERE id = ?', [(int) $r['category_id']]);
            DB::exec('UPDATE users SET resource_count = resource_count + 1 WHERE id = ?', [(int) $r['user_id']]);
            $award = pts('approved', 50);
            add_points((int) $r['user_id'], $award, '资源审核通过');
            notify((int) $r['user_id'], 'system', '资源审核通过', '《' . $r['title'] . '》已上线，奖励 ' . $award . ' 积分', '/resource.html?id=' . $id);
            audit_log('resource.approve', 'resource:' . $id, $r['title']);
        } elseif ($action === 'reject') {
            if ($reason === '') fail('请填写拒绝原因');
            DB::update('resources', ['status' => 'rejected', 'reject_reason' => $reason, 'updated_at' => now_str()], 'id = ?', [$id]);
            notify((int) $r['user_id'], 'system', '资源未通过审核', '《' . $r['title'] . '》：' . $reason, '/resource.html?id=' . $id);
            audit_log('resource.reject', 'resource:' . $id, $reason);
        } elseif ($action === 'hide') {
            DB::update('resources', ['status' => 'hidden'], 'id = ?', [$id]);
            audit_log('resource.hide', 'resource:' . $id, $r['title']);
        } else {
            fail('未知操作');
        }

        json_out(['ok' => true]);
    }

    public static function updateResource(array $p): void
    {
        $me = require_staff();
        $id = (int) ($p['id'] ?? 0);
        $r = DB::one('SELECT * FROM resources WHERE id = ?', [$id]);
        if (!$r) fail('资源不存在', 404);

        $isAdmin = is_admin($me);
        $data = [];
        if (inp('featured') !== null) $data['is_featured'] = b_inp('featured') ? 1 : 0;
        if (inp('pinned') !== null) $data['pinned'] = b_inp('pinned') ? 1 : 0;
        if (inp('commentsLocked') !== null) $data['comments_locked'] = b_inp('commentsLocked') ? 1 : 0;
        if (inp('points') !== null) $data['points'] = max(0, min(999, i_inp('points', (int) $r['points'])));
        if (inp('title') !== null) {
            $v = s_inp('title', 100);
            if (mb_strlen($v, 'UTF-8') < 4) fail('标题至少 4 个字');
            $data['title'] = $v;
        }

        // 以下为完整编辑字段，仅管理员可用
        if ($isAdmin) {
            if (inp('summary') !== null) {
                $v = s_inp('summary', 300);
                if (mb_strlen($v, 'UTF-8') < 10) fail('简介至少 10 个字');
                $data['summary'] = $v;
            }
            if (inp('content') !== null) $data['content'] = s_inp('content', 30000);
            if (inp('categoryId') !== null) {
                $cid = i_inp('categoryId');
                if (!DB::val('SELECT 1 FROM resource_categories WHERE id = ?', [$cid])) fail('分类不存在');
                $data['category_id'] = $cid;
            }
            if (inp('authorId') !== null) {
                $uid = i_inp('authorId');
                if (!DB::val('SELECT 1 FROM users WHERE id = ?', [$uid])) fail('作者不存在');
                $data['user_id'] = $uid;
            }
            if (inp('orgId') !== null) {
                $oid = max(0, i_inp('orgId', 0));
                if ($oid > 0) {
                    $org = Orgs::find($oid);
                    if (!$org || ($org['status'] ?? '') !== 'active') fail('所选组织不可用，请刷新后重试');
                }
                $data['org_id'] = $oid > 0 ? $oid : null;
            }
            if (inp('externalUrl') !== null) {
                $v = s_inp('externalUrl', 500);
                if ($v !== '' && !preg_match('#^https?://#i', $v)) fail('外链地址需以 http(s):// 开头');
                $data['external_url'] = $v ?: null;
            }
            foreach (['version' => 40, 'license' => 60, 'tags' => 200] as $f => $max) {
                if (inp($f) !== null) $data[$f] = s_inp($f, $max);
            }
            if (inp('changelog') !== null) {
                $ch = sensitive_filter(s_inp('changelog', 10000));
                $data['changelog'] = $ch !== '' ? $ch : null;
            }
            if (inp('mirrorUrls') !== null) {
                try {
                    $mu = normalize_mirror_urls((string) inp('mirrorUrls'));
                } catch (Throwable $e) {
                    fail($e->getMessage());
                }
                $data['mirror_urls'] = $mu !== '' ? $mu : null;
            }
            if (inp('coverImage') !== null) {
                $rawCi = trim((string) inp('coverImage'));
                if ($rawCi !== (string) ($r['cover_image'] ?? '')) {
                    $ci = ResourceController::normalizeImage($rawCi, '封面图');
                    $data['cover_image'] = $ci !== '' ? $ci : null;
                }
            }
            if (inp('bannerImage') !== null) {
                $rawBi = trim((string) inp('bannerImage'));
                if ($rawBi !== (string) ($r['banner_image'] ?? '')) {
                    $bi = ResourceController::normalizeImage($rawBi, '横幅图');
                    $data['banner_image'] = $bi !== '' ? $bi : null;
                }
            }
            if (inp('demoVideo') !== null) {
                $rawDv = trim((string) inp('demoVideo'));
                if (str_replace(["\r\n", "\r"], "\n", $rawDv) !== (string) ($r['demo_video'] ?? '')) {
                    $dv = ResourceController::normalizeVideoList($rawDv, '演示视频');
                    $data['demo_video'] = $dv !== '' ? $dv : null;
                }
            }
            if (inp('status') !== null) {
                $s = s_inp('status', 20);
                if (!in_array($s, ['approved', 'pending', 'rejected', 'hidden'], true)) fail('状态不合法');
                $data['status'] = $s;
            }
        }

        if (!$data) fail('没有需要更新的内容');

        // 相对旧记录找出真正变化的字段（先于 updated_at 加入）
        $changed = [];
        foreach ($data as $field => $value) {
            $oldVal = $r[$field] ?? null;
            if (in_array($field, ['points', 'category_id', 'user_id', 'org_id', 'is_featured', 'pinned', 'comments_locked', 'status'], true)) {
                if ((string) $oldVal !== (string) $value) $changed[] = $field;
            } elseif ((string) ($oldVal ?? '') !== (string) ($value ?? '')) {
                $changed[] = $field;
            }
        }
        $data['updated_at'] = now_str();

        $oldAuthor = (int) $r['user_id'];
        $newAuthor = (int) ($data['user_id'] ?? $oldAuthor);
        $oldStatus = (string) $r['status'];
        $newStatus = (string) ($data['status'] ?? $oldStatus);
        $oldOrg = (int) ($r['org_id'] ?? 0);
        $newOrg = array_key_exists('org_id', $data) ? (int) ($data['org_id'] ?? 0) : $oldOrg;
        if ($newOrg > 0 && ($newOrg !== $oldOrg || $newAuthor !== $oldAuthor) && !Orgs::roleOf($newOrg, $newAuthor)) {
            fail('所选发布人不是该组织成员');
        }

        DB::begin();
        try {
            DB::update('resources', $data, 'id = ?', [$id]);
            // 发布人变更时同步双方资源计数（与帖子换作者一致；仅已上架资源计入 resource_count）
            if ($newAuthor !== $oldAuthor) {
                if ($oldStatus === 'approved') {
                    DB::exec('UPDATE users SET resource_count = CASE WHEN resource_count > 0 THEN resource_count - 1 ELSE 0 END WHERE id = ?', [$oldAuthor]);
                }
                if ($newStatus === 'approved') {
                    DB::exec('UPDATE users SET resource_count = resource_count + 1 WHERE id = ?', [$newAuthor]);
                }
            }
            DB::commit();
        } catch (Throwable $e) {
            DB::rollback();
            throw $e;
        }

        audit_log('resource.update', 'resource:' . $id, json_encode(array_keys($data)));
        $notify = ResourceSubscriptions::onResourceUpdated($r, array_merge($r, $data), $changed, (int) $me['id']);
        json_out([
            'ok'           => true,
            'notified'     => (int) ($notify['notified'] ?? 0),
            'updateId'     => (int) ($notify['updateId'] ?? 0),
            'notifiedSite' => (int) ($notify['notifiedSite'] ?? 0),
            'queuedMail'   => (int) ($notify['queuedMail'] ?? 0),
        ]);
    }

    public static function deleteResource(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $r = DB::one('SELECT * FROM resources WHERE id = ?', [$id]);
        if (!$r) fail('资源不存在', 404);
        ResourceController::purge($r);
        audit_log('resource.delete', 'resource:' . $id, $r['title']);
        json_out(['ok' => true]);
    }

    /* ---------------- 帖子管理 ---------------- */
    /** 后台直接创建帖子：可指定作者、板块与标记，管理员可用 */
    public static function createTopic(array $p): void
    {
        $me = require_admin();
        if (!is_admin($me)) fail('仅管理员可创建帖子', 403);

        $boardId = i_inp('boardId');
        $authorId = i_inp('authorId', (int) $me['id']);
        $orgId = max(0, i_inp('orgId', 0));
        $title = s_inp('title', 100);
        $content = s_inp('content', 50000);
        $status = s_inp('status', 20) ?: 'published';
        $pinned = b_inp('pinned') ? 1 : 0;
        $digest = b_inp('digest') ? 1 : 0;
        $locked = b_inp('locked') ? 1 : 0;

        if (mb_strlen($title, 'UTF-8') < 6) fail('标题至少 6 个字');
        if (mb_strlen($content, 'UTF-8') < 10) fail('正文至少 10 个字');
        if (!DB::val('SELECT 1 FROM boards WHERE id = ?', [$boardId])) fail('板块不存在');
        if (!DB::val('SELECT 1 FROM users WHERE id = ?', [$authorId])) fail('作者不存在');
        self::assertOrgPublisher($orgId, $authorId);
        if (!in_array($status, ['published', 'hidden'], true)) fail('状态不合法');
        $tags = topic_tags_column() ? topic_tags_format(inp('tags')) : '';

        $tid = DB::insert('topics', [
            'board_id' => $boardId, 'user_id' => $authorId,
            'org_id' => $orgId > 0 ? $orgId : null,
            'title' => $title, 'content' => $content, 'tags' => $tags,
            'status' => $status, 'pinned' => $pinned, 'digest' => $digest, 'locked' => $locked,
            'views' => 0, 'like_count' => 0, 'reply_count' => 0,
            'last_reply_at' => now_str(), 'created_at' => now_str(), 'updated_at' => now_str(),
        ]);
        DB::exec('UPDATE boards SET topic_count = topic_count + 1, post_count = post_count + 1 WHERE id = ?', [$boardId]);
        DB::exec('UPDATE users SET topic_count = topic_count + 1 WHERE id = ?', [$authorId]);
        audit_log('topic.create', 'topic:' . $tid, $title);
        json_out(['ok' => true, 'id' => (int) $tid], 201);
    }

    public static function topics(array $p): void
    {
        require_staff();
        [$page, $size, $offset] = page_params(15, 100);
        $q = s_inp('q', 60);
        $boardId = i_inp('boardId', 0);
        $tStatus = s_inp('status', 20);      // published / hidden
        $marker = s_inp('marker', 20);       // pinned / digest / locked
        $authorId = i_inp('authorId', 0);
        $sort = s_inp('sort', 20) ?: 'newest';

        $where = ["t.status <> 'deleted'"];
        $params = [];
        if ($q !== '') {
            $where[] = '(t.title LIKE ? OR u.username LIKE ?)';
            $like = '%' . $q . '%';
            array_push($params, $like, $like);
        }
        if ($boardId > 0) { $where[] = 't.board_id = ?'; $params[] = $boardId; }
        if ($tStatus !== '') { $where[] = 't.status = ?'; $params[] = $tStatus; }
        if ($marker === 'pinned') { $where[] = 't.pinned = 1'; }
        elseif ($marker === 'digest') { $where[] = 't.digest = 1'; }
        elseif ($marker === 'locked') { $where[] = 't.locked = 1'; }
        if ($authorId > 0) { $where[] = 't.user_id = ?'; $params[] = $authorId; }
        $whereSql = implode(' AND ', $where);

        $orderBy = match ($sort) {
            'replies' => 't.reply_count DESC',
            'views'   => 't.views DESC',
            'oldest'  => 't.id ASC',
            default   => 't.id DESC',
        };

        $total = (int) DB::val("SELECT COUNT(*) FROM topics t LEFT JOIN users u ON u.id = t.user_id WHERE $whereSql", $params);
        $rows = DB::all(
            "SELECT t.*, u.username, u.id AS author_id, b.id AS board_id_value, b.name AS board_name, b.icon AS board_icon,
                    o.name AS org_name, o.slug AS org_slug
             FROM topics t
             LEFT JOIN users u ON u.id = t.user_id
             LEFT JOIN orgs o ON o.id = t.org_id
             JOIN boards b ON b.id = t.board_id
             WHERE $whereSql ORDER BY $orderBy LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            $params
        );

        $items = [];
        foreach ($rows as $t) {
            $items[] = [
                'id' => (int) $t['id'], 'title' => $t['title'], 'views' => (int) $t['views'],
                'replies' => (int) $t['reply_count'], 'likes' => (int) $t['like_count'],
                'pinned' => (bool) $t['pinned'], 'digest' => (bool) $t['digest'], 'locked' => (bool) $t['locked'],
                'status' => $t['status'], 'author' => $t['username'] ?? '已注销',
                'authorId' => (int) ($t['author_id'] ?? 0),
                'orgId' => (int) ($t['org_id'] ?? 0),
                'org' => empty($t['org_name']) ? null : ['name' => $t['org_name'], 'slug' => $t['org_slug']],
                'boardId' => (int) ($t['board_id_value'] ?? 0),
                'board' => ['name' => $t['board_name'], 'icon' => $t['board_icon']],
                'tags' => topic_tags_parse($t['tags'] ?? ''),
                'createdAt' => $t['created_at'],
            ];
        }
        json_out(['items' => $items, 'total' => $total, 'page' => $page, 'pageSize' => $size, 'pages' => max(1, (int) ceil($total / $size))]);
    }

    /** 后台读取单条帖子的完整可编辑字段 */
    public static function showTopic(array $p): void
    {
        require_staff();
        $id = (int) ($p['id'] ?? 0);
        $t = self::topicForAdmin($id);
        if (!$t) fail('帖子不存在', 404);
        json_out(self::adminTopicPayload($t));
    }

    /** 后台详情查询（带作者与板块名） */
    private static function topicForAdmin(int $id): ?array
    {
        return DB::one(
            "SELECT t.*, u.username AS author_name, b.name AS board_name, b.slug AS board_slug,
                    o.name AS org_name, o.slug AS org_slug
             FROM topics t
             LEFT JOIN users u ON u.id = t.user_id
             LEFT JOIN orgs o ON o.id = t.org_id
             JOIN boards b ON b.id = t.board_id
             WHERE t.id = ?",
            [$id]
        );
    }

    /** 后台统一输出结构，字段名与前台兼容 */
    private static function adminTopicPayload(array $t): array
    {
        return [
            'id'          => (int) $t['id'],
            'title'       => (string) $t['title'],
            'content'     => (string) $t['content'],
            'boardId'     => (int) $t['board_id'],
            'boardName'   => $t['board_name'] ?? '',
            'boardSlug'   => $t['board_slug'] ?? '',
            'authorId'    => (int) $t['user_id'],
            'authorName'  => $t['author_name'] ?? '已注销',
            'orgId'       => (int) ($t['org_id'] ?? 0),
            'orgName'     => $t['org_name'] ?? '',
            'orgSlug'     => $t['org_slug'] ?? '',
            'status'      => $t['status'],
            'pinned'      => (bool) $t['pinned'],
            'digest'      => (bool) $t['digest'],
            'locked'      => (bool) $t['locked'],
            'views'       => (int) $t['views'],
            'likes'       => (int) $t['like_count'],
            'replies'     => (int) $t['reply_count'],
            'createdAt'   => $t['created_at'],
            'updatedAt'   => $t['updated_at'],
            'lastReplyAt' => $t['last_reply_at'],
            'tags'        => is_array($t['tags'] ?? null) ? array_values($t['tags']) : topic_tags_parse($t['tags'] ?? ''),
        ];
    }

    /** 后台编辑：管理员可改全部字段；版主仅保留原有标记/状态能力 */
    public static function updateTopic(array $p): void
    {
        $me = require_staff();
        $isAdmin = is_admin($me);
        $id = (int) ($p['id'] ?? 0);
        $old = self::topicForAdmin($id);
        if (!$old) fail('帖子不存在', 404);

        // 这些字段属于完整编辑，只有管理员可以提交
        $adminOnly = ['title', 'content', 'boardId', 'authorId', 'orgId', 'tags', 'createdAt', 'views', 'likes', 'replies', 'lastReplyAt'];
        if (!$isAdmin) {
            foreach ($adminOnly as $f) {
                if (inp($f) !== null) fail('只有管理员可以修改该字段', 403);
            }
        }

        $data = [];

        if (inp('title') !== null) {
            $v = s_inp('title', 100);
            if (mb_strlen($v, 'UTF-8') < 6) fail('标题至少 6 个字');
            $data['title'] = $v;
        }
        if (inp('content') !== null) {
            $v = s_inp('content', 200000);
            if (mb_strlen($v, 'UTF-8') < 10) fail('正文至少 10 个字');
            $data['content'] = $v;
        }
        if (inp('boardId') !== null) {
            $bid = i_inp('boardId');
            if ($bid <= 0 || !DB::val('SELECT 1 FROM boards WHERE id = ?', [$bid])) fail('板块不存在');
            $data['board_id'] = $bid;
        }
        if (inp('authorId') !== null) {
            $uid = i_inp('authorId');
            if ($uid <= 0 || !DB::val('SELECT 1 FROM users WHERE id = ?', [$uid])) fail('作者不存在');
            $data['user_id'] = $uid;
        }
        if (inp('orgId') !== null) {
            $oid = max(0, i_inp('orgId', 0));
            if ($oid > 0) {
                $org = Orgs::find($oid);
                if (!$org || ($org['status'] ?? '') !== 'active') fail('所选组织不可用，请刷新后重试');
            }
            $data['org_id'] = $oid > 0 ? $oid : null;
        }
        if (inp('status') !== null) {
            $s = s_inp('status', 20);
            if (!in_array($s, ['published', 'hidden'], true)) fail('状态不合法');
            $data['status'] = $s;
        }
        foreach (['pinned', 'digest', 'locked'] as $f) {
            if (inp($f) !== null) $data[$f] = b_inp($f) ? 1 : 0;
        }
        if (inp('tags') !== null) {
            if (!topic_tags_column()) fail('标签存储不可用，请检查数据库结构');
            $data['tags'] = topic_tags_format(inp('tags'));
        }
        if (inp('createdAt') !== null) {
            $v = trim((string) inp('createdAt'));
            if ($v === '') fail('发布时间不能为空');
            $data['created_at'] = self::parseTopicDate($v, '发布时间');
        }
        if (inp('lastReplyAt') !== null) {
            $v = trim((string) inp('lastReplyAt'));
            $data['last_reply_at'] = $v === '' ? null : self::parseTopicDate($v, '最后回复时间');
        }
        foreach (['views' => 'views', 'likes' => 'like_count', 'replies' => 'reply_count'] as $in => $col) {
            if (inp($in) !== null) {
                $n = i_inp($in, -1);
                if ($n < 0) fail('统计数据不能为负数');
                $data[$col] = $n;
            }
        }

        if (!$data) fail('没有需要更新的内容');

        // 组织署名或实际发布人变更时校验：发布人须为该组织有效成员
        $oldOrg = (int) ($old['org_id'] ?? 0);
        $newOrg = array_key_exists('org_id', $data) ? (int) ($data['org_id'] ?? 0) : $oldOrg;
        $newAuthorForOrg = (int) ($data['user_id'] ?? $old['user_id']);
        if ($newOrg > 0 && ($newOrg !== $oldOrg || $newAuthorForOrg !== (int) $old['user_id']) && !Orgs::roleOf($newOrg, $newAuthorForOrg)) {
            fail('所选发布人不是该组织成员');
        }

        $data['updated_at'] = now_str();

        DB::begin();
        try {
            DB::update('topics', $data, 'id = ?', [$id]);

            // 归属变更时同步冗余计数，后台列表与前台统计保持一致
            if (isset($data['user_id']) && (int) $data['user_id'] !== (int) $old['user_id']) {
                DB::exec('UPDATE users SET topic_count = CASE WHEN topic_count > 0 THEN topic_count - 1 ELSE 0 END WHERE id = ?', [(int) $old['user_id']]);
                DB::exec('UPDATE users SET topic_count = topic_count + 1 WHERE id = ?', [(int) $data['user_id']]);
            }
            if (isset($data['board_id']) && (int) $data['board_id'] !== (int) $old['board_id']) {
                DB::exec('UPDATE boards SET topic_count = CASE WHEN topic_count > 0 THEN topic_count - 1 ELSE 0 END WHERE id = ?', [(int) $old['board_id']]);
                DB::exec('UPDATE boards SET topic_count = topic_count + 1 WHERE id = ?', [(int) $data['board_id']]);
            }
            DB::commit();
        } catch (Throwable $e) {
            DB::rollback();
            throw $e;
        }

        $changed = array_keys($data);
        audit_log('topic.update', 'topic:' . $id, json_encode(['fields' => $changed, 'title' => $data['title'] ?? $old['title']], JSON_UNESCAPED_UNICODE));
        json_out(['ok' => true, 'topic' => self::adminTopicPayload(self::topicForAdmin($id))]);
    }

    /** 兼容 datetime-local 与数据库日期格式 */
    private static function parseTopicDate(string $v, string $label): string
    {
        foreach (['Y-m-d\TH:i:s', 'Y-m-d\TH:i', 'Y-m-d H:i:s', 'Y-m-d H:i'] as $fmt) {
            $d = DateTime::createFromFormat($fmt, $v);
            $errors = DateTime::getLastErrors();
            if ($d && (!$errors || ($errors['warning_count'] === 0 && $errors['error_count'] === 0)) && $d->format($fmt) === $v) {
                return $d->format('Y-m-d H:i:s');
            }
        }
        fail($label . '格式不合法');
    }

    public static function deleteTopic(array $p): void
    {
        require_staff();
        $id = (int) ($p['id'] ?? 0);
        $t = DB::one('SELECT * FROM topics WHERE id = ?', [$id]);
        if (!$t) fail('帖子不存在', 404);

        DB::exec("UPDATE topics SET status = 'deleted' WHERE id = ?", [$id]);
        DB::exec('UPDATE boards SET topic_count = CASE WHEN topic_count > 0 THEN topic_count - 1 ELSE 0 END WHERE id = ?', [(int) $t['board_id']]);
        DB::exec('UPDATE users SET topic_count = CASE WHEN topic_count > 0 THEN topic_count - 1 ELSE 0 END WHERE id = ?', [(int) $t['user_id']]);
        audit_log('topic.delete', 'topic:' . $id, $t['title']);
        json_out(['ok' => true]);
    }

    /* ---------------- 公告 ---------------- */
    public static function announcements(array $p): void
    {
        require_staff();
        json_out(['items' => DB::all('SELECT * FROM announcements ORDER BY id DESC')]);
    }

    public static function createAnnouncement(array $p): void
    {
        require_staff();
        $title = s_inp('title', 100);
        $content = s_inp('content', 1000);
        $level = in_array(inp('level'), ['info', 'success', 'warning'], true) ? inp('level') : 'info';
        if ($title === '' || $content === '') fail('标题与内容不能为空');

        $id = DB::insert('announcements', [
            'title' => $title, 'content' => $content, 'level' => $level,
            'active' => 1, 'created_at' => now_str(),
        ]);
        audit_log('announcement.create', 'announcement:' . $id, $title);
        json_out(['id' => $id], 201);
    }

    public static function updateAnnouncement(array $p): void
    {
        require_staff();
        $id = (int) ($p['id'] ?? 0);
        $a = DB::one('SELECT * FROM announcements WHERE id = ?', [$id]);
        if (!$a) fail('公告不存在', 404);

        $data = [];
        if (inp('title') !== null) $data['title'] = s_inp('title', 100);
        if (inp('content') !== null) $data['content'] = s_inp('content', 1000);
        if (inp('level') !== null) $data['level'] = s_inp('level', 20);
        if (inp('active') !== null) $data['active'] = b_inp('active') ? 1 : 0;
        if (!$data) fail('没有需要更新的内容');

        DB::update('announcements', $data, 'id = ?', [$id]);
        json_out(['ok' => true]);
    }

    public static function deleteAnnouncement(array $p): void
    {
        require_staff();
        DB::exec('DELETE FROM announcements WHERE id = ?', [(int) ($p['id'] ?? 0)]);
        json_out(['ok' => true]);
    }

    /* ---------------- 分类 / 板块 ---------------- */
    /** 分类 / 板块的背景包字段：空串=默认卡片；可填多个 id（逗号分隔），逐个校验存在性 */
    private static function bgInput(): string
    {
        $raw = trim(s_inp('background', 500));
        if ($raw === '') return '';
        $ids = function_exists('parse_background_ids') ? parse_background_ids($raw) : array_filter(array_map('trim', explode(',', $raw)), 'strlen');
        if (!$ids) return '';
        $clean = [];
        foreach ($ids as $id) {
            if (!Backgrounds::exists($id)) fail('背景包不存在或已停用，请重新选择：' . $id);
            $clean[] = $id;
        }
        return implode(',', $clean);
    }

    public static function categories(array $p): void
    {
        require_staff();
        json_out([
            'categories' => DB::all('SELECT * FROM resource_categories ORDER BY sort ASC, id ASC'),
            'boards'     => DB::all('SELECT * FROM boards ORDER BY sort ASC, id ASC'),
        ]);
    }

    public static function createCategory(array $p): void
    {
        require_admin();
        $name = s_inp('name', 40);
        $slug = strtolower(preg_replace('/[^a-z0-9\-]/', '', s_inp('slug', 40)));
        if ($name === '' || $slug === '') fail('名称与标识不能为空');
        if (DB::val('SELECT 1 FROM resource_categories WHERE slug = ? OR name = ?', [$slug, $name])) fail('分类已存在');

        $id = DB::insert('resource_categories', [
            'name' => $name, 'slug' => $slug, 'icon' => s_inp('icon', 16) ?: 'layers',
            'description' => s_inp('description', 200), 'color' => s_inp('color', 20) ?: '#7c5cff',
            'background' => self::bgInput(),
            'sort' => i_inp('sort', 99), 'resource_count' => 0,
        ]);
        audit_log('category.create', 'category:' . $id, $name);
        json_out(['id' => $id], 201);
    }

    public static function updateCategory(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $c = DB::one('SELECT * FROM resource_categories WHERE id = ?', [$id]);
        if (!$c) fail('分类不存在', 404);

        $data = [];
        if (inp('name') !== null) {
            $name = s_inp('name', 40);
            if ($name === '') fail('分类名称不能为空');
            if (DB::val('SELECT 1 FROM resource_categories WHERE name = ? AND id <> ?', [$name, $id])) fail('该分类名称已存在');
            $data['name'] = $name;
        }
        if (inp('slug') !== null) {
            $slug = strtolower(preg_replace('/[^a-z0-9\-]/', '', s_inp('slug', 40)));
            if ($slug === '') fail('英文标识不能为空');
            if (DB::val('SELECT 1 FROM resource_categories WHERE slug = ? AND id <> ?', [$slug, $id])) fail('该英文标识已被占用');
            $data['slug'] = $slug;
        }
        if (inp('icon') !== null) $data['icon'] = s_inp('icon', 16);
        if (inp('description') !== null) $data['description'] = s_inp('description', 200);
        if (inp('color') !== null) $data['color'] = s_inp('color', 20);
        if (inp('background') !== null) $data['background'] = self::bgInput();
        if (inp('sort') !== null) $data['sort'] = i_inp('sort', (int) $c['sort']);
        if (!$data) fail('没有需要更新的内容');

        DB::update('resource_categories', $data, 'id = ?', [$id]);
        json_out(['ok' => true]);
    }

    public static function deleteCategory(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $used = (int) DB::val('SELECT COUNT(*) FROM resources WHERE category_id = ?', [$id]);
        if ($used > 0) fail("该分类下还有 {$used} 个资源，无法删除");
        DB::exec('DELETE FROM resource_categories WHERE id = ?', [$id]);
        json_out(['ok' => true]);
    }

    public static function createBoard(array $p): void
    {
        require_admin();
        $name = s_inp('name', 40);
        $slug = strtolower(preg_replace('/[^a-z0-9\-]/', '', s_inp('slug', 40)));
        if ($name === '' || $slug === '') fail('名称与标识不能为空');
        if (DB::val('SELECT 1 FROM boards WHERE slug = ? OR name = ?', [$slug, $name])) fail('板块已存在');

        $id = DB::insert('boards', [
            'name' => $name, 'slug' => $slug, 'icon' => s_inp('icon', 16) ?: 'chat',
            'description' => s_inp('description', 1000), 'color' => s_inp('color', 20) ?: '#22d3ee',
            'background' => self::bgInput(),
            'sort' => i_inp('sort', 99), 'topic_count' => 0, 'post_count' => 0,
        ]);
        audit_log('board.create', 'board:' . $id, $name);
        json_out(['id' => $id], 201);
    }

    public static function updateBoard(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $b = DB::one('SELECT * FROM boards WHERE id = ?', [$id]);
        if (!$b) fail('板块不存在', 404);

        $data = [];
        if (inp('name') !== null) {
            $name = s_inp('name', 40);
            if ($name === '') fail('板块名称不能为空');
            if (DB::val('SELECT 1 FROM boards WHERE name = ? AND id <> ?', [$name, $id])) fail('该板块名称已存在');
            $data['name'] = $name;
        }
        if (inp('slug') !== null) {
            $slug = strtolower(preg_replace('/[^a-z0-9\-]/', '', s_inp('slug', 40)));
            if ($slug === '') fail('英文标识不能为空');
            if (DB::val('SELECT 1 FROM boards WHERE slug = ? AND id <> ?', [$slug, $id])) fail('该英文标识已被占用');
            $data['slug'] = $slug;
        }
        if (inp('description') !== null) $data['description'] = s_inp('description', 1000);
        if (inp('icon') !== null) $data['icon'] = s_inp('icon', 16);
        if (inp('color') !== null) $data['color'] = s_inp('color', 20);
        if (inp('background') !== null) $data['background'] = self::bgInput();
        if (inp('sort') !== null) $data['sort'] = i_inp('sort', (int) $b['sort']);
        if (!$data) fail('没有需要更新的内容');

        DB::update('boards', $data, 'id = ?', [$id]);
        json_out(['ok' => true]);
    }

    public static function deleteBoard(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $used = (int) DB::val('SELECT COUNT(*) FROM topics WHERE board_id = ?', [$id]);
        if ($used > 0) fail("该板块下还有 {$used} 个帖子，无法删除");
        DB::exec('DELETE FROM boards WHERE id = ?', [$id]);
        json_out(['ok' => true]);
    }

    /* ---------------- 日志 ---------------- */
    /** 操作审计：支持关键词 / 动作类别 / 操作者 / 起止日期筛选 */
    public static function logs(array $p): void
    {
        require_admin();
        [$page, $size, $offset] = page_params(20, 100);

        $q      = s_inp('q', 100);
        $action = s_inp('action', 60);
        $admin  = s_inp('admin', 50);
        $from   = s_inp('from', 10);
        $to     = s_inp('to', 10);

        $where = ['1 = 1'];
        $params = [];
        if ($q !== '') {
            $like = '%' . $q . '%';
            $where[] = '(action LIKE ? OR target LIKE ? OR detail LIKE ? OR admin_name LIKE ?)';
            array_push($params, $like, $like, $like, $like);
        }
        if ($action !== '') {
            // 支持按动作前缀（resource / topic / org...）或完整动作名筛选
            $where[] = '(action = ? OR action LIKE ?)';
            array_push($params, $action, $action . '.%');
        }
        if ($admin !== '') {
            $where[] = 'admin_name LIKE ?';
            $params[] = '%' . $admin . '%';
        }
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $from)) {
            $where[] = 'created_at >= ?';
            $params[] = $from . ' 00:00:00';
        }
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) {
            $where[] = 'created_at <= ?';
            $params[] = $to . ' 23:59:59';
        }
        $whereSql = implode(' AND ', $where);

        $total = (int) DB::val("SELECT COUNT(*) FROM admin_logs WHERE $whereSql", $params);
        $rows = DB::all(
            "SELECT * FROM admin_logs WHERE $whereSql ORDER BY id DESC LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            $params
        );
        json_out(['items' => $rows, 'total' => $total, 'page' => $page, 'pageSize' => $size, 'pages' => max(1, (int) ceil($total / $size))]);
    }

    /** PHP 错误日志：读取 storage/logs 下日志文件尾部（默认 32KB，最大 200KB） */
    public static function phpLogs(array $p): void
    {
        require_admin();
        $dir = ROOT . '/storage/logs';
        $allowed = '/^(php-error\.log|app-\d{4}-\d{2}\.log)$/';
        $files = [];
        if (is_dir($dir)) {
            foreach (scandir($dir) ?: [] as $name) {
                if ($name === '.' || $name === '..' || !preg_match($allowed, $name)) continue;
                $abs = $dir . '/' . $name;
                if (!is_file($abs)) continue;
                $files[] = [
                    'name'  => $name,
                    'size'  => (int) filesize($abs),
                    'mtime' => date('Y-m-d H:i:s', (int) filemtime($abs)),
                ];
            }
        }
        // 最近更新的日志排前面，默认查看最新文件
        usort($files, static fn($a, $b) => strcmp($b['mtime'], $a['mtime']) ?: strcmp($b['name'], $a['name']));

        $file = basename(s_inp('file', 80));
        if ($file === '' || !preg_match($allowed, $file)) $file = $files[0]['name'] ?? '';
        $tailKb = i_inp('tail', 32);
        if ($tailKb < 4) $tailKb = 4;
        if ($tailKb > 200) $tailKb = 200;

        $content = '';
        $size = 0;
        $truncated = false;
        if ($file !== '') {
            $abs = $dir . '/' . $file;
            if (is_file($abs)) {
                $size = (int) filesize($abs);
                $maxBytes = $tailKb * 1024;
                $readBytes = min($size, $maxBytes);
                $truncated = $size > $readBytes;
                $fp = @fopen($abs, 'rb');
                if ($fp) {
                    if ($truncated) @fseek($fp, -$readBytes, SEEK_END);
                    $raw = $readBytes > 0 ? (string) fread($fp, $readBytes) : '';
                    fclose($fp);
                    // 截断时可能切在多字节字符或半行中间，丢掉第一行残片
                    if ($truncated && ($pos = strpos($raw, "\n")) !== false && $pos < 4096) {
                        $raw = substr($raw, $pos + 1);
                    }
                    $content = mb_scrub($raw, 'UTF-8');
                }
            }
        }

        json_out([
            'files'     => $files,
            'file'      => $file,
            'tailKb'    => $tailKb,
            'maxTailKb' => 200,
            'size'      => $size,
            'truncated' => $truncated,
            'content'   => $content,
        ]);
    }

    /* ---------------- 批量操作 ---------------- */
    /**
     * POST admin/batch
     * { type: resources|topics|users, action: approve|reject|delete|ban|unban|pin|digest|lock, ids: [] }
     */
    public static function batch(array $p): void
    {
        $me = require_staff();
        $isAdmin = $me['role'] === 'admin';

        $type   = trim((string) inp('type', ''));
        $action = trim((string) inp('action', ''));
        $ids    = inp('ids', []);
        $reason = trim((string) inp('reason', ''));
        $value  = inp('value', null);   // 批量设置的目标值（角色 / 积分等）

        if (!is_array($ids)) fail('参数格式不正确');
        $ids = array_values(array_unique(array_filter(array_map('intval', $ids), fn($v) => $v > 0)));
        if (!$ids) fail('请先选择要操作的记录');
        if (count($ids) > 200) fail('单次最多处理 200 条');

        $ok = 0;
        $failed = [];

        foreach ($ids as $id) {
            try {
                if ($type === 'resources') {
                    self::batchResource($id, $action, $reason, $me);
                } elseif ($type === 'topics') {
                    self::batchTopic($id, $action, $me);
                } elseif ($type === 'users') {
                    if (!$isAdmin) fail('仅管理员可管理账号');
                    self::batchUser($id, $action, $me, $value);
                } else {
                    fail('未知的操作对象');
                }
                $ok++;
            } catch (Throwable $e) {
                $failed[] = ['id' => $id, 'error' => $e->getMessage()];
            }
        }

        audit_log('batch.' . $type . '.' . $action, '', $ok . ' 成功 / ' . count($failed) . ' 失败');
        json_out(['ok' => true, 'affected' => $ok, 'failed' => $failed]);
    }

    private static function batchResource(int $id, string $action, string $reason, array $me): void
    {
        $r = DB::one('SELECT * FROM resources WHERE id = ?', [$id]);
        if (!$r) fail('资源不存在');

        if ($action === 'approve') {
            if ($r['status'] === 'approved') return;
            DB::update('resources', ['status' => 'approved', 'reject_reason' => null, 'updated_at' => now_str()], 'id = ?', [$id]);
            DB::exec('UPDATE resource_categories SET resource_count = resource_count + 1 WHERE id = ?', [(int) $r['category_id']]);
            DB::exec('UPDATE users SET resource_count = resource_count + 1 WHERE id = ?', [(int) $r['user_id']]);
            $award = pts('approved', 50);
            add_points((int) $r['user_id'], $award, '资源审核通过');
            notify((int) $r['user_id'], 'system', '资源审核通过', '《' . $r['title'] . '》已上线', '/resource.html?id=' . $id);
            return;
        }

        if ($action === 'reject') {
            if ($reason === '') $reason = '未通过审核';
            DB::update('resources', ['status' => 'rejected', 'reject_reason' => $reason, 'updated_at' => now_str()], 'id = ?', [$id]);
            notify((int) $r['user_id'], 'system', '资源未通过审核', '《' . $r['title'] . '》：' . $reason, '/resource.html?id=' . $id);
            return;
        }

        if ($action === 'hide') {
            if ($r['status'] === 'approved') {
                DB::exec('UPDATE resource_categories SET resource_count = CASE WHEN resource_count > 0 THEN resource_count - 1 ELSE 0 END WHERE id = ?', [(int) $r['category_id']]);
                DB::exec('UPDATE users SET resource_count = CASE WHEN resource_count > 0 THEN resource_count - 1 ELSE 0 END WHERE id = ?', [(int) $r['user_id']]);
            }
            DB::update('resources', ['status' => 'hidden'], 'id = ?', [$id]);
            return;
        }

        if ($action === 'feature') { DB::update('resources', ['is_featured' => 1], 'id = ?', [$id]); return; }
        if ($action === 'unfeature') { DB::update('resources', ['is_featured' => 0], 'id = ?', [$id]); return; }
        if ($action === 'pin') { DB::update('resources', ['pinned' => 1], 'id = ?', [$id]); return; }
        if ($action === 'unpin') { DB::update('resources', ['pinned' => 0], 'id = ?', [$id]); return; }

        if ($action === 'delete') {
            if ($r['status'] === 'approved') {
                DB::exec('UPDATE resource_categories SET resource_count = CASE WHEN resource_count > 0 THEN resource_count - 1 ELSE 0 END WHERE id = ?', [(int) $r['category_id']]);
                DB::exec('UPDATE users SET resource_count = CASE WHEN resource_count > 0 THEN resource_count - 1 ELSE 0 END WHERE id = ?', [(int) $r['user_id']]);
            }
            if (!empty($r['file_path'])) {
                Storage::deleteByPath($r['file_path']);
            }
            ViewStats::purge('resource', $id);
            DB::exec('DELETE FROM resources WHERE id = ?', [$id]);
            return;
        }

        fail('不支持的操作：' . $action);
    }

    private static function batchTopic(int $id, string $action, array $me): void
    {
        $t = DB::one('SELECT id, title, user_id FROM topics WHERE id = ?', [$id]);
        if (!$t) fail('帖子不存在');

        $map = [
            'delete' => ['status' => 'deleted'],
            'pin'    => ['pinned' => 1],
            'unpin'  => ['pinned' => 0],
            'digest' => ['digest' => 1],
            'undigest' => ['digest' => 0],
            'lock'   => ['locked' => 1],
            'unlock' => ['locked' => 0],
        ];
        if (!isset($map[$action])) fail('不支持的操作：' . $action);

        DB::update('topics', $map[$action], 'id = ?', [$id]);
    }

    private static function batchUser(int $id, string $action, array $me, $value = null): void
    {
        $u = DB::one('SELECT id, username, role FROM users WHERE id = ?', [$id]);
        if (!$u) fail('用户不存在');
        if ((int) $u['id'] === (int) $me['id']) fail('不能对自己执行该操作');

        if ($action === 'ban') {
            if ($u['role'] === 'admin') fail('不能封禁管理员');
            DB::update('users', ['status' => 'banned', 'ban_reason' => '批量封禁'], 'id = ?', [$id]);
            remember_forget_all($id);
            return;
        }
        if ($action === 'unban') {
            DB::update('users', ['status' => 'active', 'ban_reason' => null], 'id = ?', [$id]);
            return;
        }
        if ($action === 'setRole') {
            $role = (string) $value;
            if (!in_array($role, ['user', 'moderator', 'admin'], true)) fail('角色不合法');
            DB::update('users', ['role' => $role], 'id = ?', [$id]);
            return;
        }
        if ($action === 'addPoints') {
            $delta = (int) $value;
            if ($delta === 0) return;
            add_points($id, $delta, '管理员批量调整');
            return;
        }
        if ($action === 'setLevel') {
            $lv = (int) $value;
            if ($lv !== 0 && !in_array($lv, array_column(Levels::config(), 'lv'), true)) fail('等级不合法');
            Levels::setOverride($id, $lv ?: null);
            return;
        }
        if ($action === 'delete') {
            if ($u['role'] === 'admin') fail('不能删除管理员');
            DB::exec('DELETE FROM users WHERE id = ?', [$id]);
            return;
        }
        fail('不支持的操作：' . $action);
    }

    /* ---------------- 下载统计 ---------------- */
    /** 每个文件的累计下载次数（主站资源文件 + VCS 庆典包），实时读取 */
    public static function downloadStats(array $p): void
    {
        require_staff();
        $counts = DownloadStats::counts();

        $rows = DB::all(
            "SELECT r.id, r.title, r.file_name, r.file_path, r.file_size, r.status, u.username
             FROM resources r LEFT JOIN users u ON u.id = r.user_id
             WHERE r.file_path IS NOT NULL AND r.file_path <> ''
             ORDER BY r.id DESC"
        );
        $resources = [];
        $resTotal = 0;
        foreach ($rows as $r) {
            $id = (int) $r['id'];
            $c = (int) ($counts['resource'][$id] ?? 0);
            $resTotal += $c;
            $fileName = trim((string) ($r['file_name'] ?? ''));
            if ($fileName === '') $fileName = basename((string) $r['file_path']);
            $resources[] = [
                'id'        => $id,
                'title'     => (string) $r['title'],
                'fileName'  => $fileName,
                'fileSize'  => (int) $r['file_size'],
                'status'    => (string) $r['status'],
                'author'    => (string) ($r['username'] ?? '已注销'),
                'downloads' => $c,
            ];
        }
        usort($resources, fn($a, $b) => ($b['downloads'] <=> $a['downloads']) ?: ($b['id'] <=> $a['id']));

        $vcs = [];
        $vcsTotal = 0;
        foreach (VcsPackages::all() as $it) {
            $id = (int) $it['id'];
            $c = (int) ($counts['vcs'][$id] ?? 0);
            $vcsTotal += $c;
            $vcs[] = [
                'id'        => $id,
                'title'     => (string) $it['title'],
                'filename'  => (string) ($it['filename'] ?? ''),
                'size'      => (int) ($it['size'] ?? 0),
                'enabled'   => !empty($it['enabled']),
                'downloads' => $c,
            ];
        }
        usort($vcs, fn($a, $b) => ($b['downloads'] <=> $a['downloads']) ?: ($b['id'] <=> $a['id']));

        json_out([
            'generatedAt' => date('Y-m-d H:i:s'),
            'resources'   => $resources,
            'vcs'         => $vcs,
            'summary'     => [
                'resourceFiles'     => count($resources),
                'resourceDownloads' => $resTotal,
                'vcsFiles'          => count($vcs),
                'vcsDownloads'      => $vcsTotal,
            ],
        ]);
    }
}

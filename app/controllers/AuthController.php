<?php
/**
 * 认证：注册 / 登录 / 登出 / 当前用户 / 签到
 */
class AuthController
{
    public static function register(array $p): void
    {
        require_installed();
        if (!Settings::bool('reg.enabled', true)) {
            fail(Settings::get('reg.hint', '') ?: '站点暂未开放注册，请稍后再来', 403);
        }
        throttle('reg', 10, 600);

        $username = s_inp('username', 24);
        $email = strtolower(s_inp('email', 120));
        $password = (string) inp('password', '');

        if (!preg_match('/^[a-zA-Z0-9_\x{4e00}-\x{9fa5}]{3,20}$/u', $username)) {
            fail('用户名需 3-20 位，仅限中英文、数字、下划线');
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail('邮箱格式不正确');
        if (strlen($password) < 8 || strlen($password) > 64) fail('密码长度需 8-64 位');
        if (!preg_match('/[a-zA-Z]/', $password) || !preg_match('/\d/', $password)) fail('密码需同时包含字母与数字');

        $exists = DB::one('SELECT id FROM users WHERE username = ? OR email = ?', [$username, $email]);
        if ($exists) fail('用户名或邮箱已被注册', 409);

        $uid = DB::insert('users', [
            'username'   => $username,
            'email'      => $email,
            'password'   => password_hash($password, PASSWORD_BCRYPT),
            'role'       => 'user',
            'points'     => 0,
            'status'     => 'active',
            'created_at' => now_str(),
        ]);
        add_points($uid, pts('register', 100), '注册奖励');

        login_user($uid);
        $u = DB::one('SELECT * FROM users WHERE id = ?', [$uid]);
        json_out(['user' => public_user($u)], 201);
    }

    public static function login(array $p): void
    {
        require_installed();
        throttle('login', 15, 300);

        $login = s_inp('login', 120);
        if ($login === '') $login = s_inp('username', 120);
        if ($login === '') $login = s_inp('email', 120);
        $password = (string) inp('password', '');
        if ($login === '' || $password === '') fail('请输入账号与密码');

        $u = DB::one('SELECT * FROM users WHERE username = ? OR email = ?', [$login, strtolower($login)]);
        if (!$u || !password_verify($password, $u['password'])) fail('账号或密码错误', 401);
        if ($u['status'] === 'banned') fail('账号已被封禁：' . ($u['ban_reason'] ?: '违反社区规则'), 403);

        login_user((int) $u['id']);
        $u = DB::one('SELECT * FROM users WHERE id = ?', [(int) $u['id']]);
        json_out(['user' => public_user($u)]);
    }

    public static function logout(array $p): void
    {
        logout_user();
        json_out(['ok' => true]);
    }

    public static function me(array $p): void
    {
        require_installed();
        $u = current_user();
        if (!$u) json_out(['user' => null]);

        $uid = (int) $u['id'];
        // 通知未读（铃铛）与私信未读（私信图标）分开统计，私信不再合并进通知红点
        $unread = (int) DB::val('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0', [$uid]);
        $dmUnread = 0;
        try {
            if (class_exists('DmController')) {
                // 私信：个人收件 + 自己任负责人/管理员且 active 的组织收件
                $dmUnread = DmController::unreadForUser($uid);
            }
        } catch (Throwable $e) {}
        $checked = (bool) DB::val('SELECT 1 FROM checkins WHERE user_id = ? AND day = ?', [$uid, today_str()]);
        $favCount = (int) DB::val('SELECT COUNT(*) FROM favorites WHERE user_id = ?', [$uid]);
        $downloads = (int) DB::val('SELECT COUNT(*) FROM downloads WHERE user_id = ?', [$uid]);

        json_out([
            'user'          => public_user($u),
            'unread'        => $unread,
            'dmUnread'      => $dmUnread,
            'checkedIn'     => $checked,
            'favCount'      => $favCount,
            'downloadCount' => $downloads,
        ]);
    }

    public static function checkin(array $p): void
    {
        if (!Settings::bool('checkin.enabled', true)) fail('本站未开启签到功能', 403);
        $u = require_login();
        $uid = (int) $u['id'];
        $day = today_str();

        if (DB::val('SELECT 1 FROM checkins WHERE user_id = ? AND day = ?', [$uid, $day])) {
            fail('今天已经签到过了');
        }
        $base = pts('checkin', 10);

        // 先落记录（points 先写 0），唯一约束 user_id+day 负责挡并发
        try {
            DB::insert('checkins', ['user_id' => $uid, 'day' => $day, 'points' => 0, 'created_at' => now_str()]);
        } catch (Throwable $t) {
            fail('今天已经签到过了');
        }

        // 连续签到天数：从今天往回数
        $streak = 0;
        $cursor = strtotime($day);
        while (DB::val('SELECT 1 FROM checkins WHERE user_id = ? AND day = ?', [$uid, date('Y-m-d', $cursor)])) {
            $streak++;
            $cursor -= 86400;
            if ($streak > 3650) break;
        }

        // 里程碑额外奖励：只在正好连续第 3 / 7 / 30 天给一次
        $bonus = 0;
        if (in_array($streak, [3, 7, 30], true)) {
            $bonus = max(0, Settings::int('points.checkin_bonus_' . $streak, 0));
        }
        $totalPts = $base + $bonus;

        DB::exec('UPDATE checkins SET points = ? WHERE user_id = ? AND day = ?', [$totalPts, $uid, $day]);
        add_points(
            $uid,
            $totalPts,
            $bonus > 0 ? "每日签到（连续 {$streak} 天奖励 +{$bonus}）" : '每日签到'
        );

        $total = (int) DB::val('SELECT points FROM users WHERE id = ?', [$uid]);
        json_out([
            'points'    => $base,
            'bonus'     => $bonus,
            'total'     => $total,
            'streak'    => $streak,
            'milestone' => $bonus > 0 ? $streak : 0,
        ]);
    }

    /** 当月签到日历 */
    public static function checkinCalendar(array $p): void
    {
        require_installed();
        $u = current_user();
        if (!$u) json_out(['loggedIn' => false]);
        $uid = (int) $u['id'];

        $month = date('Y-m');
        $first = $month . '-01';
        $total = (int) date('t', strtotime($first));
        // 1 = 周一 … 7 = 周日
        $firstDay = (int) date('N', strtotime($first));

        $rows = DB::all(
            'SELECT day, points FROM checkins WHERE user_id = ? AND day LIKE ?',
            [$uid, $month . '-%']
        );
        $days = [];
        foreach ($rows as $r) {
            $d = (int) substr((string) $r['day'], 8, 2);
            if ($d >= 1 && $d <= $total) $days[$d] = (int) $r['points'];
        }

        json_out([
            'loggedIn' => true,
            'month'    => $month,
            'total'    => $total,
            'firstDay' => $firstDay,
            'days'     => $days,
            'checkedIn'=> isset($days[(int) date('j')]),
        ]);
    }

    public static function checkinStatus(array $p): void
    {
        require_installed();
        $u = current_user();
        if (!$u) json_out(['loggedIn' => false]);
        $uid = (int) $u['id'];
        json_out([
            'loggedIn'  => true,
            'checkedIn' => (bool) DB::val('SELECT 1 FROM checkins WHERE user_id = ? AND day = ?', [$uid, today_str()]),
            'totalDays' => (int) DB::val('SELECT COUNT(*) FROM checkins WHERE user_id = ?', [$uid]),
        ]);
    }

    /* ---------------- 忘记密码 ---------------- */

    /** 发送重置邮件（不暴露邮箱是否注册） */
    public static function forgot(array $p): void
    {
        require_installed();
        throttle('forgot', 5, 900);

        if (!Settings::bool('smtp.enabled')) {
            fail('本站暂未开启邮件服务，请联系管理员重置密码', 400);
        }

        $email = strtolower(s_inp('email', 120));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail('邮箱格式不正确');

        $u = DB::one("SELECT id, username FROM users WHERE email = ? AND status = 'active'", [$email]);

        if ($u) {
            $token = bin2hex(random_bytes(32));
            DB::exec('DELETE FROM password_resets WHERE user_id = ?', [(int) $u['id']]);
            DB::insert('password_resets', [
                'user_id'    => (int) $u['id'],
                'token'      => $token,
                'expires_at' => date('Y-m-d H:i:s', time() + 1800),
                'created_at' => now_str(),
            ]);

            $site = site_meta();
            $link = site_base_url() . '/reset.html?token=' . $token;
            $html = '<p>你好，' . htmlspecialchars($u['username'], ENT_QUOTES) . '：</p>'
                . '<p>有人在 ' . htmlspecialchars($site['name'], ENT_QUOTES) . ' 申请重置你这个邮箱对应的密码。</p>'
                . '<p><a href="' . $link . '" style="display:inline-block;padding:11px 22px;background:#d94f6d;color:#fff;border-radius:8px;text-decoration:none">设置新密码</a></p>'
                . '<p style="color:#888;font-size:12px">链接 30 分钟内有效。如果按钮点不开，请复制这个地址：<br>' . $link . '</p>'
                . '<p style="color:#888;font-size:12px">如果不是你本人操作，忽略这封邮件即可，密码不会被修改。</p>';

            $mailer = new Mailer();
            $mailer->send($email, '【' . $site['name'] . '】重置密码', $html);
        }

        json_out([
            'ok'      => true,
            'message' => '如果该邮箱已注册，重置链接已发送，请查收（也看看垃圾箱）',
        ]);
    }

    /** 校验 token 是否可用 */
    public static function verifyReset(array $p): void
    {
        require_installed();
        $token = trim((string) ($_GET['token'] ?? ''));
        $row = self::resetRow($token);
        if (!$row) fail('链接无效或已过期，请重新申请', 400);

        json_out([
            'ok'       => true,
            'username' => $row['username'],
            'expires'  => $row['expires_at'],
        ]);
    }

    /** 用 token 设置新密码 */
    public static function resetPassword(array $p): void
    {
        require_installed();
        throttle('reset', 10, 900);

        $token = trim((string) inp('token', ''));
        $pwd   = (string) inp('password', '');

        if (strlen($pwd) < 8 || !preg_match('/[a-zA-Z]/', $pwd) || !preg_match('/\d/', $pwd)) {
            fail('密码至少 8 位，且需同时包含字母与数字');
        }

        $row = self::resetRow($token);
        if (!$row) fail('链接无效或已过期，请重新申请', 400);

        DB::update('users', [
            'password'   => hash_password($pwd),
            'updated_at' => now_str(),
        ], 'id = ?', [(int) $row['user_id']]);

        DB::exec('UPDATE password_resets SET used_at = ? WHERE id = ?', [now_str(), (int) $row['id']]);
        DB::exec('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL', [(int) $row['user_id']]);

        json_out(['ok' => true, 'username' => $row['username']]);
    }

    /** 取一条未使用且未过期的重置记录 */
    private static function resetRow(string $token): ?array
    {
        if ($token === '' || strlen($token) < 32) return null;
        return DB::one(
            'SELECT r.id, r.user_id, r.expires_at, u.username
             FROM password_resets r
             JOIN users u ON u.id = r.user_id
             WHERE r.token = ? AND r.used_at IS NULL AND r.expires_at > ?
             LIMIT 1',
            [$token, now_str()]
        );
    }
}

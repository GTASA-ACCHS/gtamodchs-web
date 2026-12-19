<?php
/**
 * 认证：注册 / 登录 / 登出 / 当前用户 / 签到
 */
class AuthController
{
    /** 注册验证码有效期（秒） / 单条验证码最多输错次数 */
    private const CODE_TTL = 600;
    private const CODE_MAX_TRIES = 5;

    /** 幂等建表：注册邮箱验证码（老站升级无需手动 SQL） */
    public static function ensureSchema(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;
        try {
            if (Settings::get('db.email_codes_v1', '') === '1') return;
            if (DB::driver() === 'sqlite') {
                DB::conn()->exec('CREATE TABLE IF NOT EXISTS email_codes (
                    id         INTEGER PRIMARY KEY AUTOINCREMENT,
                    email      TEXT NOT NULL,
                    code_hash  TEXT NOT NULL,
                    ip_hash    TEXT NOT NULL DEFAULT \'\',
                    tries      INTEGER NOT NULL DEFAULT 0,
                    expires_at TEXT NOT NULL,
                    used_at    TEXT,
                    created_at TEXT NOT NULL
                )');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_email_codes_email ON email_codes (email)');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_email_codes_created ON email_codes (created_at)');
            } else {
                if (!DB::val("SHOW TABLES LIKE 'email_codes'")) {
                    DB::conn()->exec('CREATE TABLE email_codes (
                        id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
                        email      VARCHAR(120) NOT NULL,
                        code_hash  VARCHAR(255) NOT NULL,
                        ip_hash    VARCHAR(64) NOT NULL DEFAULT \'\',
                        tries      INT UNSIGNED NOT NULL DEFAULT 0,
                        expires_at DATETIME NOT NULL,
                        used_at    DATETIME DEFAULT NULL,
                        created_at DATETIME NOT NULL,
                        PRIMARY KEY (id),
                        KEY idx_email_codes_email (email),
                        KEY idx_email_codes_created (created_at)
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
                }
            }
            Settings::put('db.email_codes_v1', '1');
        } catch (Throwable $e) {
            app_log('ensure_email_codes_schema failed: ' . $e->getMessage());
        }
    }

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

        // 开启「注册邮箱验证」且 SMTP 可用时，必须通过邮箱验证码
        if (self::emailVerifyRequired()) {
            $code = preg_replace('/\D+/', '', s_inp('code', 12));
            self::consumeEmailCode($email, (string) $code);
        }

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

        login_user($uid, b_inp('remember', true));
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

        login_user((int) $u['id'], b_inp('remember', true));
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
            'password' => password_hash($pwd, PASSWORD_BCRYPT),
        ], 'id = ?', [(int) $row['user_id']]);

        DB::exec('UPDATE password_resets SET used_at = ? WHERE id = ?', [now_str(), (int) $row['id']]);
        DB::exec('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL', [(int) $row['user_id']]);
        // 重置密码后让所有「记住登录」失效，需用新密码重新登录
        remember_forget_all((int) $row['user_id']);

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

    /* ============================================================
       注册邮箱验证码 / 用户名查重
       ============================================================ */

    /** 注册是否强制邮箱验证（开关 + SMTP 都满足才开启） */
    private static function emailVerifyRequired(): bool
    {
        return Settings::bool('reg.verify_email', true) && Settings::bool('smtp.enabled');
    }

    /** 校验并消费验证码；输错累计次数，超限作废 */
    private static function consumeEmailCode(string $email, string $code): void
    {
        if ($code === '') fail('请输入邮箱收到的 6 位验证码', 400);
        $row = DB::one('SELECT * FROM email_codes WHERE email = ? AND used_at IS NULL ORDER BY id DESC LIMIT 1', [$email]);
        if (!$row) fail('请先获取邮箱验证码', 400);
        if (strtotime((string) $row['expires_at']) < time()) fail('验证码已过期，请重新获取', 400);
        if ((int) $row['tries'] >= self::CODE_MAX_TRIES) fail('验证码错误次数过多，请重新获取', 400);
        if (!password_verify($code, (string) $row['code_hash'])) {
            DB::exec('UPDATE email_codes SET tries = tries + 1 WHERE id = ?', [(int) $row['id']]);
            $left = self::CODE_MAX_TRIES - ((int) $row['tries'] + 1);
            fail($left > 0 ? '验证码不正确，还可尝试 ' . $left . ' 次' : '验证码错误次数过多，请重新获取', 400);
        }
        DB::exec('UPDATE email_codes SET used_at = ? WHERE id = ?', [now_str(), (int) $row['id']]);
    }

    /** 发送注册邮箱验证码（需先通过发码滑块人机验证） */
    public static function sendCode(array $p): void
    {
        require_installed();
        if (!Settings::bool('reg.enabled', true)) {
            fail(Settings::get('reg.hint', '') ?: '站点暂未开放注册，请稍后再来', 403);
        }
        if (!self::emailVerifyRequired()) fail('本站未开启邮箱验证，直接注册即可', 400);
        throttle('send_code', 20, 600);

        $email = strtolower(s_inp('email', 120));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail('邮箱格式不正确');
        if (DB::val('SELECT id FROM users WHERE email = ?', [$email])) {
            fail('该邮箱已注册，请直接登录或找回密码', 409);
        }

        // 滑动验证凭证：5 分钟内有效，一次性使用
        $gate = $_SESSION['reg_code_gate'] ?? null;
        if (!$gate || time() > (int) ($gate['exp'] ?? 0)) fail('请先完成人机验证', 403);

        // 同邮箱 60 秒 1 次
        $last = DB::val('SELECT created_at FROM email_codes WHERE email = ? ORDER BY id DESC LIMIT 1', [$email]);
        $lastTs = $last ? strtotime((string) $last) : 0;
        if ($lastTs > time() - 60) {
            fail('发送过于频繁，请 ' . max(1, 60 - (time() - $lastTs)) . ' 秒后再试', 429);
        }
        // 同 IP 每小时 10 次 + 全站每天 180 次（保护发信额度）
        $ipHash = substr(hash('sha256', 'code|' . client_ip()), 0, 24);
        if (!RateLimit::hit('mail:code:ip:' . $ipHash, 10, 'hour')) fail('发送过于频繁，请稍后再试', 429);
        if (!RateLimit::hit('mail:code:all', 180, 'day')) fail('今日验证码发送量已达上限，请明天再试或联系管理员', 429);

        // 滑块凭证一次性消费
        unset($_SESSION['reg_code_gate'], $_SESSION['reg_slide']);

        $code = (string) random_int(100000, 999999);
        DB::exec('DELETE FROM email_codes WHERE email = ?', [$email]);
        DB::insert('email_codes', [
            'email'      => $email,
            'code_hash'  => password_hash($code, PASSWORD_BCRYPT),
            'ip_hash'    => $ipHash,
            'tries'      => 0,
            'expires_at' => date('Y-m-d H:i:s', time() + self::CODE_TTL),
            'used_at'    => null,
            'created_at' => now_str(),
        ]);
        if (random_int(1, 30) === 1) {
            DB::exec('DELETE FROM email_codes WHERE created_at < ?', [date('Y-m-d H:i:s', time() - 86400)]);
        }

        $site = site_meta();
        $html = '<p>你好：</p>'
            . '<p>你正在注册 ' . htmlspecialchars($site['name'], ENT_QUOTES) . '，本次邮箱验证码是：</p>'
            . '<p style="font-size:26px;font-weight:700;letter-spacing:6px;color:#d94f6d">' . $code . '</p>'
            . '<p style="color:#888;font-size:12px">验证码 10 分钟内有效，仅可使用一次，请勿转发给他人。</p>'
            . '<p style="color:#888;font-size:12px">如果不是你本人操作，忽略这封邮件即可。</p>';

        $mailer = new Mailer();
        $ok = $mailer->send($email, '【' . $site['name'] . '】注册验证码', $html);
        if (!$ok) {
            app_log('send register code failed: ' . $mailer->lastError());
            fail('验证码邮件发送失败，请稍后再试', 502);
        }
        audit_log('auth.send_code', $email, '');
        json_out([
            'ok'       => true,
            'resendIn' => 60,
            'message'  => '验证码已发送，请查收邮箱（没收到也看看垃圾箱），10 分钟内有效',
        ]);
    }

    /** 发码滑块挑战（未登录可用） */
    public static function codeChallenge(array $p): void
    {
        require_installed();
        $ipHash = substr(hash('sha256', 'slide|' . client_ip()), 0, 24);
        if (!RateLimit::hit('slide:reg:ip:' . $ipHash, 60, 'hour')) fail('请求过于频繁，请稍后再试', 429);
        $token = bin2hex(random_bytes(16));
        $_SESSION['reg_slide'] = ['token' => $token, 'at' => microtime(true), 'exp' => time() + 120];
        json_out(['token' => $token, 'serverTime' => (int) round(microtime(true) * 1000)]);
    }

    /** 发码滑块轨迹校验：通过则签发 5 分钟凭证（供 send-code 一次性消费） */
    public static function codeCheck(array $p): void
    {
        require_installed();
        $token = s_inp('token', 80);
        $duration = max(0, i_inp('duration', 0));
        $rawPoints = inp('points', []);
        $points = is_array($rawPoints) ? array_slice($rawPoints, 0, 150) : [];

        $c = $_SESSION['reg_slide'] ?? null;
        unset($_SESSION['reg_slide']);
        if (!$c || !hash_equals((string) ($c['token'] ?? ''), $token)) fail('验证已失效，请重试', 400);
        if (time() > (int) ($c['exp'] ?? 0)) fail('验证超时，请重试', 400);

        $err = self::trajectoryError($points, $duration);
        if ($err !== null) fail($err, 403);

        $_SESSION['reg_code_gate'] = ['at' => time(), 'exp' => time() + 300];
        json_out(['ok' => true, 'expiresIn' => 300]);
    }

    /** 轨迹是否像真人拖动；通过返回 null，否则返回错误文案 */
    private static function trajectoryError(array $points, int $duration): ?string
    {
        if (count($points) < 6) return '轨迹异常，请按住滑块缓慢拖动到缺口';
        if ($duration < 300) return '操作过快，请按住滑块拖动';
        if ($duration > 30000) return '操作超时，请重试';
        $deltas = [];
        for ($i = 1; $i < count($points); $i++) {
            $d = abs((float) $points[$i] - (float) $points[$i - 1]);
            if ($d > 0.3) $deltas[] = $d;
        }
        if (count($deltas) < 4) return '轨迹异常，请按住滑块拖动';
        $avg = array_sum($deltas) / count($deltas);
        $variance = 0.0;
        foreach ($deltas as $d) $variance += ($d - $avg) * ($d - $avg);
        $variance /= count($deltas);
        if ($avg > 0 && $variance < 0.3) return '轨迹异常，请重试';
        return null;
    }

    /** 注册页用户名实时查重 */
    public static function checkUsername(array $p): void
    {
        require_installed();
        $ipHash = substr(hash('sha256', 'uname|' . client_ip()), 0, 24);
        if (!RateLimit::hit('uname:ip:' . $ipHash, 120, 'minute')) fail('请求过于频繁，请稍后再试', 429);
        $username = s_inp('username', 24);
        if (!preg_match('/^[a-zA-Z0-9_\x{4e00}-\x{9fa5}]{3,20}$/u', $username)) {
            json_out(['ok' => true, 'available' => false, 'message' => '用户名需 3-20 位，仅限中英文、数字、下划线']);
        }
        $taken = (bool) DB::val('SELECT id FROM users WHERE username = ?', [$username]);
        json_out(['ok' => true, 'available' => !$taken, 'message' => $taken ? '该用户名已被占用' : '']);
    }
}

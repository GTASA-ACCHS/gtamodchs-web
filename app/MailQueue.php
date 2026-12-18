<?php
/**
 * 邮件发送队列（目前用于资源更新通知邮件）
 *
 * 为什么需要队列：资源更新保存请求里可能有几十上百个邮件订阅者，SMTP 逐封发送极慢，
 * 直接同步发会把保存请求拖到超时。这里只负责入队；实际发送在响应结束之后
 * （fastcgi_finish_request）或后续请求的空闲 tick 里分批处理，失败重试 3 次。
 *
 * 防打扰：
 *   · 同一用户 + 同一资源的多次更新合并成一封（有 pending 就复用；刚发过则延后 10 分钟）
 *   · 每人每天最多 10 封资源更新邮件（超出标记 skipped，站内通知不受影响）
 */
final class MailQueue
{
    public const KIND_RESOURCE_UPDATE = 'resource_update';

    /** 单封邮件最多尝试发送次数 */
    public const MAX_ATTEMPTS = 3;

    /** @var bool 本次请求是否已注册响应后处理回调 */
    private static $scheduled = false;

    /**
     * 资源更新邮件入队：同一用户同一资源在合并窗口内只发一封。
     * 返回是否入队/已存在待发任务。
     */
    public static function enqueueResourceUpdate(int $userId, string $email, int $resourceId): bool
    {
        $email = strtolower(trim($email));
        if ($userId <= 0 || $resourceId <= 0 || !filter_var($email, FILTER_VALIDATE_EMAIL)) return false;

        // 已有待发任务：直接复用（发送时按最新资源内容渲染，天然合并多次更新）
        $pending = DB::one(
            "SELECT id, available_at FROM mail_queue WHERE kind = ? AND user_id = ? AND resource_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1",
            [self::KIND_RESOURCE_UPDATE, $userId, $resourceId]
        );
        if ($pending) {
            // 若因为上次已发送而延后到了未来，有新更新时仍保持延后窗口，避免连发
            return true;
        }

        // 合并窗口内刚刚发过同一资源：延后到窗口结束再发
        $now = time();
        $availableAt = now_str();
        $recent = DB::one(
            "SELECT sent_at FROM mail_queue WHERE kind = ? AND user_id = ? AND resource_id = ? AND status = 'sent' AND sent_at IS NOT NULL ORDER BY id DESC LIMIT 1",
            [self::KIND_RESOURCE_UPDATE, $userId, $resourceId]
        );
        if ($recent && !empty($recent['sent_at'])) {
            $t = strtotime((string) $recent['sent_at']);
            if ($t && $t + ResourceSubscriptions::MAIL_MERGE_WINDOW > $now) {
                $availableAt = date('Y-m-d H:i:s', $t + ResourceSubscriptions::MAIL_MERGE_WINDOW);
            }
        }

        DB::insert('mail_queue', [
            'kind'         => self::KIND_RESOURCE_UPDATE,
            'user_id'      => $userId,
            'to_email'     => $email,
            'resource_id'  => $resourceId,
            'status'       => 'pending',
            'attempts'     => 0,
            'available_at' => $availableAt,
            'sent_at'      => null,
            'last_error'   => null,
            'created_at'   => now_str(),
        ]);
        return true;
    }

    /**
     * 处理一批到期任务。$limit 最多处理条数，$maxSeconds 最长占用秒数（避免后台任务跑太久）。
     * 可在 CLI / 测试里直接调用；Web 请求由 schedule() 在响应后触发。
     */
    public static function process(int $limit = 10, float $maxSeconds = 8.0): array
    {
        $stats = ['sent' => 0, 'failed' => 0, 'skipped' => 0, 'deferred' => 0];
        if (!Settings::bool('smtp.enabled')) return $stats;

        $lockFile = ROOT . '/storage/mail_queue.lock';
        $lock = @fopen($lockFile, 'c');
        if (!$lock) return $stats;
        if (!@flock($lock, LOCK_EX | LOCK_NB)) {
            @fclose($lock);
            return $stats;
        }

        @ignore_user_abort(true);
        if (function_exists('set_time_limit')) @set_time_limit(60);
        $start = microtime(true);
        $limit = max(1, min(50, $limit));

        try {
            $rows = DB::all(
                "SELECT * FROM mail_queue WHERE kind = ? AND status = 'pending' AND available_at <= ? ORDER BY available_at ASC, id ASC LIMIT " . $limit,
                [self::KIND_RESOURCE_UPDATE, now_str()]
            );
            foreach ($rows as $row) {
                if ((microtime(true) - $start) >= $maxSeconds) break;

                $id  = (int) $row['id'];
                $uid = (int) $row['user_id'];
                $rid = (int) $row['resource_id'];

                $r = DB::one('SELECT * FROM resources WHERE id = ?', [$rid]);
                $u = DB::one('SELECT id, username, email, status FROM users WHERE id = ?', [$uid]);
                $sub = DB::one('SELECT notify_site, notify_email FROM resource_subscriptions WHERE user_id = ? AND resource_id = ?', [$uid, $rid]);

                // 用户注销/封禁、退订、资源下架或删除：跳过，不再发送
                if (!$r || !$u || ($u['status'] ?? '') !== 'active' || !$sub
                    || (int) $sub['notify_email'] !== 1 || ($r['status'] ?? '') !== 'approved'
                    || (int) ($r['user_id'] ?? 0) === $uid) {
                    DB::update('mail_queue', ['status' => 'skipped', 'last_error' => 'unsubscribed_or_unavailable'], 'id = ?', [$id]);
                    $stats['skipped']++;
                    continue;
                }

                $to = trim((string) $u['email']);
                if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
                    DB::update('mail_queue', ['status' => 'skipped', 'last_error' => 'invalid_email'], 'id = ?', [$id]);
                    $stats['skipped']++;
                    continue;
                }

                // 同一用户同一资源 10 分钟内刚发过：延后到窗口结束（并发入队时兜底）
                $recent = DB::one(
                    "SELECT sent_at FROM mail_queue WHERE kind = ? AND user_id = ? AND resource_id = ? AND status = 'sent' AND id <> ? ORDER BY id DESC LIMIT 1",
                    [self::KIND_RESOURCE_UPDATE, $uid, $rid, $id]
                );
                if ($recent && !empty($recent['sent_at'])) {
                    $t = strtotime((string) $recent['sent_at']);
                    if ($t && $t + ResourceSubscriptions::MAIL_MERGE_WINDOW > time()) {
                        DB::update('mail_queue', ['available_at' => date('Y-m-d H:i:s', $t + ResourceSubscriptions::MAIL_MERGE_WINDOW)], 'id = ?', [$id]);
                        $stats['deferred']++;
                        continue;
                    }
                }

                // 每人每天最多 10 封资源更新邮件
                $todaySent = (int) DB::val(
                    "SELECT COUNT(*) FROM mail_queue WHERE kind = ? AND user_id = ? AND status = 'sent' AND sent_at >= ?",
                    [self::KIND_RESOURCE_UPDATE, $uid, date('Y-m-d 00:00:00')]
                );
                if ($todaySent >= ResourceSubscriptions::DAILY_MAIL_LIMIT) {
                    DB::update('mail_queue', ['status' => 'skipped', 'last_error' => 'daily_limit'], 'id = ?', [$id]);
                    $stats['skipped']++;
                    continue;
                }

                DB::update('mail_queue', ['status' => 'sending', 'to_email' => $to], 'id = ?', [$id]);

                $mail = self::buildResourceUpdateMail($r, $u);
                $mailer = new Mailer();
                $ok = $mailer->send($to, $mail['subject'], $mail['html']);
                if ($ok) {
                    DB::update('mail_queue', ['status' => 'sent', 'sent_at' => now_str(), 'last_error' => null], 'id = ?', [$id]);
                    $stats['sent']++;
                } else {
                    $attempts = (int) $row['attempts'] + 1;
                    $err = mb_substr($mailer->lastError(), 0, 240, 'UTF-8');
                    if ($attempts < self::MAX_ATTEMPTS) {
                        // 5 分钟、10 分钟后重试
                        DB::update('mail_queue', [
                            'status'       => 'pending',
                            'attempts'     => $attempts,
                            'last_error'   => $err,
                            'available_at' => date('Y-m-d H:i:s', time() + 300 * $attempts),
                        ], 'id = ?', [$id]);
                    } else {
                        DB::update('mail_queue', ['status' => 'failed', 'attempts' => $attempts, 'last_error' => $err], 'id = ?', [$id]);
                    }
                    app_log('mail_queue send failed #' . $id . ': ' . $err);
                    $stats['failed']++;
                }
            }
        } finally {
            @flock($lock, LOCK_UN);
            @fclose($lock);
        }
        return $stats;
    }

    /**
     * 在当前响应结束后（尽量不拖慢客户端）跑一批队列：
     * PHP-FPM 下先 fastcgi_finish_request()，再继续执行；CLI 不注册。
     */
    public static function schedule(int $limit = 10, float $maxSeconds = 8.0): void
    {
        if (PHP_SAPI === 'cli' || self::$scheduled) return;
        self::$scheduled = true;
        register_shutdown_function(static function () use ($limit, $maxSeconds) {
            if (function_exists('fastcgi_finish_request')) {
                @fastcgi_finish_request();
            } elseif (function_exists('litespeed_finish_request')) {
                @litespeed_finish_request();
            }
            @ignore_user_abort(true);
            if (function_exists('set_time_limit')) @set_time_limit(40);
            try {
                self::process($limit, $maxSeconds);
            } catch (Throwable $e) {
                app_log('mail_queue schedule failed: ' . $e->getMessage());
            }
        });
    }

    /** 任意接口结束时的低频兜底 tick：有到期任务才注册，每 60 秒最多触发一次 */
    public static function kickIfDue(): void
    {
        try {
            if (PHP_SAPI === 'cli' || !Settings::bool('smtp.enabled')) return;
            $due = DB::val(
                "SELECT id FROM mail_queue WHERE kind = ? AND status = 'pending' AND available_at <= ? LIMIT 1",
                [self::KIND_RESOURCE_UPDATE, now_str()]
            );
            if (!$due) return;
            $stamp = ROOT . '/storage/mail_queue.tick';
            if (is_file($stamp) && (time() - (int) @filemtime($stamp)) < 60) return;
            @touch($stamp);
            self::schedule(5, 5.0);
        } catch (Throwable $e) {
            // 队列表尚未迁移等情况直接忽略，不能影响正常接口
        }
    }

    /** 渲染资源更新邮件（主题 + HTML），返回 ['subject' => ..., 'html' => ...] */
    public static function buildResourceUpdateMail(array $r, array $u): array
    {
        $site = site_meta();
        $siteName = (string) ($site['name'] ?: 'GTAmod中文组');
        $base = rtrim(site_base_url(), '/');
        $rid = (int) $r['id'];
        $uid = (int) $u['id'];
        $title = (string) $r['title'];
        $ver = trim((string) ($r['version'] ?? ''));

        $subject = '【' . $siteName . '】《' . mb_substr($title, 0, 40, 'UTF-8') . '》有更新'
            . ($ver !== '' ? '（' . mb_substr($ver, 0, 20, 'UTF-8') . '）' : '');

        $changes = plain_text((string) ($r['changelog'] ?? ''), 400);
        if ($changes === '') $changes = ResourceSubscriptions::updateSummary($r, [], 200);
        if ($changes === '') $changes = '资源内容已更新，点击查看最新版本。';

        $url = $base . '/resource.html?id=' . $rid . '#updates';
        $tokenOne = rawurlencode(ResourceSubscriptions::unsubscribeToken($uid, $rid));
        $tokenAll = rawurlencode(ResourceSubscriptions::unsubscribeToken($uid, 0));
        $unsubOne = $base . '/api.php?p=unsubscribe&token=' . $tokenOne;
        $unsubAll = $base . '/api.php?p=unsubscribe&token=' . $tokenAll;
        $manage = $base . '/user.html#subscriptions';

        $e = static fn($s) => htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8');

        $html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' . $e($subject) . '</title></head>'
            . '<body style="margin:0;padding:0;background:#f4f5f8;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',\'PingFang SC\',\'Microsoft YaHei\',Arial,sans-serif;color:#1f2430">'
            . '<div style="max-width:560px;margin:0 auto;padding:28px 16px">'
            . '<div style="background:#ffffff;border-radius:14px;padding:28px 26px;border:1px solid #e8eaf0">'
            . '<div style="font-size:13px;color:#8b93a6;margin-bottom:6px">' . $e($siteName) . ' · 资源更新提醒</div>'
            . '<h2 style="margin:0 0 14px;font-size:20px;line-height:1.45;color:#16181f">《' . $e($title) . '》有更新'
            . ($ver !== '' ? ' <span style="color:#d94f6d">' . $e($ver) . '</span>' : '') . '</h2>'
            . '<p style="margin:0 0 12px;font-size:14px;line-height:1.7;color:#4b5563">你订阅的资源有了新变化：</p>'
            . '<div style="margin:0 0 18px;padding:14px 16px;border-radius:10px;background:#f7f8fb;font-size:14px;line-height:1.8;color:#333a47">' . nl2br($e($changes)) . '</div>'
            . '<p style="margin:0 0 22px"><a href="' . $e($url) . '" style="display:inline-block;padding:11px 22px;background:#d94f6d;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:600">查看更新详情</a></p>'
            . '<p style="margin:0 0 8px;color:#8b93a6;font-size:12px;line-height:1.7">你收到这封邮件是因为你订阅了该资源的更新并开启了邮件通知。</p>'
            . '<p style="margin:0;color:#8b93a6;font-size:12px;line-height:1.7">'
            . '<a href="' . $e($unsubOne) . '" style="color:#8b93a6;text-decoration:underline">退订此资源的更新邮件</a> · '
            . '<a href="' . $e($unsubAll) . '" style="color:#8b93a6;text-decoration:underline">关闭全部资源更新邮件</a> · '
            . '<a href="' . $e($manage) . '" style="color:#8b93a6;text-decoration:underline">管理我的订阅</a></p>'
            . '</div></div></body></html>';

        return ['subject' => $subject, 'html' => $html];
    }
}

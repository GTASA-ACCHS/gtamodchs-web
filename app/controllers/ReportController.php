<?php
/**
 * 内容举报：前台提交举报（帖子 / 回复 / 资源 / 资源评论），
 * 后台待处理队列与处理（忽略 / 隐藏 / 删除，支持通知作者与举报人）。
 */
class ReportController
{
    public const TYPES = [
        'topic'            => '帖子',
        'reply'            => '回复',
        'resource'         => '资源',
        'resource_comment' => '资源评论',
    ];

    /** 举报理由预设（键值与前端 js/report.js 保持一致） */
    public const REASONS = [
        'spam'    => '垃圾广告 / 引流',
        'illegal' => '违法违规',
        'porn'    => '色情低俗',
        'abuse'   => '人身攻击 / 引战',
        'piracy'  => '侵权盗版',
        'other'   => '其他',
    ];

    private const STATUS_LABELS = [
        'pending'  => '待处理',
        'resolved' => '已处理',
        'ignored'  => '已忽略',
    ];

    private const ACTION_LABELS = [
        'ignore' => '忽略举报',
        'hide'   => '隐藏内容',
        'delete' => '删除内容',
    ];

    /** 幂等建表：老库升级自动创建 reports 表与索引 */
    public static function ensureSchema(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;
        try {
            if (DB::driver() === 'sqlite') {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS reports (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type   TEXT NOT NULL,
  target_id     INTEGER NOT NULL,
  reporter_id   INTEGER NOT NULL,
  reason        TEXT NOT NULL,
  detail        TEXT,
  status        TEXT NOT NULL DEFAULT 'pending',
  handler_id    INTEGER,
  handler_name  TEXT,
  handle_action TEXT,
  handle_note   TEXT,
  ip            TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  handled_at    TEXT
)");
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_reports_status ON reports (status, created_at)');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_reports_target ON reports (target_type, target_id)');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_reports_reporter ON reports (reporter_id)');
            } else {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS reports (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  target_type   VARCHAR(20) NOT NULL,
  target_id     INT UNSIGNED NOT NULL,
  reporter_id   INT UNSIGNED NOT NULL,
  reason        VARCHAR(40) NOT NULL,
  detail        VARCHAR(500) DEFAULT NULL,
  status        VARCHAR(20) NOT NULL DEFAULT 'pending',
  handler_id    INT UNSIGNED DEFAULT NULL,
  handler_name  VARCHAR(50) DEFAULT NULL,
  handle_action VARCHAR(20) DEFAULT NULL,
  handle_note   VARCHAR(500) DEFAULT NULL,
  ip            VARCHAR(45) DEFAULT NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  handled_at    DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_reports_status (status, created_at),
  KEY idx_reports_target (target_type, target_id),
  KEY idx_reports_reporter (reporter_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $e) {
            app_log('reports ensureSchema failed: ' . $e->getMessage());
        }
    }

    /* ---------------- 前台提交举报 ---------------- */

    public static function create(array $p): void
    {
        require_installed();
        self::ensureSchema();
        $u = require_login();
        $uid = (int) $u['id'];
        if (!RateLimit::hit("report:{$uid}", 30, 'hour')) fail('举报太频繁，请稍后再试', 429);

        $type = s_inp('targetType', 30);
        $tid = i_inp('targetId', 0);
        if (!isset(self::TYPES[$type]) || $tid <= 0) fail('举报对象不合法');

        $reason = s_inp('reason', 40);
        if (!isset(self::REASONS[$reason])) fail('请选择举报理由');
        $detail = sensitive_filter(s_inp('detail', 300));
        if ($reason === 'other' && mb_strlen($detail, 'UTF-8') < 2) fail('选择「其他」时请填写补充说明');
        if (mb_strlen($detail, 'UTF-8') > 300) $detail = mb_substr($detail, 0, 300, 'UTF-8');

        $map = self::loadTargetsMap([$type => [$tid]]);
        $target = $map[$type . ':' . $tid] ?? null;
        if (!$target || empty($target['visible'])) fail('举报的内容不存在或已被处理', 404);
        if ((int) ($target['author']['id'] ?? 0) === $uid) fail('不能举报自己发布的内容', 400);

        $exists = DB::val(
            "SELECT id FROM reports WHERE target_type = ? AND target_id = ? AND reporter_id = ? AND status = 'pending' LIMIT 1",
            [$type, $tid, $uid]
        );
        if ($exists) fail('你已经举报过该内容，正在等待处理', 409);

        $id = DB::insert('reports', [
            'target_type' => $type,
            'target_id'   => $tid,
            'reporter_id' => $uid,
            'reason'      => $reason,
            'detail'      => $detail !== '' ? $detail : null,
            'status'      => 'pending',
            'ip'          => client_ip(),
            'created_at'  => now_str(),
        ]);
        json_out(['ok' => true, 'id' => $id], 201);
    }

    /* ---------------- 后台举报队列 ---------------- */

    public static function adminIndex(array $p): void
    {
        require_staff();
        self::ensureSchema();
        [$page, $size, $offset] = page_params(15, 100);

        $status = s_inp('status', 20) ?: 'pending';
        if (!in_array($status, ['pending', 'resolved', 'ignored', 'all'], true)) $status = 'pending';
        $type = s_inp('type', 30);
        if (!isset(self::TYPES[$type])) $type = '';

        $where = ['1 = 1'];
        $params = [];
        if ($status !== 'all') {
            $where[] = 'r.status = ?';
            $params[] = $status;
        }
        if ($type !== '') {
            $where[] = 'r.target_type = ?';
            $params[] = $type;
        }
        $whereSql = implode(' AND ', $where);

        $total = (int) DB::val("SELECT COUNT(*) FROM reports r WHERE $whereSql", $params);
        $rows = DB::all(
            "SELECT r.*, u.username AS reporter_name, u.avatar AS reporter_avatar
             FROM reports r LEFT JOIN users u ON u.id = r.reporter_id
             WHERE $whereSql ORDER BY r.id DESC LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            $params
        );
        $rows = self::attachTargets($rows);

        $items = [];
        foreach ($rows as $r) {
            $items[] = [
                'id'                => (int) $r['id'],
                'targetType'        => (string) $r['target_type'],
                'targetTypeLabel'   => self::TYPES[$r['target_type']] ?? (string) $r['target_type'],
                'targetId'          => (int) $r['target_id'],
                'target'            => $r['target'],
                'reporter'          => [
                    'id'       => (int) $r['reporter_id'],
                    'username' => $r['reporter_name'] ?? '已注销',
                    'avatar'   => $r['reporter_avatar'] ?? null,
                ],
                'reason'            => (string) $r['reason'],
                'reasonLabel'       => self::REASONS[$r['reason']] ?? (string) $r['reason'],
                'detail'            => (string) ($r['detail'] ?? ''),
                'status'            => (string) $r['status'],
                'statusLabel'       => self::STATUS_LABELS[$r['status']] ?? (string) $r['status'],
                'handlerName'       => $r['handler_name'] ?? null,
                'handleAction'      => $r['handle_action'] ?? null,
                'handleActionLabel' => self::ACTION_LABELS[$r['handle_action'] ?? ''] ?? null,
                'handleNote'        => (string) ($r['handle_note'] ?? ''),
                'createdAt'         => $r['created_at'],
                'handledAt'         => $r['handled_at'] ?? null,
            ];
        }

        $counts = ['pending' => 0, 'resolved' => 0, 'ignored' => 0];
        foreach (DB::all('SELECT status, COUNT(*) AS cnt FROM reports GROUP BY status') as $c) {
            if (isset($counts[$c['status']])) $counts[$c['status']] = (int) $c['cnt'];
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

    /** 处理举报：忽略 / 隐藏内容 / 删除内容 */
    public static function adminHandle(array $p): void
    {
        $me = require_staff();
        self::ensureSchema();
        $id = (int) ($p['id'] ?? 0);
        $report = DB::one('SELECT * FROM reports WHERE id = ?', [$id]);
        if (!$report) fail('举报记录不存在', 404);
        if ($report['status'] !== 'pending') fail('该举报已处理过，请刷新列表', 409);

        $action = s_inp('action', 20);
        if (!isset(self::ACTION_LABELS[$action])) fail('请选择处理方式');
        $note = sensitive_filter(s_inp('note', 300));
        if (mb_strlen($note, 'UTF-8') > 300) $note = mb_substr($note, 0, 300, 'UTF-8');
        $notifyAuthor = b_inp('notifyAuthor');
        $notifyReporter = b_inp('notifyReporter');

        $type = (string) $report['target_type'];
        $tid = (int) $report['target_id'];
        if (!isset(self::TYPES[$type])) fail('举报对象类型异常');

        $map = self::loadTargetsMap([$type => [$tid]]);
        $target = $map[$type . ':' . $tid] ?? null;
        $targetLabel = self::TYPES[$type];
        $targetTitle = (string) ($target['title'] ?? '内容');
        $authorId = (int) ($target['author']['id'] ?? 0);

        if ($action !== 'ignore') {
            if (!$target || empty($target['exists']) || empty($target['visible'])) {
                fail('被举报内容已不存在或已被隐藏，无法再次处理，可选择「忽略举报」');
            }
            self::applyAction($type, $tid, $action);
        }

        $now = now_str();
        $status = $action === 'ignore' ? 'ignored' : 'resolved';
        $handlerName = (string) ($me['username'] ?? '');

        if ($action === 'ignore') {
            DB::update('reports', [
                'status'        => 'ignored',
                'handler_id'    => (int) $me['id'],
                'handler_name'  => $handlerName,
                'handle_action' => 'ignore',
                'handle_note'   => $note !== '' ? $note : null,
                'handled_at'    => $now,
            ], 'id = ?', [$id]);
            $affected = 1;
            $reporterIds = [(int) $report['reporter_id']];
        } else {
            // 同一内容的其他待处理举报一并结案，避免重复处理
            $pending = DB::all(
                "SELECT id, reporter_id FROM reports WHERE target_type = ? AND target_id = ? AND status = 'pending'",
                [$type, $tid]
            );
            $reporterIds = [];
            foreach ($pending as $pr) $reporterIds[(int) $pr['reporter_id']] = true;
            $reporterIds = array_keys($reporterIds);
            DB::exec(
                "UPDATE reports SET status = ?, handler_id = ?, handler_name = ?, handle_action = ?, handle_note = ?, handled_at = ?
                 WHERE target_type = ? AND target_id = ? AND status = 'pending'",
                [$status, (int) $me['id'], $handlerName, $action, $note !== '' ? $note : null, $now, $type, $tid]
            );
            $affected = count($pending);
        }

        $reasonLabel = self::REASONS[$report['reason']] ?? (string) $report['reason'];
        $actionLabel = self::ACTION_LABELS[$action];
        $noteText = $note !== '' ? ' 处理说明：' . $note : '';
        $shortTitle = mb_substr($targetTitle, 0, 40, 'UTF-8');
        $link = '/notifications.html';

        if ($action !== 'ignore' && $notifyAuthor && $authorId > 0 && $authorId !== (int) $me['id']) {
            notify(
                $authorId,
                'system',
                '内容处理通知',
                '你发布的' . $targetLabel . '《' . $shortTitle . '》因「' . $reasonLabel . '」被' . $actionLabel . '。' . $noteText,
                $link
            );
        }
        if ($notifyReporter) {
            $seen = [];
            foreach ($reporterIds as $rid) {
                $rid = (int) $rid;
                if ($rid <= 0 || isset($seen[$rid])) continue;
                $seen[$rid] = true;
                if ($rid === (int) $me['id']) continue;
                $msg = $action === 'ignore'
                    ? '你举报的' . $targetLabel . '《' . $shortTitle . '》经核实暂未发现违规，已忽略该举报。' . $noteText
                    : '你举报的' . $targetLabel . '《' . $shortTitle . '》已处理：' . $actionLabel . '。' . $noteText;
                notify($rid, 'system', '举报处理结果', $msg, $link);
            }
        }

        audit_log('report.' . $action, $type . ':' . $tid, $actionLabel . ($note !== '' ? ' / ' . $note : '') . '（#' . $id . '，共 ' . $affected . ' 条举报）');
        json_out(['ok' => true, 'action' => $action, 'affected' => $affected]);
    }

    /* ---------------- 内容处理 ---------------- */

    /** 对目标内容执行隐藏 / 删除，并同步冗余计数 */
    private static function applyAction(string $type, int $id, string $action): void
    {
        if ($type === 'topic') {
            $t = DB::one('SELECT id, board_id, user_id, status FROM topics WHERE id = ?', [$id]);
            if (!$t || $t['status'] !== 'published') fail('帖子已不存在或已被处理');
            $newStatus = $action === 'delete' ? 'deleted' : 'hidden';
            DB::exec('UPDATE topics SET status = ? WHERE id = ?', [$newStatus, $id]);
            DB::exec('UPDATE boards SET topic_count = CASE WHEN topic_count > 0 THEN topic_count - 1 ELSE 0 END WHERE id = ?', [(int) $t['board_id']]);
            DB::exec('UPDATE users SET topic_count = CASE WHEN topic_count > 0 THEN topic_count - 1 ELSE 0 END WHERE id = ?', [(int) $t['user_id']]);
            return;
        }
        if ($type === 'reply') {
            $r = DB::one(
                'SELECT r.id, r.topic_id, r.user_id, r.status, t.board_id
                 FROM replies r LEFT JOIN topics t ON t.id = r.topic_id WHERE r.id = ?',
                [$id]
            );
            if (!$r || $r['status'] !== 'visible') fail('回复已不存在或已被处理');
            $newStatus = $action === 'delete' ? 'deleted' : 'hidden';
            DB::exec('UPDATE replies SET status = ? WHERE id = ?', [$newStatus, $id]);
            DB::exec('UPDATE topics SET reply_count = CASE WHEN reply_count > 0 THEN reply_count - 1 ELSE 0 END WHERE id = ?', [(int) $r['topic_id']]);
            if (($r['board_id'] ?? null) !== null) {
                DB::exec('UPDATE boards SET post_count = CASE WHEN post_count > 0 THEN post_count - 1 ELSE 0 END WHERE id = ?', [(int) $r['board_id']]);
            }
            DB::exec('UPDATE users SET reply_count = CASE WHEN reply_count > 0 THEN reply_count - 1 ELSE 0 END WHERE id = ?', [(int) $r['user_id']]);
            return;
        }
        if ($type === 'resource') {
            $res = DB::one('SELECT * FROM resources WHERE id = ?', [$id]);
            if (!$res || $res['status'] !== 'approved') fail('资源已不存在或已被处理');
            if ($action === 'hide') {
                DB::exec('UPDATE resource_categories SET resource_count = CASE WHEN resource_count > 0 THEN resource_count - 1 ELSE 0 END WHERE id = ?', [(int) $res['category_id']]);
                DB::exec('UPDATE users SET resource_count = CASE WHEN resource_count > 0 THEN resource_count - 1 ELSE 0 END WHERE id = ?', [(int) $res['user_id']]);
                DB::update('resources', ['status' => 'hidden'], 'id = ?', [$id]);
            } else {
                // purge 会同时清理评论 / 下载 / 收藏 / 点赞并扣减分类和用户资源计数
                ResourceController::purge($res);
            }
            return;
        }
        if ($type === 'resource_comment') {
            $c = DB::one('SELECT * FROM resource_comments WHERE id = ?', [$id]);
            if (!$c || $c['status'] !== 'visible') fail('评论已不存在或已被处理');
            if ($action === 'hide') {
                DB::exec("UPDATE resource_comments SET status = 'hidden' WHERE id = ?", [$id]);
            } else {
                DB::exec('DELETE FROM resource_comments WHERE id = ?', [$id]);
            }
            DB::exec('UPDATE resources SET comment_count = CASE WHEN comment_count > 0 THEN comment_count - 1 ELSE 0 END WHERE id = ?', [(int) $c['resource_id']]);
            if ($c['rating']) {
                DB::exec(
                    'UPDATE resources SET rating_sum = CASE WHEN rating_sum >= ? THEN rating_sum - ? ELSE 0 END, rating_count = CASE WHEN rating_count > 0 THEN rating_count - 1 ELSE 0 END WHERE id = ?',
                    [(int) $c['rating'], (int) $c['rating'], (int) $c['resource_id']]
                );
            }
            return;
        }
        fail('未知的举报对象类型');
    }

    /* ---------------- 被举报对象快照 ---------------- */

    /** 给举报列表批量补全目标快照，避免逐条查询 */
    private static function attachTargets(array $rows): array
    {
        $idsByType = [];
        foreach ($rows as $r) {
            $idsByType[(string) $r['target_type']][] = (int) $r['target_id'];
        }
        $map = self::loadTargetsMap($idsByType);
        foreach ($rows as &$r) {
            $key = $r['target_type'] . ':' . (int) $r['target_id'];
            $r['target'] = $map[$key] ?? [
                'exists'      => false,
                'type'        => (string) $r['target_type'],
                'typeLabel'   => self::TYPES[$r['target_type']] ?? (string) $r['target_type'],
                'id'          => (int) $r['target_id'],
                'title'       => '内容已不存在或已被删除',
                'excerpt'     => '',
                'status'      => 'missing',
                'statusLabel' => '内容不存在',
                'visible'     => false,
                'author'      => null,
                'url'         => '',
            ];
        }
        unset($r);
        return $rows;
    }

    /**
     * 批量读取帖子 / 回复 / 资源 / 资源评论的快照。
     * @param array<string, int[]> $idsByType
     * @return array<string, array>
     */
    private static function loadTargetsMap(array $idsByType): array
    {
        $out = [];
        foreach ($idsByType as $type => $ids) {
            $ids = array_values(array_unique(array_filter(array_map('intval', (array) $ids), static fn($v) => $v > 0)));
            if (!$ids || !isset(self::TYPES[$type])) continue;
            $ph = implode(',', array_fill(0, count($ids), '?'));

            if ($type === 'topic') {
                $rows = DB::all(
                    "SELECT t.id, t.title, t.content, t.status, t.user_id, u.username, u.avatar
                     FROM topics t LEFT JOIN users u ON u.id = t.user_id
                     WHERE t.id IN ($ph)",
                    $ids
                );
                foreach ($rows as $x) {
                    $status = (string) $x['status'];
                    $out['topic:' . (int) $x['id']] = [
                        'exists'      => true,
                        'type'        => 'topic',
                        'typeLabel'   => self::TYPES['topic'],
                        'id'          => (int) $x['id'],
                        'title'       => (string) $x['title'],
                        'excerpt'     => plain_text((string) ($x['content'] ?? ''), 100),
                        'status'      => $status,
                        'statusLabel' => self::targetStatusLabel($status),
                        'visible'     => $status === 'published',
                        'author'      => [
                            'id'       => (int) $x['user_id'],
                            'username' => $x['username'] ?? '已注销',
                            'avatar'   => $x['avatar'] ?? null,
                        ],
                        'url'         => '/post.html?id=' . (int) $x['id'],
                    ];
                }
            } elseif ($type === 'reply') {
                $rows = DB::all(
                    "SELECT r.id, r.topic_id, r.floor, r.content, r.status, r.user_id,
                            u.username, u.avatar, t.title AS topic_title, t.status AS topic_status
                     FROM replies r
                     LEFT JOIN users u ON u.id = r.user_id
                     LEFT JOIN topics t ON t.id = r.topic_id
                     WHERE r.id IN ($ph)",
                    $ids
                );
                foreach ($rows as $x) {
                    $status = (string) $x['status'];
                    $out['reply:' . (int) $x['id']] = [
                        'exists'      => true,
                        'type'        => 'reply',
                        'typeLabel'   => self::TYPES['reply'],
                        'id'          => (int) $x['id'],
                        'title'       => '回复 #' . (int) $x['floor'] . (!empty($x['topic_title']) ? ' · ' . $x['topic_title'] : ''),
                        'excerpt'     => plain_text((string) ($x['content'] ?? ''), 100),
                        'status'      => $status,
                        'statusLabel' => self::targetStatusLabel($status),
                        'visible'     => $status === 'visible' && ($x['topic_status'] ?? '') === 'published',
                        'author'      => [
                            'id'       => (int) $x['user_id'],
                            'username' => $x['username'] ?? '已注销',
                            'avatar'   => $x['avatar'] ?? null,
                        ],
                        'url'         => '/post.html?id=' . (int) $x['topic_id'] . '#floor-' . (int) $x['floor'],
                    ];
                }
            } elseif ($type === 'resource') {
                $rows = DB::all(
                    "SELECT r.id, r.title, r.summary, r.status, r.user_id, u.username, u.avatar
                     FROM resources r LEFT JOIN users u ON u.id = r.user_id
                     WHERE r.id IN ($ph)",
                    $ids
                );
                foreach ($rows as $x) {
                    $status = (string) $x['status'];
                    $out['resource:' . (int) $x['id']] = [
                        'exists'      => true,
                        'type'        => 'resource',
                        'typeLabel'   => self::TYPES['resource'],
                        'id'          => (int) $x['id'],
                        'title'       => (string) $x['title'],
                        'excerpt'     => plain_text((string) ($x['summary'] ?? ''), 100),
                        'status'      => $status,
                        'statusLabel' => self::targetStatusLabel($status),
                        'visible'     => $status === 'approved',
                        'author'      => [
                            'id'       => (int) $x['user_id'],
                            'username' => $x['username'] ?? '已注销',
                            'avatar'   => $x['avatar'] ?? null,
                        ],
                        'url'         => '/resource.html?id=' . (int) $x['id'],
                    ];
                }
            } elseif ($type === 'resource_comment') {
                $rows = DB::all(
                    "SELECT c.id, c.resource_id, c.content, c.status, c.user_id,
                            u.username, u.avatar, r.title AS resource_title, r.status AS resource_status
                     FROM resource_comments c
                     LEFT JOIN users u ON u.id = c.user_id
                     LEFT JOIN resources r ON r.id = c.resource_id
                     WHERE c.id IN ($ph)",
                    $ids
                );
                foreach ($rows as $x) {
                    $status = (string) $x['status'];
                    $out['resource_comment:' . (int) $x['id']] = [
                        'exists'      => true,
                        'type'        => 'resource_comment',
                        'typeLabel'   => self::TYPES['resource_comment'],
                        'id'          => (int) $x['id'],
                        'title'       => '评论' . (!empty($x['resource_title']) ? ' · ' . $x['resource_title'] : ''),
                        'excerpt'     => plain_text((string) ($x['content'] ?? ''), 100),
                        'status'      => $status,
                        'statusLabel' => self::targetStatusLabel($status),
                        'visible'     => $status === 'visible' && ($x['resource_status'] ?? '') === 'approved',
                        'author'      => [
                            'id'       => (int) $x['user_id'],
                            'username' => $x['username'] ?? '已注销',
                            'avatar'   => $x['avatar'] ?? null,
                        ],
                        'url'         => '/resource.html?id=' . (int) $x['resource_id'] . '#comment-' . (int) $x['id'],
                    ];
                }
            }
        }
        return $out;
    }

    private static function targetStatusLabel(string $status): string
    {
        $map = [
            'published' => '已发布',
            'hidden'    => '已隐藏',
            'deleted'   => '已删除',
            'visible'   => '正常',
            'approved'  => '已上架',
            'pending'   => '待审核',
            'rejected'  => '未通过',
            'missing'   => '内容不存在',
        ];
        return $map[$status] ?? $status;
    }
}

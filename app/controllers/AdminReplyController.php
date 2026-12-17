<?php
/**
 * 管理后台：回复与评论管理
 *
 * · 帖子回复（replies）：列表 / 隐藏 / 恢复 / 删除
 * · 资源评论（resource_comments）：列表 / 隐藏 / 恢复 / 删除
 *
 * 状态口径与前台一致：只有 status = 'visible' 才会展示。
 * 隐藏后可在后台恢复；删除（deleted）视为终态，后台仍保留记录用于追溯。
 * 隐藏/恢复/删除会同步维护主题 reply_count、板块 post_count、用户 reply_count，
 * 以及资源的 comment_count / rating_sum / rating_count，避免前台计数漂移。
 */
class AdminReplyController
{
    private const ALLOWED_STATUS = ['visible', 'hidden', 'deleted'];

    private static function like(string $q): string
    {
        return '%' . str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $q) . '%';
    }

    private static function intOrZero($v): int
    {
        return max(0, (int) $v);
    }

    /* ============================================================
       帖子回复
       ============================================================ */

    public static function replies(array $p): void
    {
        require_staff();
        [$page, $size, $offset] = page_params(20, 100);

        $q = s_inp('q', 80);
        $status = s_inp('status', 20);
        if ($status !== '' && !in_array($status, self::ALLOWED_STATUS, true)) $status = '';
        $hasImages = s_inp('hasImages', 4);
        $boardId = max(0, i_inp('boardId', 0));

        $where = ['1 = 1'];
        $params = [];
        if ($q !== '') {
            $like = self::like($q);
            $where[] = "(r.content LIKE ? ESCAPE '!' OR u.username LIKE ? ESCAPE '!' OR t.title LIKE ? ESCAPE '!')";
            array_push($params, $like, $like, $like);
        }
        if ($status !== '') {
            $where[] = 'r.status = ?';
            $params[] = $status;
        }
        if ($hasImages === '1') {
            $where[] = "(r.images IS NOT NULL AND r.images <> '' AND r.images <> '[]')";
        } elseif ($hasImages === '0') {
            $where[] = "(r.images IS NULL OR r.images = '' OR r.images = '[]')";
        }
        if ($boardId > 0) {
            $where[] = 't.board_id = ?';
            $params[] = $boardId;
        }
        $ws = implode(' AND ', $where);

        $from = "FROM replies r
                 LEFT JOIN topics t ON t.id = r.topic_id
                 LEFT JOIN boards b ON b.id = t.board_id
                 LEFT JOIN users u ON u.id = r.user_id
                 LEFT JOIN replies rp ON rp.id = r.reply_to
                 LEFT JOIN users ru ON ru.id = rp.user_id";

        $total = (int) DB::val("SELECT COUNT(*) {$from} WHERE {$ws}", $params);
        $rows = DB::all(
            "SELECT r.*, u.username AS author_name, u.avatar AS author_avatar, u.role AS author_role,
                    t.title AS topic_title, t.status AS topic_status, b.name AS board_name, b.id AS board_id_value,
                    rp.user_id AS reply_to_uid, ru.username AS reply_to_username
             {$from}
             WHERE {$ws}
             ORDER BY r.id DESC
             LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            $params
        );

        $cnt = DB::one(
            "SELECT COUNT(*) AS c_all,
                    COALESCE(SUM(CASE WHEN r.status = 'visible' THEN 1 ELSE 0 END), 0) AS c_visible,
                    COALESCE(SUM(CASE WHEN r.status = 'hidden' THEN 1 ELSE 0 END), 0) AS c_hidden,
                    COALESCE(SUM(CASE WHEN r.status = 'deleted' THEN 1 ELSE 0 END), 0) AS c_deleted,
                    COALESCE(SUM(CASE WHEN r.images IS NOT NULL AND r.images <> '' AND r.images <> '[]' THEN 1 ELSE 0 END), 0) AS c_images
             FROM replies r"
        ) ?: [];

        $items = [];
        foreach ($rows as $r) {
            $items[] = [
                'id'          => (int) $r['id'],
                'topicId'     => (int) $r['topic_id'],
                'topicTitle'  => (string) ($r['topic_title'] ?? ''),
                'topicStatus' => (string) ($r['topic_status'] ?? ''),
                'boardId'     => (int) ($r['board_id_value'] ?? 0),
                'boardName'   => (string) ($r['board_name'] ?? ''),
                'floor'       => (int) $r['floor'],
                'content'     => (string) $r['content'],
                'images'      => comment_images_view($r['images'] ?? ''),
                'likeCount'   => (int) $r['like_count'],
                'status'      => (string) $r['status'],
                'createdAt'   => (string) $r['created_at'],
                'author'      => [
                    'id'       => (int) $r['user_id'],
                    'username' => (string) ($r['author_name'] ?? '已注销'),
                    'avatar'   => $r['author_avatar'] ?? null,
                    'role'     => (string) ($r['author_role'] ?? 'user'),
                ],
                'replyTo'     => $r['reply_to'] ? [
                    'id'       => (int) $r['reply_to'],
                    'userId'   => (int) ($r['reply_to_uid'] ?? 0),
                    'username' => (string) ($r['reply_to_username'] ?? '已注销'),
                ] : null,
            ];
        }

        json_out([
            'items'    => $items,
            'total'    => $total,
            'page'     => $page,
            'pageSize' => $size,
            'pages'    => max(1, (int) ceil($total / $size)),
            'counts'   => [
                'all'     => (int) ($cnt['c_all'] ?? 0),
                'visible' => (int) ($cnt['c_visible'] ?? 0),
                'hidden'  => (int) ($cnt['c_hidden'] ?? 0),
                'deleted' => (int) ($cnt['c_deleted'] ?? 0),
                'images'  => (int) ($cnt['c_images'] ?? 0),
            ],
        ]);
    }

    public static function setReplyStatus(array $p): void
    {
        require_staff();
        $id = (int) ($p['id'] ?? 0);
        $status = s_inp('status', 20);
        if (!in_array($status, self::ALLOWED_STATUS, true)) fail('状态不合法');
        $r = DB::one('SELECT * FROM replies WHERE id = ?', [$id]);
        if (!$r) fail('回复不存在', 404);
        $old = (string) $r['status'];
        if ($old === $status) {
            json_out(['ok' => true, 'status' => $status]);
        }
        self::applyReplyStatus($r, $old, $status);
        json_out(['ok' => true, 'status' => $status]);
    }

    public static function deleteReply(array $p): void
    {
        require_staff();
        $id = (int) ($p['id'] ?? 0);
        $r = DB::one('SELECT * FROM replies WHERE id = ?', [$id]);
        if (!$r) fail('回复不存在', 404);
        if ((string) $r['status'] !== 'deleted') {
            self::applyReplyStatus($r, (string) $r['status'], 'deleted');
        }
        json_out(['ok' => true, 'status' => 'deleted']);
    }

    private static function applyReplyStatus(array $r, string $old, string $new): void
    {
        $id = (int) $r['id'];
        $oldVisible = $old === 'visible';
        $newVisible = $new === 'visible';

        DB::begin();
        try {
            DB::exec('UPDATE replies SET status = ? WHERE id = ?', [$new, $id]);
            if ($oldVisible !== $newVisible) {
                $tid = (int) $r['topic_id'];
                $uid = (int) $r['user_id'];
                $topic = DB::one('SELECT board_id FROM topics WHERE id = ?', [$tid]);
                if ($newVisible) {
                    DB::exec('UPDATE topics SET reply_count = reply_count + 1 WHERE id = ?', [$tid]);
                    DB::exec('UPDATE users SET reply_count = reply_count + 1 WHERE id = ?', [$uid]);
                    if ($topic) DB::exec('UPDATE boards SET post_count = post_count + 1 WHERE id = ?', [(int) $topic['board_id']]);
                } else {
                    DB::exec('UPDATE topics SET reply_count = CASE WHEN reply_count > 0 THEN reply_count - 1 ELSE 0 END WHERE id = ?', [$tid]);
                    DB::exec('UPDATE users SET reply_count = CASE WHEN reply_count > 0 THEN reply_count - 1 ELSE 0 END WHERE id = ?', [$uid]);
                    if ($topic) DB::exec('UPDATE boards SET post_count = CASE WHEN post_count > 0 THEN post_count - 1 ELSE 0 END WHERE id = ?', [(int) $topic['board_id']]);
                }
            }
            DB::commit();
        } catch (Throwable $e) {
            DB::rollback();
            throw $e;
        }

        $action = $new === 'visible' ? 'reply.restore' : ($new === 'deleted' ? 'reply.delete' : 'reply.hide');
        audit_log($action, 'reply:' . $id, '帖子 #' . (int) $r['topic_id'] . ' · ' . $old . ' → ' . $new);
    }

    /* ============================================================
       资源评论
       ============================================================ */

    public static function comments(array $p): void
    {
        require_staff();
        [$page, $size, $offset] = page_params(20, 100);

        $q = s_inp('q', 80);
        $status = s_inp('status', 20);
        if ($status !== '' && !in_array($status, self::ALLOWED_STATUS, true)) $status = '';
        $hasImages = s_inp('hasImages', 4);
        $resourceId = max(0, i_inp('resourceId', 0));

        $where = ['1 = 1'];
        $params = [];
        if ($q !== '') {
            $like = self::like($q);
            $where[] = "(c.content LIKE ? ESCAPE '!' OR u.username LIKE ? ESCAPE '!' OR r.title LIKE ? ESCAPE '!')";
            array_push($params, $like, $like, $like);
        }
        if ($status !== '') {
            $where[] = 'c.status = ?';
            $params[] = $status;
        }
        if ($hasImages === '1') {
            $where[] = "(c.images IS NOT NULL AND c.images <> '' AND c.images <> '[]')";
        } elseif ($hasImages === '0') {
            $where[] = "(c.images IS NULL OR c.images = '' OR c.images = '[]')";
        }
        if ($resourceId > 0) {
            $where[] = 'c.resource_id = ?';
            $params[] = $resourceId;
        }
        $ws = implode(' AND ', $where);

        $from = 'FROM resource_comments c
                 LEFT JOIN resources r ON r.id = c.resource_id
                 LEFT JOIN users u ON u.id = c.user_id';

        $total = (int) DB::val("SELECT COUNT(*) {$from} WHERE {$ws}", $params);
        $rows = DB::all(
            "SELECT c.*, u.username AS author_name, u.avatar AS author_avatar, u.role AS author_role,
                    r.title AS resource_title, r.status AS resource_status
             {$from}
             WHERE {$ws}
             ORDER BY c.id DESC
             LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            $params
        );

        $cnt = DB::one(
            "SELECT COUNT(*) AS c_all,
                    COALESCE(SUM(CASE WHEN c.status = 'visible' THEN 1 ELSE 0 END), 0) AS c_visible,
                    COALESCE(SUM(CASE WHEN c.status = 'hidden' THEN 1 ELSE 0 END), 0) AS c_hidden,
                    COALESCE(SUM(CASE WHEN c.status = 'deleted' THEN 1 ELSE 0 END), 0) AS c_deleted,
                    COALESCE(SUM(CASE WHEN c.images IS NOT NULL AND c.images <> '' AND c.images <> '[]' THEN 1 ELSE 0 END), 0) AS c_images
             FROM resource_comments c"
        ) ?: [];

        $items = [];
        foreach ($rows as $c) {
            $items[] = [
                'id'            => (int) $c['id'],
                'resourceId'    => (int) $c['resource_id'],
                'resourceTitle' => (string) ($c['resource_title'] ?? ''),
                'resourceStatus'=> (string) ($c['resource_status'] ?? ''),
                'content'       => (string) $c['content'],
                'images'        => comment_images_view($c['images'] ?? ''),
                'rating'        => $c['rating'] !== null ? (int) $c['rating'] : null,
                'status'        => (string) $c['status'],
                'createdAt'     => (string) $c['created_at'],
                'author'        => [
                    'id'       => (int) $c['user_id'],
                    'username' => (string) ($c['author_name'] ?? '已注销'),
                    'avatar'   => $c['author_avatar'] ?? null,
                    'role'     => (string) ($c['author_role'] ?? 'user'),
                ],
            ];
        }

        json_out([
            'items'    => $items,
            'total'    => $total,
            'page'     => $page,
            'pageSize' => $size,
            'pages'    => max(1, (int) ceil($total / $size)),
            'counts'   => [
                'all'     => (int) ($cnt['c_all'] ?? 0),
                'visible' => (int) ($cnt['c_visible'] ?? 0),
                'hidden'  => (int) ($cnt['c_hidden'] ?? 0),
                'deleted' => (int) ($cnt['c_deleted'] ?? 0),
                'images'  => (int) ($cnt['c_images'] ?? 0),
            ],
        ]);
    }

    public static function setCommentStatus(array $p): void
    {
        require_staff();
        $id = (int) ($p['id'] ?? 0);
        $status = s_inp('status', 20);
        if (!in_array($status, self::ALLOWED_STATUS, true)) fail('状态不合法');
        $c = DB::one('SELECT * FROM resource_comments WHERE id = ?', [$id]);
        if (!$c) fail('评论不存在', 404);
        $old = (string) $c['status'];
        if ($old === $status) {
            json_out(['ok' => true, 'status' => $status]);
        }
        self::applyCommentStatus($c, $old, $status);
        json_out(['ok' => true, 'status' => $status]);
    }

    public static function deleteComment(array $p): void
    {
        require_staff();
        $id = (int) ($p['id'] ?? 0);
        $c = DB::one('SELECT * FROM resource_comments WHERE id = ?', [$id]);
        if (!$c) fail('评论不存在', 404);
        if ((string) $c['status'] !== 'deleted') {
            self::applyCommentStatus($c, (string) $c['status'], 'deleted');
        }
        json_out(['ok' => true, 'status' => 'deleted']);
    }

    private static function applyCommentStatus(array $c, string $old, string $new): void
    {
        $id = (int) $c['id'];
        $rid = (int) $c['resource_id'];
        $rating = (int) ($c['rating'] ?? 0);
        $oldVisible = $old === 'visible';
        $newVisible = $new === 'visible';

        DB::begin();
        try {
            DB::exec('UPDATE resource_comments SET status = ? WHERE id = ?', [$new, $id]);
            if ($oldVisible !== $newVisible) {
                if ($newVisible) {
                    DB::exec('UPDATE resources SET comment_count = comment_count + 1 WHERE id = ?', [$rid]);
                    if ($rating > 0) {
                        DB::exec('UPDATE resources SET rating_sum = rating_sum + ?, rating_count = rating_count + 1 WHERE id = ?', [$rating, $rid]);
                    }
                } else {
                    DB::exec('UPDATE resources SET comment_count = CASE WHEN comment_count > 0 THEN comment_count - 1 ELSE 0 END WHERE id = ?', [$rid]);
                    if ($rating > 0) {
                        DB::exec(
                            'UPDATE resources SET rating_sum = CASE WHEN rating_sum >= ? THEN rating_sum - ? ELSE 0 END,
                                                  rating_count = CASE WHEN rating_count > 0 THEN rating_count - 1 ELSE 0 END
                             WHERE id = ?',
                            [$rating, $rating, $rid]
                        );
                    }
                }
            }
            DB::commit();
        } catch (Throwable $e) {
            DB::rollback();
            throw $e;
        }

        $action = $new === 'visible' ? 'comment.restore' : ($new === 'deleted' ? 'comment.delete' : 'comment.hide');
        audit_log($action, 'comment:' . $id, '资源 #' . $rid . ' · ' . $old . ' → ' . $new);
    }
}

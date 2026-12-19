<?php
/**
 * 论坛：板块 / 主题 / 回复 / 点赞 / 管理
 */
class ForumController
{
    /** 主题列表通用查询（首页聚合 / 组织主页复用，保证卡片字段一致） */
    public static function topicSelect(bool $withHeavy = true): string
    {
        // 组织署名：组织正常（active）时带出，停用/解散后自动回落成个人署名
        // 组织表未就绪时退化成纯个人署名，不影响论坛本身可用
        $orgCols = Orgs::orgCols();
        $orgJoin = Orgs::join('t');
        $cols = $withHeavy
            ? 't.*'
            : 't.id, t.board_id, t.user_id, t.org_id, t.title, SUBSTR(t.content, 1, 400) AS content_excerpt, '
                . 't.tags, t.status, t.pinned, t.digest, t.locked, t.views, t.like_count, t.reply_count, '
                . 't.last_reply_at, t.created_at, t.updated_at';
        return "SELECT {$cols}, u.username AS author_username, u.avatar AS author_avatar, u.role AS author_role,
                       u.points AS author_points, u.signature AS author_signature,
                       b.name AS board_name, b.slug AS board_slug, b.icon AS board_icon, b.color AS board_color,
                       {$orgCols}
                FROM topics t
                JOIN boards b ON b.id = t.board_id
                LEFT JOIN users u ON u.id = t.user_id
                {$orgJoin}";
    }

    /** 主题结构：列表 / 详情 / 组织主页共用同一套字段 */
    public static function mapTopic(array $t, ?array $viewer = null, bool $withContent = false): array
    {
        // 列表只带 content_excerpt（前 400 字）；详情仍用完整 content
        $content = (string) ($t['content_excerpt'] ?? $t['content'] ?? '');
        $out = [
            'id'        => (int) $t['id'],
            'title'     => $t['title'],
            'excerpt'   => plain_text($content, 160),
            'views'     => (int) $t['views'],
            'likes'     => (int) $t['like_count'],
            'replies'   => (int) $t['reply_count'],
            'pinned'    => (bool) $t['pinned'],
            'digest'    => (bool) $t['digest'],
            'locked'    => (bool) $t['locked'],
            'status'    => $t['status'],
            'tags'      => is_array($t['tags'] ?? null) ? array_values($t['tags']) : topic_tags_parse($t['tags'] ?? ''),
            'createdAt' => $t['created_at'],
            'lastReplyAt' => $t['last_reply_at'] ?: $t['created_at'],
            'board'     => [
                'id'    => (int) $t['board_id'],
                'name'  => $t['board_name'] ?? '',
                'slug'  => $t['board_slug'] ?? '',
                'icon'  => $t['board_icon'] ?? 'chat',
                'color' => $t['board_color'] ?? '#22d3ee',
            ],
            'author'    => [
                'id'        => (int) $t['user_id'],
                'username'  => $t['author_username'] ?? '已注销',
                'avatar'    => $t['author_avatar'] ?? null,
                'role'      => $t['author_role'] ?? 'user',
                'points'    => (int) ($t['author_points'] ?? 0),
                'signature' => $t['author_signature'] ?? null,
            ],
            'org'       => empty($t['org_name']) ? null : [
                'name'      => $t['org_name'],
                'slug'      => $t['org_slug'],
                'avatar'    => $t['org_avatar'] ?? null,
                'color'     => $t['org_color'] ?? '#7c5cff',
                'kind'      => $t['org_kind'] ?? 'studio',
                'kindLabel' => Orgs::kindLabel((string) ($t['org_kind'] ?? 'studio')),
            ],
            'mine'      => $viewer ? ((int) $viewer['id'] === (int) $t['user_id']) : false,
        ];
        if ($withContent) $out['content'] = $content;
        if ($viewer && isset($t['liked'])) $out['liked'] = (bool) $t['liked'];
        if ($viewer && isset($t['favorited'])) $out['favorited'] = (bool) $t['favorited'];
        return $out;
    }

    /** 板块列表 */
    public static function boards(array $p): void
    {
        require_installed();
        $rows = DB::all("SELECT * FROM boards ORDER BY sort ASC, id ASC");
        // 板块计数一次分组查完，避免每个板块各查两次
        $topicCounts = [];
        foreach (DB::all("SELECT board_id, COUNT(*) AS cnt FROM topics WHERE status = 'published' GROUP BY board_id") as $r) {
            $topicCounts[(int) $r['board_id']] = (int) $r['cnt'];
        }
        $replyCounts = [];
        foreach (DB::all("SELECT t.board_id AS board_id, COUNT(*) AS cnt FROM replies r JOIN topics t ON t.id = r.topic_id WHERE r.status = 'visible' GROUP BY t.board_id") as $r) {
            $replyCounts[(int) $r['board_id']] = (int) $r['cnt'];
        }
        $items = [];
        foreach ($rows as $b) {
            $bid = (int) $b['id'];
            $topics = $topicCounts[$bid] ?? 0;
            $posts = $replyCounts[$bid] ?? 0;
            $last = DB::one(
                "SELECT t.id, t.title, t.created_at, u.username
                 FROM topics t LEFT JOIN users u ON u.id = t.user_id
                 WHERE t.board_id = ? AND t.status = 'published'
                 ORDER BY t.created_at DESC LIMIT 1",
                [$bid]
            );
            $items[] = [
                'id'          => $bid,
                'name'        => $b['name'],
                'slug'        => $b['slug'],
                'description' => $b['description'],
                'icon'        => $b['icon'],
                'color'       => $b['color'],
                'background'  => (string) ($b['background'] ?? ''),
                'topicCount'  => $topics,
                'postCount'   => $topics + $posts,
                'last'        => $last ? [
                    'topicId' => (int) $last['id'],
                    'title'   => $last['title'],
                    'user'    => $last['username'],
                    'at'      => $last['created_at'],
                ] : null,
            ];
        }
        json_out(['items' => $items]);
    }

    /** 主题列表 */
    public static function topics(array $p): void
    {
        require_installed();
        [$page, $size, $offset] = page_params(15, 60);
        $viewer = current_user();
        $uid = (int) ($viewer['id'] ?? 0);

        $board = s_inp('board', 40);
        $q = s_inp('q', 60);
        $sort = s_inp('sort', 20) ?: 'latest';
        $user = s_inp('user', 30);

        $where = ["t.status = 'published'"];
        $params = [];
        if ($board !== '') { $where[] = 'b.slug = ?'; $params[] = $board; }
        if ($q !== '') {
            $matchSql = Search::match('topics', $q);
            if ($matchSql !== null) {
                $where[] = $matchSql;
            } else {
                $where[] = '(t.title LIKE ? OR t.content LIKE ?)';
                $like = '%' . $q . '%';
                array_push($params, $like, $like);
            }
        }
        if ($user !== '') { $where[] = 'u.username = ?'; $params[] = $user; }

        // 置顶主题在任意排序下都排在最前（此前只有 latest 优先置顶，切换排序后置顶就「失效」）
        $orders = [
            'latest' => 't.pinned DESC, COALESCE(t.last_reply_at, t.created_at) DESC',
            'new'    => 't.pinned DESC, t.created_at DESC',
            'hot'    => 't.pinned DESC, (t.views * 0.4 + t.like_count * 6 + t.reply_count * 10) DESC',
            'views'  => 't.pinned DESC, t.views DESC',
        ];
        $orderBy = $orders[$sort] ?? $orders['latest'];
        $whereSql = implode(' AND ', $where);

        $total = (int) DB::val(
            "SELECT COUNT(*) FROM topics t JOIN boards b ON b.id = t.board_id LEFT JOIN users u ON u.id = t.user_id WHERE $whereSql",
            $params
        );

        $rows = DB::all(
            self::topicSelect(false) . " WHERE $whereSql ORDER BY $orderBy LIMIT " . (int) $size . " OFFSET " . (int) $offset,
            $params
        );

        // 当前用户是否点过赞：一次批量查完，避免每行单独查一次
        $likedIds = [];
        if ($uid && $rows) {
            $ids = array_map(static fn($t) => (int) $t['id'], $rows);
            $ph = implode(',', array_fill(0, count($ids), '?'));
            $likedRows = DB::all(
                "SELECT target_id FROM likes WHERE user_id = ? AND target_type = 'topic' AND target_id IN ($ph)",
                array_merge([$uid], $ids)
            );
            foreach ($likedRows as $lr) $likedIds[(int) $lr['target_id']] = true;
        }
        $items = [];
        foreach ($rows as $t) {
            if ($uid) {
                $t['liked'] = isset($likedIds[(int) $t['id']]);
            }
            $items[] = self::mapTopic($t, $viewer);
        }

        json_out([
            'items'    => $items,
            'total'    => $total,
            'page'     => $page,
            'pageSize' => $size,
            'pages'    => max(1, (int) ceil($total / $size)),
        ]);
    }

    /** 主题详情 + 回复 */
    public static function show(array $p): void
    {
        require_installed();
        $id = (int) ($p['id'] ?? 0);
        $viewer = current_user();
        $uid = (int) ($viewer['id'] ?? 0);

        $t = DB::one(self::topicSelect() . ' WHERE t.id = ?', [$id]);
        if (!$t) fail('帖子不存在', 404);
        if ($t['status'] !== 'published' && !is_staff($viewer) && $uid !== (int) $t['user_id']) {
            fail('帖子已被隐藏', 404);
        }
        if ($uid) {
            $t['liked'] = (bool) DB::val("SELECT 1 FROM likes WHERE user_id = ? AND target_type = 'topic' AND target_id = ?", [$uid, $id]);
            self::ensureTopicFavorites();
            $t['favorited'] = (bool) DB::val('SELECT 1 FROM topic_favorites WHERE user_id = ? AND topic_id = ?', [$uid, $id]);
        }
        $t['tags'] = topic_tags_read($id);

        // 同一访客当天只计一次，作者本人浏览不计
        if (ViewStats::hit('topic', $id, (int) $t['user_id'])) {
            DB::exec('UPDATE topics SET views = views + 1 WHERE id = ?', [$id]);
            $t['views'] = (int) $t['views'] + 1;
        }

        $rows = DB::all(
            "SELECT r.*, u.username, u.avatar, u.role, u.points
             FROM replies r LEFT JOIN users u ON u.id = r.user_id
             WHERE r.topic_id = ? AND r.status = 'visible'
             ORDER BY r.floor ASC, r.id ASC",
            [$id]
        );
        // 回复点赞状态一次批量查完，避免每条回复单独查一次
        $likedReplyIds = [];
        if ($uid && $rows) {
            $rIds = array_map(static fn($r) => (int) $r['id'], $rows);
            $ph = implode(',', array_fill(0, count($rIds), '?'));
            $likedRows = DB::all(
                "SELECT target_id FROM likes WHERE user_id = ? AND target_type = 'reply' AND target_id IN ($ph)",
                array_merge([$uid], $rIds)
            );
            foreach ($likedRows as $lr) $likedReplyIds[(int) $lr['target_id']] = true;
        }
        $replies = [];
        foreach ($rows as $r) {
            $rid = (int) $r['id'];
            $replies[] = [
                'id'        => $rid,
                'content'   => $r['content'],
                'images'    => comment_images_view($r['images'] ?? ''),
                'floor'     => (int) $r['floor'],
                'likes'     => (int) $r['like_count'],
                'createdAt' => $r['created_at'],
                'replyTo'   => $r['reply_to'] ? (int) $r['reply_to'] : null,
                'liked'     => $uid ? isset($likedReplyIds[$rid]) : false,
                'mine'      => $uid === (int) $r['user_id'],
                'user'      => [
                    'id' => (int) $r['user_id'], 'username' => $r['username'] ?? '已注销',
                    'avatar' => $r['avatar'] ?? null, 'role' => $r['role'] ?? 'user',
                    'points' => (int) ($r['points'] ?? 0),
                ],
            ];
        }

        json_out(['topic' => self::mapTopic($t, $viewer, true), 'replies' => $replies]);
    }

    /** 发帖 */
    public static function create(array $p): void
    {
        require_installed();
        $u = require_login();
        $title = s_inp('title', 100);
        $content = s_inp('content', 50000);
        $boardId = i_inp('boardId', i_inp('board', 0));

        if (mb_strlen($title, 'UTF-8') < 6) fail('标题至少 6 个字');
        if (mb_strlen($content, 'UTF-8') < 10) fail('正文至少 10 个字');
        if (!DB::val('SELECT 1 FROM boards WHERE id = ?', [$boardId])) fail('板块不存在');

        // 发布身份：0 = 个人；>0 = 以已通过审核的组织名义
        $orgId = i_inp('orgId', 0);
        $org = null;
        if ($orgId > 0) {
            $org = Orgs::find($orgId);
            if (!$org || $org['status'] !== 'active') fail('所选组织不可用，请刷新后重试');
            if (!Orgs::canPublish($u, $org)) fail('你不是「' . $org['name'] . '」的成员，无法以该组织名义发帖', 403);
        }

        assert_daily_quota('topics', (int) $u['id'], Settings::int('limit.topic_per_day', 10), '发帖');
        $title = sensitive_filter($title);
        $content = sensitive_filter($content);

        $tid = DB::insert('topics', [
            'board_id'     => $boardId,
            'user_id'      => (int) $u['id'],
            'org_id'       => $org ? (int) $org['id'] : null,
            'title'        => $title,
            'content'      => $content,
            'status'       => 'published',
            'views'        => 0,
            'like_count'   => 0,
            'reply_count'  => 0,
            'last_reply_at' => now_str(),
            'created_at'   => now_str(),
            'updated_at'   => now_str(),
        ]);

        DB::exec('UPDATE boards SET topic_count = topic_count + 1, post_count = post_count + 1 WHERE id = ?', [$boardId]);
        DB::exec('UPDATE users SET topic_count = topic_count + 1 WHERE id = ?', [(int) $u['id']]);
        add_points((int) $u['id'], pts('topic', 5), '发布主题');

        // 正文里 @ 到的人：标题也算，很多人习惯把 @ 写在标题里
        notify_mentions($title . "\n" . $content, $u, '/post.html?id=' . $tid, [], '帖子');

        json_out(['id' => $tid, 'points' => (int) ($GLOBALS['__cfg']['points']['topic'] ?? 5)], 201);
    }

    /** 回复 */
    public static function reply(array $p): void
    {
        require_installed();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        $content = s_inp('content', 20000);
        $images = comment_images_from_input();
        if (mb_strlen($content, 'UTF-8') < 2 && !$images) fail('回复内容太短');

        assert_daily_quota('replies', (int) $u['id'], Settings::int('limit.comment_per_day', 50), '回帖');
        $content = sensitive_filter($content);

        $t = DB::one('SELECT * FROM topics WHERE id = ?', [$id]);
        if (!$t) fail('帖子不存在', 404);
        if ($t['status'] !== 'published') fail('该帖子已关闭', 403);
        if ((int) $t['locked'] === 1) fail('该主题已关闭评论，暂时无法回复', 403);

        $replyTo = i_inp('replyTo', 0) ?: null;
        if ($replyTo && !DB::val('SELECT 1 FROM replies WHERE id = ? AND topic_id = ?', [$replyTo, $id])) {
            fail('被回复的内容不存在');
        }

        DB::begin();
        try {
            $maxFloor = (int) DB::val('SELECT COALESCE(MAX(floor), 0) FROM replies WHERE topic_id = ?', [$id]);
            $floor = $maxFloor + 1;
            $rid = DB::insert('replies', [
                'topic_id'   => $id,
                'user_id'    => (int) $u['id'],
                'reply_to'   => $replyTo,
                'content'    => $content,
                'images'     => comment_images_encode($images),
                'floor'      => $floor,
                'like_count' => 0,
                'status'     => 'visible',
                'created_at' => now_str(),
            ]);
            DB::exec('UPDATE topics SET reply_count = reply_count + 1, last_reply_at = ? WHERE id = ?', [now_str(), $id]);
            DB::exec('UPDATE boards SET post_count = post_count + 1 WHERE id = ?', [(int) $t['board_id']]);
            DB::exec('UPDATE users SET reply_count = reply_count + 1 WHERE id = ?', [(int) $u['id']]);
            add_points((int) $u['id'], pts('reply', 2), '回复主题');

            $summary = trim($content) !== '' ? mb_substr($content, 0, 50, 'UTF-8') : '[图片]';
            $topicTitle = mb_substr((string) $t['title'], 0, 40, 'UTF-8');
            $replyLink = '/post.html?id=' . $id . '#floor-' . $floor;
            if ((int) $t['user_id'] !== (int) $u['id']) {
                notify((int) $t['user_id'], 'reply', '帖子《' . $topicTitle . '》有新回复', $u['username'] . '：' . $summary, $replyLink, (int) $u['id']);
            }
            $repliedOwner = 0;
            if ($replyTo) {
                $target = DB::one('SELECT user_id FROM replies WHERE id = ?', [$replyTo]);
                if ($target && (int) $target['user_id'] !== (int) $u['id'] && (int) $target['user_id'] !== (int) $t['user_id']) {
                    notify((int) $target['user_id'], 'reply', '帖子《' . $topicTitle . '》中有人回复了你', $u['username'] . '：' . $summary, $replyLink, (int) $u['id']);
                }
                $repliedOwner = (int) ($target['user_id'] ?? 0);
            }
            // 正文里 @ 到的人：显式 @ 必须进「@我的」通知，即使对方是楼主/被回复者也不跳过
            notify_mentions($content, $u, $replyLink, [], '回复');
            DB::commit();
        } catch (Throwable $ex) {
            DB::rollback();
            throw $ex;
        }

        json_out(['id' => $rid, 'points' => (int) ($GLOBALS['__cfg']['points']['reply'] ?? 2)], 201);
    }

    /** 点赞主题 */
    public static function likeTopic(array $p): void
    {
        require_installed();
        $u = require_login();
        $uid = (int) $u['id'];
        $id = (int) ($p['id'] ?? 0);
        $t = DB::one('SELECT id, user_id, title FROM topics WHERE id = ?', [$id]);
        if (!$t) fail('帖子不存在', 404);

        $exists = DB::one("SELECT id FROM likes WHERE user_id = ? AND target_type = 'topic' AND target_id = ?", [$uid, $id]);
        if ($exists) {
            DB::exec('DELETE FROM likes WHERE id = ?', [(int) $exists['id']]);
            DB::exec('UPDATE topics SET like_count = CASE WHEN like_count > 0 THEN like_count - 1 ELSE 0 END WHERE id = ?', [$id]);
            $liked = false;
        } else {
            DB::insert('likes', ['user_id' => $uid, 'target_type' => 'topic', 'target_id' => $id, 'created_at' => now_str()]);
            DB::exec('UPDATE topics SET like_count = like_count + 1 WHERE id = ?', [$id]);
            $liked = true;
            if ((int) $t['user_id'] !== $uid) {
                add_points((int) $t['user_id'], pts('like', 2), '帖子被点赞');
                notify((int) $t['user_id'], 'like', '你的帖子收到点赞', '《' . $t['title'] . '》', '/post.html?id=' . $id, $uid, true);
            }
        }
        json_out(['liked' => $liked, 'count' => (int) DB::val('SELECT like_count FROM topics WHERE id = ?', [$id])]);
    }

    /** 点赞回复 */
    public static function likeReply(array $p): void
    {
        require_installed();
        $u = require_login();
        $uid = (int) $u['id'];
        $id = (int) ($p['id'] ?? 0);
        if (!DB::val('SELECT 1 FROM replies WHERE id = ?', [$id])) fail('回复不存在', 404);
        $rp = DB::one('SELECT user_id, topic_id, content, floor FROM replies WHERE id = ?', [$id]);

        $exists = DB::one("SELECT id FROM likes WHERE user_id = ? AND target_type = 'reply' AND target_id = ?", [$uid, $id]);
        if ($exists) {
            DB::exec('DELETE FROM likes WHERE id = ?', [(int) $exists['id']]);
            DB::exec('UPDATE replies SET like_count = CASE WHEN like_count > 0 THEN like_count - 1 ELSE 0 END WHERE id = ?', [$id]);
            $liked = false;
        } else {
            DB::insert('likes', ['user_id' => $uid, 'target_type' => 'reply', 'target_id' => $id, 'created_at' => now_str()]);
            DB::exec('UPDATE replies SET like_count = like_count + 1 WHERE id = ?', [$id]);
            $liked = true;
            // 回复被赞也是「收到的赞」，以前只在帖子上有通知，楼层里的回复一直没人知道被赞了
            if ($rp && (int) $rp['user_id'] !== $uid) {
                $rpText = trim((string) ($rp['content'] ?? ''));
                notify(
                    (int) $rp['user_id'],
                    'like',
                    '你的回复收到点赞',
                    $rpText !== '' ? mb_substr($rpText, 0, 40, 'UTF-8') : '[图片]',
                    '/post.html?id=' . (int) $rp['topic_id'] . '#floor-' . (int) $rp['floor'],
                    $uid,
                    true
                );
            }
        }
        json_out(['liked' => $liked, 'count' => (int) DB::val('SELECT like_count FROM replies WHERE id = ?', [$id])]);
    }

    /** 编辑 / 置顶 / 加精 / 锁定 */
    public static function update(array $p): void
    {
        require_installed();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        $t = DB::one('SELECT * FROM topics WHERE id = ?', [$id]);
        if (!$t) fail('帖子不存在', 404);

        $staff = is_staff($u);
        $isOwner = (int) $t['user_id'] === (int) $u['id'];
        if (!$staff && !$isOwner) fail('无权操作', 403);

        $data = [];
        if (inp('title') !== null && ($staff || $isOwner)) {
            $title = s_inp('title', 100);
            if (mb_strlen($title, 'UTF-8') < 6) fail('标题至少 6 个字');
            $data['title'] = $title;
        }
        if (inp('content') !== null && ($staff || $isOwner)) {
            $content = s_inp('content', 50000);
            if (mb_strlen($content, 'UTF-8') < 10) fail('正文至少 10 个字');
            $data['content'] = $content;
        }
        if (!$staff) {
            foreach (['pinned', 'digest'] as $f) {
                if (inp($f) !== null) fail($f === 'pinned' ? '仅管理团队可置顶帖子' : '仅管理团队可设置精华', 403);
            }
        }
        if ($staff) {
            foreach (['pinned', 'digest'] as $f) {
                if (inp($f) !== null) $data[$f] = b_inp($f) ? 1 : 0;
            }
        }
        // 置顶/加精仅管理团队；锁定（关闭评论）作者本人与管理人员都可以设置
        if (($staff || $isOwner) && inp('locked') !== null) {
            $data['locked'] = b_inp('locked') ? 1 : 0;
        }
        if (!$data) fail('没有可更新的内容');
        $data['updated_at'] = now_str();

        DB::update('topics', $data, 'id = ?', [$id]);
        json_out(['ok' => true]);
    }

    /** 删除主题 */
    public static function destroy(array $p): void
    {
        require_installed();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        $t = DB::one('SELECT * FROM topics WHERE id = ?', [$id]);
        if (!$t) fail('帖子不存在', 404);
        if (!can_manage($u, (int) $t['user_id'])) fail('无权删除', 403);

        DB::exec("UPDATE topics SET status = 'deleted' WHERE id = ?", [$id]);
        DB::exec('UPDATE boards SET topic_count = CASE WHEN topic_count > 0 THEN topic_count - 1 ELSE 0 END WHERE id = ?', [(int) $t['board_id']]);
        DB::exec('UPDATE users SET topic_count = CASE WHEN topic_count > 0 THEN topic_count - 1 ELSE 0 END WHERE id = ?', [(int) $t['user_id']]);
        json_out(['ok' => true]);
    }

    /** 删除回复 */
    public static function destroyReply(array $p): void
    {
        require_installed();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        $r = DB::one('SELECT * FROM replies WHERE id = ?', [$id]);
        if (!$r) fail('回复不存在', 404);
        if (!can_manage($u, (int) $r['user_id'])) fail('无权删除', 403);

        DB::exec("UPDATE replies SET status = 'deleted' WHERE id = ?", [$id]);
        DB::exec('UPDATE topics SET reply_count = CASE WHEN reply_count > 0 THEN reply_count - 1 ELSE 0 END WHERE id = ?', [(int) $r['topic_id']]);
        $t = DB::one('SELECT board_id FROM topics WHERE id = ?', [(int) $r['topic_id']]);
        if ($t) {
            DB::exec('UPDATE boards SET post_count = CASE WHEN post_count > 0 THEN post_count - 1 ELSE 0 END WHERE id = ?', [(int) $t['board_id']]);
        }
        DB::exec('UPDATE users SET reply_count = CASE WHEN reply_count > 0 THEN reply_count - 1 ELSE 0 END WHERE id = ?', [(int) $r['user_id']]);
        json_out(['ok' => true]);
    }

    /** 收藏主题 */
    public static function favorite(array $p): void
    {
        require_installed();
        $u = require_login();
        $uid = (int) $u['id'];
        $id = (int) ($p['id'] ?? 0);
        self::ensureTopicFavorites();
        $t = DB::one('SELECT id, status FROM topics WHERE id = ?', [$id]);
        if (!$t) fail('帖子不存在', 404);
        if ($t['status'] !== 'published') fail('帖子不可用', 404);

        $exists = DB::val('SELECT 1 FROM topic_favorites WHERE user_id = ? AND topic_id = ?', [$uid, $id]);
        if ($exists) {
            DB::exec('DELETE FROM topic_favorites WHERE user_id = ? AND topic_id = ?', [$uid, $id]);
            json_out(['favorited' => false]);
        }
        DB::insert('topic_favorites', ['user_id' => $uid, 'topic_id' => $id, 'created_at' => now_str()]);
        json_out(['favorited' => true]);
    }

    /** 老库补表：topic_favorites（帖子收藏） */
    public static function ensureTopicFavorites(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;
        try {
            if (DB::driver() === 'sqlite') {
                DB::conn()->exec(
                    "CREATE TABLE IF NOT EXISTS topic_favorites (
                        user_id    INTEGER NOT NULL,
                        topic_id   INTEGER NOT NULL,
                        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
                        PRIMARY KEY (user_id, topic_id)
                    )"
                );
            } else {
                DB::conn()->exec(
                    "CREATE TABLE IF NOT EXISTS topic_favorites (
                        user_id    INT UNSIGNED NOT NULL,
                        topic_id   INT UNSIGNED NOT NULL,
                        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        PRIMARY KEY (user_id, topic_id),
                        KEY idx_topic_fav_topic (topic_id)
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
                );
            }
        } catch (Throwable $e) {
            app_log('ensure_topic_favorites failed: ' . $e->getMessage());
        }
    }
}

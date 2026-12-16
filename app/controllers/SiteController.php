<?php
/**
 * 站点：元信息 / 首页聚合 / 搜索 / 排行榜 / 公告
 */
class SiteController
{
    public static function meta(array $p): void
    {
        $data = site_meta();
        // 维护模式下不缓存：避免管理员请求拿到的 200 元信息被缓存后发给普通访客
        if (Settings::bool('maintenance.enabled')) {
            header('Cache-Control: no-store');
            json_out($data);
        }
        json_cache_out($data, 30);
    }

    /** 输出站点素材图片（带长缓存，URL 内含版本号） */
    public static function asset(array $p): void
    {
        Assets::serve((string) ($_GET['slot'] ?? ''));
    }

    public static function announcements(array $p): void
    {
        require_installed();
        $rows = DB::all('SELECT id, title, content, level, created_at FROM announcements WHERE active = 1 ORDER BY id DESC');
        $data = ['items' => $rows];
        if (Settings::bool('maintenance.enabled')) {
            header('Cache-Control: no-store');
            json_out($data);
        }
        json_cache_out($data, 60);
    }

    /** 首页聚合数据 */
    public static function overview(array $p): void
    {
        // 组织表未就绪时 orgCols 给 NULL 列、orgJoin* 为空串，五条首页查询照常返回
        $orgCols = Orgs::orgCols();
        $orgJoinR = Orgs::join('r');
        $orgJoinT = Orgs::join('t');
        require_installed();

        $stats = [
            'resources' => (int) DB::val("SELECT COUNT(*) FROM resources WHERE status = 'approved'"),
            'members'   => (int) DB::val('SELECT COUNT(*) FROM users'),
            'topics'    => (int) DB::val("SELECT COUNT(*) FROM topics WHERE status = 'published'"),
            'downloads' => (int) DB::val('SELECT COALESCE(SUM(download_count), 0) FROM resources'),
        ];

        $anns = DB::all('SELECT id, title, content, level, created_at FROM announcements WHERE active = 1 ORDER BY id DESC LIMIT 3');
        $announcements = [];
        foreach ($anns as $a) {
            $announcements[] = [
                'id' => (int) $a['id'], 'title' => $a['title'], 'content' => $a['content'],
                'level' => $a['level'], 'created_at' => $a['created_at'],
                'excerpt' => plain_text($a['content'], 80),
            ];
        }

        $featuredRows = DB::all(
            "SELECT r.*, c.name AS cat_name, c.icon AS cat_icon, c.color AS cat_color,
                    u.username, u.avatar,
                    {$orgCols}
             FROM resources r
             JOIN resource_categories c ON c.id = r.category_id
             LEFT JOIN users u ON u.id = r.user_id
             {$orgJoinR}
             WHERE r.status = 'approved' AND r.is_featured = 1
             ORDER BY r.download_count DESC LIMIT 3"
        );
        $featured = [];
        foreach ($featuredRows as $r) {
            $featured[] = [
                'id' => (int) $r['id'], 'title' => $r['title'], 'summary' => $r['summary'],
                'points' => (int) $r['points'], 'downloads' => (int) $r['download_count'],
                'views' => (int) $r['view_count'], 'likes' => (int) $r['like_count'],
                'rating' => (int) $r['rating_count'] > 0 ? round((int) $r['rating_sum'] / (int) $r['rating_count'], 1) : 0,
                'tags' => $r['tags'] ? array_slice(array_map('trim', explode(',', $r['tags'])), 0, 3) : [],
                'category' => ['name' => $r['cat_name'], 'icon' => $r['cat_icon'], 'color' => $r['cat_color']],
                'author' => ['username' => $r['username'] ?? '已注销', 'avatar' => $r['avatar'] ?? null],
                'org' => empty($r['org_name']) ? null : ['name' => $r['org_name'], 'slug' => $r['org_slug'], 'avatar' => $r['org_avatar'], 'color' => $r['org_color'], 'kind' => $r['org_kind'], 'kindLabel' => Orgs::kindLabel((string) $r['org_kind'])],
                'createdAt' => $r['created_at'],
            ];
        }

        $latestRows = DB::all(
            "SELECT r.*, c.name AS cat_name, c.icon AS cat_icon, c.color AS cat_color, u.username, u.avatar,
                    {$orgCols}
             FROM resources r
             JOIN resource_categories c ON c.id = r.category_id
             LEFT JOIN users u ON u.id = r.user_id
             {$orgJoinR}
             WHERE r.status = 'approved'
             ORDER BY r.created_at DESC LIMIT 9"
        );
        $latestResources = [];
        foreach ($latestRows as $r) {
            $latestResources[] = [
                'id' => (int) $r['id'], 'title' => $r['title'], 'summary' => $r['summary'],
                'points' => (int) $r['points'], 'downloads' => (int) $r['download_count'],
                'views' => (int) $r['view_count'], 'size' => (int) $r['file_size'], 'type' => $r['file_type'],
                'tags' => $r['tags'] ? array_map('trim', explode(',', $r['tags'])) : [],
                'category' => ['name' => $r['cat_name'], 'icon' => $r['cat_icon'], 'color' => $r['cat_color']],
                'author' => ['username' => $r['username'] ?? '已注销', 'avatar' => $r['avatar'] ?? null],
                'org' => empty($r['org_name']) ? null : ['name' => $r['org_name'], 'slug' => $r['org_slug'], 'avatar' => $r['org_avatar'], 'color' => $r['org_color'], 'kind' => $r['org_kind'], 'kindLabel' => Orgs::kindLabel((string) $r['org_kind'])],
                'createdAt' => $r['created_at'],
            ];
        }

        $hotResources = DB::all(
            "SELECT r.id, r.title, r.download_count, r.view_count, c.icon AS cat_icon, c.color AS cat_color
             FROM resources r JOIN resource_categories c ON c.id = r.category_id
             WHERE r.status = 'approved' ORDER BY r.download_count DESC LIMIT 6"
        );

        $topicRows = DB::all(
            "SELECT t.id, t.title, t.views, t.reply_count, t.like_count,
                    COALESCE(t.last_reply_at, t.created_at) AS at,
                    b.name AS board_name, b.icon AS board_icon, b.color AS board_color,
                    u.username, u.avatar,
                    {$orgCols}
             FROM topics t
             JOIN boards b ON b.id = t.board_id
             LEFT JOIN users u ON u.id = t.user_id
             {$orgJoinT}
             WHERE t.status = 'published'
             ORDER BY COALESCE(t.last_reply_at, t.created_at) DESC LIMIT 8"
        );
        $latestTopics = [];
        foreach ($topicRows as $t) {
            $latestTopics[] = [
                'id' => (int) $t['id'], 'title' => $t['title'], 'views' => (int) $t['views'],
                'replies' => (int) $t['reply_count'], 'likes' => (int) $t['like_count'],
                'board' => ['name' => $t['board_name'], 'icon' => $t['board_icon'], 'color' => $t['board_color']],
                'author' => ['username' => $t['username'] ?? '已注销', 'avatar' => $t['avatar'] ?? null],
                'org' => empty($t['org_name']) ? null : ['name' => $t['org_name'], 'slug' => $t['org_slug'], 'avatar' => $t['org_avatar'], 'color' => $t['org_color'], 'kind' => $t['org_kind'], 'kindLabel' => Orgs::kindLabel((string) $t['org_kind'])],
                'at' => $t['at'],
            ];
        }

        $userRows = DB::all(
            "SELECT id, username, avatar, points, resource_count, topic_count, reply_count,
                    (resource_count * 3 + topic_count * 2 + reply_count) AS score
             FROM users WHERE status = 'active'
             ORDER BY score DESC, points DESC LIMIT 6"
        );
        $activeUsers = [];
        foreach ($userRows as $u) {
            $activeUsers[] = [
                'id' => (int) $u['id'], 'username' => $u['username'], 'avatar' => $u['avatar'],
                'points' => (int) $u['points'], 'resourceCount' => (int) $u['resource_count'],
                'topicCount' => (int) $u['topic_count'], 'replyCount' => (int) $u['reply_count'],
            ];
        }

        $cats = DB::all(
            "SELECT c.id, c.name, c.slug, c.icon, c.color, c.description, c.background,
                    (SELECT COUNT(*) FROM resources r WHERE r.category_id = c.id AND r.status = 'approved') AS cnt
             FROM resource_categories c ORDER BY c.sort ASC, c.id ASC LIMIT 8"
        );
        $categories = [];
        foreach ($cats as $c) {
            $categories[] = [
                'id' => (int) $c['id'], 'name' => $c['name'], 'slug' => $c['slug'],
                'icon' => $c['icon'], 'color' => $c['color'], 'description' => $c['description'],
                'background' => (string) ($c['background'] ?? ''),
                'count' => (int) $c['cnt'],
            ];
        }

        $bRows = DB::all(
            "SELECT b.*,
                    (SELECT COUNT(*) FROM topics t WHERE t.board_id = b.id AND t.status = 'published') AS topics,
                    (SELECT COUNT(*) FROM replies r JOIN topics t2 ON t2.id = r.topic_id
                      WHERE t2.board_id = b.id AND r.status = 'visible') AS replies
             FROM boards b ORDER BY b.sort ASC, b.id ASC LIMIT 6"
        );
        $boards = [];
        foreach ($bRows as $b) {
            $boards[] = [
                'id' => (int) $b['id'], 'name' => $b['name'], 'slug' => $b['slug'],
                'icon' => $b['icon'], 'color' => $b['color'],
                'background' => (string) ($b['background'] ?? ''),
                'topics' => (int) $b['topics'], 'posts' => (int) $b['topics'] + (int) $b['replies'],
            ];
        }

        $data = [
            'stats' => $stats,
            'announcements' => $announcements,
            'featured' => $featured,
            'latestResources' => $latestResources,
            'hotResources' => $hotResources,
            'latestTopics' => $latestTopics,
            'activeUsers' => $activeUsers,
            'categories' => $categories,
            'boards' => $boards,
        ];
        if (Settings::bool('maintenance.enabled')) {
            header('Cache-Control: no-store');
            json_out($data);
        }
        json_cache_out($data, 30);
    }

    /** 全站搜索 */
    public static function search(array $p): void
    {
        require_installed();
        $q = s_inp('q', 60);
        if ($q === '') json_out(['q' => '', 'resources' => [], 'topics' => [], 'total' => 0]);

        // 优先走 ngram 全文索引；不可用时回退 LIKE
        $rParams = [];
        $rCond = Search::match('resources', $q);
        if ($rCond === null) {
            $like = '%' . $q . '%';
            $rCond = '(r.title LIKE ? OR r.summary LIKE ? OR r.tags LIKE ?)';
            array_push($rParams, $like, $like, $like);
        }
        $rRows = DB::all(
            "SELECT r.id, r.title, r.summary, r.points, r.download_count, r.created_at,
                    c.name AS cat_name, c.icon AS cat_icon, u.username
             FROM resources r
             JOIN resource_categories c ON c.id = r.category_id
             LEFT JOIN users u ON u.id = r.user_id
             WHERE r.status = 'approved' AND {$rCond}
             ORDER BY r.download_count DESC LIMIT 20",
            $rParams
        );
        $resources = [];
        foreach ($rRows as $r) {
            $resources[] = [
                'id' => (int) $r['id'], 'title' => $r['title'], 'summary' => $r['summary'],
                'points' => (int) $r['points'], 'downloads' => (int) $r['download_count'],
                'category' => ['name' => $r['cat_name'], 'icon' => $r['cat_icon']],
                'author' => $r['username'] ?? '已注销', 'createdAt' => $r['created_at'],
            ];
        }

        $tParams = [];
        $tCond = Search::match('topics', $q);
        if ($tCond === null) {
            $like = '%' . $q . '%';
            $tCond = '(t.title LIKE ? OR t.content LIKE ?)';
            array_push($tParams, $like, $like);
        }
        $tRows = DB::all(
            "SELECT t.id, t.title, t.reply_count, t.views, t.created_at,
                    b.name AS board_name, b.icon AS board_icon, u.username
             FROM topics t
             JOIN boards b ON b.id = t.board_id
             LEFT JOIN users u ON u.id = t.user_id
             WHERE t.status = 'published' AND {$tCond}
             ORDER BY COALESCE(t.last_reply_at, t.created_at) DESC LIMIT 20",
            $tParams
        );
        $topics = [];
        foreach ($tRows as $t) {
            $topics[] = [
                'id' => (int) $t['id'], 'title' => $t['title'], 'replies' => (int) $t['reply_count'],
                'views' => (int) $t['views'],
                'board' => ['name' => $t['board_name'], 'icon' => $t['board_icon']],
                'author' => $t['username'] ?? '已注销', 'createdAt' => $t['created_at'],
            ];
        }

        json_out(['q' => $q, 'resources' => $resources, 'topics' => $topics, 'total' => count($resources) + count($topics)]);
    }

    /** 排行榜 */
    public static function leaderboard(array $p): void
    {
        require_installed();
        $type = s_inp('type', 20) ?: 'users';
        $maintenance = Settings::bool('maintenance.enabled');
        if ($type === 'resources') {
            $rows = DB::all(
                "SELECT r.id, r.title, r.download_count, r.like_count, r.view_count,
                        u.username, c.icon AS cat_icon
                 FROM resources r
                 LEFT JOIN users u ON u.id = r.user_id
                 JOIN resource_categories c ON c.id = r.category_id
                 WHERE r.status = 'approved'
                 ORDER BY r.download_count DESC LIMIT 20"
            );
            $data = ['type' => 'resources', 'items' => $rows];
            if ($maintenance) { header('Cache-Control: no-store'); json_out($data); }
            json_cache_out($data, 60);
        }

        $rows = DB::all(
            "SELECT id, username, avatar, points, resource_count, topic_count, reply_count,
                    (resource_count * 3 + topic_count * 2 + reply_count) AS score
             FROM users WHERE status = 'active'
             ORDER BY score DESC, points DESC LIMIT 20"
        );
        $data = ['type' => 'users', 'items' => $rows];
        if ($maintenance) { header('Cache-Control: no-store'); json_out($data); }
        json_cache_out($data, 60);
    }
}

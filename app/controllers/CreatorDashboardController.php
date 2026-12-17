<?php
/**
 * 创作中心工作台（B 站风格左侧导航 + 右侧数据概览）
 *
 * 接口（全部需登录）：
 *   GET  creator/dashboard/overview       总览数字（粉丝、浏览、点赞、收藏、下载、评论、作品/资源/帖子发布数、积分等级）
 *   GET  creator/dashboard/trend          近 7 / 30 天日趋势（按 view_stats 与 day 分组）
 *   GET  creator/dashboard/recent-comments  最近收到的回复与资源评论
 *   GET  creator/dashboard/level          单独暴露等级计算（overview 已包含；这里方便后续独立调用）
 *
 * 鉴权：全部 require_login；作者本人 / 管理员 / 版主以外访问返回 403。
 * 计数策略：尽量使用已聚合字段（resources.view_count / topics.views），避免全表聚合大表 view_stats。
 */

class CreatorDashboardController extends BaseController
{
    /** 等级阈值：累计积分，包含 0 底 */
    private const LEVEL_THRESHOLDS = [0, 100, 500, 2000, 5000, 15000];

    /** 登录 + 权限（仅限本人 / 管理员 / 版主） */
    private function requireMe(): array
    {
        $u = require_login();
        if (!in_array($u['role'], ['admin', 'mod', 'user'], true)) fail('无权访问', 403);
        return $u;
    }

    /** 积分 → (level, next_threshold, progress)，0 起算 Lv1 */
    public static function calcLevel(int $points): array
    {
        $points = max(0, $points);
        $th = self::LEVEL_THRESHOLDS;
        $level = 1;
        for ($i = 1; $i < count($th); $i++) {
            if ($points >= $th[$i]) $level = $i + 1;
            else break;
        }
        $cur = $level <= 6 ? $th[$level - 1] : end($th);
        $next = $level < 6 ? $th[$level] : $cur;
        $span = max(1, $next - $cur);
        $progress = $level >= 6 ? 100 : (int) floor(min(100, ($points - $cur) * 100 / $span));
        return ['level' => $level, 'points' => $points, 'next' => $next, 'progress' => $progress];
    }

    /** 总览 */
    public function overview(): void
    {
        $u = $this->requireMe();
        $uid = (int) $u['id'];

        $driver = DB::driver();

        // 粉丝数
        $followers = (int) DB::val('SELECT COUNT(*) FROM follows WHERE followee_id = ?', [$uid]);

        // 资源聚合
        $resAgg = DB::row(
            'SELECT COALESCE(SUM(view_count), 0) AS views,
                    COALESCE(SUM(like_count), 0)  AS likes,
                    COALESCE(SUM(download_count), 0) AS downloads,
                    COALESCE(SUM(comment_count), 0) AS comments,
                    COUNT(*) AS total,
                    SUM(CASE WHEN status = "published" THEN 1 ELSE 0 END) AS published
             FROM resources WHERE user_id = ?',
            [$uid]
        ) ?: [];

        // 帖子聚合
        $topicAgg = DB::row(
            'SELECT COALESCE(SUM(views), 0) AS views,
                    COALESCE(SUM(like_count), 0) AS likes,
                    COALESCE(SUM(reply_count), 0) AS replies,
                    COUNT(*) AS total,
                    SUM(CASE WHEN status = "published" THEN 1 ELSE 0 END) AS published
             FROM topics WHERE user_id = ?',
            [$uid]
        ) ?: [];

        // 作品（creator_works）
        $worksAgg = DB::row(
            $driver === 'sqlite'
                ? 'SELECT COALESCE(SUM(view_count), 0) AS views,
                        COALESCE(SUM(like_count), 0) AS likes,
                        COUNT(*) AS total,
                        SUM(CASE WHEN status = "published" THEN 1 ELSE 0 END) AS published
                   FROM creator_works WHERE user_id = ?'
                : 'SELECT COALESCE(SUM(view_count), 0) AS views,
                        COALESCE(SUM(like_count), 0) AS likes,
                        COUNT(*) AS total,
                        SUM(CASE WHEN status = "published" THEN 1 ELSE 0 END) AS published
                   FROM creator_works WHERE user_id = ?',
            [$uid]
        ) ?: [];

        // 收藏 / 点赞（他人对我资源的收藏与点赞）
        $resFavs  = (int) DB::val('SELECT COUNT(*) FROM favorites f JOIN resources r ON r.id = f.resource_id WHERE r.user_id = ?', [$uid]);
        $resLikes = (int) DB::val(
            $driver === 'sqlite'
                ? 'SELECT COUNT(*) FROM likes WHERE target_type = "resource" AND target_id IN (SELECT id FROM resources WHERE user_id = ?)'
                : 'SELECT COUNT(*) FROM likes WHERE target_type = ? AND target_id IN (SELECT id FROM resources WHERE user_id = ?)',
            $driver === 'sqlite' ? [$uid] : ['resource', $uid]
        );
        $topicLikes = (int) DB::val(
            $driver === 'sqlite'
                ? 'SELECT COUNT(*) FROM likes WHERE target_type = "topic" AND target_id IN (SELECT id FROM topics WHERE user_id = ?)'
                : 'SELECT COUNT(*) FROM likes WHERE target_type = ? AND target_id IN (SELECT id FROM topics WHERE user_id = ?)',
            $driver === 'sqlite' ? [$uid] : ['topic', $uid]
        );

        // 积分等级
        $level = self::calcLevel((int) ($u['points'] ?? 0));

        json_ok([
            'followers' => $followers,
            'views'     => [
                'resources' => (int) ($resAgg['views'] ?? 0),
                'topics'    => (int) ($topicAgg['views'] ?? 0),
                'works'     => (int) ($worksAgg['views'] ?? 0),
                'total'     => (int) ($resAgg['views'] ?? 0) + (int) ($topicAgg['views'] ?? 0) + (int) ($worksAgg['views'] ?? 0),
            ],
            'likes' => [
                'resources' => (int) ($resAgg['likes'] ?? 0),
                'topics'    => (int) ($topicAgg['likes'] ?? 0),
                'works'     => (int) ($worksAgg['likes'] ?? 0),
                'total'     => (int) ($resAgg['likes'] ?? 0) + (int) ($topicAgg['likes'] ?? 0) + (int) ($worksAgg['likes'] ?? 0),
            ],
            'favorites'  => $resFavs,
            'downloads'  => (int) ($resAgg['downloads'] ?? 0),
            'comments'   => (int) ($resAgg['comments'] ?? 0) + (int) ($topicAgg['replies'] ?? 0),
            'replies'    => (int) ($topicAgg['replies'] ?? 0),
            'publish_count' => [
                'resources' => (int) ($resAgg['total'] ?? 0),
                'topics'    => (int) ($topicAgg['total'] ?? 0),
                'works'     => (int) ($worksAgg['total'] ?? 0),
                'total'     => (int) ($resAgg['total'] ?? 0) + (int) ($topicAgg['total'] ?? 0) + (int) ($worksAgg['total'] ?? 0),
            ],
            'level' => $level,
            'points' => (int) ($u['points'] ?? 0),
        ]);
    }

    /** 近 7 / 30 天日趋势（view_stats 按天聚合） */
    public function trend(): void
    {
        $u = $this->requireMe();
        $uid = (int) $u['id'];
        $days = (int) inp('days', 7);
        if (!in_array($days, [7, 30], true)) $days = 7;

        $driver = DB::driver();

        // 确保 view_stats 存在
        ViewStats::ensureTable();

        // 资源 ID 集合 / 帖子 ID 集合 / 作品 ID 集合
        $resIds  = DB::all('SELECT id FROM resources WHERE user_id = ?', [$uid]);
        $topicIds = DB::all('SELECT id FROM topics WHERE user_id = ?', [$uid]);
        $workIds  = DB::all(
            $driver === 'sqlite'
                ? 'SELECT id FROM creator_works WHERE user_id = ?'
                : 'SELECT id FROM creator_works WHERE user_id = ?',
            [$uid]
        );

        $resIdList   = array_column($resIds, 'id');
        $topicIdList = array_column($topicIds, 'id');
        $workIdList  = array_column($workIds, 'id');

        $rows = [];
        $targets = [];
        if ($resIdList)   $targets[] = ['resource', $resIdList];
        if ($topicIdList) $targets[] = ['topic', $topicIdList];
        if ($workIdList)  $targets[] = ['work', $workIdList];

        foreach ($targets as [$type, $ids]) {
            if (!$ids) continue;
            $placeholders = implode(',', array_fill(0, count($ids), '?'));
            $sql = $driver === 'sqlite'
                ? "SELECT day, COUNT(*) AS cnt FROM view_stats WHERE target_type = ? AND target_id IN ($placeholders) AND day >= date('now','-$days day') GROUP BY day"
                : "SELECT day, COUNT(*) AS cnt FROM view_stats WHERE target_type = ? AND target_id IN ($placeholders) AND day >= DATE_SUB(CURDATE(), INTERVAL $days DAY) GROUP BY day";
            $params = array_merge([$type], $ids);
            foreach (DB::all($sql, $params) as $r) {
                $rows[$r['day']] = ($rows[$r['day']] ?? 0) + (int) $r['cnt'];
            }
        }

        // 补全缺失日期为 0
        $series = [];
        for ($i = $days - 1; $i >= 0; $i--) {
            $day = $driver === 'sqlite'
                ? date('Y-m-d', strtotime("-$i day"))
                : date('Y-m-d', strtotime("-$i day"));
            $series[] = ['day' => substr($day, 5), 'value' => (int) ($rows[$day] ?? 0)];
        }

        json_ok(['days' => $days, 'series' => $series]);
    }

    /** 最近收到的回复 / 资源评论 */
    public function recentComments(): void
    {
        $u = $this->requireMe();
        $uid = (int) $u['id'];
        $limit = max(1, min(50, (int) inp('limit', 20)));

        // 帖子回复（topic 归我，reply 是别人发的）
        $repliesSql = DB::driver() === 'sqlite'
            ? "SELECT 'reply' AS kind, r.id, r.content, r.created_at,
                      t.id AS topic_id, t.title AS topic_title,
                      u.id AS user_id, u.username, u.avatar
                 FROM replies r
                 JOIN topics t ON t.id = r.topic_id
                 JOIN users u ON u.id = r.user_id
                WHERE t.user_id = ? AND r.user_id != ?
                ORDER BY r.created_at DESC LIMIT $limit"
            : "SELECT 'reply' AS kind, r.id, r.content, r.created_at,
                      t.id AS topic_id, t.title AS topic_title,
                      u.id AS user_id, u.username, u.avatar
                 FROM replies r
                 JOIN topics t ON t.id = r.topic_id
                 JOIN users u ON u.id = r.user_id
                WHERE t.user_id = ? AND r.user_id <> ?
                ORDER BY r.created_at DESC LIMIT $limit";

        // 资源评论
        $rcSql = DB::driver() === 'sqlite'
            ? "SELECT 'rc' AS kind, rc.id, rc.content, rc.created_at,
                      rs.id AS resource_id, rs.title AS resource_title,
                      u.id AS user_id, u.username, u.avatar
                 FROM resource_comments rc
                 JOIN resources rs ON rs.id = rc.resource_id
                 JOIN users u ON u.id = rc.user_id
                WHERE rs.user_id = ? AND rc.user_id != ? AND rc.status = 'visible'
                ORDER BY rc.created_at DESC LIMIT $limit"
            : "SELECT 'rc' AS kind, rc.id, rc.content, rc.created_at,
                      rs.id AS resource_id, rs.title AS resource_title,
                      u.id AS user_id, u.username, u.avatar
                 FROM resource_comments rc
                 JOIN resources rs ON rs.id = rc.resource_id
                 JOIN users u ON u.id = rc.user_id
                WHERE rs.user_id = ? AND rc.user_id <> ? AND rc.status = 'visible'
                ORDER BY rc.created_at DESC LIMIT $limit";

        $replies = DB::all($repliesSql, [$uid, $uid]);
        $rcs     = DB::all($rcSql, [$uid, $uid]);

        $merged = [];
        foreach ($replies as $r) {
            $merged[] = [
                'kind' => 'reply',
                'id' => (int) $r['id'],
                'content' => $r['content'],
                'created_at' => $r['created_at'],
                'target' => ['id' => (int) $r['topic_id'], 'title' => $r['topic_title']],
                'user' => ['id' => (int) $r['user_id'], 'username' => $r['username'], 'avatar' => $r['avatar'] ?? null],
            ];
        }
        foreach ($rcs as $r) {
            $merged[] = [
                'kind' => 'rc',
                'id' => (int) $r['id'],
                'content' => $r['content'],
                'created_at' => $r['created_at'],
                'target' => ['id' => (int) $r['resource_id'], 'title' => $r['resource_title']],
                'user' => ['id' => (int) $r['user_id'], 'username' => $r['username'], 'avatar' => $r['avatar'] ?? null],
            ];
        }
        // 按时间倒序合并
        usort($merged, fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
        $merged = array_slice($merged, 0, $limit);

        json_ok(['list' => $merged]);
    }

    /** 单独等级接口 */
    public function level(): void
    {
        $u = $this->requireMe();
        json_ok(self::calcLevel((int) ($u['points'] ?? 0)));
    }
}

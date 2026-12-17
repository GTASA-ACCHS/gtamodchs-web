<?php
/**
 * 创作中心工作台（B 站风格左侧导航 + 右侧数据概览）
 *
 * 接口（全部需登录）：
 *   GET  creator/dashboard/overview        总览数字
 *   GET  creator/dashboard/trend           近 7 / 30 天日趋势
 *   GET  creator/dashboard/level           单独暴露等级计算
 */

class CreatorDashboardController
{
    /** 等级阈值：累计积分，包含 0 底 */
    private const LEVEL_THRESHOLDS = [0, 100, 500, 2000, 5000, 15000];

    /** 积分 → (level, next_threshold, progress) */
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

    private static function requireMe(): array
    {
        $u = require_login();
        if (!in_array($u['role'], ['admin', 'moderator', 'user'], true)) fail('无权访问', 403);
        return $u;
    }

    public static function overview(array $p = []): void
    {
        $u = self::requireMe();
        $uid = (int) $u['id'];

        $followers = (int) DB::val('SELECT COUNT(*) FROM follows WHERE followee_id = ?', [$uid]);

        $resAgg = DB::one(
            'SELECT COALESCE(SUM(view_count), 0) AS views,
                    COALESCE(SUM(like_count), 0)  AS likes,
                    COALESCE(SUM(download_count), 0) AS downloads,
                    COALESCE(SUM(comment_count), 0) AS comments,
                    COUNT(*) AS total
             FROM resources WHERE user_id = ?',
            [$uid]
        ) ?: [];

        $topicAgg = DB::one(
            'SELECT COALESCE(SUM(views), 0) AS views,
                    COALESCE(SUM(like_count), 0) AS likes,
                    COALESCE(SUM(reply_count), 0) AS replies,
                    COUNT(*) AS total
             FROM topics WHERE user_id = ?',
            [$uid]
        ) ?: [];

        $resFavs  = (int) DB::val('SELECT COUNT(*) FROM favorites f JOIN resources r ON r.id = f.resource_id WHERE r.user_id = ?', [$uid]);

        // P1#11 Top 5 浏览最多
        $topRes = DB::all(
            'SELECT id, title, view_count FROM resources WHERE user_id = ? ORDER BY view_count DESC, id DESC LIMIT 5',
            [$uid]
        );
        $topTopic = DB::all(
            'SELECT id, title, views AS view_count FROM topics WHERE user_id = ? ORDER BY views DESC, id DESC LIMIT 5',
            [$uid]
        );

        $level = self::calcLevel((int) ($u['points'] ?? 0));

        $mapTop = fn($rows, $kind) => array_map(
            fn($r) => ['id' => (int) $r['id'], 'title' => $r['title'], 'views' => (int) ($r['view_count'] ?? 0), 'kind' => $kind],
            $rows
        );

        json_out([
            'followers' => $followers,
            'views'     => [
                'resources' => (int) ($resAgg['views'] ?? 0),
                'topics'    => (int) ($topicAgg['views'] ?? 0),
                'total'     => (int) ($resAgg['views'] ?? 0) + (int) ($topicAgg['views'] ?? 0),
            ],
            // 资源/帖子的 like_count 与点赞接口同步维护，直接聚合即可（不再叠加 likes 表避免重复计数）
            'likes' => [
                'resources' => (int) ($resAgg['likes'] ?? 0),
                'topics'    => (int) ($topicAgg['likes'] ?? 0),
                'total'     => (int) ($resAgg['likes'] ?? 0) + (int) ($topicAgg['likes'] ?? 0),
            ],
            'favorites'  => $resFavs,
            'downloads'  => (int) ($resAgg['downloads'] ?? 0),
            'comments'   => (int) ($resAgg['comments'] ?? 0) + (int) ($topicAgg['replies'] ?? 0),
            'replies'    => (int) ($topicAgg['replies'] ?? 0),
            'publish_count' => [
                'resources' => (int) ($resAgg['total'] ?? 0),
                'topics'    => (int) ($topicAgg['total'] ?? 0),
                'total'     => (int) ($resAgg['total'] ?? 0) + (int) ($topicAgg['total'] ?? 0),
            ],
            // P1#11 Top 5 浏览最多
            'top' => [
                'resources' => $mapTop($topRes, 'resource'),
                'topics'    => $mapTop($topTopic, 'topic'),
            ],
            'level'  => $level,
            'points' => (int) ($u['points'] ?? 0),
        ]);
    }

    public static function trend(array $p = []): void
    {
        $u = self::requireMe();
        $uid = (int) $u['id'];
        $days = (int) inp('days', 7);
        if (!in_array($days, [7, 30], true)) $days = 7;

        ViewStats::ensureTable();

        $resIds   = DB::all('SELECT id FROM resources WHERE user_id = ?', [$uid]);
        $topicIds = DB::all('SELECT id FROM topics WHERE user_id = ?', [$uid]);

        $resIdList   = array_column($resIds, 'id');
        $topicIdList = array_column($topicIds, 'id');

        $rows = [];
        $targets = [];
        if ($resIdList)   $targets[] = ['resource', $resIdList];
        if ($topicIdList) $targets[] = ['topic',    $topicIdList];

        foreach ($targets as [$type, $ids]) {
            if (!$ids) continue;
            $placeholders = implode(',', array_fill(0, count($ids), '?'));
            $sql = DB::driver() === 'sqlite'
                ? "SELECT day, COUNT(*) AS cnt FROM view_stats WHERE target_type = ? AND target_id IN ($placeholders) AND day >= date('now','-$days day') GROUP BY day"
                : "SELECT day, COUNT(*) AS cnt FROM view_stats WHERE target_type = ? AND target_id IN ($placeholders) AND day >= DATE_SUB(CURDATE(), INTERVAL $days DAY) GROUP BY day";
            $params = array_merge([$type], $ids);
            foreach (DB::all($sql, $params) as $r) {
                $rows[$r['day']] = ($rows[$r['day']] ?? 0) + (int) $r['cnt'];
            }
        }

        $series = [];
        for ($i = $days - 1; $i >= 0; $i--) {
            $day = date('Y-m-d', strtotime("-$i day"));
            $series[] = ['day' => substr($day, 5), 'value' => (int) ($rows[$day] ?? 0)];
        }

        json_out(['days' => $days, 'series' => $series]);
    }

    public static function level(array $p = []): void
    {
        $u = self::requireMe();
        json_out(self::calcLevel((int) ($u['points'] ?? 0)));
    }
}

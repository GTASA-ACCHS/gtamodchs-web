<?php
/**
 * 创作中心：当前用户的资源 / 帖子管理列表与批量操作
 *
 * 接口（全部需登录）：
 *   GET  creator/mine/resources  我的资源（内容管理「资源」Tab）
 *   GET  creator/mine/topics     我的帖子（内容管理「帖子」Tab）
 *   POST creator/batch           批量删除 / 隐藏 / 发布 / 转草稿
 */

class CreatorController
{
    /** 当前用户的资源列表（用于创作中心「内容管理」Tab） */
    public static function mineResources(array $p = []): void
    {
        $u = require_login();
        $uid = (int) $u['id'];
        $page = max(1, (int) inp('page', 1));
        $size = max(1, min(50, (int) inp('size', 20)));
        $offset = ($page - 1) * $size;
        $status = trim((string) inp('status', ''));

        // 前端语义状态 → 资源表真实状态（资源上线态是 approved）
        $statusMap = [
            'published' => 'approved',
            'pending'   => 'pending',
            'rejected'  => 'rejected',
            'hidden'    => 'hidden',
            'draft'     => 'draft',
        ];
        $where = ['user_id = ?'];
        $params = [$uid];
        if ($status !== '' && isset($statusMap[$status])) {
            $where[] = 'status = ?';
            $params[] = $statusMap[$status];
        }
        $whereSql = implode(' AND ', $where);

        $total = (int) DB::val("SELECT COUNT(*) FROM resources WHERE $whereSql", $params);
        $rows = DB::all(
            "SELECT id, title, status, view_count, like_count, download_count, comment_count, created_at, updated_at
             FROM resources WHERE $whereSql ORDER BY updated_at DESC LIMIT $size OFFSET $offset",
            $params
        );

        // P1#8 状态统计（草稿胶囊用）
        $st = DB::one(
            "SELECT COUNT(*) AS total,
                    COALESCE(SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END), 0) AS published,
                    COALESCE(SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END), 0) AS draft,
                    COALESCE(SUM(CASE WHEN status = 'hidden' THEN 1 ELSE 0 END), 0) AS hidden,
                    COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
                    COALESCE(SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END), 0) AS rejected,
                    COALESCE(SUM(CASE WHEN status IN ('pending','rejected') THEN 1 ELSE 0 END), 0) AS moderating
             FROM resources WHERE user_id = ?",
            [$uid]
        ) ?: [];

        json_out([
            'total' => $total,
            'page' => $page,
            'size' => $size,
            'list' => $rows,
            // P1#8
            'stats' => [
                'total' => (int) ($st['total'] ?? 0),
                'published' => (int) ($st['published'] ?? 0),
                'draft' => (int) ($st['draft'] ?? 0),
                'hidden' => (int) ($st['hidden'] ?? 0),
                'pending' => (int) ($st['pending'] ?? 0),
                'rejected' => (int) ($st['rejected'] ?? 0),
                'moderating' => (int) ($st['moderating'] ?? 0),
            ],
        ]);
    }

    /** 当前用户的帖子列表（用于创作中心「内容管理」Tab） */
    public static function mineTopics(array $p = []): void
    {
        $u = require_login();
        $uid = (int) $u['id'];
        $page = max(1, (int) inp('page', 1));
        $size = max(1, min(50, (int) inp('size', 20)));
        $offset = ($page - 1) * $size;
        $status = trim((string) inp('status', ''));

        $statusMap = ['published' => 'published', 'draft' => 'draft', 'hidden' => 'hidden'];
        $where = ['user_id = ?'];
        $params = [$uid];
        if ($status !== '' && isset($statusMap[$status])) {
            $where[] = 'status = ?';
            $params[] = $statusMap[$status];
        }
        $whereSql = implode(' AND ', $where);

        $total = (int) DB::val("SELECT COUNT(*) FROM topics WHERE $whereSql", $params);
        $rows = DB::all(
            "SELECT id, title, status, views, like_count, reply_count, created_at, updated_at
             FROM topics WHERE $whereSql ORDER BY updated_at DESC LIMIT $size OFFSET $offset",
            $params
        );

        // P1#8 状态统计
        $st = DB::one(
            "SELECT COUNT(*) AS total,
                    COALESCE(SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END), 0) AS published,
                    COALESCE(SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END), 0) AS draft,
                    COALESCE(SUM(CASE WHEN status = 'hidden' THEN 1 ELSE 0 END), 0) AS hidden,
                    COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
                    COALESCE(SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END), 0) AS rejected,
                    COALESCE(SUM(CASE WHEN status IN ('pending','rejected') THEN 1 ELSE 0 END), 0) AS moderating
             FROM topics WHERE user_id = ?",
            [$uid]
        ) ?: [];

        json_out([
            'total' => $total,
            'page' => $page,
            'size' => $size,
            'list' => $rows,
            // P1#8
            'stats' => [
                'total' => (int) ($st['total'] ?? 0),
                'published' => (int) ($st['published'] ?? 0),
                'draft' => (int) ($st['draft'] ?? 0),
                'hidden' => (int) ($st['hidden'] ?? 0),
                'pending' => (int) ($st['pending'] ?? 0),
                'rejected' => (int) ($st['rejected'] ?? 0),
                'moderating' => (int) ($st['moderating'] ?? 0),
            ],
        ]);
    }

    /* ============================================================
       P1#7 批量操作
       POST creator/batch  { ctype, ids:[], action }
         ctype: resource | topic
         action: delete | hide | publish | draft
       ============================================================ */
    public static function batch(array $p = []): void
    {
        $u = require_login();
        $uid = (int) $u['id'];
        $ctype = trim((string) inp('ctype', ''));
        $ids = inp('ids', null);
        $action = trim((string) inp('action', ''));

        if (!in_array($ctype, ['resource', 'topic'], true)) fail('无效内容类型', 400);
        if (!in_array($action, ['delete', 'hide', 'publish', 'draft'], true)) fail('无效操作', 400);
        if (!is_array($ids) || !$ids) fail('请选择要操作的内容', 400);

        $ids = array_values(array_unique(array_filter(array_map('intval', $ids))));
        if (!$ids) fail('请选择要操作的内容', 400);
        if (count($ids) > 50) fail('单次最多操作 50 条', 400);

        $tableMap = [
            'resource' => 'resources',
            'topic'    => 'topics',
        ];
        $table = $tableMap[$ctype];
        $placeholders = implode(',', array_fill(0, count($ids), '?'));

        // 先过滤出属于当前用户的 id（防篡改）
        $owned = DB::all(
            "SELECT id FROM $table WHERE user_id = ? AND id IN ($placeholders)",
            array_merge([$uid], $ids)
        );
        $ownedIds = array_column($owned, 'id');
        if (!$ownedIds) fail('没有可操作的内容', 404);

        $ph = implode(',', array_fill(0, count($ownedIds), '?'));
        $affected = 0;

        switch ($action) {
            case 'delete':
                DB::exec("DELETE FROM $table WHERE id IN ($ph)", $ownedIds);
                $affected = count($ownedIds);
                break;

            case 'hide':
                DB::exec("UPDATE $table SET status = 'hidden', updated_at = ? WHERE id IN ($ph)",
                    array_merge([now_str()], $ownedIds));
                $affected = count($ownedIds);
                break;

            case 'publish':
                // 仅帖子支持草稿/隐藏后重新发布；资源上线需审核，不允许作者自助改为 approved
                if ($ctype === 'resource') fail('资源投稿不支持批量发布，请等待审核或联系管理员', 400);
                DB::exec("UPDATE $table SET status = 'published', updated_at = ? WHERE id IN ($ph)",
                    array_merge([now_str()], $ownedIds));
                $affected = count($ownedIds);
                break;

            case 'draft':
                if ($ctype === 'resource') fail('资源投稿不支持转回草稿，可改为隐藏', 400);
                DB::exec("UPDATE $table SET status = 'draft', updated_at = ? WHERE id IN ($ph)",
                    array_merge([now_str()], $ownedIds));
                $affected = count($ownedIds);
                break;
        }

        audit_log("creator.batch.$action", $ctype . ':' . implode(',', $ownedIds), count($ownedIds) . ' items');
        json_out(['ok' => true, 'affected' => $affected]);
    }
}

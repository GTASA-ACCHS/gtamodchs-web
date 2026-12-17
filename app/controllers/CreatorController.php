<?php
/**
 * 创作中心：可编辑内容页（作品）的新增、编辑、保存与展示
 * · 公开：GET creator/meta、GET creator/works、GET creator/works/{id}
 * · 我的：GET creator/mine（需登录）
 * · 写入：POST creator/works、PATCH creator/works/{id}、DELETE creator/works/{id}
 *
 * 数据表 creator_works 由 ensureSchema() 幂等建表，SQLite / MySQL 两套写法，
 * 老站升级无需重装；浏览量沿用 ViewStats（target_type = work）按访客每日去重。
 */

class CreatorController
{
    public const CATEGORIES = ['教程', '经验', '评测', '杂谈', '故事', '其他'];
    private const MAX_CONTENT = 100000;

    /** 幂等建表：老库首次请求自动创建 creator_works 与索引 */
    public static function ensureSchema(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;
        try {
            DB::conn();
            if (DB::driver() === 'sqlite') {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS creator_works (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL,
  title        TEXT NOT NULL,
  summary      TEXT,
  category     TEXT NOT NULL DEFAULT '其他',
  tags         TEXT NOT NULL DEFAULT '',
  content      TEXT,
  status       TEXT NOT NULL DEFAULT 'draft',
  view_count   INTEGER NOT NULL DEFAULT 0,
  word_count   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  published_at TEXT
)");
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_creator_works_user ON creator_works (user_id, updated_at)');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_creator_works_status ON creator_works (status, published_at)');
            } else {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS creator_works (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      INT UNSIGNED NOT NULL,
  title        VARCHAR(150) NOT NULL,
  summary      VARCHAR(500) DEFAULT NULL,
  category     VARCHAR(40) NOT NULL DEFAULT '其他',
  tags         VARCHAR(200) NOT NULL DEFAULT '',
  content      LONGTEXT,
  status       VARCHAR(16) NOT NULL DEFAULT 'draft',
  view_count   INT UNSIGNED NOT NULL DEFAULT 0,
  word_count   INT UNSIGNED NOT NULL DEFAULT 0,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_creator_works_user (user_id, updated_at),
  KEY idx_creator_works_status (status, published_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $e) {
            app_log('creator ensureSchema failed: ' . $e->getMessage());
        }
    }

    /** 分类与字段上限（编辑器用） */
    public static function meta(array $p): void
    {
        json_out([
            'categories' => self::CATEGORIES,
            'maxTitle'   => 100,
            'maxSummary' => 300,
            'maxContent' => self::MAX_CONTENT,
        ]);
    }

    /** 作品列表（公开，仅已发布） */
    public static function index(array $p): void
    {
        self::ensureSchema();
        [$page, $size, $offset] = page_params(12, 48);
        $kw = mb_substr(trim((string) inp('q', '')), 0, 50, 'UTF-8');
        $category = trim((string) inp('category', ''));
        $sort = (string) inp('sort', 'latest') === 'hot' ? 'hot' : 'latest';

        $where = "w.status = 'published'";
        $args = [];
        if ($kw !== '') {
            $like = '%' . $kw . '%';
            $where .= ' AND (w.title LIKE ? OR w.summary LIKE ? OR w.tags LIKE ?)';
            $args[] = $like;
            $args[] = $like;
            $args[] = $like;
        }
        if ($category !== '' && in_array($category, self::CATEGORIES, true)) {
            $where .= ' AND w.category = ?';
            $args[] = $category;
        }
        $order = $sort === 'hot'
            ? 'w.view_count DESC, w.published_at DESC, w.id DESC'
            : 'w.published_at DESC, w.id DESC';

        $total = (int) DB::val('SELECT COUNT(*) FROM creator_works w WHERE ' . $where, $args);
        $rows = DB::all(
            'SELECT ' . self::listSelect() . '
             FROM creator_works w LEFT JOIN users u ON u.id = w.user_id
             WHERE ' . $where . ' ORDER BY ' . $order . '
             LIMIT ' . (int) $size . ' OFFSET ' . (int) $offset,
            $args
        );
        $viewer = current_user();
        $items = [];
        foreach ($rows as $r) $items[] = self::mapWork($r, $viewer, false);

        json_out([
            'items'      => $items,
            'total'      => $total,
            'page'       => $page,
            'pageSize'   => $size,
            'pages'      => max(1, (int) ceil($total / $size)),
            'categories' => self::CATEGORIES,
        ]);
    }

    /** 我的创作（含草稿、统计） */
    public static function mine(array $p): void
    {
        self::ensureSchema();
        $u = require_login();
        $uid = (int) $u['id'];
        [$page, $size, $offset] = page_params(10, 48);
        $kw = mb_substr(trim((string) inp('q', '')), 0, 50, 'UTF-8');
        $status = (string) inp('status', '');

        $where = 'w.user_id = ?';
        $args = [$uid];
        if (in_array($status, ['draft', 'published'], true)) {
            $where .= ' AND w.status = ?';
            $args[] = $status;
        }
        if ($kw !== '') {
            $like = '%' . $kw . '%';
            $where .= ' AND (w.title LIKE ? OR w.summary LIKE ? OR w.tags LIKE ?)';
            $args[] = $like;
            $args[] = $like;
            $args[] = $like;
        }

        $total = (int) DB::val('SELECT COUNT(*) FROM creator_works w WHERE ' . $where, $args);
        $rows = DB::all(
            'SELECT ' . self::listSelect() . '
             FROM creator_works w LEFT JOIN users u ON u.id = w.user_id
             WHERE ' . $where . ' ORDER BY w.updated_at DESC, w.id DESC
             LIMIT ' . (int) $size . ' OFFSET ' . (int) $offset,
            $args
        );
        $items = [];
        foreach ($rows as $r) $items[] = self::mapWork($r, $u, false);

        $st = DB::one(
            "SELECT COUNT(*) AS total,
                    COALESCE(SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END), 0) AS published,
                    COALESCE(SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END), 0) AS draft,
                    COALESCE(SUM(view_count), 0) AS views
             FROM creator_works WHERE user_id = ?",
            [$uid]
        ) ?: [];

        json_out([
            'items'    => $items,
            'total'    => $total,
            'page'     => $page,
            'pageSize' => $size,
            'pages'    => max(1, (int) ceil($total / $size)),
            'stats'    => [
                'total'     => (int) ($st['total'] ?? 0),
                'published' => (int) ($st['published'] ?? 0),
                'draft'     => (int) ($st['draft'] ?? 0),
                'views'     => (int) ($st['views'] ?? 0),
            ],
        ]);
    }

    /** 作品详情：已发布人人可见；草稿仅作者与管理员/版主可见 */
    public static function show(array $p): void
    {
        self::ensureSchema();
        $id = (int) ($p['id'] ?? 0);
        $viewer = current_user();
        $row = self::fetchRow($id);
        if (!$row) fail('作品不存在', 404);

        $canEdit = can_manage($viewer, (int) $row['user_id']);
        if ($row['status'] !== 'published' && !$canEdit) fail('作品不存在或尚未发布', 404);

        if ($row['status'] === 'published' && ViewStats::hit('work', $id, (int) $row['user_id'])) {
            DB::exec('UPDATE creator_works SET view_count = view_count + 1 WHERE id = ?', [$id]);
            $row['view_count'] = (int) $row['view_count'] + 1;
        }
        json_out(['work' => self::mapWork($row, $viewer, true)]);
    }

    /** 新建作品（保存草稿或直接发布） */
    public static function create(array $p): void
    {
        self::ensureSchema();
        $u = require_login();
        throttle('creator_save', 60, 60);

        $status = self::inputStatus();
        $title = s_inp('title', 100);
        $summary = s_inp('summary', 300);
        $category = self::inputCategory();
        $tags = self::normalizeTags(inp('tags', ''));
        $content = self::contentText(inp('content', ''));

        if ($status === 'published') {
            if ($title === '' || $title === '未命名草稿') fail('发布前请填写作品标题');
            if (mb_strlen($content, 'UTF-8') < 10) fail('发布前正文至少 10 个字');
        } elseif ($title === '' && $content === '') {
            fail('请先填写标题或正文');
        }
        if ($title === '') $title = '未命名草稿';

        $title = sensitive_filter($title);
        $summary = sensitive_filter($summary);
        $content = sensitive_filter($content);
        $tags = sensitive_filter($tags);
        if (trim($summary) === '') $summary = plain_text($content, 140);

        $now = now_str();
        $data = [
            'user_id'      => (int) $u['id'],
            'title'        => $title,
            'summary'      => mb_substr($summary, 0, 500, 'UTF-8'),
            'category'     => $category,
            'tags'         => $tags,
            'content'      => $content,
            'status'       => $status,
            'view_count'   => 0,
            'word_count'   => self::wordCount($content),
            'created_at'   => $now,
            'updated_at'   => $now,
            'published_at' => $status === 'published' ? $now : null,
        ];
        $id = DB::insert('creator_works', $data);
        audit_log('creator.create', 'work:' . $id, $title . ' [' . $status . ']');

        $row = self::fetchRow($id);
        json_out(['ok' => true, 'id' => $id, 'work' => self::mapWork($row ?: $data + ['id' => $id], $u, true)], 201);
    }

    /** 编辑 / 保存作品（仅作者或管理员/版主） */
    public static function update(array $p): void
    {
        self::ensureSchema();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        $old = DB::one('SELECT * FROM creator_works WHERE id = ?', [$id]);
        if (!$old) fail('作品不存在', 404);
        if (!can_manage($u, (int) $old['user_id'])) fail('无权编辑这篇作品', 403);
        throttle('creator_save', 60, 60);

        $status = inp('status', null) !== null ? self::inputStatus() : (string) $old['status'];
        $title = inp('title', null) !== null ? s_inp('title', 100) : (string) $old['title'];
        $summary = inp('summary', null) !== null ? s_inp('summary', 300) : (string) ($old['summary'] ?? '');
        $category = inp('category', null) !== null ? self::inputCategory() : (string) ($old['category'] ?: '其他');
        if (!in_array($category, self::CATEGORIES, true)) $category = '其他';
        $tags = inp('tags', null) !== null ? self::normalizeTags(inp('tags', '')) : (string) ($old['tags'] ?? '');
        $content = inp('content', null) !== null ? self::contentText(inp('content', '')) : (string) ($old['content'] ?? '');

        if ($status === 'published') {
            if ($title === '' || $title === '未命名草稿') fail('发布前请填写作品标题');
            if (mb_strlen(trim($content), 'UTF-8') < 10) fail('发布前正文至少 10 个字');
        } elseif ($title === '' && trim($content) === '') {
            fail('请先填写标题或正文');
        }
        if ($title === '') $title = '未命名草稿';

        $title = sensitive_filter($title);
        $summary = sensitive_filter($summary);
        $content = sensitive_filter($content);
        $tags = sensitive_filter($tags);
        if (trim($summary) === '') $summary = plain_text($content, 140);

        $publishedAt = $old['published_at'] ?? null;
        if ($status === 'published') {
            if (!$publishedAt || $old['status'] !== 'published') $publishedAt = now_str();
        } else {
            $publishedAt = null;
        }

        $data = [
            'title'        => $title,
            'summary'      => mb_substr($summary, 0, 500, 'UTF-8'),
            'category'     => $category,
            'tags'         => $tags,
            'content'      => $content,
            'status'       => $status,
            'word_count'   => self::wordCount($content),
            'updated_at'   => now_str(),
            'published_at' => $publishedAt,
        ];
        DB::update('creator_works', $data, 'id = ?', [$id]);
        audit_log('creator.update', 'work:' . $id, $title . ' [' . $status . ']');

        $row = self::fetchRow($id);
        json_out(['ok' => true, 'id' => $id, 'work' => self::mapWork($row ?: $data + $old, $u, true)]);
    }

    /** 删除作品（仅作者或管理员/版主） */
    public static function destroy(array $p): void
    {
        self::ensureSchema();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        $old = DB::one('SELECT id, user_id, title FROM creator_works WHERE id = ?', [$id]);
        if (!$old) fail('作品不存在', 404);
        if (!can_manage($u, (int) $old['user_id'])) fail('无权删除这篇作品', 403);

        DB::exec('DELETE FROM creator_works WHERE id = ?', [$id]);
        ViewStats::purge('work', $id);
        audit_log('creator.delete', 'work:' . $id, (string) $old['title']);
        json_out(['ok' => true]);
    }

    /* ---------------- 内部工具 ---------------- */

    private static function listSelect(): string
    {
        return "w.id, w.user_id, w.title, w.summary, w.category, w.tags, w.status, w.view_count, w.word_count,
                w.created_at, w.updated_at, w.published_at,
                u.id AS author_id, u.username AS author_username, u.avatar AS author_avatar,
                u.role AS author_role, u.points AS author_points, u.signature AS author_signature";
    }

    private static function fetchRow(int $id): ?array
    {
        return DB::one(
            'SELECT ' . self::listSelect() . ', w.content
             FROM creator_works w LEFT JOIN users u ON u.id = w.user_id
             WHERE w.id = ?',
            [$id]
        );
    }

    private static function mapWork(array $r, ?array $viewer, bool $withContent): array
    {
        $hasAuthor = ($r['author_username'] ?? null) !== null && ($r['author_username'] ?? '') !== '';
        $author = $hasAuthor ? [
            'id'        => (int) ($r['author_id'] ?? $r['user_id'] ?? 0),
            'username'  => (string) $r['author_username'],
            'avatar'    => $r['author_avatar'] ?? null,
            'role'      => (string) ($r['author_role'] ?? 'user'),
            'points'    => (int) ($r['author_points'] ?? 0),
            'signature' => $r['author_signature'] ?? null,
        ] : null;

        $status = (string) ($r['status'] ?? 'draft');
        $out = [
            'id'          => (int) ($r['id'] ?? 0),
            'title'       => (string) ($r['title'] ?? ''),
            'summary'     => (string) ($r['summary'] ?? ''),
            'category'    => (string) (($r['category'] ?? '') !== '' ? $r['category'] : '其他'),
            'tags'        => topic_tags_parse($r['tags'] ?? ''),
            'status'      => $status,
            'viewCount'   => (int) ($r['view_count'] ?? 0),
            'wordCount'   => (int) ($r['word_count'] ?? 0),
            'createdAt'   => $r['created_at'] ?? null,
            'updatedAt'   => $r['updated_at'] ?? null,
            'publishedAt' => $r['published_at'] ?? null,
            'mine'        => $viewer && (int) ($viewer['id'] ?? 0) === (int) ($r['user_id'] ?? 0),
            'canEdit'     => $viewer && can_manage($viewer, (int) ($r['user_id'] ?? 0)),
            'author'      => author_brief($author),
        ];
        if ($withContent) $out['content'] = (string) ($r['content'] ?? '');
        return $out;
    }

    private static function inputStatus(): string
    {
        return (string) inp('status', 'draft') === 'published' ? 'published' : 'draft';
    }

    private static function inputCategory(): string
    {
        $c = s_inp('category', 20);
        return in_array($c, self::CATEGORIES, true) ? $c : '其他';
    }

    private static function normalizeTags($raw): string
    {
        if (is_array($raw)) {
            $raw = implode(',', array_map(static fn($v) => is_scalar($v) ? (string) $v : '', $raw));
        }
        // 空格 / 中文逗号 / 英文逗号都当作分隔符，统一交给 topic_tags_format 校验（最多 8 个、单个 ≤20 字）
        $raw = preg_replace('/\s+/u', ',', (string) $raw);
        return topic_tags_format($raw);
    }

    private static function contentText($raw): string
    {
        if (is_array($raw)) return '';
        $s = str_replace(["\r\n", "\r"], "\n", (string) $raw);
        return mb_substr(trim($s), 0, self::MAX_CONTENT, 'UTF-8');
    }

    private static function wordCount(string $content): int
    {
        return mb_strlen((string) preg_replace('/\s+/u', '', $content), 'UTF-8');
    }

    /* -------- 创作中心侧栏：我的资源 / 我的帖子 -------- */

    /** 当前用户的资源列表（用于创作中心「内容管理」Tab） */
    public static function mineResources(array $p = []): void
    {
        $u = require_login();
        $uid = (int) $u['id'];
        $page = max(1, (int) inp('page', 1));
        $size = max(1, min(50, (int) inp('size', 20)));
        $offset = ($page - 1) * $size;
        $status = trim((string) inp('status', ''));

        $where = ['user_id = ?'];
        $params = [$uid];
        if ($status !== '') {
            $where[] = 'status = ?';
            $params[] = $status;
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
                    COALESCE(SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END), 0) AS published,
                    COALESCE(SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END), 0) AS draft,
                    COALESCE(SUM(CASE WHEN status = 'hidden' THEN 1 ELSE 0 END), 0) AS hidden,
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

        $where = ['user_id = ?'];
        $params = [$uid];
        if ($status !== '') {
            $where[] = 'status = ?';
            $params[] = $status;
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
                'moderating' => (int) ($st['moderating'] ?? 0),
            ],
        ]);
    }

    /** 指定用户已发布作品（给 user.html 的「作品」Tab） */
    public static function userWorks(array $p = []): void
    {
        $uid = (int) inp('user_id', 0);
        if ($uid <= 0) fail('缺少 user_id', 400);
        $page = max(1, (int) inp('page', 1));
        $size = max(1, min(30, (int) inp('size', 12)));
        $offset = ($page - 1) * $size;

        $total = (int) DB::val(
            DB::driver() === 'sqlite'
                ? 'SELECT COUNT(*) FROM creator_works WHERE user_id = ? AND status = "published"'
                : 'SELECT COUNT(*) FROM creator_works WHERE user_id = ? AND status = ?',
            DB::driver() === 'sqlite' ? [$uid] : [$uid, 'published']
        );

        $rows = DB::all(
            DB::driver() === 'sqlite'
                ? "SELECT id, title, summary, category, tags, view_count, word_count, published_at, created_at
                     FROM creator_works WHERE user_id = ? AND status = 'published'
                     ORDER BY published_at DESC LIMIT $size OFFSET $offset"
                : "SELECT id, title, summary, category, tags, view_count, word_count, published_at, created_at
                     FROM creator_works WHERE user_id = ? AND status = 'published'
                     ORDER BY published_at DESC LIMIT $size OFFSET $offset",
            [$uid]
        );

        json_out([
            'total' => $total,
            'page' => $page,
            'size' => $size,
            'list' => $rows,
        ]);
    }

    /* ============================================================
       P1#7 批量操作
       POST creator/batch  { ctype, ids:[], action }
         ctype: work | resource | topic
         action: delete | hide | publish | draft
       ============================================================ */
    public static function batch(array $p = []): void
    {
        $u = require_login();
        $uid = (int) $u['id'];
        $ctype = trim((string) inp('ctype', ''));
        $ids = inp('ids', null);
        $action = trim((string) inp('action', ''));

        if (!in_array($ctype, ['work', 'resource', 'topic'], true)) fail('无效内容类型', 400);
        if (!in_array($action, ['delete', 'hide', 'publish', 'draft'], true)) fail('无效操作', 400);
        if (!is_array($ids) || !$ids) fail('请选择要操作的内容', 400);

        $ids = array_values(array_unique(array_filter(array_map('intval', $ids))));
        if (!$ids) fail('请选择要操作的内容', 400);
        if (count($ids) > 50) fail('单次最多操作 50 条', 400);

        self::ensureSchema();

        $tableMap = [
            'work'     => 'creator_works',
            'resource' => 'resources',
            'topic'    => 'topics',
        ];
        $table = $tableMap[$ctype];
        $placeholders = implode(',', array_fill(0, count($ids), '?'));

        // 先过滤出属于当前用户的 id（防篡改）
        $ownerCol = 'user_id';
        $owned = DB::all(
            "SELECT id FROM $table WHERE $ownerCol = ? AND id IN ($placeholders)",
            array_merge([$uid], $ids)
        );
        $ownedIds = array_column($owned, 'id');
        if (!$ownedIds) fail('没有可操作的内容', 404);

        $ph = implode(',', array_fill(0, count($ownedIds), '?'));
        $affected = 0;

        switch ($action) {
            case 'delete':
                if ($ctype === 'work') {
                    foreach ($ownedIds as $id) ViewStats::purge('work', (int) $id);
                }
                DB::exec("DELETE FROM $table WHERE id IN ($ph)", $ownedIds);
                $affected = count($ownedIds);
                break;

            case 'hide':
                DB::exec("UPDATE $table SET status = 'hidden', updated_at = ? WHERE id IN ($ph)",
                    array_merge([now_str()], $ownedIds));
                $affected = count($ownedIds);
                break;

            case 'publish':
                if ($ctype === 'work') {
                    // 发布作品：published_at 若空则设现在
                    $now = now_str();
                    DB::exec("UPDATE $table SET status = 'published', published_at = COALESCE(published_at, ?), updated_at = ? WHERE id IN ($ph)",
                        array_merge([$now, $now], $ownedIds));
                } else {
                    DB::exec("UPDATE $table SET status = 'published', updated_at = ? WHERE id IN ($ph)",
                        array_merge([now_str()], $ownedIds));
                }
                $affected = count($ownedIds);
                break;

            case 'draft':
                DB::exec("UPDATE $table SET status = 'draft', published_at = NULL, updated_at = ? WHERE id IN ($ph)",
                    array_merge([now_str()], $ownedIds));
                $affected = count($ownedIds);
                break;
        }

        audit_log("creator.batch.$action", $ctype . ':' . implode(',', $ownedIds), count($ownedIds) . ' items');
        json_out(['ok' => true, 'affected' => $affected]);
    }
}

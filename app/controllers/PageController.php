<?php
/**
 * 独立页面控制器：后台 CRUD + 前台公开读取（供 page.php 渲染）
 */
class PageController
{
    /** 读取主域名配置 */
    public static function config(array $p): void
    {
        require_staff();
        json_out(['rootDomain' => pages_root_domain(), 'configured' => (string) Settings::get('pages.root_domain', '') !== '']);
    }

    /** 保存主域名配置（仅管理员） */
    public static function saveConfig(array $p): void
    {
        require_admin();
        $v = strtolower(trim((string) inp('rootDomain', ''), " \t\r\n/."));
        if ($v === '') fail('主域名不能为空');
        // 允许 localhost 便于本地测试；生产通常是 xxx.com 多级
        if (!preg_match('/^[a-z0-9][a-z0-9.\-]{1,253}$/', $v)) fail('主域名格式不正确（只需域名本身，如 gtamod.com，不要带 https:// 或 www）');
        Settings::put('pages.root_domain', $v);
        audit_log('page.config', 'pages.root_domain', $v);
        json_out(['ok' => true, 'rootDomain' => $v]);
    }

    /** 后台列表 */
    public static function index(array $p): void
    {
        require_staff();
        ensure_pages_table();
        [$page, $size, $offset] = page_params(20, 100);
        $kw = trim((string) inp('q', ''));
        $status = (string) inp('status', '');

        $where = '1=1';
        $args = [];
        if ($kw !== '') { $where .= ' AND (title LIKE ? OR slug LIKE ?)'; $args[] = '%' . $kw . '%'; $args[] = '%' . $kw . '%'; }
        if (in_array($status, ['draft', 'published'], true)) { $where .= ' AND status = ?'; $args[] = $status; }

        $total = (int) DB::val('SELECT COUNT(*) FROM pages WHERE ' . $where, $args);
        $rows = DB::all(
            'SELECT id, slug, title, summary, content_format, status, pinned, view_count,
                    CASE WHEN password_hash IS NOT NULL AND password_hash <> "" THEN 1 ELSE 0 END AS has_password,
                    created_at, updated_at
             FROM pages WHERE ' . $where . '
             ORDER BY pinned DESC, id DESC LIMIT ' . (int) $size . ' OFFSET ' . (int) $offset,
            $args
        );
        $root = pages_root_domain();
        foreach ($rows as &$r) {
            $r['id'] = (int) $r['id'];
            $r['pinned'] = (int) $r['pinned'];
            $r['view_count'] = (int) $r['view_count'];
            $r['has_password'] = (int) $r['has_password'];
            $r['url'] = 'https://' . $r['slug'] . '.' . $root;
        }
        unset($r);
        json_out([
            'items' => $rows, 'total' => $total, 'page' => $page,
            'pageSize' => $size, 'pages' => max(1, (int) ceil($total / $size)),
            'rootDomain' => $root,
        ]);
    }

    /** 后台详情（含正文与全部配置） */
    public static function show(array $p): void
    {
        require_staff();
        ensure_pages_table();
        $id = (int) ($p['id'] ?? 0);
        $row = DB::one('SELECT * FROM pages WHERE id = ?', [$id]);
        if (!$row) fail('页面不存在', 404);
        $row['id'] = (int) $row['id'];
        $row['pinned'] = (int) $row['pinned'];
        $row['view_count'] = (int) $row['view_count'];
        $row['has_password'] = !empty($row['password_hash']) ? 1 : 0;
        unset($row['password_hash']); // 密码哈希不外泄
        $row['url'] = 'https://' . $row['slug'] . '.' . pages_root_domain();
        $author = DB::one('SELECT id, username FROM users WHERE id = ?', [(int) $row['author_id']]);
        $row['author'] = $author ? ['id' => (int) $author['id'], 'username' => (string) $author['username']] : null;
        json_out(['page' => $row]);
    }

    /** 新建 */
    public static function create(array $p): void
    {
        $me = require_admin();
        ensure_pages_table();
        $title = s_inp('title', 200);
        $slug = pages_clean_slug((string) inp('slug', ''));
        if ($title === '') fail('页面标题不能为空');
        if ($slug === '') fail('子域名标识不合法（仅小写字母、数字、连字符；且不能是系统保留字）');
        if (DB::val('SELECT 1 FROM pages WHERE slug = ?', [$slug])) fail('该子域名已被占用');

        $data = self::buildData($slug, $title, $me);
        $id = DB::insert('pages', $data);
        audit_log('page.create', 'page:' . $id, $slug . ' · ' . $title);
        json_out(['id' => $id, 'url' => 'https://' . $slug . '.' . pages_root_domain()], 201);
    }

    /** 更新 */
    public static function update(array $p): void
    {
        $me = require_admin();
        ensure_pages_table();
        $id = (int) ($p['id'] ?? 0);
        $old = DB::one('SELECT * FROM pages WHERE id = ?', [$id]);
        if (!$old) fail('页面不存在', 404);

        $title = inp('title') !== null ? s_inp('title', 200) : (string) $old['title'];
        if ($title === '') fail('页面标题不能为空');
        $slug = inp('slug') !== null ? pages_clean_slug((string) inp('slug')) : (string) $old['slug'];
        if ($slug === '') fail('子域名标识不合法');
        if (DB::val('SELECT 1 FROM pages WHERE slug = ? AND id <> ?', [$slug, $id])) fail('该子域名已被占用');

        $data = self::buildData($slug, $title, $me, $old);
        DB::update('pages', $data, 'id = ?', [$id]);
        audit_log('page.update', 'page:' . $id, $slug . ' · ' . $title);
        json_out(['ok' => true, 'url' => 'https://' . $slug . '.' . pages_root_domain()]);
    }

    /** 删除 */
    public static function destroy(array $p): void
    {
        require_admin();
        ensure_pages_table();
        $id = (int) ($p['id'] ?? 0);
        $row = DB::one('SELECT slug, title FROM pages WHERE id = ?', [$id]);
        if (!$row) fail('页面不存在', 404);
        DB::exec('DELETE FROM pages WHERE id = ?', [$id]);
        audit_log('page.delete', 'page:' . $id, $row['slug'] . ' · ' . $row['title']);
        json_out(['ok' => true]);
    }

    /** 快捷切换发布状态 */
    public static function toggle(array $p): void
    {
        require_admin();
        ensure_pages_table();
        $id = (int) ($p['id'] ?? 0);
        $row = DB::one('SELECT status, slug FROM pages WHERE id = ?', [$id]);
        if (!$row) fail('页面不存在', 404);
        $next = $row['status'] === 'published' ? 'draft' : 'published';
        DB::update('pages', ['status' => $next, 'updated_at' => now_str()], 'id = ?', [$id]);
        audit_log('page.toggle', 'page:' . $id, $row['slug'] . ' -> ' . $next);
        json_out(['ok' => true, 'status' => $next]);
    }

    /** 公开读取（page.php 用；带密码时不返回正文） */
    public static function publicShow(array $p): void
    {
        ensure_pages_table();
        $slug = pages_clean_slug((string) ($p['slug'] ?? ''));
        if ($slug === '') fail('页面不存在', 404);
        $row = DB::one("SELECT id, slug, title, summary, content, content_format, custom_css, seo_title,
                               seo_description, seo_keywords, status, password_hash, view_count
                        FROM pages WHERE slug = ? AND status = 'published'", [$slug]);
        if (!$row) fail('页面不存在或未发布', 404);

        $locked = !empty($row['password_hash']);
        $authed = !$locked;
        if ($locked) {
            $sessKey = 'page_auth_' . $row['id'];
            if (!empty($_SESSION[$sessKey])) $authed = true;
            $pw = (string) inp('password', '');
            if ($pw !== '' && password_verify($pw, (string) $row['password_hash'])) {
                $_SESSION[$sessKey] = 1;
                $authed = true;
            }
        }
        json_out([
            'id' => (int) $row['id'],
            'slug' => $row['slug'],
            'title' => $row['title'],
            'summary' => $row['summary'],
            'seoTitle' => $row['seo_title'],
            'seoDescription' => $row['seo_description'],
            'seoKeywords' => $row['seo_keywords'],
            'locked' => $locked,
            'authed' => $authed,
            'contentFormat' => $row['content_format'] ?? 'markdown',
            'body' => $authed ? $row['content'] : null,
            'customCss' => $authed ? $row['custom_css'] : null,
            'viewCount' => (int) $row['view_count'],
        ]);
    }

    /** 组装写库字段（新建/更新共用） */
    private static function buildData(string $slug, string $title, array $me, ?array $old = null): array
    {
        $data = [
            'slug' => $slug,
            'title' => $title,
            'summary' => s_inp('summary', 500),
            'content' => self::bigText('content'),
            'content_format' => (string) inp('content_format', $old['content_format'] ?? 'markdown') === 'html' ? 'html' : 'markdown',
            'custom_css' => pages_clean_css(self::bigText('custom_css')),
            'seo_title' => s_inp('seo_title', 200),
            'seo_description' => s_inp('seo_description', 500),
            'seo_keywords' => s_inp('seo_keywords', 500),
            'status' => (string) inp('status', $old['status'] ?? 'draft') === 'published' ? 'published' : 'draft',
            'pinned' => b_inp('pinned', $old ? (bool) $old['pinned'] : false) ? 1 : 0,
            'updated_at' => now_str(),
        ];

        // 密码：传 clear_password=1 清空；传 password 则重置；否则沿用旧值
        $pw = (string) inp('password', '');
        if (b_inp('clear_password', false)) {
            $data['password_hash'] = null;
        } elseif ($pw !== '') {
            $data['password_hash'] = password_hash($pw, PASSWORD_BCRYPT);
        } elseif ($old === null) {
            $data['password_hash'] = null;
        }

        if (inp('authorId') !== null) {
            $aid = i_inp('authorId');
            if ($aid <= 0 || !DB::val('SELECT 1 FROM users WHERE id = ?', [$aid])) fail('作者不存在');
            $data['author_id'] = $aid;
        } elseif ($old === null) {
            $data['author_id'] = (int) ($me['id'] ?? 0);
        }
        if (inp('viewCount') !== null) {
            $vc = i_inp('viewCount', 0);
            if ($vc < 0 || $vc > 1000000000) fail('浏览量需为不小于 0 的整数');
            $data['view_count'] = $vc;
        } elseif ($old === null) {
            $data['view_count'] = 0;
        }
        if ($old === null) $data['created_at'] = now_str();
        return $data;
    }

    /** 大文本输入（正文 / CSS），限制 200000 字符防滥用 */
    private static function bigText(string $key): string
    {
        $v = inp($key, '');
        if (is_array($v)) return '';
        return mb_substr(trim((string) $v), 0, 200000, 'UTF-8');
    }
}

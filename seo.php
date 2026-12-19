<?php
/**
 * SEO 入口：sitemap.xml / robots.txt / 详情页与列表页 meta 注入 / IndexNow 验证文件
 *
 * 为什么要单独这一层：
 * 本站前台是"静态 HTML + JS 渲染"的，百度、必应这类爬虫不执行 JS，
 * 抓到的页面正文是空的。这里在服务端把标题、描述、结构化数据直接写进 <head>，
 * 让爬虫不跑 JS 也能读到真实内容；页面视觉与交互仍由原来的 JS 负责，两者不冲突。
 */
require __DIR__ . '/app/bootstrap.php';
require_once __DIR__ . '/app/controllers/UploadController.php';

if (!empty($GLOBALS['__need_install'])) {
    http_response_code(503);
    exit('station not installed');
}

// 维护模式：非管理员访问 SEO 入口统一 503，避免维护期间爬虫/访客拿到页面标题与摘要
if (Settings::bool('maintenance.enabled')) {
    $viewer = current_user();
    $isStaff = $viewer && in_array($viewer['role'] ?? '', ['admin', 'moderator'], true);
    if (!$isStaff) {
        http_response_code(503);
        header('Content-Type: text/plain; charset=utf-8');
        header('Retry-After: 3600');
        header('Cache-Control: no-store');
        exit(Settings::get('maintenance.message', '主站正在内部测试，暂不对外开放，敬请期待。'));
    }
}

$type = $_GET['type'] ?? '';

switch ($type) {
    case 'sitemap':
        seo_sitemap();
        break;
    case 'robots':
        seo_robots();
        break;
    case 'indexnow-key':
        seo_indexnow_key((string) ($_GET['k'] ?? ''));
        break;
    case 'render':
        seo_render((string) ($_GET['file'] ?? ''), (int) ($_GET['id'] ?? 0), (string) ($_GET['slug'] ?? ''));
        break;
    default:
        http_response_code(404);
        exit('not found');
}

/* ============================================================
   sitemap.xml
   ============================================================ */
function seo_sitemap(): void
{
    // 统一由 Seo::sitemapEntries() 汇总，与后台主动推送使用同一份 URL 口径
    $urls = Seo::sitemapEntries();

    header('Content-Type: application/xml; charset=utf-8');
    header('Cache-Control: public, max-age=3600');

    echo '<?xml version="1.0" encoding="UTF-8"?>' . "\n";
    echo '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . "\n";
    foreach ($urls as [$loc, $lastmod, $freq, $prio]) {
        echo "  <url>\n";
        echo '    <loc>' . htmlspecialchars($loc, ENT_XML1) . "</loc>\n";
        echo "    <lastmod>{$lastmod}</lastmod>\n";
        echo "    <changefreq>{$freq}</changefreq>\n";
        echo "    <priority>{$prio}</priority>\n";
        echo "  </url>\n";
    }
    echo '</urlset>';
    exit;
}

/* ============================================================
   robots.txt
   ============================================================ */
function seo_robots(): void
{
    $base = site_base_url();

    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: public, max-age=3600');

    // 只屏蔽功能性页面，内容页一律放开，否则等于自断流量
    $disallow = [
        '/admin.html',
        '/api.php',
        '/install.php',
        '/salvage.php',
        '/login.html',
        '/register.html',
        '/forgot.html',
        '/reset.html',
        '/messages.html',
        '/dm.html',
        '/publish.html',
        '/new-topic.html',
        '/creator.html',
        '/library.html',
        '/user.html',
        '/maintenance.html',
        '/search.html',
    ];

    echo "User-agent: *\n";
    echo "Allow: /\n";
    foreach ($disallow as $d) {
        echo "Disallow: {$d}\n";
    }
    echo "\n";
    echo "Sitemap: {$base}/sitemap.xml\n";
    exit;
}

/* ============================================================
   IndexNow 验证文件：/<key>.txt（由 .htaccess 重写到这里）
   ============================================================ */
function seo_indexnow_key(string $k): void
{
    $key = trim((string) Settings::get('seo.indexnow_key', ''));
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: public, max-age=300');
    if ($key === '' || !preg_match('/^[A-Za-z0-9-]{8,128}$/', $key) || !hash_equals($key, $k)) {
        http_response_code(404);
        exit('not found');
    }
    echo $key;
    exit;
}

/* ============================================================
   详情页 / 列表页 的服务端 meta 注入
   ============================================================ */
function seo_render(string $file, int $id, string $slug = ''): void
{
    // 白名单，防止被当作任意文件读取
    $allowed = ['resource.html', 'post.html', 'org.html', 'resources.html', 'forum.html', 'index.html'];
    if (!in_array($file, $allowed, true)) {
        http_response_code(400);
        exit('bad file');
    }

    $path = ROOT . '/' . $file;
    if (!is_file($path)) {
        http_response_code(404);
        exit('not found');
    }

    $html = (string) file_get_contents($path);
    $meta = seo_meta_for($file, $id, $slug);
    $head = seo_head_html($meta);

    // 先摘掉静态页里已有的 title / description / keywords / og: / twitter: / canonical，
    // 再把新生成的一组插进去，否则会出现两个 title、两组 meta
    $html = preg_replace('#<title>.*?</title>\s*#is', '', $html, 1);
    $html = preg_replace('#<meta\s+name="(description|keywords|robots)"[^>]*>\s*#is', '', $html);
    $html = preg_replace('#<meta\s+property="og:[^"]*"[^>]*>\s*#is', '', $html);
    $html = preg_replace('#<meta\s+name="twitter:[^"]*"[^>]*>\s*#is', '', $html);
    $html = preg_replace('#<link\s+rel="canonical"[^>]*>\s*#is', '', $html);

    $html = str_replace('</head>', $head . "\n</head>", $html);

    // 正文直出：静态页的详情容器只有骨架屏，爬虫不执行 JS 就看不到任何正文。
    // 这里把服务端已查到的标题/摘要/正文填进同一个容器；真实用户加载 JS 后
    // 前端会用 innerHTML 整体覆盖它，所以视觉与交互完全不受影响。
    $bodyHtml = seo_body_html($file, $id, $slug);
    if ($bodyHtml !== '') {
        $marker = $file === 'post.html' ? 'id="post-root"' : 'id="detail-root"';
        $html = seo_inject_container($html, $marker, $bodyHtml);
    }

    // 首页站点简介直出：后台「设置 → 基本 → 站点简介」由服务端写进容器，
    // 爬虫不跑 JS 也能读到这段权威文本；留空时容器保持空，不显示区块。
    if ($file === 'index.html') {
        $introHtml = seo_intro_html((string) ($meta['intro'] ?? ''));
        if ($introHtml !== '') {
            $siteInfo = site_meta();
            $siteName = htmlspecialchars((string) $siteInfo['name'], ENT_QUOTES, 'UTF-8');
            $inner = '<div style="margin-top:18px;padding:18px 20px;border:1px solid var(--line, rgba(127,127,127,.22));border-radius:14px;background:var(--panel, rgba(127,127,127,.06))">'
                . '<h2 style="margin:0 0 8px;font-size:18px;line-height:1.5">关于' . $siteName . '</h2>'
                . '<div style="font-size:14px;line-height:1.9;opacity:.88">' . $introHtml . '</div>'
                . '</div>';
            $html = seo_inject_container($html, 'id="site-intro"', $inner);
        }
    }

    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: public, max-age=60');
    echo $html;
    exit;
}

/** 按页面类型取 SEO 数据 */
function seo_meta_for(string $file, int $id, string $slug = ''): array
{
    $site = site_meta();
    $base = rtrim(site_base_url(), '/');
    $name = $site['name'];

    $out = [
        // 首页标题留空时别退化成光秃秃的站点名，保留原来的完整描述性标题
        'title'       => $file === 'index.html'
            ? ($site['seo']['title'] ?: ($name . ' — GTA MOD 资源下载与技术社区'))
            : $name,
        'description' => $site['seo']['description'] ?: $site['description'],
        'intro'       => (string) ($site['intro'] ?? ''),
        'keywords'    => $site['seo']['keywords'] ?? '',
        'canonical'   => $base . ($file === 'index.html' ? '/' : '/' . $file),
        'type'        => 'website',
        'image'       => seo_default_image($base),
        'jsonld'      => [],
        'robots'      => '',
        'prev'        => '',
        'next'        => '',
    ];

    /* ---------------- 首页 ---------------- */
    if ($file === 'index.html') {
        $out['canonical'] = $base . '/';
        $out['jsonld'][] = [
            '@context' => 'https://schema.org',
            '@type'    => 'WebSite',
            'name'     => $name,
            'url'      => $base . '/',
            'description' => $out['description'],
            'potentialAction' => [
                '@type'       => 'SearchAction',
                'target'      => [
                    '@type'       => 'EntryPoint',
                    'urlTemplate' => $base . '/search.html?q={search_term_string}',
                ],
                'query-input' => 'required name=search_term_string',
            ],
        ];
        // 站点简介作为唯一的权威描述同时喂给 Organization 结构化数据，
        // 让搜索引擎有明确文本可引用，减少自行拼接摘要时的偏差。
        $introPlain = seo_intro_plain((string) ($site['intro'] ?? ''));
        if ($introPlain !== '') {
            $out['jsonld'][] = [
                '@context'    => 'https://schema.org',
                '@type'       => 'Organization',
                'name'        => $name,
                'url'         => $base . '/',
                'description' => $introPlain,
            ];
        }
        return $out;
    }

    /* ---------------- 资源列表页（分类 / 标签 / 搜索 / 分页） ---------------- */
    if ($file === 'resources.html') {
        $q = trim((string) ($_GET['q'] ?? ''));
        $catSlug = trim((string) ($_GET['category'] ?? ''));
        $tag = trim((string) ($_GET['tag'] ?? ''));
        $page = max(1, (int) ($_GET['page'] ?? 1));
        $catRow = null;
        if ($catSlug !== '') {
            try {
                $catRow = DB::one(
                    'SELECT name, slug, description FROM resource_categories WHERE slug = ? LIMIT 1',
                    [$catSlug]
                );
            } catch (Throwable $e) {}
        }

        $out['title'] = '资源库 — ' . $name;
        $out['description'] = '浏览 ' . $name . ' 全部资源：GTA MOD、插件、地图、载具、脚本与开发工具，支持按分类和标签筛选。';
        $out['canonical'] = $base . '/resources.html';
        $crumbs = [seo_crumb('首页', $base . '/'), seo_crumb('资源库', $base . '/resources.html')];

        if ($catRow) {
            $catName = (string) $catRow['name'];
            $desc = trim(preg_replace('/\s+/', ' ', strip_tags((string) ($catRow['description'] ?? ''))));
            if ($desc === '') $desc = '浏览 ' . $name . '「' . $catName . '」分类资源，查看详情与下载。';
            $out['title'] = $catName . ' — 资源库 — ' . $name;
            $out['description'] = mb_substr($desc, 0, 150, 'UTF-8');
            $out['keywords'] = trim($catName . ',' . ($site['seo']['keywords'] ?? ''), ',');
            $out['canonical'] = $base . '/resources.html?category=' . rawurlencode((string) $catRow['slug']);
            $crumbs[] = seo_crumb($catName, $out['canonical']);
        } elseif ($tag !== '') {
            $tagSafe = mb_substr($tag, 0, 40, 'UTF-8');
            $out['title'] = '#' . $tagSafe . ' — 资源库 — ' . $name;
            $out['description'] = '与标签「' . $tagSafe . '」相关的资源列表，来自 ' . $name . '。';
            $out['canonical'] = $base . '/resources.html?tag=' . rawurlencode($tagSafe);
            $crumbs[] = seo_crumb('#' . $tagSafe, $out['canonical']);
        }

        if ($q !== '') {
            // 站内搜索结果页不收录
            $out['robots'] = 'noindex,follow';
            $out['title'] = '搜索：' . mb_substr($q, 0, 30, 'UTF-8') . ' — 资源库 — ' . $name;
        } elseif ($page > 1) {
            $baseCanonical = $out['canonical'];
            $join = str_contains($baseCanonical, '?') ? '&' : '?';
            $out['prev'] = $page === 2 ? $baseCanonical : $baseCanonical . $join . 'page=' . ($page - 1);
            $out['next'] = $baseCanonical . $join . 'page=' . ($page + 1);
            $out['canonical'] = $baseCanonical . $join . 'page=' . $page;
            $out['title'] .= '（第 ' . $page . ' 页）';
        }
        $out['jsonld'][] = seo_collection_page($out);
        $out['jsonld'][] = seo_breadcrumb_list($crumbs);
        return $out;
    }

    /* ---------------- 论坛列表页（板块 / 搜索 / 分页） ---------------- */
    if ($file === 'forum.html') {
        $q = trim((string) ($_GET['q'] ?? ''));
        $boardSlug = trim((string) ($_GET['board'] ?? ''));
        $page = max(1, (int) ($_GET['page'] ?? 1));
        $board = null;
        if ($boardSlug !== '') {
            try {
                $board = DB::one(
                    'SELECT name, slug, description FROM boards WHERE slug = ? LIMIT 1',
                    [$boardSlug]
                );
            } catch (Throwable $e) {}
        }

        $out['title'] = '社区论坛 — ' . $name;
        $out['description'] = $name . ' 社区论坛：GTA MOD 安装求助、脚本开发、资源分享与玩家交流。';
        $out['canonical'] = $base . '/forum.html';
        $crumbs = [seo_crumb('首页', $base . '/'), seo_crumb('社区论坛', $base . '/forum.html')];

        if ($board) {
            $boardName = (string) $board['name'];
            $desc = trim(preg_replace('/\s+/', ' ', strip_tags((string) ($board['description'] ?? ''))));
            if ($desc === '') $desc = $name . ' 论坛「' . $boardName . '」板块的主题列表。';
            $out['title'] = $boardName . ' — 社区论坛 — ' . $name;
            $out['description'] = mb_substr($desc, 0, 150, 'UTF-8');
            $out['keywords'] = trim($boardName . ',' . ($site['seo']['keywords'] ?? ''), ',');
            $out['canonical'] = $base . '/forum.html?board=' . rawurlencode((string) $board['slug']);
            $crumbs[] = seo_crumb($boardName, $out['canonical']);
        }

        if ($q !== '') {
            $out['robots'] = 'noindex,follow';
            $out['title'] = '搜索：' . mb_substr($q, 0, 30, 'UTF-8') . ' — 社区论坛 — ' . $name;
        } elseif ($page > 1) {
            $baseCanonical = $out['canonical'];
            $join = str_contains($baseCanonical, '?') ? '&' : '?';
            $out['prev'] = $page === 2 ? $baseCanonical : $baseCanonical . $join . 'page=' . ($page - 1);
            $out['next'] = $baseCanonical . $join . 'page=' . ($page + 1);
            $out['canonical'] = $baseCanonical . $join . 'page=' . $page;
            $out['title'] .= '（第 ' . $page . ' 页）';
        }
        $out['jsonld'][] = seo_collection_page($out);
        $out['jsonld'][] = seo_breadcrumb_list($crumbs);
        return $out;
    }

    /* ---------------- 资源详情页 ---------------- */
    if ($file === 'resource.html' && $id > 0) {
        try {
            $r = DB::one(
                "SELECT r.*, c.name AS cat_name, c.slug AS cat_slug, u.username
                 FROM resources r
                 LEFT JOIN resource_categories c ON c.id = r.category_id
                 LEFT JOIN users u ON u.id = r.user_id
                 WHERE r.id = ? AND r.status = 'approved'",
                [$id]
            );
            if ($r) {
                $desc = trim(preg_replace('/\s+/', ' ', (string) $r['summary']));
                if ($desc === '') $desc = mb_substr(strip_tags((string) $r['content']), 0, 120, 'UTF-8');
                $desc = mb_substr($desc, 0, 150, 'UTF-8');

                $out['title']       = $r['title'] . ' — ' . $name;
                $out['description'] = $desc;
                $out['keywords']    = trim(($r['tags'] ?: $r['cat_name']) . ',' . $name);
                $out['canonical']   = $base . '/resource.html?id=' . $id;
                $out['type']        = 'article';

                // 分享图：优先封面，其次横幅
                $imgKey = (string) (($r['cover_image'] ?? '') ?: ($r['banner_image'] ?? ''));
                if ($imgKey !== '') {
                    $img = seo_image_abs($imgKey, $base);
                    if ($img !== '') $out['image'] = $img;
                }

                $rating = (float) ($r['rating'] ?? 0);
                $jsonld = [
                    '@context'    => 'https://schema.org',
                    '@type'       => 'DigitalDocument',
                    'name'        => $r['title'],
                    'description' => $desc,
                    'url'         => $out['canonical'],
                    'datePublished' => substr((string) $r['created_at'], 0, 10),
                    'dateModified'  => substr((string) (($r['updated_at'] ?? '') ?: $r['created_at']), 0, 10),
                    'author'      => ['@type' => 'Person', 'name' => $r['username'] ?: '匿名'],
                    'publisher'   => ['@type' => 'Organization', 'name' => $name],
                    'interactionStatistic' => [
                        '@type' => 'InteractionCounter',
                        'interactionType' => 'https://schema.org/DownloadAction',
                        'userInteractionCount' => (int) $r['download_count'],
                    ],
                ];
                if ($out['image'] !== '') $jsonld['image'] = $out['image'];
                if (!empty($r['version'])) $jsonld['version'] = (string) $r['version'];
                if (!empty($r['license'])) $jsonld['license'] = (string) $r['license'];
                if (!empty($r['tags'])) $jsonld['keywords'] = (string) $r['tags'];
                if ($rating > 0) {
                    $jsonld['aggregateRating'] = [
                        '@type'       => 'AggregateRating',
                        'ratingValue' => round($rating, 1),
                        'ratingCount' => max(1, (int) ($r['rating_count'] ?? 1)),
                    ];
                }
                $crumbs = [seo_crumb('首页', $base . '/'), seo_crumb('资源库', $base . '/resources.html')];
                if (!empty($r['cat_name'])) {
                    $catUrl = !empty($r['cat_slug'])
                        ? $base . '/resources.html?category=' . rawurlencode((string) $r['cat_slug'])
                        : $base . '/resources.html';
                    $crumbs[] = seo_crumb((string) $r['cat_name'], $catUrl);
                }
                $crumbs[] = seo_crumb((string) $r['title'], $out['canonical']);
                $out['jsonld'] = [$jsonld, seo_breadcrumb_list($crumbs)];
            } else {
                $out['robots'] = 'noindex,follow';
            }
        } catch (Throwable $e) {
            $out['robots'] = 'noindex,follow';
        }
    }

    /* ---------------- 帖子详情页 ---------------- */
    if ($file === 'post.html' && $id > 0) {
        try {
            $t = DB::one(
                "SELECT t.*, u.username, b.name AS board_name, b.slug AS board_slug
                 FROM topics t
                 LEFT JOIN users u ON u.id = t.user_id
                 LEFT JOIN boards b ON b.id = t.board_id
                 WHERE t.id = ? AND t.status = 'published'",
                [$id]
            );
            if ($t) {
                $desc = mb_substr(trim(preg_replace('/\s+/', ' ', strip_tags((string) $t['content']))), 0, 150, 'UTF-8');
                $out['title']       = $t['title'] . ' — ' . $name;
                $out['description'] = $desc;
                $out['canonical']   = $base . '/post.html?id=' . $id;
                $out['type']        = 'article';

                $jsonld = [
                    '@context' => 'https://schema.org',
                    '@type'    => 'DiscussionForumPosting',
                    'headline' => $t['title'],
                    'text'     => $desc,
                    'url'      => $out['canonical'],
                    'mainEntityOfPage' => $out['canonical'],
                    'datePublished' => substr((string) $t['created_at'], 0, 10),
                    'dateModified'  => substr((string) (($t['last_reply_at'] ?? '') ?: $t['created_at']), 0, 10),
                    'author'   => ['@type' => 'Person', 'name' => $t['username'] ?: '匿名'],
                    'publisher' => ['@type' => 'Organization', 'name' => $name],
                    'articleSection' => $t['board_name'] ?: '社区论坛',
                    'commentCount' => (int) ($t['reply_count'] ?? 0),
                    'interactionStatistic' => [
                        '@type' => 'InteractionCounter',
                        'interactionType' => 'https://schema.org/ViewAction',
                        'userInteractionCount' => (int) ($t['views'] ?? 0),
                    ],
                ];
                if (!empty($t['tags'])) {
                    $tags = function_exists('topic_tags_parse') ? topic_tags_parse((string) $t['tags']) : [];
                    if ($tags) $jsonld['keywords'] = implode(',', $tags);
                }
                $boardUrl = !empty($t['board_slug'])
                    ? $base . '/forum.html?board=' . rawurlencode((string) $t['board_slug'])
                    : $base . '/forum.html';
                $crumbs = [
                    seo_crumb('首页', $base . '/'),
                    seo_crumb('社区论坛', $base . '/forum.html'),
                ];
                if (!empty($t['board_name'])) $crumbs[] = seo_crumb((string) $t['board_name'], $boardUrl);
                $crumbs[] = seo_crumb((string) $t['title'], $out['canonical']);
                $out['jsonld'] = [$jsonld, seo_breadcrumb_list($crumbs)];
            } else {
                $out['robots'] = 'noindex,follow';
            }
        } catch (Throwable $e) {
            $out['robots'] = 'noindex,follow';
        }
    }

    /* ---------------- 组织主页 ---------------- */
    if ($file === 'org.html') {
        $slug = trim($slug);
        if ($slug === '') {
            $out['robots'] = 'noindex,follow';
            return $out;
        }
        try {
            $org = DB::one("SELECT * FROM orgs WHERE slug = ? AND status = 'active'", [$slug]);
            if ($org) {
                $desc = trim(preg_replace('/\s+/', ' ', (string) ($org['intro'] ?: $org['about'] ?: '')));
                $desc = mb_substr($desc, 0, 150, 'UTF-8');
                $out['title']       = $org['name'] . ' — ' . $name;
                $out['description'] = $desc;
                $tags = array_filter(array_map('trim', preg_split('/[,，]/u', (string) ($org['tags'] ?? '')) ?: []));
                $out['keywords']    = implode(',', array_merge([$org['name']], $tags));
                $out['canonical']   = $base . '/org.html?o=' . rawurlencode((string) $org['slug']);
                if (!empty($org['cover'])) {
                    $cover = (string) $org['cover'];
                    $out['image'] = preg_match('~^https?://~i', $cover)
                        ? $cover
                        : $base . '/uploads/' . implode('/', array_map('rawurlencode', explode('/', $cover)));
                }
                $jsonld = [
                    '@context'    => 'https://schema.org',
                    '@type'       => 'Organization',
                    'name'        => $org['name'],
                    'description' => $desc,
                    'url'         => $out['canonical'],
                ];
                if ($out['image'] !== '') $jsonld['image'] = $out['image'];
                if (!empty($org['avatar'])) {
                    $avatar = (string) $org['avatar'];
                    $jsonld['logo'] = preg_match('~^https?://~i', $avatar)
                        ? $avatar
                        : $base . '/uploads/' . implode('/', array_map('rawurlencode', explode('/', $avatar)));
                }
                if (!empty($org['founded'])) $jsonld['foundingDate'] = (string) $org['founded'];
                if (!empty($org['website'])) $jsonld['sameAs'] = (string) $org['website'];
                $out['jsonld'] = [
                    $jsonld,
                    seo_breadcrumb_list([
                        seo_crumb('首页', $base . '/'),
                        seo_crumb('组织列表', $base . '/orgs.html'),
                        seo_crumb((string) $org['name'], $out['canonical']),
                    ]),
                ];
            } else {
                $out['robots'] = 'noindex,follow';
            }
        } catch (Throwable $e) {
            $out['robots'] = 'noindex,follow';
        }
    }

    return $out;
}

/** 生成注入用的 head 片段 */
function seo_head_html(array $m): string
{
    $e = static fn($s) => htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8');
    $site = site_meta();
    $lines = [];

    $lines[] = '<meta name="description" content="' . $e($m['description']) . '">';
    if (!empty($m['keywords'])) {
        $lines[] = '<meta name="keywords" content="' . $e($m['keywords']) . '">';
    }
    if (!empty($m['robots'])) {
        $lines[] = '<meta name="robots" content="' . $e($m['robots']) . '">';
    }
    $lines[] = '<link rel="canonical" href="' . $e($m['canonical']) . '">';
    if (!empty($m['prev'])) $lines[] = '<link rel="prev" href="' . $e($m['prev']) . '">';
    if (!empty($m['next'])) $lines[] = '<link rel="next" href="' . $e($m['next']) . '">';

    // Open Graph / 社交分享
    $lines[] = '<meta property="og:type" content="' . $e($m['type']) . '">';
    $lines[] = '<meta property="og:site_name" content="' . $e($site['name']) . '">';
    $lines[] = '<meta property="og:title" content="' . $e($m['title']) . '">';
    $lines[] = '<meta property="og:description" content="' . $e($m['description']) . '">';
    $lines[] = '<meta property="og:url" content="' . $e($m['canonical']) . '">';
    if (!empty($m['image'])) {
        $lines[] = '<meta property="og:image" content="' . $e($m['image']) . '">';
    }
    $lines[] = '<meta name="twitter:card" content="' . (!empty($m['image']) ? 'summary_large_image' : 'summary') . '">';
    $lines[] = '<meta name="twitter:title" content="' . $e($m['title']) . '">';
    $lines[] = '<meta name="twitter:description" content="' . $e($m['description']) . '">';
    if (!empty($m['image'])) {
        $lines[] = '<meta name="twitter:image" content="' . $e($m['image']) . '">';
    }

    foreach ((array) ($m['jsonld'] ?? []) as $schema) {
        if (empty($schema)) continue;
        $lines[] = '<script type="application/ld+json">'
            . json_encode($schema, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE)
            . '</script>';
    }

    // 标题：静态页里已有 <title>，这里替换掉，避免出现两个
    $titleTag = '<title>' . $e($m['title']) . '</title>';

    return "\n" . $titleTag . "\n" . implode("\n", $lines) . "\n";
}

/* ============================================================
   辅助
   ============================================================ */
function seo_abs_url(string $url, string $base): string
{
    $url = trim($url);
    if ($url === '') return '';
    if (preg_match('~^https?://~i', $url)) return $url;
    if (str_starts_with($url, '//')) return 'https:' . $url;
    return rtrim($base, '/') . '/' . ltrim($url, '/');
}

function seo_image_abs(string $key, string $base): string
{
    $key = trim($key);
    if ($key === '') return '';
    if (preg_match('~^https?://~i', $key)) return $key;
    try {
        $u = UploadController::imageUrl($key);
        if ($u !== '') return seo_abs_url($u, $base);
    } catch (Throwable $e) {}
    return seo_abs_url('uploads/' . ltrim($key, '/'), $base);
}

function seo_default_image(string $base): string
{
    return is_file(ROOT . '/gta-logo.png') ? $base . '/gta-logo.png' : '';
}

function seo_crumb(string $name, string $url): array
{
    return ['name' => $name, 'url' => $url];
}

function seo_breadcrumb_list(array $items): array
{
    $list = [];
    foreach (array_values($items) as $i => $it) {
        $list[] = [
            '@type'    => 'ListItem',
            'position' => $i + 1,
            'name'     => (string) ($it['name'] ?? ''),
            'item'     => (string) ($it['url'] ?? ''),
        ];
    }
    return [
        '@context'        => 'https://schema.org',
        '@type'           => 'BreadcrumbList',
        'itemListElement' => $list,
    ];
}

function seo_collection_page(array $out): array
{
    return [
        '@context'    => 'https://schema.org',
        '@type'       => 'CollectionPage',
        'name'        => (string) ($out['title'] ?? ''),
        'description' => (string) ($out['description'] ?? ''),
        'url'         => (string) ($out['canonical'] ?? ''),
    ];
}

/* ============================================================
   正文直出：让不执行 JS 的爬虫也能读到详情内容
   ============================================================ */

/**
 * 把 HTML 里带指定 id 的 <div> 容器的内部内容整体替换为 $inner。
 * 用 div 栈配平找闭合标签，避免骨架屏嵌套多层时替换错位。
 */
/**
 * 后台「站点简介」→ 首页可直接展示的安全 HTML。
 * 只保留少量排版标签；链接仅限 http(s)，其余属性一律剥掉，避免后台文案变成 XSS 入口。
 */
function seo_intro_html(string $text): string
{
    $text = trim(str_replace(["\r\n", "\r"], "\n", $text));
    if ($text === '') return '';
    $text = function_exists('mb_substr') ? mb_substr($text, 0, 2000, 'UTF-8') : substr($text, 0, 2000);

    // 整块删掉危险内容与注释
    $text = preg_replace('#<(script|style|iframe|object|embed|form)\b[^>]*>.*?</\1>#is', '', $text) ?? $text;
    $text = preg_replace('#<!--.*?-->#s', '', $text) ?? $text;

    // 只留允许的标签，并剥掉它们身上的所有属性
    $text = strip_tags($text, '<b><strong><em><i><u><br><p><a><ul><ol><li><h2><h3><code>');
    $text = preg_replace('#<(b|strong|em|i|u|br|p|ul|ol|li|h2|h3|code)\b[^>]*>#i', '<$1>', $text) ?? $text;

    // a 标签单独重建：只接受 http/https 的 href，去掉所有 on* 事件属性
    $text = preg_replace_callback('#<a\b[^>]*>|</a\s*>#i', static function (array $m): string {
        if (strpos($m[0], '</') === 0) return '</a>';
        if (preg_match('#href\s*=\s*(["\'])(.*?)\1#is', $m[0], $h)) {
            $url = trim($h[2]);
            if (preg_match('~^https?://~i', $url)) {
                return '<a href="' . htmlspecialchars($url, ENT_QUOTES, 'UTF-8') . '" rel="noopener noreferrer" target="_blank">';
            }
        }
        return '<a>';
    }, $text) ?? $text;

    return trim(nl2br($text, false));
}

/** 站点简介 → 纯文本，用于 meta description 与结构化数据 */
function seo_intro_plain(string $text): string
{
    $text = str_replace(["\r\n", "\r"], "\n", $text);
    $text = preg_replace('#<(script|style|iframe|object|embed)\b[^>]*>.*?</\1>#is', '', $text) ?? $text;
    $text = html_entity_decode(strip_tags($text), ENT_QUOTES, 'UTF-8');
    $text = preg_replace('/\s+/u', ' ', $text) ?? $text;
    return trim($text);
}

function seo_inject_container(string $html, string $marker, string $inner): string
{
    $pos = strpos($html, $marker);
    if ($pos === false) return $html;

    // 回退到 marker 所属 <div 的起点
    $start = strrpos(substr($html, 0, $pos), '<div');
    if ($start === false) return $html;

    // 从起点逐标签扫描，配平 div 深度
    $len = strlen($html);
    $i = $start;
    $depth = 0;
    $closeEnd = false;
    while ($i < $len) {
        $open = strpos($html, '<div', $i);
        $close = strpos($html, '</div>', $i);
        if ($close === false) break;
        if ($open !== false && $open < $close) {
            $depth++;
            $i = $open + 4;
        } else {
            $depth--;
            $i = $close + 6;
            if ($depth === 0) {
                $closeEnd = $i;
                break;
            }
        }
    }
    if ($closeEnd === false) return $html;

    // 保留容器自身的开标签（<div id="xxx" ...>），只替换其内部
    $openTagEnd = strpos($html, '>', $start);
    if ($openTagEnd === false) return $html;
    $openTagEnd++;

    return substr($html, 0, $openTagEnd) . "\n" . $inner . "\n  " . substr($html, $closeEnd - strlen('</div>'));
}

/**
 * 按页面类型取详情正文，生成对爬虫友好的语义 HTML（article > h1 + 元信息 + 正文）。
 * 只处理公开可收录的详情页；列表页/无 id 返回空串。
 */
function seo_body_html(string $file, int $id, string $slug): string
{
    $e = static fn($s) => htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8');
    $site = site_meta();
    $name = (string) $site['name'];

    if ($file === 'resource.html' && $id > 0) {
        try {
            $r = DB::one(
                "SELECT r.*, c.name AS cat_name, u.username
                 FROM resources r
                 LEFT JOIN resource_categories c ON c.id = r.category_id
                 LEFT JOIN users u ON u.id = r.user_id
                 WHERE r.id = ? AND r.status = 'approved'",
                [$id]
            );
            if (!$r) return '';
            $content = seo_plain_content((string) ($r['content'] ?? ''));
            $summary = trim(preg_replace('/\s+/', ' ', strip_tags((string) ($r['summary'] ?? ''))));
            $parts = [];
            $parts[] = '<article itemscope itemtype="https://schema.org/DigitalDocument">';
            $parts[] = '<h1 itemprop="name">' . $e($r['title']) . '</h1>';
            if ($summary !== '') $parts[] = '<p itemprop="description">' . $e($summary) . '</p>';
            $metaBits = [];
            if (!empty($r['cat_name'])) $metaBits[] = '分类：' . $e($r['cat_name']);
            if (!empty($r['username'])) $metaBits[] = '作者：' . $e($r['username']);
            if (!empty($r['version'])) $metaBits[] = '版本：' . $e($r['version']);
            $metaBits[] = '来源：' . $e($name);
            $parts[] = '<p class="seo-meta">' . implode(' · ', $metaBits) . '</p>';
            if ($content !== '') $parts[] = '<div itemprop="text">' . $content . '</div>';
            $parts[] = '<p><a href="' . $e(rtrim(site_base_url(), '/') . '/resources.html') . '">返回资源库</a></p>';
            $parts[] = '</article>';
            return implode("\n", $parts);
        } catch (Throwable $e) {
            return '';
        }
    }

    if ($file === 'post.html' && $id > 0) {
        try {
            $t = DB::one(
                "SELECT t.*, u.username, b.name AS board_name
                 FROM topics t
                 LEFT JOIN users u ON u.id = t.user_id
                 LEFT JOIN boards b ON b.id = t.board_id
                 WHERE t.id = ? AND t.status = 'published'",
                [$id]
            );
            if (!$t) return '';
            $content = seo_plain_content((string) ($t['content'] ?? ''));
            $parts = [];
            $parts[] = '<article itemscope itemtype="https://schema.org/DiscussionForumPosting">';
            $parts[] = '<h1 itemprop="headline">' . $e($t['title']) . '</h1>';
            $metaBits = [];
            if (!empty($t['board_name'])) $metaBits[] = '板块：' . $e($t['board_name']);
            if (!empty($t['username'])) $metaBits[] = '作者：' . $e($t['username']);
            if (!empty($t['created_at'])) $metaBits[] = '发布于：' . $e(substr((string) $t['created_at'], 0, 10));
            $metaBits[] = '来源：' . $e($name);
            $parts[] = '<p class="seo-meta">' . implode(' · ', $metaBits) . '</p>';
            if ($content !== '') $parts[] = '<div itemprop="text">' . $content . '</div>';
            $parts[] = '<p><a href="' . $e(rtrim(site_base_url(), '/') . '/forum.html') . '">返回社区论坛</a></p>';
            $parts[] = '</article>';
            return implode("\n", $parts);
        } catch (Throwable $e) {
            return '';
        }
    }

    return '';
}

/**
 * 把 Markdown 正文转成对爬虫友好的 HTML：
 * 去掉脚本/样式等危险标签，保留段落、标题、列表、链接与代码块文本，
 * 并控制总长度，避免超长正文拖慢 SEO 入口响应。
 */
function seo_plain_content(string $content): string
{
    $content = str_replace("\r\n", "\n", $content);
    // 去掉 script/style/iframe 整块
    $content = preg_replace('#<(script|style|iframe)\b[^>]*>.*?</\1>#is', '', $content) ?? $content;
    // 去掉 HTML 注释
    $content = preg_replace('#<!--.*?-->#s', '', $content) ?? $content;

    $lines = explode("\n", $content);
    $out = [];
    $inCode = false;
    $buf = [];
    $limit = 12000; // 正文字符上限，够爬虫理解主题即可

    $flush = static function () use (&$out, &$buf) {
        $text = trim(implode(' ', $buf));
        if ($text !== '') $out[] = '<p>' . htmlspecialchars($text, ENT_QUOTES, 'UTF-8') . '</p>';
        $buf = [];
    };

    foreach ($lines as $line) {
        $line = rtrim($line);
        if (preg_match('/^\s*```/', $line)) {
            $flush();
            $inCode = !$inCode;
            continue;
        }
        if ($inCode) {
            $buf[] = $line;
            continue;
        }
        if (trim($line) === '') {
            $flush();
            continue;
        }
        // Markdown 标题：保留文字，用 h2 呈现
        if (preg_match('/^(#{1,6})\s+(.*)$/', $line, $m)) {
            $flush();
            $out[] = '<h2>' . htmlspecialchars(trim($m[2]), ENT_QUOTES, 'UTF-8') . '</h2>';
            continue;
        }
        // Markdown 图片：跳过（爬虫读不到图，保留 alt 即可）
        if (preg_match('/^!\[([^\]]*)\]\([^)]*\)\s*$/', $line, $m)) {
            $buf[] = trim($m[1]);
            continue;
        }
        // 链接 [文字](地址) → 文字（地址），裸 HTML 标签一律当文本转义
        $line = preg_replace('/\[([^\]]+)\]\(([^)]+)\)/u', '$1（$2）', $line) ?? $line;
        $buf[] = $line;
        if (array_sum(array_map('mb_strlen', $buf)) >= $limit) break;
    }
    $flush();

    return implode("\n", $out);
}

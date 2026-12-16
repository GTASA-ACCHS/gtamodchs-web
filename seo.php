<?php
/**
 * SEO 入口：sitemap.xml / robots.txt / 详情页 meta 注入
 *
 * 为什么要单独这一层：
 * 本站前台是"静态 HTML + JS 渲染"的，百度、必应这类爬虫不执行 JS，
 * 抓到的页面正文是空的。这里在服务端把标题、描述、结构化数据直接写进 <head>，
 * 让爬虫不跑 JS 也能读到真实内容；页面视觉与交互仍由原来的 JS 负责，两者不冲突。
 */
require __DIR__ . '/app/bootstrap.php';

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
    $base = site_base_url();
    $urls = [];

    // 固定页面
    $static = [
        ''                 => '1.0',
        '/resources.html'  => '0.9',
        '/forum.html'      => '0.8',
        '/leaderboard.html'=> '0.5',
        '/help.html'       => '0.4',
    ];
    foreach ($static as $path => $prio) {
        $urls[] = [$base . $path, date('Y-m-d'), 'daily', $prio];
    }

    // 分类
    try {
        foreach (DB::all("SELECT id FROM resource_categories ORDER BY id") as $c) {
            $urls[] = [$base . '/resources.html?c=' . (int) $c['id'], date('Y-m-d'), 'weekly', '0.6'];
        }
    } catch (Throwable $e) {}

    // 板块
    try {
        foreach (DB::all("SELECT id FROM boards ORDER BY id") as $b) {
            $urls[] = [$base . '/forum.html?b=' . (int) $b['id'], date('Y-m-d'), 'weekly', '0.6'];
        }
    } catch (Throwable $e) {}

    // 资源（只收录已通过审核的）
    try {
        $rows = DB::all(
            "SELECT id, updated_at, created_at FROM resources
             WHERE status = 'approved' ORDER BY id DESC LIMIT 5000"
        );
        foreach ($rows as $r) {
            $lm = substr((string) ($r['updated_at'] ?: $r['created_at']), 0, 10) ?: date('Y-m-d');
            $urls[] = [$base . '/resource.html?id=' . (int) $r['id'], $lm, 'monthly', '0.8'];
        }
    } catch (Throwable $e) {}

    // 帖子（已发布的）
    try {
        $rows = DB::all(
            "SELECT id, created_at FROM topics
             WHERE status = 'published' ORDER BY id DESC LIMIT 3000"
        );
        foreach ($rows as $r) {
            $lm = substr((string) $r['created_at'], 0, 10) ?: date('Y-m-d');
            $urls[] = [$base . '/post.html?id=' . (int) $r['id'], $lm, 'weekly', '0.7'];
        }
    } catch (Throwable $e) {}

    // 组织主页（已认证）
    try {
        $rows = DB::all(
            "SELECT slug, updated_at, approved_at FROM orgs
             WHERE status = 'active' ORDER BY id DESC LIMIT 1000"
        );
        foreach ($rows as $r) {
            $lm = substr((string) ($r['updated_at'] ?: $r['approved_at']), 0, 10) ?: date('Y-m-d');
            $urls[] = [$base . '/org.html?o=' . rawurlencode((string) $r['slug']), $lm, 'weekly', '0.7'];
        }
    } catch (Throwable $e) {}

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

    // 先摘掉静态页里已有的 title / description / keywords / og:，
    // 再把新生成的一组插进去，否则会出现两个 title、两组 meta
    $html = preg_replace('#<title>.*?</title>\s*#is', '', $html, 1);
    $html = preg_replace('#<meta\s+name="(description|keywords|robots)"[^>]*>\s*#is', '', $html);
    $html = preg_replace('#<meta\s+property="og:[^"]*"[^>]*>\s*#is', '', $html);
    $html = preg_replace('#<link\s+rel="canonical"[^>]*>\s*#is', '', $html);

    $html = str_replace('</head>', $head . "\n</head>", $html);

    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: public, max-age=60');
    echo $html;
    exit;
}

/** 按页面类型取 SEO 数据 */
function seo_meta_for(string $file, int $id, string $slug = ''): array
{
    $site = site_meta();
    $base = site_base_url();
    $name = $site['name'];

    $out = [
        'title'       => $site['seo']['title'] ?: $name,
        'description' => $site['seo']['description'] ?: $site['description'],
        'keywords'    => $site['seo']['keywords'] ?? '',
        'canonical'   => $base . '/' . $file,
        'type'        => 'website',
        'image'       => '',
        'jsonld'      => null,
        'robots'      => '',
    ];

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
            if ($r) {
                $desc = trim(preg_replace('/\s+/', ' ', (string) $r['summary']));
                if ($desc === '') $desc = mb_substr(strip_tags((string) $r['content']), 0, 120, 'UTF-8');
                $desc = mb_substr($desc, 0, 150, 'UTF-8');

                $out['title']       = $r['title'] . ' — ' . $name;
                $out['description'] = $desc;
                $out['keywords']    = trim(($r['tags'] ?: $r['cat_name']) . ',' . $name);
                $out['canonical']   = $base . '/resource.html?id=' . $id;
                $out['type']        = 'article';

                $rating = (float) ($r['rating'] ?? 0);
                $jsonld = [
                    '@context'    => 'https://schema.org',
                    '@type'       => 'DigitalDocument',
                    'name'        => $r['title'],
                    'description' => $desc,
                    'url'         => $out['canonical'],
                    'datePublished' => substr((string) $r['created_at'], 0, 10),
                    'dateModified'  => substr((string) ($r['updated_at'] ?: $r['created_at']), 0, 10),
                    'author'      => ['@type' => 'Person', 'name' => $r['username'] ?: '匿名'],
                    'publisher'   => ['@type' => 'Organization', 'name' => $name],
                    'interactionStatistic' => [
                        '@type' => 'InteractionCounter',
                        'interactionType' => 'https://schema.org/DownloadAction',
                        'userInteractionCount' => (int) $r['download_count'],
                    ],
                ];
                if ($rating > 0) {
                    $jsonld['aggregateRating'] = [
                        '@type'       => 'AggregateRating',
                        'ratingValue' => round($rating, 1),
                        'ratingCount' => max(1, (int) ($r['rating_count'] ?? 1)),
                    ];
                }
                $out['jsonld'] = $jsonld;
            } else {
                $out['robots'] = 'noindex,follow';
            }
        } catch (Throwable $e) {
            $out['robots'] = 'noindex,follow';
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
            if ($t) {
                $desc = mb_substr(trim(preg_replace('/\s+/', ' ', strip_tags((string) $t['content']))), 0, 150, 'UTF-8');
                $out['title']       = $t['title'] . ' — ' . $name;
                $out['description'] = $desc;
                $out['canonical']   = $base . '/post.html?id=' . $id;
                $out['type']        = 'article';
                $out['jsonld'] = [
                    '@context' => 'https://schema.org',
                    '@type'    => 'DiscussionForumPosting',
                    'headline' => $t['title'],
                    'text'     => $desc,
                    'url'      => $out['canonical'],
                    'datePublished' => substr((string) $t['created_at'], 0, 10),
                    'author'   => ['@type' => 'Person', 'name' => $t['username'] ?: '匿名'],
                ];
            } else {
                $out['robots'] = 'noindex,follow';
            }
        } catch (Throwable $e) {
            $out['robots'] = 'noindex,follow';
        }
    }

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
                $out['jsonld'] = [
                    '@context'    => 'https://schema.org',
                    '@type'       => 'Organization',
                    'name'        => $org['name'],
                    'description' => $desc,
                    'url'         => $out['canonical'],
                ];
                if ($out['image'] !== '') $out['jsonld']['image'] = $out['image'];
                if (!empty($org['website'])) $out['jsonld']['sameAs'] = $org['website'];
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
    $lines = [];

    $lines[] = '<meta name="description" content="' . $e($m['description']) . '">';
    if ($m['keywords'] !== '') {
        $lines[] = '<meta name="keywords" content="' . $e($m['keywords']) . '">';
    }
    if ($m['robots'] !== '') {
        $lines[] = '<meta name="robots" content="' . $e($m['robots']) . '">';
    }
    $lines[] = '<link rel="canonical" href="' . $e($m['canonical']) . '">';

    // Open Graph / 社交分享
    $lines[] = '<meta property="og:type" content="' . $e($m['type']) . '">';
    $lines[] = '<meta property="og:title" content="' . $e($m['title']) . '">';
    $lines[] = '<meta property="og:description" content="' . $e($m['description']) . '">';
    $lines[] = '<meta property="og:url" content="' . $e($m['canonical']) . '">';
    if ($m['image'] !== '') {
        $lines[] = '<meta property="og:image" content="' . $e($m['image']) . '">';
    }
    $lines[] = '<meta name="twitter:card" content="summary_large_image">';

    if (!empty($m['jsonld'])) {
        $lines[] = '<script type="application/ld+json">'
            . json_encode($m['jsonld'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE)
            . '</script>';
    }

    // 标题：静态页里已有 <title>，这里替换掉，避免出现两个
    $titleTag = '<title>' . $e($m['title']) . '</title>';

    return "\n" . $titleTag . "\n" . implode("\n", $lines) . "\n";
}

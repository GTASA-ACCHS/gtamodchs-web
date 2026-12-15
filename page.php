<?php
/**
 * 独立页面渲染入口（二级域名）
 * 服务器需把 *.主域名.com 的泛解析全部指向站点根目录，由本文件按 Host 查库渲染
 */
require __DIR__ . '/app/bootstrap.php';
require_once ROOT . '/app/Pages.php';
require_installed();
ensure_pages_table();

$root = pages_root_domain();
$slug = pages_subdomain_from_host((string) ($_SERVER['HTTP_HOST'] ?? ''), $root);

// 临时兼容：虚拟主机尚未配置子域名时，可用 /page.php?slug=xxx 访问
if ($slug === null && isset($_GET['slug'])) {
    $slug = pages_clean_slug((string) $_GET['slug']);
}

/**
 * VCS 分站增强（直接作用于数据库里的 HTML，旧页面也立即生效）：
 * · 庆典按钮从「只放彩纸」改绑为「放彩纸 + 下载当前启用的庆典包」
 * · 注入「VCS 资源库」区块，读取主站资源库中标签含 vcs 的已审核资源
 */
function page_vcs_enhance(string $content, string $slug): string
{
    $isVcs = in_array($slug, ['vcs', 'anniversary'], true)
        || strpos($content, 'vcs20th') !== false
        || strpos($content, 'id="celebrateBtn"') !== false;
    if (!$isVcs) return $content;

    // 1) 按钮接下载：数据库里的旧 HTML 绑的还是 celebrate（只放彩纸）
    if (strpos($content, 'downloadAnniversary') === false && strpos($content, 'celebrateBtn') !== false) {
        $content = preg_replace(
            '/document\.getElementById\(([\'"])celebrateBtn(2?)\1\)\.addEventListener\(([\'"])click\3,\s*celebrate\s*\)/',
            "document.getElementById('celebrateBtn\$2').addEventListener('click',downloadAnniversary)",
            $content
        );
        $fn = "\n  function downloadAnniversary(){\n    celebrate();\n    window.setTimeout(function(){ window.location.href='api.php?p=vcs/download'; }, 650);\n  }\n";
        if (preg_match("/document\.getElementById\(['\"]celebrateBtn/", $content, $m, PREG_OFFSET_CAPTURE)) {
            $content = substr_replace($content, $fn, $m[0][1], 0);
        }
    }

    // 2) 资源区样式
    if (stripos($content, 'vcs-resources.css') === false) {
        $link = '<link rel="stylesheet" href="css/vcs-resources.css?v=20261215">';
        if (stripos($content, '</head>') !== false) {
            $content = preg_replace('/<\/head>/i', $link . "\n</head>", $content, 1);
        } else {
            $content = $link . $content;
        }
    }

    // 3) 资源区区块：优先放在庆典 section 之前
    if (strpos($content, 'id="vcs-res"') === false) {
        $origin = 'https://' . pages_root_domain();
        $section = <<<HTML
<section class="vcs-res" id="vcs-res" data-main="{$origin}">
  <div class="vcs-res-in">
    <div class="section-kicker">Vice City Library</div>
    <h2>VCS · <em>资源库</em></h2>
    <p class="vcs-res-sub">来自主站资源库的 VCS 相关内容，点击卡片直达详情与下载。</p>
    <div class="vcs-res-grid" id="vcsResGrid"><div class="vcs-res-state">正在读取资源…</div></div>
  </div>
</section>

HTML;
        if (preg_match('/<section\b[^>]*\bid=["\']celebrate["\'][^>]*>/i', $content, $m, PREG_OFFSET_CAPTURE)) {
            $content = substr_replace($content, $section, $m[0][1], 0);
        } elseif (stripos($content, '</body>') !== false) {
            $content = preg_replace('/<\/body>/i', $section . '</body>', $content, 1);
        } else {
            $content .= $section;
        }
    }

    // 4) 资源区脚本
    if (stripos($content, 'vcs-resources.js') === false) {
        $script = '<script src="js/vcs-resources.js?v=20261215" defer></script>';
        if (stripos($content, '</body>') !== false) {
            $content = preg_replace('/<\/body>/i', $script . "\n</body>", $content, 1);
        } else {
            $content .= $script;
        }
    }

    return $content;
}

/**
 * 输出一个完整的 HTML 页面（含内联样式，独立于主站主题）
 */
function page_render(string $title, string $body, string $css = '', string $desc = '', string $keywords = '', int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    $name = e(Settings::get('site.name') ?: ($GLOBALS['__cfg']['site']['name'] ?? 'GTAmod中文组'));
    $title = e($title);
    $desc = e($desc);
    $keywords = e($keywords);
    $css = pages_clean_css($css);
    echo <<<HTML
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="/favicon.php">
<title>{$title}</title>
<meta name="description" content="{$desc}">
<meta name="keywords" content="{$keywords}">
<meta property="og:title" content="{$title}">
<meta property="og:description" content="{$desc}">
<style>
:root{--bg:#0d0b14;--surface:#151221;--text:#e8e6f0;--muted:#9d98ad;--line:#3b3550;--brand:#a78bfa;--brand2:#f472b6}
*{box-sizing:border-box;border-radius:0}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.8 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;min-height:100vh}
.wrap{max-width:820px;margin:0 auto;padding:56px 22px 90px}
.brand{display:inline-flex;align-items:center;gap:10px;font-size:12px;letter-spacing:.08em;color:var(--muted);text-transform:uppercase;margin-bottom:28px}
.brand b{font-weight:700;color:var(--brand)}
.article{background:var(--surface);border:1px solid var(--line);border-left:3px solid var(--brand);padding:38px 40px;box-shadow:none}
.article h1{font-size:30px;line-height:1.35;margin:0 0 10px;letter-spacing:-.035em;color:var(--text)}
.summary{color:var(--muted);margin:0 0 26px;font-size:15px}
.md-body h2{font-size:21px;margin:34px 0 12px;padding-bottom:8px;border-bottom:1px solid var(--line)}
.md-body h3{font-size:18px;margin:26px 0 10px}
.md-body h4{font-size:16px;margin:22px 0 8px}
.md-body p{margin:0 0 16px;color:#d9d6e4}
.md-body a{color:var(--brand);text-decoration:none;border-bottom:1px solid rgba(167,139,250,.35)}
.md-body a:hover{color:var(--brand2)}
.md-body ul,.md-body ol{padding-left:22px;margin:0 0 16px;color:#d9d6e4}
.md-body li{margin:6px 0}
.md-body code{background:rgba(167,139,250,.12);color:#c9b8ff;padding:2px 6px;font-size:13px}
.code-block{position:relative;background:#0a0810;border:1px solid var(--line);padding:16px 18px;overflow:auto;margin:0 0 18px}
.code-block code{background:none;color:#cdd6f4;padding:0;font-size:13px}
.code-lang{position:absolute;top:8px;right:12px;font-size:10px;letter-spacing:.1em;color:var(--muted);text-transform:uppercase}
blockquote{margin:0 0 18px;padding:10px 18px;border-left:3px solid var(--brand);background:rgba(167,139,250,.06);color:var(--muted)}
blockquote p{margin:0}
hr{border:none;border-top:1px solid var(--line);margin:30px 0}
.md-table{overflow:auto;margin:0 0 18px}
.md-table table{border-collapse:collapse;width:100%;font-size:14px}
.md-table th,.md-table td{border:1px solid var(--line);padding:9px 12px;text-align:left}
.md-table th{background:rgba(167,139,250,.08);color:#fff}
.foot{text-align:center;color:#5f5a70;font-size:11px;margin-top:26px}
.gate{max-width:420px;margin:80px auto;text-align:center}
.gate .lock{font-size:38px;margin-bottom:14px}
.gate h1{font-size:20px;margin:0 0 8px}
.gate p{color:var(--muted);font-size:13px;margin:0 0 22px}
.gate input{width:100%;padding:12px 14px;border:1px solid var(--line);background:var(--surface);color:var(--text);font-size:14px;outline:none;margin-bottom:12px}
.gate input:focus{border-color:var(--brand);box-shadow:0 0 0 2px rgba(167,139,250,.25)}
.gate button{width:100%;padding:12px;border:1px solid var(--line);background:var(--brand);color:#fff;font-weight:600;font-size:14px;cursor:pointer}
.err{text-align:center;padding:80px 20px;color:var(--muted)}
.err .big{font-size:52px;margin-bottom:16px}
.err h1{color:var(--text);font-size:22px;margin:0 0 10px}
@media(max-width:640px){.wrap{padding:30px 14px 60px}.article{padding:24px 20px}.article h1{font-size:24px}}
{$css}
</style>
</head>
<body>
<div class="wrap">
{$body}
<div class="foot">Powered by {$name}</div>
</div>
</body>
</html>
HTML;
    exit;
}

if ($slug === null) {
    page_render(
        '页面不存在',
        '<div class="err"><div class="big"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8z"/></svg></div><h1>这里没有可用的页面</h1><p>请确认你访问的是正确的子域名，或联系站点管理员。</p></div>',
        '', '', '', 404
    );
}

ensure_pages_table();
$row = DB::one("SELECT * FROM pages WHERE slug = ? AND status = 'published'", [$slug]);
if (!$row) {
    page_render('页面不存在', '<div class="err"><div class="big"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg></div><h1>页面不存在或未发布</h1><p>子域名 <code>' . e($slug) . '</code> 尚未绑定已发布的页面。</p></div>', '', '', '', 404);
}

// 密码保护
$sessKey = 'page_auth_' . $row['id'];
if (!empty($row['password_hash'])) {
    if (empty($_SESSION[$sessKey])) {
        $pw = (string) ($_POST['password'] ?? '');
        if ($pw !== '' && password_verify($pw, (string) $row['password_hash'])) {
            $_SESSION[$sessKey] = 1;
        } else {
            $err = ($_SERVER['REQUEST_METHOD'] === 'POST') ? '<p style="color:#fb7185">密码不正确，请重试</p>' : '';
            page_render(
                '需要密码 — ' . $row['title'],
                '<div class="gate"><div class="lock"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="9.5" rx="2.2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg></div><h1>' . e($row['title']) . '</h1><p>这个页面受密码保护，请输入访问密码</p>' . $err . '
                 <form method="post"><input type="password" name="password" placeholder="访问密码" autofocus required><button type="submit">进入页面</button></form></div>',
                '', '', '', 200
            );
        }
    }
}

// 浏览量 +1
DB::exec('UPDATE pages SET view_count = view_count + 1 WHERE id = ?', [(int) $row['id']]);

$seoTitle = (string) ($row['seo_title'] ?: $row['title']);
$seoDesc = (string) ($row['seo_description'] ?: $row['summary'] ?: '');
$seoKeywords = (string) ($row['seo_keywords'] ?: '');
$content = (string) ($row['content'] ?? '');
$customCss = (string) ($row['custom_css'] ?? '');
$isHtml = ($row['content_format'] ?? 'markdown') === 'html';

// HTML 模式：完整文档直接输出（SEO 与脚本由文档自行管理），片段嵌入统一模板
if ($isHtml && preg_match('/<!DOCTYPE\s+html|<html[\s>]/i', $content) === 1) {
    if ($customCss !== '') {
        $styleTag = '<style>' . pages_clean_css($customCss) . '</style>';
        if (stripos($content, '</head>') !== false) {
            $content = preg_replace('/<\/head>/i', $styleTag . '</head>', $content, 1);
        } else {
            $content = $styleTag . $content;
        }
    }
    // VCS 20周年预告页：后台 HTML 漏存内联脚本时，自动注入外部脚本
    if ($slug === 'vcs' && strpos($content, 'id="miniPlayer"') !== false && stripos($content, '<script') === false) {
        $scriptTag = '<script src="/js/vcs20th.js"></script>';
        if (stripos($content, '</body>') !== false) {
            $content = preg_replace('/<\/body>/i', $scriptTag . '</body>', $content, 1);
        } else {
            $content .= $scriptTag;
        }
    }
    // 图标统一走服务端动态入口，避免先闪默认图标再被脚本替换
    $content = preg_replace('#<link\s+rel=["\'](?:shortcut )?icon["\'][^>]*>#i', '', $content);
    $iconTag = '<link rel="icon" href="/favicon.php">';
    if (stripos($content, '</head>') !== false) {
        $content = preg_replace('/<\/head>/i', $iconTag . "\n</head>", $content, 1);
    } else {
        $content = $iconTag . $content;
    }
    http_response_code(200);
    header('Content-Type: text/html; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    $content = page_vcs_enhance($content, $slug);
    echo $content;
    exit;
}

if ($isHtml) {
    $inner = '<div class="html-body">' . $content . '</div>';
} else {
    $inner = '<div class="md-body">' . pages_md_to_html($content) . '</div>';
}

$body = '<div class="article">'
    . '<div class="brand"><b>GTAmod中文组</b> · 独立页面</div>'
    . '<h1>' . e($row['title']) . '</h1>'
    . ($row['summary'] ? '<p class="summary">' . e($row['summary']) . '</p>' : '')
    . $inner
    . '</div>';

page_render($seoTitle, $body, $customCss, $seoDesc, $seoKeywords);

<?php
/**
 * 独立页面（二级域名）公共工具
 * · 幂等建表（老站升级无需重装）
 * · 子域名解析
 * · Markdown -> HTML（服务端渲染，供 page.php 使用，利于 SEO）
 */

/** 建表 SQL（幂等），兼容 sqlite / mysql 老站升级 */
function ensure_pages_table(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    $driver = ($GLOBALS['__cfg']['db']['driver'] ?? 'mysql');
    try {
        if ($driver === 'sqlite') {
            DB::conn()->exec("CREATE TABLE IF NOT EXISTS pages (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  slug            TEXT NOT NULL UNIQUE,
  title           TEXT NOT NULL,
  summary         TEXT,
  content         TEXT,
  content_format  TEXT NOT NULL DEFAULT 'markdown',
  custom_css      TEXT,
  seo_title       TEXT,
  seo_description TEXT,
  seo_keywords    TEXT,
  status          TEXT NOT NULL DEFAULT 'draft',
  password_hash   TEXT,
  pinned          INTEGER NOT NULL DEFAULT 0,
  view_count      INTEGER NOT NULL DEFAULT 0,
  author_id       INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
)");
        } else {
            DB::conn()->exec("CREATE TABLE IF NOT EXISTS pages (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug            VARCHAR(40) NOT NULL,
  title           VARCHAR(200) NOT NULL,
  summary         VARCHAR(500) DEFAULT NULL,
  content         LONGTEXT,
  content_format  VARCHAR(16) NOT NULL DEFAULT 'markdown',
  custom_css      LONGTEXT,
  seo_title       VARCHAR(200) DEFAULT NULL,
  seo_description VARCHAR(500) DEFAULT NULL,
  seo_keywords    VARCHAR(500) DEFAULT NULL,
  status          VARCHAR(16) NOT NULL DEFAULT 'draft',
  password_hash   VARCHAR(255) DEFAULT NULL,
  pinned          TINYINT(1) NOT NULL DEFAULT 0,
  view_count      INT UNSIGNED NOT NULL DEFAULT 0,
  author_id       INT UNSIGNED NOT NULL DEFAULT 0,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        }

        // 老站升级：v1.9.0 的 pages 表没有 content_format，补上默认 markdown
        if ($driver === 'sqlite') {
            $hasFormat = false;
            foreach (DB::all('PRAGMA table_info(pages)') as $col) {
                if (($col['name'] ?? '') === 'content_format') { $hasFormat = true; break; }
            }
            if (!$hasFormat) {
                DB::conn()->exec("ALTER TABLE pages ADD COLUMN content_format TEXT NOT NULL DEFAULT 'markdown'");
            }
        } else {
            $hasFormat = DB::val("SHOW COLUMNS FROM pages LIKE 'content_format'");
            if (!$hasFormat) {
                DB::conn()->exec("ALTER TABLE pages ADD COLUMN content_format VARCHAR(16) NOT NULL DEFAULT 'markdown' AFTER content");
            }
        }
    } catch (Throwable $e) {
        app_log('ensure_pages_table failed: ' . $e->getMessage());
    }
}

/** 保留子域名（避免与主站既有入口冲突） */
function pages_reserved_slugs(): array
{
    return ['www', 'admin', 'api', 'mail', 'smtp', 'ftp', 'cdn', 'static', 'assets',
            'img', 'images', 'js', 'css', 'app', 'dev', 'test', 'staging', 'db',
            'ns', 'mx', 'root', 'git', 'cdnimg'];
}

/** 清洗并校验子域名标识，返回小写 slug；非法返回空串 */
function pages_clean_slug(string $v): string
{
    $slug = strtolower(preg_replace('/[^a-z0-9\-]/', '', $v));
    $slug = trim($slug, '-');
    if ($slug === '' || mb_strlen($slug, 'UTF-8') > 40) return '';
    if (!preg_match('/^[a-z0-9][a-z0-9\-]{0,38}[a-z0-9]$|^[a-z0-9]$/', $slug)) return '';
    if (in_array($slug, pages_reserved_slugs(), true)) return '';
    return $slug;
}

/** 主域名（后台配置，未配置时从当前 Host 推断末两段） */
function pages_root_domain(): string
{
    $v = strtolower(trim((string) Settings::get('pages.root_domain', ''), " \t\r\n."));
    if ($v !== '') return $v;
    $host = strtolower(trim(explode(':', (string) ($_SERVER['HTTP_HOST'] ?? 'localhost'))[0], '.'));
    $parts = explode('.', $host);
    if (count($parts) >= 2) return implode('.', array_slice($parts, -2));
    return $host;
}

/** 从 Host 中提取子域名；无子域名/非法/保留字返回 null */
function pages_subdomain_from_host(string $host, string $root): ?string
{
    $host = strtolower(trim(explode(':', $host)[0], '.'));
    $root = strtolower(trim($root, '.'));
    if ($root === '') return null;
    if ($host === $root) return null;
    $suffix = '.' . $root;
    if (substr($host, -strlen($suffix)) !== $suffix) return null;
    $sub = substr($host, 0, -strlen($suffix));
    if ($sub === '' || strpos($sub, '.') !== false) return null;
    if (!preg_match('/^[a-z0-9][a-z0-9\-]{0,38}[a-z0-9]$|^[a-z0-9]$/', $sub)) return null;
    if (in_array($sub, pages_reserved_slugs(), true)) return null;
    return $sub;
}

/** 行内 Markdown */
function pages_md_inline(string $t): string
{
    $t = preg_replace('/`([^`\n]+)`/', '<code>$1</code>', $t);
    $t = preg_replace('/\*\*([^*\n]+)\*\*/', '<strong>$1</strong>', $t);
    $t = preg_replace('/(^|[^*])\*([^*\n]+)\*/', '$1<em>$2</em>', $t);
    $t = preg_replace('/~~([^~\n]+)~~/', '<del>$1</del>', $t);
    $t = preg_replace('/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/', '<a href="$2" target="_blank" rel="noopener noreferrer nofollow">$1</a>', $t);
    return $t;
}

/**
 * Markdown -> 安全 HTML（与前端 js/api.js 的 md() 行为一致）
 * 支持：标题、粗斜体、删除线、行内代码、代码块、链接、有序/无序列表、引用、分割线、表格
 */
function pages_md_to_html(?string $src): string
{
    if (!$src) return '';
    $s = str_replace(["\r\n", "\r"], "\n", (string) $src);

    // 代码块先抽离，避免内部内容被 markdown 处理
    // 占位符用纯 ASCII 标记（不能用 \0：htmlspecialchars 会改写空字节导致还原失败）
    $codes = [];
    $s = preg_replace_callback('/```([\w+\-]*)\n?([\s\S]*?)```/', function ($m) use (&$codes) {
        $lang = $m[1] !== '' ? '<span class="code-lang">' . e($m[1]) . '</span>' : '';
        $codes[] = '<pre class="code-block">' . $lang . '<code>' . e(rtrim($m[2], "\n")) . '</code></pre>';
        return "\nNEBULACODEBLOCK_" . (count($codes) - 1) . "_END\n";
    }, $s);

    $s = e($s);
    $lines = explode("\n", $s);
    $out = [];
    $listType = null;
    $inQuote = false;

    $closeList = function () use (&$out, &$listType) {
        if ($listType) { $out[] = '</' . $listType . '>'; $listType = null; }
    };
    $closeQuote = function () use (&$out, &$inQuote) {
        if ($inQuote) { $out[] = '</blockquote>'; $inQuote = false; }
    };

    $n = count($lines);
    for ($i = 0; $i < $n; $i++) {
        $line = trim($lines[$i]);
        if ($line === '') { $closeList(); $closeQuote(); continue; }
        if (preg_match('/^NEBULACODEBLOCK_\d+_END$/', $line)) { $closeList(); $closeQuote(); $out[] = $line; continue; }

        // 表格
        if (strpos($line, '|') !== false && preg_match('/^\|?.+\|.+\|?$/', $line)
            && isset($lines[$i + 1]) && preg_match('/^\s*\|?[\s:\-]+\|[\s:\|-]*$/', $lines[$i + 1])) {
            $closeList(); $closeQuote();
            $cells = array_map('trim', explode('|', trim($line, '|')));
            $rows = [];
            $i += 2;
            while ($i < $n && strpos($lines[$i], '|') !== false && trim($lines[$i]) !== '') {
                $rows[] = array_map('trim', explode('|', trim(trim($lines[$i]), '|')));
                $i++;
            }
            $i--;
            $html = '<div class="md-table"><table><thead><tr>';
            foreach ($cells as $c) $html .= '<th>' . pages_md_inline($c) . '</th>';
            $html .= '</tr></thead><tbody>';
            foreach ($rows as $r) {
                $html .= '<tr>';
                foreach ($r as $c) $html .= '<td>' . pages_md_inline($c) . '</td>';
                $html .= '</tr>';
            }
            $html .= '</tbody></table></div>';
            $out[] = $html;
            continue;
        }

        if (preg_match('/^(---|\*\*\*|___)$/', $line)) { $closeList(); $closeQuote(); $out[] = '<hr>'; continue; }

        if (preg_match('/^(#{1,6})\s+(.*)$/', $line, $m)) {
            $closeList(); $closeQuote();
            $lv = min(strlen($m[1]) + 1, 6);
            $out[] = '<h' . $lv . '>' . pages_md_inline($m[2]) . '</h' . $lv . '>';
            continue;
        }

        if (preg_match('/^&gt;\s?/', $line)) {
            $closeList();
            if (!$inQuote) { $out[] = '<blockquote>'; $inQuote = true; }
            $out[] = '<p>' . pages_md_inline(preg_replace('/^&gt;\s?/', '', $line)) . '</p>';
            continue;
        }
        $closeQuote();

        if (preg_match('/^[-*+]\s+(.*)$/', $line, $m)) {
            if ($listType !== 'ul') { $closeList(); $out[] = '<ul>'; $listType = 'ul'; }
            $out[] = '<li>' . pages_md_inline($m[1]) . '</li>';
            continue;
        }
        if (preg_match('/^\d+[.)]\s+(.*)$/', $line, $m)) {
            if ($listType !== 'ol') { $closeList(); $out[] = '<ol>'; $listType = 'ol'; }
            $out[] = '<li>' . pages_md_inline($m[1]) . '</li>';
            continue;
        }
        $closeList();
        $out[] = '<p>' . pages_md_inline($line) . '</p>';
    }
    $closeList(); $closeQuote();

    $html = implode("\n", $out);
    return preg_replace_callback('/NEBULACODEBLOCK_(\d+)_END/', function ($m) use ($codes) {
        return $codes[(int) $m[1]] ?? '';
    }, $html);
}

/** 自定义 CSS 清洗：避免闭合 style 标签造成注入 */
function pages_clean_css(string $css): string
{
    $css = str_replace(["</style", "< /style", "</STYLE"], ['<\/style', '< \/style', '<\/STYLE'], $css);
    return mb_substr($css, 0, 50000, 'UTF-8');
}

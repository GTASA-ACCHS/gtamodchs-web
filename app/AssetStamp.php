<?php
/**
 * 静态资源指纹：给 css/js 引用打上内容版本号
 *
 * 为什么需要：浏览器和 CDN 都会缓存 .css/.js，且很多 CDN 的「静态资源」默认按
 * 扩展名长缓存，甚至不理会源站的 Cache-Control。唯一在所有缓存层都可靠的办法，
 * 是让内容变化时 **URL 跟着变** —— 也就是 ?v=<内容哈希>。
 *
 * 用法：
 *   php app/AssetStamp.php           # 直接改写文件
 *   php app/AssetStamp.php --dry-run # 只报告会改哪些文件
 *
 * 部署时由 deploy.php 自动调用，一般不需要手动跑。
 *
 * 行为：
 *   1. 先剥掉现有的 ?v=xxx（保证哈希只取决于真实内容，不会自我滚动）；
 *   2. 对 css/*.css、js/*.js、appearance.php 汇总内容算出 8 位哈希；
 *   3. 回写 HTML 里的 <link href> / <script src>，以及 JS 里本地模块的 import。
 *
 * 幂等：代码没变时重复运行不产生任何改动；只有真正改了 css/js 才会变号。
 */

// 放在 app/ 下（.htaccess 已禁止直接访问），既能被 deploy.php require，也能 CLI 跑
if (PHP_SAPI !== 'cli' && !defined('STAMP_ASSETS_ALLOW_WEB')) {
    http_response_code(403);
    exit('forbidden');
}

const STAMP_VER_RE = '/\?v=[0-9a-f]{4,16}/';

/** 去掉已有的版本号，得到"干净内容"用于计算哈希 */
function stamp_strip(string $s): string
{
    return preg_replace(STAMP_VER_RE, '', $s);
}

/** 按文件原本的行尾写回，避免整文件行尾翻转 */
function stamp_write(string $path, string $content): void
{
    $old = file_get_contents($path);
    $crlf = strpos($old, "\r\n") !== false;
    if ($crlf) $content = str_replace("\r\n", "\n", $content);
    if ($crlf) $content = str_replace("\n", "\r\n", $content);
    file_put_contents($path, $content);
}

/**
 * @return array{0:int,1:int,2:string} [改动文件数, 改动处数, 版本号]
 */
function stamp_assets(string $root, bool $dryRun = false, bool $verbose = false): array
{
    $root = rtrim($root, '/\\');

    // ---------- 1. 收集参与计算的文件 ----------
    $sources = [];
    foreach (glob($root . '/css/*.css') ?: [] as $f) $sources[] = $f;
    foreach (glob($root . '/js/*.js') ?: [] as $f) $sources[] = $f;
    if (is_file($root . '/appearance.php')) $sources[] = $root . '/appearance.php';
    sort($sources);

    // ---------- 2. 算版本号（基于剥掉版本号之后的内容） ----------
    $ctx = hash_init('md5');
    foreach ($sources as $f) {
        hash_update($ctx, basename($f) . ':' . hash('md5', stamp_strip((string) file_get_contents($f))) . ';');
    }
    $ver = substr(hash_final($ctx), 0, 8);

    // ---------- 3. 回写 HTML ----------
    $touchedFiles = 0;
    $touchedSpots = 0;
    $list = [];

    $htmlFiles = glob($root . '/*.html') ?: [];
    sort($htmlFiles);
    foreach ($htmlFiles as $f) {
        $src = (string) file_get_contents($f);
        $new = preg_replace(
            '/(href|src)="((?:css|js)\/[A-Za-z0-9_\-\/]+\.(?:css|js)|appearance\.php)(?:\?v=[0-9a-f]{4,16})?"/',
            '$1="$2?v=' . $ver . '"',
            $src,
            -1,
            $count
        );
        if ($new !== null && $count > 0 && $new !== $src) {
            if (!$dryRun) stamp_write($f, $new);
            $touchedFiles++;
            $touchedSpots += $count;
            $list[] = basename($f) . " ($count)";
        }
    }

    // ---------- 4. 回写 JS 里的本地模块 import ----------
    foreach (glob($root . '/js/*.js') ?: [] as $f) {
        $src = (string) file_get_contents($f);
        $new = $src;
        // import x from './a.js'  /  export ... from './a.js'
        $new = preg_replace(
            '/((?:from|import)\s*[\'"])(\.\.?\/[A-Za-z0-9_\-\/\.]+\.js)(?:\?v=[0-9a-f]{4,16})?([\'"])/',
            '$1$2?v=' . $ver . '$3',
            $new,
            -1,
            $c1
        );
        // import('./a.js')
        $new = preg_replace(
            '/(import\(\s*[\'"])(\.\.?\/[A-Za-z0-9_\-\/\.]+\.js)(?:\?v=[0-9a-f]{4,16})?([\'"]\s*\))/',
            '$1$2?v=' . $ver . '$3',
            $new,
            -1,
            $c2
        );
        // 运行时动态加载的本地第三方脚本（如 js/vendor/artplayer.js）
        $new = preg_replace(
            '/([\'"])(js\/vendor\/[A-Za-z0-9_\-\/\.]+\.js)(?:\?v=[0-9a-f]{4,16})?([\'"])/',
            '$1$2?v=' . $ver . '$3',
            $new,
            -1,
            $c3
        );
        $count = (int) $c1 + (int) $c2 + (int) $c3;
        if ($new !== null && $count > 0 && $new !== $src) {
            if (!$dryRun) stamp_write($f, $new);
            $touchedFiles++;
            $touchedSpots += $count;
            $list[] = basename($f) . " ($count)";
        }
    }

    if ($verbose) {
        foreach ($list as $l) echo '  · ' . $l . PHP_EOL;
    }

    return [$touchedFiles, $touchedSpots, $ver];
}

// ---------- 直接运行时 ----------
if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    $dryRun = in_array('--dry-run', $argv, true);
    $root = dirname(__DIR__);
    [$files, $spots, $ver] = stamp_assets($root, $dryRun, true);
    printf(
        "%s版本号 %s：%d 个文件、%d 处引用%s\n",
        $dryRun ? '[dry-run] ' : '',
        $ver,
        $files,
        $spots,
        $files === 0 ? '（已是最新，无需改动）' : ''
    );
}

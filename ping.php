<?php
/**
 * 极简诊断页（零依赖，不 require 任何项目文件）
 *
 * 用途：站点打不开、后台进不去、连 check.php 都白屏时，用它判断到底哪一层挂了。
 * 这个文件只有几十行普通 PHP，不加载配置、不连数据库，只要能出东西就说明 PHP 本身没坏。
 *
 * 访问：你的域名/ping.php
 * 用完请删除。
 */

header('Content-Type: text/plain; charset=utf-8');
header('Cache-Control: no-store');

echo "=== 基础环境 ===\n";
echo 'PHP 版本：' . PHP_VERSION . "\n";
echo 'PHP SAPI：' . PHP_SAPI . "\n";
echo '当前目录：' . __DIR__ . "\n";
echo '服务器时间：' . date('Y-m-d H:i:s') . "\n";
echo '时区：' . date_default_timezone_get() . "\n";

echo "\n=== 关键文件是否存在 ===\n";
$files = [
    'app/bootstrap.php',
    'app/controllers/AuthController.php',
    'app/controllers/ResourceController.php',
    'app/controllers/ForumController.php',
    'app/controllers/UserController.php',
    'app/controllers/AdminController.php',
    'app/controllers/SiteController.php',
    'app/controllers/InstallController.php',
    'app/controllers/ThemeController.php',
    'app/controllers/SettingsController.php',
    'app/controllers/UploadController.php',
    'app/controllers/DeployController.php',
    'app/controllers/FileController.php',
    'config/config.php',
    'storage/nebula.db',
    'api.php',
    'index.html',
    'admin.html',
    'js/admin.js',
    'js/ui.js',
    '.htaccess',
];
$missing = [];
foreach ($files as $f) {
    $exists = is_file(__DIR__ . '/' . $f);
    printf("%s %-42s %s\n", $exists ? '[有]' : '[缺]', $f, $exists ? '' : '  ← 缺这个会导致整站挂');
    if (!$exists) $missing[] = $f;
}

echo "\n=== 目录权限 ===\n";
foreach (['storage', 'storage/logs', 'storage/assets', 'uploads', 'uploads/files'] as $d) {
    $p = __DIR__ . '/' . $d;
    if (!is_dir($p)) {
        printf("[缺] %-20s 目录不存在\n", $d);
        continue;
    }
    printf("[%s] %-20s 可写=%s\n", is_writable($p) ? '可' : '只', $d, is_writable($p) ? '是' : '否');
}

echo "\n=== 依赖扩展 ===\n";
foreach (['pdo', 'pdo_sqlite', 'pdo_mysql', 'mbstring', 'json', 'curl', 'zip', 'openssl'] as $ext) {
    printf("%s %s\n", extension_loaded($ext) ? '[有]' : '[缺]', $ext);
}

echo "\n=== 文件修改时间（判断是否覆盖成功）===\n";
foreach (['app/bootstrap.php', 'api.php', 'js/admin.js'] as $f) {
    $p = __DIR__ . '/' . $f;
    if (is_file($p)) {
        printf("%-24s %s\n", $f, date('Y-m-d H:i:s', filemtime($p)));
    }
}

if ($missing) {
    echo "\n=== 结论 ===\n";
    echo "缺少 " . count($missing) . " 个关键文件，站点一定打不开。\n";
    echo "请把压缩包完整覆盖（app/ 与 js/ 整个目录替换），不要只传部分文件。\n";
} else {
    echo "\n=== 结论 ===\n";
    echo "文件齐全、环境正常。如果站点仍打不开，问题可能在：\n";
    echo "  1) .htaccess 规则被主机拒绝 → 临时把 .htaccess 改名为 htaccess.bak 再试\n";
    echo "  2) 数据库连不上 → 访问 check.php 或 salvage.php 看数据库状态\n";
    echo "  3) PHP 致命错误 → 见下方错误日志\n";
}

echo "\n=== 外网连通性（代码部署要用）===\n";
$targets = [
    'GitHub API'  => 'https://api.github.com/zen',
    'GitHub 下载' => 'https://codeload.github.com/octocat/Hello-World/zip/master',
    'Gitee'       => 'https://gitee.com',
];
if (!function_exists('curl_init')) {
    echo "（PHP 未启用 curl，无法检测）\n";
} else {
    foreach ($targets as $label => $url) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_NOBODY         => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 8,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_SSL_VERIFYPEER => false,
        ]);
        $t0 = microtime(true);
        curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err  = curl_error($ch);
        curl_close($ch);
        $ms = round((microtime(true) - $t0) * 1000);

        if ($code > 0 && $code < 500) {
            printf("[通] %-14s HTTP %d · %d ms\n", $label, $code, $ms);
        } else {
            printf("[不通] %-12s %s\n", $label, $err !== '' ? $err : ('HTTP ' . $code));
        }
    }
    echo "\n说明：GitHub 不通也正常（国内机房常见）。这种情况用 Gitee 做仓库或镜像即可。\n";
}

echo "\n=== 最近的 PHP 错误（如果有）===\n";
$logs = [
    __DIR__ . '/storage/logs/error.log',
    ini_get('error_log'),
    __DIR__ . '/error_log',
];
$shown = false;
foreach ($logs as $log) {
    if ($log && is_file($log) && is_readable($log)) {
        echo "--- {$log} ---\n";
        $lines = @file($log);
        if ($lines) {
            echo implode('', array_slice($lines, -20));
            $shown = true;
        }
    }
}
if (!$shown) echo "（没有可读的错误日志，或日志位置由主机接管）\n";

echo "\n=== 完 ===\n";

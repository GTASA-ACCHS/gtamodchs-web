<?php
/**
 * 代码部署入口（Webhook / 手动触发）
 *
 * 为什么单独一个文件、不 require 业务代码：
 * 部署最常见的故障就是"推上去一个语法错误，全站 500"。
 * 那时 app/bootstrap.php 已经加载不了，如果 deploy.php 还依赖它，就没有任何补救手段了。
 * 所以这里只读 config/config.php 里的数据库配置，直接用 PDO 取部署密钥，全程不碰 app/。
 *
 * 用法：
 *   POST/GET  deploy.php?key=<部署密钥>              触发一次部署
 *   GET       deploy.php?key=<密钥>&action=status    查看当前状态
 *   GET       deploy.php?key=<密钥>&action=rollback&id=<备份名>  回滚到某个备份
 */
declare(strict_types=1);

const DEPLOY_VERSION = '1.6.0';
const BACKUP_KEEP = 8;                     // 保留最近几次备份
const SKIP_PREFIX = ['config/', 'storage/', 'uploads/', '.git/', 'tools/', 'node_modules/'];

date_default_timezone_set('Asia/Shanghai');
$ROOT = __DIR__;
// config/config.php 开头有「未定义 ROOT 就 404」的守卫，这里必须先定义，
// 否则急救通道会被自己的配置文件挡在门外
if (!defined('ROOT')) define('ROOT', $ROOT);

/* ---------------- 基础输出 ---------------- */

/**
 * 后台直调模式用的结果载体。
 * deploy.php 正常通过 out() 输出 JSON 并 exit；被后台 include 时不能 exit，
 * 所以改成抛异常把状态码和数据交回调用方。
 */
class DeployInlineResult extends Exception
{
    public int $httpCode;
    public array $payload;

    public function __construct(int $code, array $data)
    {
        parent::__construct('deploy result');
        $this->httpCode = $code;
        $this->payload = $data;
    }
}

function out(int $code, $data): void
{
    if (defined('DEPLOY_INLINE')) {
        throw new DeployInlineResult($code, is_array($data) ? $data : ['result' => $data]);
    }

    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    exit;
}

/* ---------------- 读配置（不依赖 app/） ---------------- */
$cfgFile = $ROOT . '/config/config.php';
if (!is_file($cfgFile)) {
    out(503, ['ok' => false, 'error' => '站点尚未安装（缺少 config/config.php）']);
}
$cfg = require $cfgFile;

/* 直连数据库只为一件事：取部署密钥 */
function deploy_settings(array $cfg): array
{
    $out = [];
    try {
        $db = $cfg['db'] ?? [];
        $driver = $db['driver'] ?? 'sqlite';

        if ($driver === 'sqlite') {
            // 根目录部署时数据库就在本层 storage/ 下，用 __DIR__ 而不是 dirname(__DIR__)
            $pdo = new PDO('sqlite:' . ($db['path'] ?? __DIR__ . '/storage/nebula.db'));
        } else {
            $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=%s',
                $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306),
                $db['name'] ?? '', $db['charset'] ?? 'utf8mb4');
            $pdo = new PDO($dsn, $db['user'] ?? '', $db['pass'] ?? '');
        }
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        foreach ($pdo->query('SELECT skey, svalue FROM settings') as $r) {
            $out[$r['skey']] = (string) $r['svalue'];
        }
    } catch (Throwable $e) {
        // 取不到就走下面的"未配置"分支
    }
    return $out;
}

$settings = deploy_settings($cfg);
$secret = (string) ($settings['deploy.secret'] ?? '');

if ($secret === '') {
    out(403, [
        'ok'    => false,
        'error' => '尚未设置部署密钥。请到 后台 → 站点设置 → 存储 下方「代码部署」里生成一个。',
    ]);
}

$key = (string) ($_GET['key'] ?? $_POST['key'] ?? ($_SERVER['HTTP_X_DEPLOY_KEY'] ?? ''));
if ($key === '' || !hash_equals($secret, $key)) {
    out(403, ['ok' => false, 'error' => '部署密钥不正确']);
}

/* ---------------- 状态 ---------------- */
$stateFile = $ROOT . '/storage/deploy-state.json';
$state = is_file($stateFile) ? (json_decode((string) file_get_contents($stateFile), true) ?: []) : [];

$action = (string) ($_GET['action'] ?? 'deploy');

if ($action === 'status') {
    out(200, [
        'ok'         => true,
        'version'    => DEPLOY_VERSION,
        'last'       => $state['last'] ?? null,
        'history'    => array_slice($state['history'] ?? [], 0, 10),
        'backups'    => list_backups($ROOT),
        'git'        => is_dir($ROOT . '/.git') ? '存在（可 git pull）' : '无 .git 目录（走 zip 下载）',
        'can_exec'   => function_exists('exec') && !in_array('exec', array_map('trim', explode(',', (string) ini_get('disable_functions'))), true),
        'zip'        => class_exists('ZipArchive'),
    ]);
}

if ($action === 'rollback') {
    $id = basename((string) ($_GET['id'] ?? ''));
    if ($id === '') out(400, ['ok' => false, 'error' => '缺少备份名']);
    $dir = $ROOT . '/storage/deploy-backups/' . $id;
    if (!is_dir($dir)) out(404, ['ok' => false, 'error' => '备份不存在：' . $id]);

    $n = restore_from($ROOT, $dir);
    $msg = "已回滚到备份 {$id}（恢复 {$n} 个文件）";
    record($stateFile, $state, ['action' => 'rollback', 'backup' => $id, 'ok' => true, 'message' => $msg]);
    out(200, ['ok' => true, 'message' => $msg, 'restored' => $n]);
}

/* ---------------- 执行部署 ---------------- */
$repo = [
    'provider' => (string) ($settings['repo.provider'] ?? 'gitee'),
    'owner'    => trim((string) ($settings['repo.owner'] ?? '')),
    'name'     => trim((string) ($settings['repo.name'] ?? '')),
    'branch'   => trim((string) ($settings['repo.branch'] ?? 'main')) ?: 'main',
    'token'    => (string) ($settings['repo.token'] ?? ''),
];

if ($repo['owner'] === '' || $repo['name'] === '') {
    out(400, [
        'ok'    => false,
        'error' => '还没配置代码仓库。请到 后台 → 站点设置 → 代码部署 填写仓库地址。',
    ]);
}

// 1) 备份当前代码
$backupId = date('Ymd-His');
$backupDir = backup_code($ROOT, $backupId);
$backupOk = $backupDir !== null;

// 2) 取新代码
$result = null;
if (is_dir($ROOT . '/.git') && can_exec()) {
    $result = deploy_by_git($ROOT);
}
if ($result === null || !$result['ok']) {
    $zipResult = deploy_by_zip($ROOT, $repo);
    // git 失败时以 zip 结果为准，但保留 git 的错误信息便于排查
    if ($result !== null && !$zipResult['ok']) {
        $zipResult['error'] = 'git pull 失败：' . $result['error'] . '；zip 下载也失败：' . $zipResult['error'];
    }
    $result = $zipResult;
}

// 2.5) 给 css/js 引用打内容指纹：内容变了 URL 就变，浏览器与 CDN 的旧缓存自动失效
$assetVer = '';
if ($result['ok']) {
    try {
        require_once $ROOT . '/app/AssetStamp.php';
        [, , $assetVer] = stamp_assets($ROOT);
    } catch (Throwable $e) {
        // 打指纹失败不影响部署本身，只是用户可能需要强制刷新一次
        $assetVer = '';
        app_log('stamp assets failed: ' . $e->getMessage());
    }
}

// 3) 部署后自检，失败自动回滚
if ($result['ok']) {
    // 3.1 语法自检：纯 PHP 解析，不依赖 HTTP。
    //     主机的防火墙/安全策略常把站内自请求挡成 403，靠 HTTP 自检会误判成"站点挂了"，
    //     或者反过来放过一个语法错误——token_get_all 用 TOKEN_PARSE 解析能当场抓出 ParseError。
    $bad = lint_php_files($ROOT);
    if ($bad) {
        if ($backupOk) {
            restore_from($ROOT, $backupDir);
            $msg = '部署后语法自检失败（' . $bad[0] . '），已自动回滚到 ' . $backupId;
            record($stateFile, $state, ['action' => 'deploy', 'ok' => false, 'message' => $msg, 'files' => $result['files'] ?? 0]);
            out(500, ['ok' => false, 'error' => $msg, 'rolledBack' => true]);
        }
        $result['warn'] = '语法自检发现问题（' . $bad[0] . '），但没有可用备份，未回滚';
    }

    // 3.2 接口自检：连不上或返回异常才回滚；被安全策略拦截（401/403）时记警告并跳过
    if ($backupOk) {
        usleep(300000);
        $health = health_check($ROOT);
        if (!$health['ok']) {
            restore_from($ROOT, $backupDir);
            $msg = '部署后自检失败（' . $health['error'] . '），已自动回滚到 ' . $backupId;
            record($stateFile, $state, ['action' => 'deploy', 'ok' => false, 'message' => $msg, 'files' => $result['files'] ?? 0]);
            out(500, ['ok' => false, 'error' => $msg, 'rolledBack' => true]);
        }
        if (!empty($health['skipped']) && $health['error'] !== '') {
            $result['warn'] = trim(($result['warn'] ?? '') . ' ' . $health['error']);
        }
    }
}

$msg = $result['ok']
    ? '部署成功' . (isset($result['files']) ? "，更新 {$result['files']} 个文件" : '')
      . ($assetVer !== '' ? "，资源版本 {$assetVer}" : '')
    : '部署失败：' . ($result['error'] ?? '未知错误');

if (!empty($result['warn'])) {
    $msg .= '（' . $result['warn'] . '）';
}

record($stateFile, $state, [
    'action'  => 'deploy',
    'ok'      => (bool) $result['ok'],
    'message' => $msg,
    'files'   => $result['files'] ?? 0,
    'method'  => $result['method'] ?? '',
    'backup'  => $backupOk ? $backupId : null,
]);

out($result['ok'] ? 200 : 500, [
    'ok'      => (bool) $result['ok'],
    'message' => $msg,
    'warn'    => $result['warn'] ?? '',
    'method'  => $result['method'] ?? '',
    'files'   => $result['files'] ?? 0,
    'backup'  => $backupOk ? $backupId : null,
]);

/* ============================================================
   具体实现
   ============================================================ */

function can_exec(): bool
{
    if (!function_exists('exec')) return false;
    $disabled = array_map('trim', explode(',', (string) ini_get('disable_functions')));
    return !in_array('exec', $disabled, true);
}

/** 部署时跳过这些前缀，避免覆盖数据库配置、用户文件与历史备份 */
function should_deploy(string $rel): bool
{
    $rel = ltrim($rel, '/');
    if ($rel === '') return false;
    foreach (SKIP_PREFIX as $p) {
        if (str_starts_with($rel, $p)) return false;
    }
    // 顺手挡掉危险文件名
    if (preg_match('#(^|/)\.\.(/|$)#', $rel)) return false;
    return true;
}

/** 把当前代码复制一份（排除大目录） */
function backup_code(string $root, string $id): ?string
{
    $dir = $root . '/storage/deploy-backups/' . $id;
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) return null;

    $skip = ['config', 'storage', 'uploads', 'storage/deploy-backups', '.git', 'tools', 'node_modules'];
    $it = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::SELF_FIRST
    );

    $n = 0;
    foreach ($it as $f) {
        $rel = ltrim(str_replace('\\', '/', substr($f->getPathname(), strlen($root))), '/');
        foreach ($skip as $s) {
            if ($rel === $s || str_starts_with($rel, $s . '/')) continue 2;
        }
        // 只备份"代码 + 静态资源"，别把数据库副本和上传文件也拷进去。
        // 图片 / 字体必须在内：背景包、主题图标都是 webp/png，漏了就回滚不回去。
        if ($f->isFile()) {
            $ext = strtolower(pathinfo($rel, PATHINFO_EXTENSION));
            if (!in_array($ext, [
                'php', 'html', 'htm', 'js', 'css', 'json', 'md', 'txt', 'svg', 'htaccess',
                'webp', 'png', 'jpg', 'jpeg', 'gif', 'ico', 'avif',
                'woff', 'woff2', 'ttf', 'otf', 'map',
            ], true)) continue;
            $dest = $dir . '/' . $rel;
            @mkdir(dirname($dest), 0755, true);
            @copy($f->getPathname(), $dest);
            $n++;
        }
    }

    // 清理旧备份
    $all = glob($root . '/storage/deploy-backups/*', GLOB_ONLYDIR) ?: [];
    sort($all);
    while (count($all) > BACKUP_KEEP) {
        $old = array_shift($all);
        rrmdir($old);
    }

    return $n > 0 ? $dir : null;
}

function rrmdir(string $dir): void
{
    if (!is_dir($dir)) return;
    foreach (scandir($dir) ?: [] as $f) {
        if ($f === '.' || $f === '..') continue;
        $p = $dir . '/' . $f;
        is_dir($p) ? rrmdir($p) : @unlink($p);
    }
    @rmdir($dir);
}

function list_backups(string $root): array
{
    $out = [];
    foreach (glob($root . '/storage/deploy-backups/*', GLOB_ONLYDIR) ?: [] as $d) {
        $out[] = basename($d);
    }
    rsort($out);
    return array_slice($out, 0, BACKUP_KEEP);
}

function restore_from(string $root, string $backupDir): int
{
    $n = 0;
    $it = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($backupDir, FilesystemIterator::SKIP_DOTS)
    );
    foreach ($it as $f) {
        if (!$f->isFile()) continue;
        $rel = ltrim(str_replace('\\', '/', substr($f->getPathname(), strlen($backupDir))), '/');
        if (!should_deploy($rel)) continue;
        $dest = $root . '/' . $rel;
        @mkdir(dirname($dest), 0755, true);
        if (@copy($f->getPathname(), $dest)) $n++;
    }
    return $n;
}

/** 用 git pull 更新（服务器有 .git 且能执行命令时） */
function deploy_by_git(string $root): array
{
    // 上一次部署会给 css/js 引用打内容指纹（改写 html/js），工作区因此变脏；
    // 部署目标以仓库为准，先丢弃这些本地改动，否则 git pull 会因冲突失败。
    // 只影响被跟踪的文件，config/config.php、uploads/ 都是忽略项，不会被碰。
    exec('git -C ' . escapeshellarg($root) . ' checkout -- . 2>&1', $ignored, $ignoredCode);

    exec('git -C ' . escapeshellarg($root) . ' pull 2>&1', $out, $code);
    $text = trim(implode("\n", $out));
    return [
        'ok'     => $code === 0,
        'method' => 'git',
        'error'  => $code === 0 ? '' : ($text ?: 'git pull 返回 ' . $code),
        'log'    => $text,
    ];
}

/** 下载仓库压缩包并覆盖（虚拟主机最通用，不依赖 git） */
function deploy_by_zip(string $root, array $repo): array
{
    if (!class_exists('ZipArchive')) {
        return ['ok' => false, 'method' => 'zip', 'error' => '服务器未启用 ZipArchive，无法解压'];
    }

    $branch = rawurlencode($repo['branch']);
    if ($repo['provider'] === 'github') {
        $url = "https://api.github.com/repos/{$repo['owner']}/{$repo['name']}/zipball/{$branch}";
        $headers = ['User-Agent: nebula-deploy'];
    } else {
        $url = "https://gitee.com/{$repo['owner']}/{$repo['name']}/repository/archive/{$branch}.zip";
        $headers = [];
    }
    if ($repo['token'] !== '') {
        $headers[] = 'Authorization: Bearer ' . $repo['token'];
    }

    $tmp = $root . '/storage/tmp/deploy-' . bin2hex(random_bytes(4)) . '.zip';
    @mkdir(dirname($tmp), 0755, true);

    $fp = @fopen($tmp, 'wb');
    if (!$fp) return ['ok' => false, 'method' => 'zip', 'error' => '临时目录不可写'];

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_FILE           => $fp,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_TIMEOUT        => 120,
        CURLOPT_HTTPHEADER     => $headers,
    ]);
    $okCurl = curl_exec($ch);
    $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr = curl_error($ch);
    curl_close($ch);
    fclose($fp);

    if (!$okCurl || $httpCode >= 400) {
        @unlink($tmp);
        $hint = $httpCode === 404
            ? '仓库或分支不存在（私有仓库要填 AccessToken）'
            : ($httpCode === 401 || $httpCode === 403 ? 'Token 无效或无权限' : ($curlErr ?: 'HTTP ' . $httpCode));
        return ['ok' => false, 'method' => 'zip', 'error' => $hint];
    }

    $zip = new ZipArchive();
    if ($zip->open($tmp) !== true) {
        @unlink($tmp);
        return ['ok' => false, 'method' => 'zip', 'error' => '压缩包无法打开'];
    }

    $n = 0;
    $failed = [];
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $name = $zip->getNameIndex($i);
        if ($name === false || str_ends_with($name, '/')) continue;
        // 压缩包第一层是仓库名，剥掉
        $rel = preg_replace('#^[^/]+/#', '', str_replace('\\', '/', $name));
        if ($rel === null || !should_deploy($rel)) continue;

        $stream = $zip->getStream($name);
        if (!$stream) { $failed[] = $rel; continue; }
        $content = stream_get_contents($stream);
        fclose($stream);

        $dest = $root . '/' . $rel;
        @mkdir(dirname($dest), 0755, true);
        if (@file_put_contents($dest, $content) === false) {
            $failed[] = $rel;
        } else {
            $n++;
        }
    }
    $zip->close();
    @unlink($tmp);

    if ($n === 0) {
        return ['ok' => false, 'method' => 'zip', 'error' => '压缩包里没有可部署的文件'];
    }
    if ($failed) {
        return ['ok' => true, 'method' => 'zip', 'files' => $n, 'error' => '部分文件写入失败：' . implode(', ', array_slice($failed, 0, 5))];
    }
    return ['ok' => true, 'method' => 'zip', 'files' => $n];
}

/** 逐个解析 php 文件，返回语法错误列表（不执行、不发请求） */
function lint_php_files(string $root): array
{
    $bad = [];
    $skip = ['config/', 'storage/', 'uploads/', '.git/', 'tools/', 'node_modules/'];
    $it = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS)
    );
    foreach ($it as $f) {
        if (!$f->isFile()) continue;
        $rel = ltrim(str_replace('\\', '/', substr($f->getPathname(), strlen($root))), '/');
        foreach ($skip as $s) {
            if (str_starts_with($rel, $s)) continue 2;
        }
        if (strtolower(pathinfo($rel, PATHINFO_EXTENSION)) !== 'php') continue;

        $code = @file_get_contents($f->getPathname());
        if ($code === false) continue;
        try {
            token_get_all($code, TOKEN_PARSE);       // 语法有问题会抛 ParseError
        } catch (ParseError $e) {
            $bad[] = $rel . ' 第 ' . $e->getLine() . ' 行：' . $e->getMessage();
        } catch (Throwable $e) {
            $bad[] = $rel . '：' . $e->getMessage();
        }
    }
    return $bad;
}

/** 部署后自检：能正常返回站点信息才算成功 */
function health_check(string $root): array
{
    // 后台直调时没有独立的 Web 请求上下文，拼出来的自检 URL 会指向 api.php 自己，
    // 而且有些主机连站内自请求都拦（正是 403 的来源）。语法自检已经覆盖"推错代码"这个风险，
    // 所以直调模式跳过 HTTP 自检，只在结果里记一句。
    if (defined('DEPLOY_INLINE')) {
        // 直调模式的跳过是正常行为，不算警告：不填 error，免得成功提示后面挂个括号
        return ['ok' => true, 'skipped' => true, 'error' => ''];
    }

    $scheme = (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off') ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    $dir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
    $url = $scheme . '://' . $host . $dir . '/api.php?p=site/meta';

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 15,
        // 不少主机 / CDN 的防火墙会拦掉 curl 默认 UA，伪装成浏览器才放行
        CURLOPT_USERAGENT      => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
                                . '(KHTML, like Gecko) Chrome/122.0 Safari/537.36',
        CURLOPT_HTTPHEADER     => ['Accept: application/json, text/plain, */*', 'Cache-Control: no-cache'],
    ]);
    $body = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($body === false) return ['ok' => false, 'error' => '无法访问站点接口'];
    if ($code === 401 || $code === 403) {
        // 自检请求被主机安全策略挡下：这事和代码有没有坏无关，不能据此回滚
        return ['ok' => true, 'skipped' => true, 'error' => '部署后接口自检被主机拦截（HTTP ' . $code . '），已跳过；请手动打开首页确认'];
    }
    if ($code >= 500) return ['ok' => false, 'error' => '接口返回 ' . $code];
    if (!str_contains((string) $body, '"name"')) return ['ok' => false, 'error' => '接口返回内容异常'];
    return ['ok' => true];
}

function record(string $file, array &$state, array $entry): void
{
    $entry['at'] = date('Y-m-d H:i:s');
    $entry['ip'] = $_SERVER['REMOTE_ADDR'] ?? '';
    $state['last'] = $entry;
    $state['history'] = array_slice(array_merge([$entry], $state['history'] ?? []), 0, 20);
    @file_put_contents($file, json_encode($state, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
}

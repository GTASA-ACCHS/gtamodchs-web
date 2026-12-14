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

const DEPLOY_VERSION = '1.7.0';
const BACKUP_KEEP = 8;                     // 保留最近几次备份
const PROGRESS_MAX = 524288;               // 进度日志上限 512KB，超了自动截断（正常一次部署约 4~30KB）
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

/* ---------------- 并发锁 ----------------
 * Webhook 自动部署和后台「立即部署」有可能撞在一起（推完代码马上点按钮）。
 * 两边同时覆盖文件 + 同时回滚会把站点搞成半新半旧，所以一次只放一个进来。
 * 锁跟着进程释放：正常跑完、超时被杀、PHP 崩溃都会自动解开，不会留下死锁。
 */
$lock = deploy_lock();
if ($lock === null) {
    out(409, [
        'ok'    => false,
        'error' => '另一个部署正在进行（或 storage/ 不可写），等它跑完再试',
    ]);
}

if ($action === 'rollback') {
    $id = basename((string) ($_GET['id'] ?? ''));
    if ($id === '') out(400, ['ok' => false, 'error' => '缺少备份名']);
    $dir = $ROOT . '/storage/deploy-backups/' . $id;
    if (!is_dir($dir)) out(404, ['ok' => false, 'error' => '备份不存在：' . $id]);

    dlog_reset(['action' => 'rollback', 'via' => defined('DEPLOY_INLINE') ? '后台直调' : 'HTTP']);
    dlog('开始回滚到备份 ' . $id, 'step', 5);
    [$bn, $bs] = dir_stats($dir);
    dlog('备份内容：' . $bn . ' 个文件 / ' . fmt_bytes($bs), 'info', 15);

    $t0 = microtime(true);
    $n = restore_from($ROOT, $dir);
    $msg = "已回滚到备份 {$id}（恢复 {$n} 个文件）";

    dlog('恢复完成：' . $n . ' 个文件，用时 ' . dur($t0), 'ok', 90);
    if ($n < $bn) {
        dlog('有 ' . ($bn - $n) . ' 个文件未恢复（属于 config/ storage/ uploads/ 等跳过目录，或写入失败）', 'warn', 95);
    }
    dlog_finish('✔ ' . $msg, true);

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

dlog_reset([
    'action' => 'deploy',
    'via'    => defined('DEPLOY_INLINE') ? '后台直调' : 'HTTP',
    'ip'     => (string) ($_SERVER['REMOTE_ADDR'] ?? ''),
]);

if ($repo['owner'] === '' || $repo['name'] === '') {
    dlog_finish('部署中止：还没配置代码仓库', false, 0);
    out(400, [
        'ok'    => false,
        'error' => '还没配置代码仓库。请到 后台 → 站点设置 → 代码部署 填写仓库地址。',
    ]);
}

$tStart = microtime(true);

dlog('开始部署', 'step', 2);
dlog('运行方式：' . (defined('DEPLOY_INLINE')
        ? '后台进程内直调（不发 HTTP 请求，因此不受主机防火墙影响）'
        : 'HTTP 请求（Webhook / 手动访问）'), 'info', 3);
dlog('PHP ' . PHP_VERSION . ' · ' . PHP_SAPI . ' · 站点目录 ' . $ROOT, 'info', 3);
dlog('限制：执行 ' . ((int) ini_get('max_execution_time') === 0 ? '不限' : ini_get('max_execution_time') . ' 秒')
    . ' · 内存 ' . ini_get('memory_limit'), 'info', 4);
dlog('仓库：' . $repo['provider'] . ' ' . $repo['owner'] . '/' . $repo['name'] . ' @ ' . $repo['branch']
    . ($repo['token'] !== '' ? '（带访问令牌）' : '（公开仓库，无令牌）'), 'info', 5);
dlog('环境：' . (is_dir($ROOT . '/.git') ? '有 .git' : '无 .git')
    . ' · ' . (can_exec() ? '可执行命令' : '命令执行被禁用')
    . ' · ' . (class_exists('ZipArchive') ? 'ZipArchive 可用' : '缺 ZipArchive'), 'info', 6);

// 1) 备份当前代码
dlog('① 备份当前代码到 storage/deploy-backups/', 'step', 8);
$backupId = date('Ymd-His');
$tBk = microtime(true);
$backupDir = backup_code($ROOT, $backupId);
$backupOk = $backupDir !== null;
if ($backupOk) {
    [$bn, $bs] = dir_stats($backupDir);
    dlog(sprintf('备份完成：%s（%d 个文件 / %s，用时 %s）', $backupId, $bn, fmt_bytes($bs), dur($tBk)), 'ok', 20);
} else {
    dlog('备份失败：storage/deploy-backups 不可写 —— 本次部署无法自动回滚', 'error', 20);
}

// 2) 取新代码
dlog('② 获取新代码', 'step', 22);
$result = null;
if (is_dir($ROOT . '/.git') && can_exec()) {
    dlog('检测到 .git 且可执行命令，先试 git pull', 'info', 24);
    $result = deploy_by_git($ROOT);
    if ($result['ok']) {
        dlog('git pull 成功', 'ok', 55);
    } else {
        dlog('git 失败：' . $result['error'] . ' → 改用压缩包下载', 'warn', 25);
    }
} else {
    dlog(is_dir($ROOT . '/.git')
        ? '命令执行被禁用，跳过 git'
        : '没有 .git 目录，跳过 git（虚拟主机的常规情况）', 'info', 24);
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
    dlog('③ 给 css/js 引用打内容指纹（内容变 → URL 变，绕开浏览器与 CDN 缓存）', 'step', 72);
    $tStamp = microtime(true);
    try {
        // AssetStamp 默认拒绝网页访问（防止有人直接请求它改写 html）。
        // 但部署本来就是网页请求（Webhook / 后台按钮），不放行的话它会
        // http_response_code(403) + exit('forbidden')，整个部署就死在这一步，
        // 前端只看到「请求失败 (403)」—— 文件其实已经覆盖了，自检、回滚、记录全没跑。
        // 这里已经过了部署密钥校验，明确放行。
        if (!defined('STAMP_ASSETS_ALLOW_WEB')) define('STAMP_ASSETS_ALLOW_WEB', true);
        require_once $ROOT . '/app/AssetStamp.php';
        [$stFiles, $stSpots, $assetVer] = stamp_assets($ROOT);
        dlog(sprintf('指纹完成：资源版本 %s，改写 %d 个文件 / %d 处引用（%s）',
            $assetVer, (int) $stFiles, (int) $stSpots, dur($tStamp)), 'ok', 78);
    } catch (Throwable $e) {
        // 打指纹失败不影响部署本身，只是用户可能需要强制刷新一次
        $assetVer = '';
        dlog('打指纹失败（不影响部署，用户可能需要强制刷新一次）：' . $e->getMessage(), 'warn', 78);
        app_log('stamp assets failed: ' . $e->getMessage());
    }
}

// 3) 部署后自检，失败自动回滚
if ($result['ok']) {
    // 3.1 语法自检：纯 PHP 解析，不依赖 HTTP。
    //     主机的防火墙/安全策略常把站内自请求挡成 403，靠 HTTP 自检会误判成"站点挂了"，
    //     或者反过来放过一个语法错误——token_get_all 用 TOKEN_PARSE 解析能当场抓出 ParseError。
    dlog('④ 语法自检：用 PHP 自身解析器逐个检查，不依赖任何网络请求', 'step', 82);
    $tLint = microtime(true);
    $scanned = 0;
    $bad = lint_php_files($ROOT, $scanned);
    if ($bad) {
        foreach (array_slice($bad, 0, 5) as $one) dlog('语法错误：' . $one, 'error');
        if (count($bad) > 5) dlog('还有 ' . (count($bad) - 5) . ' 处语法错误未列出', 'error');
        if ($backupOk) {
            dlog('发现 ' . count($bad) . ' 处语法错误，立即回滚到 ' . $backupId, 'warn', 86);
            $tn = restore_from($ROOT, $backupDir);
            $msg = '部署后语法自检失败（' . $bad[0] . '），已自动回滚到 ' . $backupId;
            dlog('回滚完成：恢复 ' . $tn . ' 个文件', 'warn', 96);
            dlog_finish('✘ ' . $msg, false);
            record($stateFile, $state, ['action' => 'deploy', 'ok' => false, 'message' => $msg, 'files' => $result['files'] ?? 0]);
            out(500, ['ok' => false, 'error' => $msg, 'rolledBack' => true]);
        }
        $result['warn'] = '语法自检发现问题（' . $bad[0] . '），但没有可用备份，未回滚';
        dlog('语法自检发现问题，但没有可用备份，未回滚', 'error', 86);
    } else {
        dlog('语法自检通过：扫描 ' . $scanned . ' 个 PHP 文件，0 错误（' . dur($tLint) . '）', 'ok', 88);
    }

    // 3.2 接口自检：连不上或返回异常才回滚；被安全策略拦截（401/403）时记警告并跳过
    if ($backupOk) {
        dlog('⑤ 接口自检：请求一次 api.php?p=site/meta，确认站点能正常返回', 'step', 91);
        if (defined('DEPLOY_INLINE')) {
            dlog('后台直调模式没有独立的请求上下文，跳过这一步（语法自检已经覆盖推错代码的风险）', 'info', 93);
        }
        usleep(300000);
        $health = health_check($ROOT);
        if (!$health['ok']) {
            dlog('接口自检失败：' . $health['error'] . '，自动回滚', 'error', 94);
            $tn = restore_from($ROOT, $backupDir);
            $msg = '部署后自检失败（' . $health['error'] . '），已自动回滚到 ' . $backupId;
            dlog('回滚完成：恢复 ' . $tn . ' 个文件', 'warn', 96);
            dlog_finish('✘ ' . $msg, false);
            record($stateFile, $state, ['action' => 'deploy', 'ok' => false, 'message' => $msg, 'files' => $result['files'] ?? 0]);
            out(500, ['ok' => false, 'error' => $msg, 'rolledBack' => true]);
        }
        if (!empty($health['skipped'])) {
            if ($health['error'] !== '') dlog('接口自检被跳过：' . $health['error'], 'warn', 96);
        } else {
            dlog('接口自检通过：站点返回正常', 'ok', 96);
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

$total = round(microtime(true) - $tStart, 1);
dlog_finish(($result['ok'] ? '✔ ' : '✘ ') . $msg . '，总耗时 ' . $total . ' 秒', (bool) $result['ok']);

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
    'elapsed' => $total,
]);

/* ============================================================
   具体实现
   ============================================================ */

/* ---------------- 实时进度日志 ----------------
 * 后台「部署中」面板不会等这一个请求返回（部署要十几秒到一分钟，中途还可能是 502），
 * 而是每 0.4 秒读一次进度文件。所以每走一步就追加一行 JSON，谁都能边跑边看。
 *
 * 一行一条记录，字段：t 时钟、ms 距开始毫秒、level、pct 进度百分比、msg 文案。
 * level 取值：start / step / info / ok / warn / error / done
 */
function dlog_path(): string
{
    return ROOT . '/storage/deploy-progress.log';
}

/** 开新一轮：清空上一次的日志，记下起始信息 */
function dlog_reset(array $meta = []): void
{
    $GLOBALS['__dlog_t0']   = microtime(true);
    $GLOBALS['__dlog_pct']  = 0;
    $GLOBALS['__dlog_done'] = false;

    // 万一进程被主机强杀（超时、OOM），日志永远等不到 done —— 补一条，面板才不会一直转圈
    static $hooked = false;
    if (!$hooked) {
        $hooked = true;
        register_shutdown_function(static function (): void {
            if (!empty($GLOBALS['__dlog_done'])) return;
            $err = error_get_last();
            $why = $err && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)
                ? $err['message'] . '（' . basename((string) $err['file']) . ':' . $err['line'] . '）'
                : '进程结束但没有走到收尾 —— 通常是超出了 PHP 执行时限，或被主机终止';
            dlog('部署意外中断：' . $why, 'error');
            $GLOBALS['__dlog_done'] = true;
        });
    }

    @file_put_contents(dlog_path(), json_encode([
        't'     => date('H:i:s'),
        'ms'    => 0,
        'level' => 'start',
        'pct'   => 0,
        'epoch' => time(),
        'msg'   => '—— 开始 ——',
    ] + $meta, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n");
}

function dlog(string $msg, string $level = 'info', ?int $pct = null, array $extra = []): void
{
    if (!isset($GLOBALS['__dlog_t0'])) $GLOBALS['__dlog_t0'] = microtime(true);
    if ($pct !== null) $GLOBALS['__dlog_pct'] = max(0, min(100, $pct));

    $path = dlog_path();
    // 极端情况下日志被写爆（循环刷屏），直接截断重来，别把磁盘写满
    if (is_file($path) && (int) @filesize($path) > PROGRESS_MAX) {
        @file_put_contents($path, '');
    }
    @file_put_contents($path, json_encode([
        't'     => date('H:i:s'),
        'ms'    => (int) round((microtime(true) - $GLOBALS['__dlog_t0']) * 1000),
        'level' => $level,
        'pct'   => (int) ($GLOBALS['__dlog_pct'] ?? 0),
        'msg'   => $msg,
    ] + $extra, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n", FILE_APPEND);
}

/** 收尾一条：面板据此判断「跑完了」，并显示成功 / 失败 */
function dlog_finish(string $msg, bool $ok, ?int $pct = null): void
{
    dlog($msg, 'done', $pct ?? 100, ['ok' => $ok]);
    $GLOBALS['__dlog_done'] = true;
}

/* ---------------- 并发锁 ---------------- */

/** @return resource|null 拿到返回句柄（保持引用到进程结束），拿不到返回 null */
function deploy_lock()
{
    $f = @fopen(ROOT . '/storage/deploy.lock', 'c');
    if (!$f) return null;
    if (!@flock($f, LOCK_EX | LOCK_NB)) {
        fclose($f);
        return null;
    }
    return $f;
}

/* ---------------- 小工具 ---------------- */

/** 目录里有多少文件、共多大（备份、回滚时用来核对数量） */
function dir_stats(string $dir): array
{
    $n = 0;
    $bytes = 0;
    if (!is_dir($dir)) return [0, 0];
    $it = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS)
    );
    foreach ($it as $f) {
        if (!$f->isFile()) continue;
        $n++;
        $bytes += (int) $f->getSize();
    }
    return [$n, $bytes];
}

function fmt_bytes(int $b): string
{
    if ($b < 1024) return $b . ' B';
    if ($b < 1048576) return round($b / 1024, 1) . ' KB';
    return round($b / 1048576, 2) . ' MB';
}

/** 从某个 microtime(true) 算起过了多久 */
function dur(float $t0): string
{
    return round(microtime(true) - $t0, 1) . ' 秒';
}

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

    $t0 = microtime(true);
    exec('git -C ' . escapeshellarg($root) . ' pull 2>&1', $out, $code);
    $text = trim(implode("\n", $out));

    if ($text !== '') {
        $lines = preg_split('/\r?\n/', $text) ?: [];
        foreach (array_slice($lines, 0, 15) as $ln) {
            $ln = trim($ln);
            if ($ln !== '') dlog('git › ' . $ln, $code === 0 ? 'info' : 'warn', 40);
        }
        if (count($lines) > 15) dlog('git › …（还有 ' . (count($lines) - 15) . ' 行未显示）', 'info', 50);
    } else {
        dlog('git pull 没有输出（可能已是最新版本）', 'info', 48);
    }

    return [
        'ok'     => $code === 0,
        'method' => 'git',
        'error'  => $code === 0 ? '' : ($text ?: 'git pull 返回 ' . $code),
        'log'    => $text,
        'time'   => dur($t0),
    ];
}

/** 下载仓库压缩包并覆盖（虚拟主机最通用，不依赖 git） */
function deploy_by_zip(string $root, array $repo): array
{
    if (!class_exists('ZipArchive')) {
        dlog('无法继续：服务器没启用 ZipArchive（PHP 的 zip 扩展），解不开代码包', 'error', 30);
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
    if (!$fp) {
        dlog('临时目录 storage/tmp 不可写，无法保存下载的代码包', 'error', 30);
        return ['ok' => false, 'method' => 'zip', 'error' => '临时目录不可写'];
    }

    dlog('下载代码包：' . $url, 'info', 26);

    $t0 = microtime(true);
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_FILE           => $fp,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_TIMEOUT        => 120,
        CURLOPT_HTTPHEADER     => $headers,
        // 边下边记进度：面板上能看到百分比在动，卡住时也能立刻看出是卡在哪一步
        CURLOPT_NOPROGRESS       => false,
        CURLOPT_XFERINFOFUNCTION => static function ($ch, int $dlTotal, int $dlNow): int {
            static $lastAt = 0.0, $lastPct = -1;
            $now = microtime(true);
            if ($lastAt <= 0.0) $lastAt = $now;             // 首次回调不判定"卡住"

            // 服务器没给 Content-Length（GitHub 的 zipball 就是 chunked），算不出百分比，
            // 就报已收到的量 —— 至少能看出在动、动了多少。
            if ($dlTotal <= 0) {
                if ($now - $lastAt >= 1.5) {
                    $lastAt = $now;
                    dlog('已下载 ' . fmt_bytes($dlNow) . '（服务器未给总大小）', 'info', 30);
                }
                return 0;
            }

            $pct  = (int) floor($dlNow * 100 / $dlTotal);
            $done = $dlNow >= $dlTotal;

            if ($pct === $lastPct && $done) return 0;              // 100% 只记一次
            if ($pct === $lastPct) {
                // 卡在同一个百分比：每 5 秒说一句，免得面板看起来像死掉
                $idle = $now - $lastAt;
                if ($idle >= 5) {
                    $lastAt = $now;
                    dlog('下载没有新数据（已等待 ' . (int) round($idle) . ' 秒，已收到 ' . fmt_bytes($dlNow) . '），'
                        . '可能在等服务器响应', 'warn', 26 + (int) round($pct * 0.28));
                }
                return 0;
            }

            $jump = $lastPct < 0 || intdiv($pct, 10) !== intdiv($lastPct, 10);
            if (!$jump && $now - $lastAt < 1.5) return 0;

            $lastAt = $now;
            $lastPct = $pct;
            dlog(sprintf('下载中 %d%%（%s / %s）', $pct, fmt_bytes($dlNow), fmt_bytes($dlTotal)),
                'info', 26 + (int) round($pct * 0.28));            // 26% → 54%
            return 0;
        },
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
        // 这条是自有代码里的历史语义：HTTP 层错误一律走 hint，别让 curl 的 "HTTP 000" 盖掉
        dlog('下载失败：' . $hint . ($curlErr !== '' ? '（' . $curlErr . '）' : ''), 'error', 30);
        if (str_contains($curlErr, 'certificate')) {
            dlog('提示：这是 PHP 的 CA 证书问题，在 php.ini 里设置 openssl.cafile 指向 cacert.pem 即可（不要关掉证书校验）', 'warn');
        }
        return ['ok' => false, 'method' => 'zip', 'error' => $hint];
    }

    $size = (int) @filesize($tmp);
    dlog(sprintf('下载完成：%s，用时 %s', fmt_bytes($size), dur($t0)), 'ok', 55);

    $zip = new ZipArchive();
    if ($zip->open($tmp) !== true) {
        @unlink($tmp);
        dlog('代码包打不开（可能是下载不完整，或不是 zip 格式）', 'error', 56);
        return ['ok' => false, 'method' => 'zip', 'error' => '压缩包无法打开'];
    }

    $totalEntries = (int) $zip->numFiles;
    dlog('代码包内 ' . $totalEntries . ' 个条目，解压并覆盖…', 'info', 58);

    $n = 0;
    $failed = [];
    $skipped = [];
    $byExt = [];
    $tZip = microtime(true);
    for ($i = 0; $i < $totalEntries; $i++) {
        $name = $zip->getNameIndex($i);
        if ($name === false || str_ends_with($name, '/')) continue;
        // 压缩包第一层是仓库名，剥掉
        $rel = preg_replace('#^[^/]+/#', '', str_replace('\\', '/', $name));
        if ($rel === null) continue;

        if (!should_deploy($rel)) {
            // 记下被保护掉的目录，方便核对「我新加的目录为什么没被覆盖」
            $tag = '其他';
            foreach (SKIP_PREFIX as $p) {
                if (str_starts_with($rel, $p)) { $tag = rtrim($p, '/'); break; }
            }
            $skipped[$tag] = ($skipped[$tag] ?? 0) + 1;
            continue;
        }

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
            $ext = strtolower((string) pathinfo($rel, PATHINFO_EXTENSION)) ?: '无扩展名';
            $byExt[$ext] = ($byExt[$ext] ?? 0) + 1;
        }

        if ($n > 0 && $n % 40 === 0) {
            dlog('已写入 ' . $n . ' 个文件…', 'info', 58 + (int) floor(($i + 1) / max(1, $totalEntries) * 12));
        }
    }
    $zip->close();
    @unlink($tmp);

    if ($n === 0) {
        dlog('代码包里没有可部署的文件（第一层目录名是否已经剥掉？）', 'error', 60);
        return ['ok' => false, 'method' => 'zip', 'error' => '压缩包里没有可部署的文件'];
    }

    arsort($byExt);
    $parts = [];
    foreach (array_slice($byExt, 0, 6, true) as $ext => $cnt) $parts[] = $ext . ' ' . $cnt;
    $skipTxt = '';
    if ($skipped) {
        $bits = [];
        foreach ($skipped as $k => $v) $bits[] = $k . '/ ' . $v . ' 个';
        $skipTxt = '；按规则跳过 ' . implode('、', $bits);
    }
    dlog(sprintf('覆盖完成：写入 %d 个文件（%s，用时 %s）%s',
        $n, implode(' / ', $parts), dur($tZip), $skipTxt), 'ok', 70);

    if ($failed) {
        dlog('有 ' . count($failed) . ' 个文件写入失败：'
            . implode('、', array_slice($failed, 0, 5)) . (count($failed) > 5 ? ' 等' : '')
            . '（多半是目录权限问题）', 'error', 70);
        return ['ok' => true, 'method' => 'zip', 'files' => $n,
                'error' => '部分文件写入失败：' . implode(', ', array_slice($failed, 0, 5))];
    }
    return ['ok' => true, 'method' => 'zip', 'files' => $n];
}

/** 逐个解析 php 文件，返回语法错误列表（不执行、不发请求）；$scanned 回传扫描了多少个 */
function lint_php_files(string $root, ?int &$scanned = null): array
{
    $bad = [];
    $scanned = 0;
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
        $scanned++;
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

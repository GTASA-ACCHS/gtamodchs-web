<?php
/**
 * 通用工具函数
 */

class ApiError extends Exception
{
    public int $status;

    public function __construct(string $message, int $status = 400)
    {
        parent::__construct($message);
        $this->status = $status;
    }
}

function fail(string $msg, int $status = 400): void
{
    throw new ApiError($msg, $status);
}

function e($value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function json_out($data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');

    // JSON_INVALID_UTF8_SUBSTITUTE：库里若有脏字符（历史数据、外部导入），
    // 只把那一个字符替换成 �，而不是让整个接口返回空串导致整页空白。
    $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE;
    $json = json_encode($data, $flags);

    if ($json === false) {
        app_log('json_encode failed: ' . json_last_error_msg());
        $json = json_encode(['error' => '数据序列化失败：' . json_last_error_msg()], $flags);
    }
    echo $json;
    // 邮件队列低频兜底：有到期任务才注册响应后处理，不影响接口返回
    if (class_exists('MailQueue', false)) {
        try { MailQueue::kickIfDue(); } catch (Throwable $e) {}
    }
    exit;
}

function ok($data = ['ok' => true], int $status = 200): void
{
    json_out($data, $status);
}

/**
 * 输出可缓存的 JSON：附带 ETag，浏览器/CDN 在 maxAge 秒内直接用缓存，
 * 过期后带 If-None-Match 协商，命中返回 304（不重复传输正文）。
 * 仅用于与登录身份无关的公开接口；维护模式等场景由调用方改用 json_out + no-store。
 */
function json_cache_out($data, int $maxAge = 30, bool $public = true): void
{
    $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE;
    $json = json_encode($data, $flags);
    if ($json === false) {
        app_log('json_encode failed: ' . json_last_error_msg());
        $json = json_encode(['error' => '数据序列化失败：' . json_last_error_msg()], $flags);
    }

    $etag = '"' . md5((string) $json) . '"';
    header('ETag: ' . $etag);
    header('Cache-Control: ' . ($public ? 'public' : 'private') . ', max-age=' . max(0, $maxAge));
    header('X-Content-Type-Options: nosniff');

    $inm = trim((string) ($_SERVER['HTTP_IF_NONE_MATCH'] ?? ''));
    if ($inm !== '') {
        foreach (explode(',', $inm) as $tag) {
            $tag = trim($tag);
            if ($tag === '*' || $tag === $etag || $tag === 'W/' . $etag) {
                http_response_code(304);
                exit;
            }
        }
    }

    http_response_code(200);
    header('Content-Type: application/json; charset=utf-8');
    echo $json;
    exit;
}

/**
 * 后端拼 api.php 入口地址（与前端 js/api.js 的 apiUrl 完全同构）
 * apiUrl('/api/image?key=images/x.png') -> 'api.php?key=images%2Fx.png&p=image'
 */
function apiUrl(string $path): string
{
    $qi = strpos($path, '?');
    $route = $qi >= 0 ? substr($path, 0, $qi) : $path;
    $query = $qi >= 0 ? substr($path, $qi + 1) : '';
    $route = preg_replace('#^/api/#', '', $route);
    $route = ltrim($route, '/');

    $parts = [];
    if ($query !== '') {
        foreach (explode('&', $query) as $pair) {
            if ($pair === '') continue;
            $kv = explode('=', $pair, 2);
            $parts[] = rawurlencode($kv[0]) . '=' . rawurlencode($kv[1] ?? '');
        }
    }
    $parts[] = 'p=' . rawurlencode($route);
    return 'api.php?' . implode('&', $parts);
}

/** JSON 请求体 */
function json_input(): array
{
    static $cache = null;
    if ($cache !== null) return $cache;
    $raw = file_get_contents('php://input');
    $data = json_decode((string) $raw, true);
    $cache = is_array($data) ? $data : [];
    return $cache;
}

/** 取输入（兼容 JSON body 与表单） */
function inp(string $key, $default = null)
{
    $json = json_input();
    if (array_key_exists($key, $json)) return $json[$key];
    if (array_key_exists($key, $_POST)) return $_POST[$key];
    if (array_key_exists($key, $_GET)) return $_GET[$key];
    return $default;
}

function s_inp(string $key, int $max = 2000, string $default = ''): string
{
    $v = inp($key, $default);
    if (is_array($v)) return $default;
    return mb_substr(trim((string) $v), 0, $max, 'UTF-8');
}

function i_inp(string $key, int $default = 0): int
{
    $v = inp($key, $default);
    return is_numeric($v) ? (int) $v : $default;
}

function b_inp(string $key, bool $default = false): bool
{
    $v = inp($key, $default);
    if (is_bool($v)) return $v;
    return in_array($v, [1, '1', 'true', 'on', 'yes'], true);
}

/** 分页参数（LIMIT 用整数拼接，已强转，注入安全） */
function page_params(int $defSize = 12, int $maxSize = 60): array
{
    $page = max(1, i_inp('page', 1));
    $size = i_inp('pageSize', $defSize);
    if ($size < 1) $size = $defSize;
    if ($size > $maxSize) $size = $maxSize;
    return [$page, $size, ($page - 1) * $size];
}

function now_str(): string
{
    return date('Y-m-d H:i:s');
}

function today_str(): string
{
    return date('Y-m-d');
}

function days_ago(int $days, int $hours = 0): string
{
    return date('Y-m-d H:i:s', time() - $days * 86400 - $hours * 3600);
}

function hours_ago(int $hours): string
{
    return date('Y-m-d H:i:s', time() - $hours * 3600);
}

/** 积分等级（与前端 levelOf 对齐） */
function level_of($points): array
{
    $points = (int) $points;
    $levels = [
        ['lv' => 1, 'name' => '新星', 'min' => 0, 'color' => '#94a3b8'],
        ['lv' => 2, 'name' => '探索者', 'min' => 300, 'color' => '#38bdf8'],
        ['lv' => 3, 'name' => '贡献者', 'min' => 1000, 'color' => '#a78bfa'],
        ['lv' => 4, 'name' => '专家', 'min' => 3000, 'color' => '#fbbf24'],
        ['lv' => 5, 'name' => '传奇', 'min' => 8000, 'color' => '#f472b6'],
    ];
    $cur = $levels[0];
    foreach ($levels as $l) {
        if ($points >= $l['min']) $cur = $l;
    }
    return $cur;
}

/** Markdown 转纯文本摘要 */
function plain_text(?string $text, int $len = 120, bool $keepStickers = false): string
{
    if (!$text) return '';
    $t = preg_replace('/```[\s\S]*?```/', ' ', $text);
    $t = preg_replace('/!\[[^\]]*\]\([^)]*\)/', ' ', $t);
    // 表情包标记在纯文本摘要里用占位文字代替，避免列表里露出 [sticker:xxx]；
    // 举报后台需要展示具体表情，保留原标记并先用占位符避开下面标点清洗（_ 和 - 会被替换）
    $placeholders = [];
    if ($keepStickers) {
        $t = preg_replace_callback('/\[sticker:[a-z0-9][a-z0-9_-]{0,39}\]/i', static function ($m) use (&$placeholders) {
            $key = '@@STK' . count($placeholders) . '@@';
            $placeholders[$key] = $m[0];
            return $key;
        }, $t);
    } else {
        $t = preg_replace('/\[sticker:[a-z0-9][a-z0-9_-]{0,39}\]/i', '[表情]', $t);
    }
    $t = preg_replace('/\[([^\]]*)\]\([^)]*\)/', '$1', $t);
    $t = preg_replace('/[#>*_`~\-|]/', ' ', $t);
    $t = preg_replace('/\s+/', ' ', trim($t));
    if ($placeholders) $t = strtr($t, $placeholders);
    return mb_strlen($t, 'UTF-8') > $len ? mb_substr($t, 0, $len, 'UTF-8') . '…' : $t;
}

/** 评论图片：允许的站内图片对象键（images/年-月/24位随机名.ext） */
function comment_image_key_valid(string $key): bool
{
    return (bool) preg_match('#^images/\d{4}-\d{2}/[a-f0-9]{24}\.(png|jpe?g|webp|gif|avif)$#i', $key);
}

/** 评论图片：把入库的 JSON 字段解析为合法的对象键数组（最多 9 张） */
function comment_images_parse($raw): array
{
    if ($raw === null || $raw === '') return [];
    $list = is_array($raw) ? $raw : json_decode((string) $raw, true);
    if (!is_array($list)) return [];
    $keys = [];
    foreach ($list as $k) {
        if (!is_string($k) || !comment_image_key_valid($k)) continue;
        if (!in_array($k, $keys, true)) $keys[] = $k;
        if (count($keys) >= 9) break;
    }
    return $keys;
}

/** 评论图片：接口输出结构（对象键 + 可直接访问的图片地址） */
function comment_images_view($raw): array
{
    $out = [];
    foreach (comment_images_parse($raw) as $key) {
        $out[] = ['key' => $key, 'url' => UploadController::imageUrl($key)];
    }
    return $out;
}

/** 评论图片：读取并校验提交的图片对象键数组 */
function comment_images_from_input(): array
{
    $raw = inp('images', []);
    if (is_string($raw)) $raw = trim($raw) === '' ? [] : json_decode($raw, true);
    if ($raw === null) $raw = [];
    if (!is_array($raw)) fail('图片参数格式不正确');
    if (count($raw) > 9) fail('单条内容最多上传 9 张图片');
    $keys = [];
    foreach ($raw as $k) {
        if (!is_string($k) || !comment_image_key_valid($k)) fail('包含无效的图片地址，请重新上传');
        if (!in_array($k, $keys, true)) $keys[] = $k;
    }
    return $keys;
}

/** 评论图片：入库为 JSON 字符串；无图存 NULL */
function comment_images_encode(array $keys): ?string
{
    return $keys ? json_encode(array_values($keys), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) : null;
}

function client_ip(): string
{
    $fwd = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '';
    if ($fwd) {
        $first = trim(explode(',', $fwd)[0]);
        if ($first) return substr($first, 0, 60);
    }
    return substr($_SERVER['REMOTE_ADDR'] ?? '', 0, 60);
}

/** 简单会话级限流 */
function throttle(string $key, int $max, int $windowSec): void
{
    $now = time();
    if (!isset($_SESSION['__rl']) || !is_array($_SESSION['__rl'])) $_SESSION['__rl'] = [];
    $b = $_SESSION['__rl'][$key] ?? null;
    if (!$b || $now > $b['reset']) {
        $_SESSION['__rl'][$key] = ['count' => 1, 'reset' => $now + $windowSec];
        return;
    }
    $b['count']++;
    $_SESSION['__rl'][$key] = $b;
    if ($b['count'] > $max) fail('操作过于频繁，请稍后再试', 429);
}

/** 同源校验，降低 CSRF 风险（浏览器跨站请求必带 Origin） */
function same_origin_guard(): void
{
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (in_array($method, ['GET', 'HEAD', 'OPTIONS'], true)) return;

    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if (!$origin) {
        $ref = $_SERVER['HTTP_REFERER'] ?? '';
        if ($ref) $origin = preg_replace('#^(https?://[^/]+).*$#', '$1', $ref);
    }
    if (!$origin) return; // curl / 服务端调用无 Origin，放行

    $host = $_SERVER['HTTP_HOST'] ?? '';
    $oHost = parse_url($origin, PHP_URL_HOST);
    $oPort = parse_url($origin, PHP_URL_PORT);
    $ownHost = preg_replace('/:\d+$/', '', $host);
    if (!$oHost) fail('请求来源不合法', 403);
    if (strcasecmp($oHost, $ownHost) !== 0) fail('请求来源不合法', 403);
    // 端口校验（忽略默认端口差异）
    if ($oPort && strpos($host, ':') !== false) {
        $ownPort = (int) substr($host, strrpos($host, ':') + 1);
        if ((int) $oPort !== $ownPort) fail('请求来源不合法', 403);
    }
}

/** 日志（storage/logs） */
function app_log(string $msg): void
{
    $dir = ROOT . '/storage/logs';
    if (!is_dir($dir)) @mkdir($dir, 0755, true);
    @file_put_contents($dir . '/app-' . date('Y-m') . '.log', '[' . now_str() . '] ' . $msg . PHP_EOL, FILE_APPEND);
}

function storage_path(string $sub = ''): string
{
    $p = ROOT . '/storage';
    if ($sub !== '') $p .= '/' . ltrim($sub, '/');
    if (!is_dir($p)) @mkdir($p, 0755, true);
    return $p;
}

function upload_dir(string $sub = ''): string
{
    $p = ROOT . '/uploads';
    if ($sub !== '') $p .= '/' . ltrim($sub, '/');
    if (!is_dir($p)) @mkdir($p, 0755, true);
    return $p;
}

/** 生成随机文件名 */
function random_name(int $bytes = 12): string
{
    return bin2hex(random_bytes($bytes));
}

function safe_ext(string $name): string
{
    $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
    return preg_match('/^[a-z0-9]{1,10}$/', $ext) ? $ext : '';
}

function is_installed(): bool
{
    return file_exists(ROOT . '/config/config.php') && empty($GLOBALS['__need_install']);
}

/* ============================================================
   以下三个工具函数依赖后台设置（settings 表）
   ============================================================ */

/** 读取积分规则，未配置时用默认值 */
function pts(string $key, int $default = 0): int
{
    $v = Settings::get('points.' . $key, null);
    return ($v === null || $v === '') ? $default : (int) $v;
}

/**
 * 敏感词处理
 * · block  模式：命中直接拒绝
 * · replace 模式：把命中词替换为等长星号
 */
function sensitive_filter(string $text): string
{
    if (!Settings::bool('sensitive.enabled') || $text === '') return $text;

    $raw = (string) Settings::get('sensitive.words', '');
    if ($raw === '') return $text;

    $words = [];
    // 必须带 /u：否则字符类里的全角标点按单字节匹配，会把含相同字节的中文词从中间切开（如「禁」末尾 0x81 命中「、」的字节）
    foreach (preg_split('/[\r\n,，、|]+/u', $raw) ?: [] as $w) {
        $w = trim($w);
        // 跳过非 UTF-8 的坏词：字节级替换会切断多字节字符，产生乱码入库
        if ($w !== '' && mb_check_encoding($w, 'UTF-8')) $words[] = $w;
    }
    if (!$words) return $text;

    if (Settings::get('sensitive.action', 'block') === 'replace') {
        foreach ($words as $w) {
            $text = str_ireplace($w, str_repeat('*', mb_strlen($w, 'UTF-8')), $text);
        }
        return $text;
    }

    foreach ($words as $w) {
        if (mb_stripos($text, $w, 0, 'UTF-8') !== false) {
            fail('内容包含不允许的词语（' . mb_substr($w, 0, 1, 'UTF-8') . '**），请修改后重试');
        }
    }
    return $text;
}

/** 每日次数限制；limit <= 0 表示不限制 */
function assert_daily_quota(string $table, int $userId, int $limit, string $label): void
{
    if ($limit <= 0) return;
    $allowed = ['topics', 'resources', 'replies', 'resource_comments'];
    if (!in_array($table, $allowed, true)) return;

    $n = (int) DB::val(
        "SELECT COUNT(*) FROM {$table} WHERE user_id = ? AND created_at >= ?",
        [$userId, date('Y-m-d 00:00:00')]
    );
    if ($n >= $limit) {
        fail('今天的' . $label . '次数已用完（上限 ' . $limit . ' 次/天），明天再来吧');
    }
}

/**
 * 规范化备用下载链接：每行一个 http(s) 链接，去重，最多 5 条。
 * 非法链接抛 InvalidArgumentException，由调用方转成 fail()。
 */
function normalize_mirror_urls(string $raw): string
{
    $out = [];
    foreach (preg_split('/\r\n|\r|\n/', $raw) ?: [] as $line) {
        $u = trim($line);
        if ($u === '') continue;
        if (!preg_match('#^https?://#i', $u)) throw new InvalidArgumentException('备用下载链接需以 http(s):// 开头');
        if (strlen($u) > 500) throw new InvalidArgumentException('备用下载链接过长（最多 500 字符）');
        if (!in_array($u, $out, true)) $out[] = $u;
    }
    if (count($out) > 5) throw new InvalidArgumentException('备用下载链接最多 5 条');
    return implode("\n", $out);
}

/** 把 mirror_urls 文本解析为链接数组（只保留 http(s)） */
function parse_mirror_urls(?string $raw): array
{
    $out = [];
    foreach (preg_split('/\r\n|\r|\n/', (string) $raw) ?: [] as $line) {
        $u = trim($line);
        if ($u !== '' && preg_match('#^https?://#i', $u)) $out[] = $u;
    }
    return $out;
}

/** 允许上传的扩展名（后台可配；配置为空或非法时用稳妥默认值） */
function allowed_upload_ext(): array
{
    $defaults = ['zip','rar','7z','exe'];

    $raw = (string) Settings::get('upload.ext', '');
    if ($raw === '') return $defaults;

    $out = [];
    foreach (preg_split('/[,\s]+/', $raw) as $e) {
        $e = strtolower(trim(ltrim(trim($e), '.')));
        if ($e !== '' && preg_match('/^[a-z0-9]{1,8}$/', $e)) $out[] = $e;
    }
    return $out ?: $defaults;
}

/** 站点根地址，如 https://example.com 或 https://example.com/hub（子目录部署） */
function site_base_url(): string
{
    $https = (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off')
        || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    $dir  = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
    return ($https ? 'https' : 'http') . '://' . $host . $dir;
}

/* ---------------- 主题标签（可选字段，旧库可懒迁移） ---------------- */

/** topics.tags 列是否存在；不存在时尝试补建，失败时安全降级 */
function topic_tags_column(): bool
{
    static $ok = null;
    if ($ok !== null) return $ok;
    try {
        if (DB::driver() === 'sqlite') {
            $cols = DB::all('PRAGMA table_info(topics)');
            foreach ($cols as $c) {
                if (strtolower((string) ($c['name'] ?? '')) === 'tags') { $ok = true; return true; }
            }
        } else {
            if (DB::all("SHOW COLUMNS FROM topics LIKE 'tags'")) { $ok = true; return true; }
        }
        DB::exec('ALTER TABLE topics ADD COLUMN tags TEXT');
        $ok = true;
    } catch (Throwable $e) {
        app_log('topic tags column unavailable: ' . $e->getMessage());
        $ok = false;
    }
    return $ok;
}

/** 从数据库逗号串解析标签 */
function topic_tags_parse($raw): array
{
    $out = [];
    $parts = preg_split('/[,，]/u', (string) ($raw ?? ''));
    foreach (is_array($parts) ? $parts : [] as $t) {
        $t = trim($t);
        if ($t !== '' && !in_array($t, $out, true)) $out[] = mb_substr($t, 0, 20, 'UTF-8');
    }
    return array_slice($out, 0, 8);
}

/** 读取单条帖子的标签；旧库无列时返回空数组 */
function topic_tags_read(int $id): array
{
    try {
        return topic_tags_parse(DB::val('SELECT tags FROM topics WHERE id = ?', [$id]));
    } catch (Throwable $e) {
        return [];
    }
}

/** 规范化并校验标签输入，返回逗号串 */
function topic_tags_format($input): string
{
    $arr = is_array($input) ? $input : preg_split('/[,，]/u', (string) $input);
    if (!is_array($arr)) $arr = [];
    $out = [];
    foreach ($arr as $t) {
        $t = trim((string) $t);
        if ($t === '') continue;
        if (mb_strlen($t, 'UTF-8') > 20) fail('单个标签最多 20 个字');
        if (!in_array($t, $out, true)) $out[] = $t;
    }
    if (count($out) > 8) fail('最多设置 8 个标签');
    return implode(',', $out);
}

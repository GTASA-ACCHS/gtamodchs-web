<?php
/**
 * 统一引导：配置、依赖、会话、错误处理
 */

define('ROOT', dirname(__DIR__));
define('APP_VERSION', '1.9.6');

require_once ROOT . '/app/helpers.php';
require_once ROOT . '/app/Database.php';
require_once ROOT . '/app/Router.php';
require_once ROOT . '/app/Auth.php';
require_once ROOT . '/app/Settings.php';
require_once ROOT . '/app/Levels.php';
require_once ROOT . '/app/Storage.php';
require_once ROOT . '/app/Appearance.php';
require_once ROOT . '/app/AuthPages.php';
require_once ROOT . '/app/Pages.php';
require_once ROOT . '/app/Mailer.php';
require_once ROOT . '/app/Backup.php';
require_once ROOT . '/app/Restore.php';
require_once ROOT . '/app/Theme.php';
require_once ROOT . '/app/Assets.php';
require_once ROOT . '/app/Icons.php';
require_once ROOT . '/app/Backgrounds.php';
require_once ROOT . '/app/Stickers.php';
require_once ROOT . '/app/Messages.php';
require_once ROOT . '/app/Orgs.php';
require_once ROOT . '/app/Accounts.php';
require_once ROOT . '/app/VcsPackages.php';
require_once ROOT . '/app/DownloadStats.php';
require_once ROOT . '/app/ViewStats.php';
require_once ROOT . '/app/Search.php';
require_once ROOT . '/app/Seo.php';
require_once ROOT . '/app/FileSniffer.php';
require_once ROOT . '/app/UploadInventory.php';
require_once ROOT . '/app/RateLimit.php';
require_once ROOT . '/app/DmCrypto.php';
require_once ROOT . '/app/ResourceSubscriptions.php';
require_once ROOT . '/app/MailQueue.php';

/* 控制器按需加载：api.php 不再一次性 require 全部 28 个控制器（约 580KB）。
   Router 的处理器写成 'XxxController::method'，PHP 调用时才会触发这里。 */
spl_autoload_register(function (string $class): void {
    if (!str_ends_with($class, 'Controller')) return;
    $file = ROOT . '/app/controllers/' . $class . '.php';
    if (!is_file($file)) {
        throw new ApiError(
            "安装不完整：缺少 app/controllers/{$class}.php。请把 app/ 目录整个覆盖上传，不要只传部分文件。",
            500
        );
    }
    require_once $file;
});

// ---------- 配置 ----------
$configFile = ROOT . '/config/config.php';
$GLOBALS['__need_install'] = !file_exists($configFile);
$GLOBALS['__cfg'] = $GLOBALS['__need_install'] ? [] : (require $configFile);

$cfg = $GLOBALS['__cfg'];
date_default_timezone_set($cfg['timezone'] ?? 'Asia/Shanghai');

// ---------- 错误处理：API 一律返回 JSON ----------
error_reporting(E_ALL & ~E_DEPRECATED & ~E_NOTICE);
ini_set('display_errors', '0');
ini_set('log_errors', '1');
@ini_set('error_log', ROOT . '/storage/logs/php-error.log');

set_exception_handler(function (Throwable $ex) {
    if ($ex instanceof ApiError) {
        json_out(['error' => $ex->getMessage()], $ex->status);
    }
    app_log('uncaught: ' . $ex->getMessage() . ' @ ' . $ex->getFile() . ':' . $ex->getLine());
    $debug = !empty($GLOBALS['__cfg']['debug']);
    json_out(['error' => $debug ? $ex->getMessage() : '服务器开小差了，请稍后重试'], 500);
});

set_error_handler(function ($no, $str, $file, $line) {
    if (!(error_reporting() & $no)) return false;
    app_log("php error [$no] $str @ $file:$line");
    return true;
});

session_boot();
same_origin_guard();

/** 需要已安装；否则抛出统一异常 */
function require_installed(): void
{
    if ($GLOBALS['__need_install']) {
        json_out(['error' => '站点尚未安装，请先完成安装向导', 'needInstall' => true], 503);
    }
}

/**
 * 老库升级：resources 表补封面图/横幅图两列（v1.9.4）
 * 每次请求最多检测一次，缺列才 ALTER，已完成则零开销。
 */
function ensure_resource_images_columns(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        $driver = $GLOBALS['__cfg']['db']['driver'] ?? 'mysql';
        if ($driver === 'sqlite') {
            $cols = [];
            foreach (DB::all('PRAGMA table_info(resources)') as $c) $cols[] = $c['name'] ?? '';
            if (!in_array('cover_image', $cols, true)) {
                DB::conn()->exec('ALTER TABLE resources ADD COLUMN cover_image TEXT');
            }
            if (!in_array('banner_image', $cols, true)) {
                DB::conn()->exec('ALTER TABLE resources ADD COLUMN banner_image TEXT');
            }
        } else {
            if (!DB::val("SHOW COLUMNS FROM resources LIKE 'cover_image'")) {
                DB::conn()->exec('ALTER TABLE resources ADD COLUMN cover_image VARCHAR(300) DEFAULT NULL AFTER content');
            }
            if (!DB::val("SHOW COLUMNS FROM resources LIKE 'banner_image'")) {
                DB::conn()->exec('ALTER TABLE resources ADD COLUMN banner_image VARCHAR(300) DEFAULT NULL AFTER cover_image');
            }
        }
    } catch (Throwable $e) {
        app_log('ensure_resource_images_columns failed: ' . $e->getMessage());
    }
}

/**
 * 老库升级：用户表补手动等级列（level_override）。
 * 与 db.schema_v2 分开，使用独立标记，避免已升级过的站点跳过后永远缺列。
 */
function ensure_user_level_override_column(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        if (Settings::get('db.user_level_v1', '') === '1') return;
        if (DB::driver() === 'sqlite') {
            $cols = [];
            foreach (DB::all('PRAGMA table_info(users)') as $c) $cols[] = $c['name'] ?? '';
            if (!in_array('level_override', $cols, true)) {
                DB::conn()->exec('ALTER TABLE users ADD COLUMN level_override INTEGER DEFAULT NULL');
            }
        } else {
            if (!DB::val("SHOW COLUMNS FROM users LIKE 'level_override'")) {
                DB::conn()->exec('ALTER TABLE users ADD COLUMN level_override INT UNSIGNED DEFAULT NULL AFTER points');
            }
        }
        Settings::put('db.user_level_v1', '1');
    } catch (Throwable $e) {
        app_log('ensure_user_level_override_column failed: ' . $e->getMessage());
    }
}

/**
 * 老库升级：论坛回复与资源评论的图片附件列（images 存 JSON 图片键数组）
 * 一次性迁移，写 settings.db.comment_images_v1 标记；失败只记日志不阻断。
 */
function ensure_comment_images_columns(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        if (Settings::get('db.comment_images_v1', '') === '1') return;
        $driver = DB::driver();
        foreach (['replies', 'resource_comments'] as $table) {
            if ($driver === 'sqlite') {
                $cols = [];
                foreach (DB::all("PRAGMA table_info({$table})") as $c) $cols[] = $c['name'] ?? '';
                if (!in_array('images', $cols, true)) {
                    DB::conn()->exec("ALTER TABLE {$table} ADD COLUMN images TEXT");
                }
            } else {
                if (!DB::val("SHOW COLUMNS FROM {$table} LIKE 'images'")) {
                    DB::conn()->exec("ALTER TABLE {$table} ADD COLUMN images TEXT NULL");
                }
            }
        }
        Settings::put('db.comment_images_v1', '1');
    } catch (Throwable $e) {
        app_log('ensure_comment_images_columns failed: ' . $e->getMessage());
    }
}

/**
 * 老库升级：资源可信度字段（SHA-256 校验和、更新日志、备用下载链接）
 * 一次性迁移，写 settings.db.resource_meta_v1 标记；单列失败只记日志不阻断。
 */
function ensure_resource_meta_columns(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        if (Settings::get('db.resource_meta_v4', '') === '1') return;
        $driver = DB::driver();
        if (Settings::get('db.resource_meta_v3', '') !== '1') {
            $defs = [
                'file_sha256'    => $driver === 'sqlite' ? 'TEXT' : 'VARCHAR(64) DEFAULT NULL',
                'changelog'      => 'TEXT',
                'mirror_urls'    => 'TEXT',
                'demo_video'     => $driver === 'sqlite' ? 'TEXT' : 'MEDIUMTEXT NULL',
                'comments_locked'=> $driver === 'sqlite' ? 'INTEGER NOT NULL DEFAULT 0' : 'TINYINT NOT NULL DEFAULT 0',
                'pinned'         => $driver === 'sqlite' ? 'INTEGER NOT NULL DEFAULT 0' : 'TINYINT NOT NULL DEFAULT 0',
            ];
            if ($driver === 'sqlite') {
                $cols = [];
                foreach (DB::all('PRAGMA table_info(resources)') as $c) $cols[] = $c['name'] ?? '';
                foreach ($defs as $col => $type) {
                    if (!in_array($col, $cols, true)) {
                        DB::conn()->exec("ALTER TABLE resources ADD COLUMN {$col} {$type}");
                    }
                }
            } else {
                foreach ($defs as $col => $type) {
                    if (!DB::val("SHOW COLUMNS FROM resources LIKE '{$col}'")) {
                        DB::conn()->exec("ALTER TABLE resources ADD COLUMN {$col} {$type}");
                    }
                }
            }
            Settings::put('db.resource_meta_v1', '1');
            Settings::put('db.resource_meta_v2', '1');
            Settings::put('db.resource_meta_v3', '1');
        }
        // v4：演示视频支持多条（每行一条 标题$地址），MySQL 旧列 VARCHAR(500) 扩为 MEDIUMTEXT
        if ($driver !== 'sqlite') {
            try {
                DB::conn()->exec('ALTER TABLE resources MODIFY demo_video MEDIUMTEXT NULL');
            } catch (Throwable $e) {
                app_log('ensure_resource_meta_columns demo_video MEDIUMTEXT failed (可手动执行): ' . $e->getMessage());
            }
        }
        Settings::put('db.resource_meta_v4', '1');
    } catch (Throwable $e) {
        app_log('ensure_resource_meta_columns failed: ' . $e->getMessage());
    }
}

/**
 * 老库升级：组织表与内容归属列（v2.0 组织账号）
 * 必须在任何内容查询之前执行 —— 首页/资源库/论坛都会 LEFT JOIN orgs，
 * 表不存在会直接 500（生产 debug 关闭时就是「服务器开小差了」）。
 * 失败时 Orgs::ready() 为 false，相关查询自动退化成个人署名。
 */
function ensure_org_schema(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        Orgs::ensureSchema();
    } catch (Throwable $e) {
        app_log('ensure_org_schema failed: ' . $e->getMessage());
    }
}

/**
 * 老库升级：卡片背景包
 * 分类与板块各加一列 background（存背景包标识），并建背景包表。
 * 缺列才 ALTER，Sqlite / MySQL 两套写法分开处理。
 */
function ensure_background_schema(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        Backgrounds::ensureTable();
        $driver = DB::driver();
        foreach (['resource_categories', 'boards'] as $table) {
            if ($driver === 'sqlite') {
                $cols = [];
                foreach (DB::all("PRAGMA table_info({$table})") as $c) $cols[] = $c['name'] ?? '';
                if (!in_array('background', $cols, true)) {
                    DB::conn()->exec("ALTER TABLE {$table} ADD COLUMN background TEXT NOT NULL DEFAULT ''");
                }
            } else {
                if (!DB::val("SHOW COLUMNS FROM {$table} LIKE 'background'")) {
                    DB::conn()->exec("ALTER TABLE {$table} ADD COLUMN background VARCHAR(500) NOT NULL DEFAULT '' AFTER color");
                } else {
                    // 一个板块/分类现在可绑定多个背景包（逗号分隔 id 列表），
                    // 旧的 VARCHAR(40) 存不下，扩容到 500。用 information_schema 判断，
                    // 只在确实偏短时 ALTER，避免每次请求都改表。
                    $len = 0;
                    try {
                        $len = (int) DB::val(
                            'SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.COLUMNS '
                            . 'WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
                            [$table, 'background']
                        );
                    } catch (Throwable $e) { $len = 0; }
                    if ($len > 0 && $len < 500) {
                        DB::conn()->exec("ALTER TABLE {$table} MODIFY COLUMN background VARCHAR(500) NOT NULL DEFAULT ''");
                    }
                }
            }
        }
    } catch (Throwable $e) {
        app_log('ensure_background_schema failed: ' . $e->getMessage());
    }
}

/**
 * 解析「多背景包」字段：历史值是单个 id（如 c3 / gtavc），
 * 新值是逗号分隔的多个 id（如 c1,c2,c3）。统一返回去重后的 id 数组。
 * 单个 id 仍按单元素数组处理，保证老数据 100% 兼容。
 */
function parse_background_ids(string $raw): array
{
    $raw = trim($raw);
    if ($raw === '') return [];
    $out = [];
    $seen = [];
    foreach (explode(',', $raw) as $part) {
        $id = trim($part);
        if ($id === '' || isset($seen[$id])) continue;
        $seen[$id] = true;
        $out[] = $id;
    }
    return $out;
}

/** 老库升级：消息中心（follows 表 + notifications.actor_id） */
function ensure_messages_schema(): void
{
    Messages::ensureSchema();
}

/** 老库升级：站内私信表 */
function ensure_dm_schema(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        DmController::ensureSchema();
    } catch (Throwable $e) {
        app_log('ensure_dm_schema failed: ' . $e->getMessage());
    }
}

/**
 * 老库升级：补齐高频查询复合索引（一次性迁移，写 settings.db.indexes_v1 标记）
 * 已有索引跳过；单个索引失败只记日志，不阻断其他索引与正常请求。
 */
function ensure_db_indexes(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        if (Settings::get('db.indexes_v1', '') === '1') return;
        // [表, 索引名, 列清单, 说明]
        $defs = [
            ['topics', 'idx_topics_board_status', '(board_id, status)'],
            ['topics', 'idx_topics_user_status', '(user_id, status)'],
            ['replies', 'idx_replies_topic_floor', '(topic_id, floor)'],
            ['resource_comments', 'idx_rc_resource_status', '(resource_id, status, created_at)'],
            ['resources', 'idx_res_status_created', '(status, created_at)'],
            ['resources', 'idx_res_status_category', '(status, category_id)'],
            ['downloads', 'idx_dl_user_res', '(user_id, resource_id)'],
        ];
        $driver = DB::driver();
        foreach ($defs as [$table, $name, $cols]) {
            try {
                if ($driver === 'sqlite') {
                    DB::conn()->exec("CREATE INDEX IF NOT EXISTS {$name} ON {$table} {$cols}");
                } else {
                    $exists = DB::val(
                        'SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? LIMIT 1',
                        [$table, $name]
                    );
                    if (!$exists) {
                        DB::conn()->exec("ALTER TABLE `{$table}` ADD INDEX `{$name}` {$cols}");
                    }
                }
            } catch (Throwable $e) {
                app_log("ensure_db_indexes {$name} failed: " . $e->getMessage());
            }
        }
        Settings::put('db.indexes_v1', '1');
    } catch (Throwable $e) {
        app_log('ensure_db_indexes failed: ' . $e->getMessage());
    }
}

/**
 * 老库升级：上传白名单加入 exe
 * 只迁移一次（写 upload.ext_migrated_exe 标记），之后可在后台「允许的扩展名」自由增删。
 */
function ensure_upload_ext_exe(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        if (Settings::get('upload.ext_migrated_exe', '') === '1') return;
        $raw = trim((string) Settings::get('upload.ext', ''));
        if ($raw !== '') {
            $list = [];
            foreach (preg_split('/[,\s]+/', $raw) ?: [] as $e) {
                $e = strtolower(trim(ltrim(trim($e), '.')));
                if ($e !== '' && preg_match('/^[a-z0-9]{1,8}$/', $e)) $list[] = $e;
            }
            $list = array_values(array_unique($list));
            if ($list && !in_array('exe', $list, true)) {
                $list[] = 'exe';
                Settings::put('upload.ext', implode(',', $list));
            }
        }
        Settings::put('upload.ext_migrated_exe', '1');
    } catch (Throwable $e) {
        app_log('ensure_upload_ext_exe failed: ' . $e->getMessage());
    }
}

/** 站点基础信息 */
function site_meta(): array{
    $cfg = $GLOBALS['__cfg'];
    $theme = Theme::current();

    // 站点名等以「后台设置」为准，未设置时回退安装时写入 config 的值
    $name = Settings::get('site.name') ?: ($cfg['site']['name'] ?? 'GTAmod中文组');

    return [
        'name'        => $name,
        'slogan'      => Settings::get('site.slogan') ?: ($cfg['site']['slogan'] ?? '资源无限 · 思想有声'),
        'description' => Settings::get('site.desc') ?: ($cfg['site']['desc'] ?? '高质量资源下载与技术社区'),
        'intro'       => Settings::get('site.intro', ''),
        'copyright'   => Settings::get('site.copyright') ?: ('© ' . date('Y') . ' ' . $name . ' · 保留所有权利'),
        'icp'         => Settings::get('site.icp', ''),
        'email'       => Settings::get('site.email', ''),
        'qq'          => Settings::get('site.qq', ''),
        'footerHtml'  => Settings::get('site.footer_html', ''),
        'seo'         => [
            'title'       => Settings::get('seo.title', '') ?: $name,
            'keywords'    => Settings::get('seo.keywords', ''),
            // SEO 描述优先级：专门填的 SEO 描述 > 站点简介 > 站点简介（旧版一句话） > 安装时的默认描述
            'description' => Settings::get('seo.description', '')
                ?: Settings::get('site.intro', '')
                ?: Settings::get('site.desc', '')
                ?: ($cfg['site']['desc'] ?? ''),
        ],
        'notice'      => Settings::bool('notice.enabled') ? [
            'title'   => Settings::get('notice.title', ''),
            'content' => Settings::get('notice.content', ''),
            'freq'    => Settings::get('notice.freq', 'session'),
        ] : null,
        'maintenance' => [
            'enabled' => Settings::bool('maintenance.enabled'),
            'message' => Settings::get('maintenance.message', ''),
        ],
        'flags'       => [
            'register'    => Settings::bool('reg.enabled', true),
            'regHint'     => Settings::get('reg.hint', ''),
            'verifyEmail' => Settings::bool('reg.verify_email', true) && Settings::bool('smtp.enabled'),
            'checkin'    => Settings::bool('checkin.enabled', true),
            'points'     => Settings::bool('points.enabled', true),
        ],
        'pages'       => [
            'rootDomain' => Settings::get('pages.root_domain', ''),
        ],
        'forum'       => [
            'rules'      => array_values(array_filter(array_map(
                static fn($line) => trim($line),
                preg_split('/\r?\n/', (string) Settings::get('forum.rules', '')) ?: []
            ), static fn($line) => $line !== '')),
            'rulesLink'  => Settings::get('forum.rules_link', ''),
            'helpTitle'  => Settings::get('forum.help_title', ''),
            'helpDesc'   => Settings::get('forum.help_desc', ''),
            'helpBoard'  => Settings::get('forum.help_board', ''),
        ],
        'theme'       => $theme['theme'],
        'themeMode'   => $theme['mode'],
        'assets'      => Assets::meta(),
        'installed'   => !$GLOBALS['__need_install'],
        'version'     => APP_VERSION,
    ];
}

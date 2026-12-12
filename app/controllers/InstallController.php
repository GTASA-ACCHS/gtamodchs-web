<?php
/**
 * 安装向导接口：状态检测 / 执行安装
 */
class InstallController
{
    public static function envChecks(): array
    {
        $checks = [];

        $phpOk = version_compare(PHP_VERSION, '8.0.0', '>=');
        $checks[] = [
            'key' => 'php', 'label' => 'PHP 运行环境', 'value' => PHP_VERSION,
            'ok' => $phpOk, 'hint' => $phpOk ? '满足要求（≥ 8.0）' : '需要 PHP 8.0 及以上',
        ];

        $pdoMysql = extension_loaded('pdo_mysql');
        $checks[] = [
            'key' => 'pdo_mysql', 'label' => 'MySQL 数据库扩展', 'value' => $pdoMysql ? '已开启' : '未开启',
            'ok' => $pdoMysql, 'hint' => $pdoMysql ? 'PDO MySQL 可用' : '请在主机面板开启 pdo_mysql 扩展',
        ];

        $mb = extension_loaded('mbstring');
        $checks[] = [
            'key' => 'mbstring', 'label' => '多字节字符串扩展', 'value' => $mb ? '已开启' : '未开启',
            'ok' => $mb, 'hint' => $mb ? '中文处理正常' : '请开启 mbstring 扩展',
        ];

        $writable = is_writable(ROOT . '/config') && is_writable(ROOT . '/uploads') && is_writable(ROOT . '/storage');
        $checks[] = [
            'key' => 'write', 'label' => '目录写入权限', 'value' => $writable ? '可写' : '只读',
            'ok' => $writable, 'hint' => $writable ? 'config / uploads / storage 可写' : '请将目录权限设为 755（属主为 PHP 运行用户）',
        ];

        $uploadMb = (int) ini_get('upload_max_filesize');
        $checks[] = [
            'key' => 'upload', 'label' => '上传大小限制', 'value' => ini_get('upload_max_filesize'),
            'ok' => true, 'hint' => '小于 2MB 时大文件将无法上传，可按需调整 php.ini',
        ];

        return [
            'ok' => !in_array(false, array_column($checks, 'ok'), true),
            'checks' => $checks,
            'php' => PHP_VERSION,
            'platform' => PHP_OS,
            'port' => $_SERVER['SERVER_PORT'] ?? '',
        ];
    }

    public static function status(array $p = []): void
    {
        $need = $GLOBALS['__need_install'];
        json_out([
            'installed' => !$need,
            'site'      => site_meta(),
            'env'       => $need ? self::envChecks() : null,
        ]);
    }

    public static function run(array $p = []): void
    {
        if (!$GLOBALS['__need_install']) {
            fail('站点已完成安装，如需重装请删除 config/config.php', 409);
        }
        throttle('install', 8, 600);

        $siteName = s_inp('siteName', 40) ?: 'Nebula Hub';
        $siteSlogan = s_inp('siteSlogan', 60) ?: '资源无限 · 思想有声';
        $siteDesc = s_inp('siteDesc', 200) ?: '高质量资源下载与技术社区';
        $host = s_inp('dbHost', 120) ?: '127.0.0.1';
        $port = i_inp('dbPort', 3306) ?: 3306;
        $dbName = s_inp('dbName', 64);
        $dbUser = s_inp('dbUser', 64);
        $dbPass = (string) inp('dbPass', '');
        $username = s_inp('adminUsername', 20);
        $email = strtolower(s_inp('adminEmail', 120));
        $password = (string) inp('adminPassword', '');
        $withDemo = b_inp('demo');

        if (!preg_match('/^[A-Za-z0-9_]{1,64}$/', $dbName)) fail('数据库名只能包含字母、数字与下划线');
        if ($dbUser === '') fail('请填写数据库用户名');
        if (!preg_match('/^[a-zA-Z0-9_\x{4e00}-\x{9fa5}]{3,20}$/u', $username)) fail('管理员用户名需 3-20 位，仅限中英文、数字、下划线');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail('管理员邮箱格式不正确');
        if (strlen($password) < 8 || !preg_match('/[a-zA-Z]/', $password) || !preg_match('/\d/', $password)) {
            fail('密码至少 8 位，且需同时包含字母与数字');
        }

        $env = self::envChecks();
        if (!$env['ok']) fail('运行环境检测未通过，请先解决标红的项目');

        // ---------- 连接数据库 ----------
        $opts = [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_TIMEOUT => 6,
        ];
        try {
            $pdo = new PDO("mysql:host={$host};port={$port};charset=utf8mb4", $dbUser, $dbPass, $opts);
        } catch (PDOException $ex) {
            $raw = $ex->getMessage();
            // 把最常见的三种情况翻译成人话，避免对着 SQLSTATE 发呆
            $hint = '';
            if (stripos($raw, 'Unknown database') !== false) {
                $hint = '。库名可能不完整 —— 虚拟主机的库名通常带账号前缀，例如 hostgamef_test1，请到面板「数据库」列表里复制完整库名';
            } elseif (stripos($raw, 'Access denied') !== false) {
                $hint = '。数据库用户名或密码不对，注意这里填的是「数据库账号」，不是面板登录账号';
            } elseif (stripos($raw, '2002') !== false || stripos($raw, 'refused') !== false) {
                $hint = '。地址不通 —— 把 localhost 换成 127.0.0.1 再试；仍不行说明数据库服务未启动';
            } elseif (stripos($raw, '1045') !== false) {
                $hint = '。用户名或密码错误，注意区分数据库用户与面板账号';
            }
            fail('数据库连接失败：' . rtrim($raw, '。. ') . $hint, 400);
        }

        try {
            $pdo->exec("USE `{$dbName}`");
        } catch (PDOException $ex) {
            // 库不存在时尝试创建（部分主机无权限，会再次失败并提示）
            try {
                $pdo->exec("CREATE DATABASE IF NOT EXISTS `{$dbName}` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
                $pdo->exec("USE `{$dbName}`");
            } catch (PDOException $ex2) {
                fail('数据库「' . $dbName . '」不存在且无法自动创建，请先在主机面板创建数据库', 400);
            }
        }
        // ---------- 检查库里是否已有站点数据 ----------
        // 覆盖升级后又删掉 config.php 想"重装"时，旧表还在，
        // 直接建表会撞上唯一索引，报一句没人看得懂的 SQL 错误。
        try {
            $existing = (int) $pdo->query("SELECT COUNT(*) FROM `{$dbName}`.`users`")->fetchColumn();
        } catch (PDOException $ex) {
            $existing = 0;   // 表不存在 = 空库，可以正常安装
        }
        if ($existing > 0) {
            fail(
                '数据库「' . $dbName . '」里已经有站点数据（users 表有 ' . $existing . ' 条记录）。'
                . '如果是重装，请先在 phpMyAdmin 里清空该库，或换一个库名；'
                . '如果只是升级版本，不需要重装 —— 恢复 config/config.php 后直接访问首页即可。',
                409
            );
        }

        $pdo = null;

        // ---------- 写入配置 ----------
        $cfg = [
            'db' => [
                'driver'  => 'mysql',
                'host'    => $host,
                'port'    => $port,
                'name'    => $dbName,
                'user'    => $dbUser,
                'pass'    => $dbPass,
                'charset' => 'utf8mb4',
            ],
            'site' => [
                'name'   => $siteName,
                'slogan' => $siteSlogan,
                'desc'   => $siteDesc,
            ],
            'points' => [
                'register' => 100, 'checkin' => 10, 'topic' => 5,
                'reply' => 2, 'resource_approved' => 50, 'like' => 2,
            ],
            'max_upload_mb' => 200,
            'timezone'      => 'Asia/Shanghai',
            'debug'         => false,
            'installed_at'  => now_str(),
        ];

        $cfgFile = ROOT . '/config/config.php';
        $body = "<?php\n// 由安装向导生成于 " . now_str() . "\nif (!defined('ROOT')) { http_response_code(404); exit; }\nreturn " . var_export($cfg, true) . ";\n";
        if (@file_put_contents($cfgFile, $body) === false) {
            fail('配置文件写入失败，请检查 config 目录权限', 500);
        }
        @chmod($cfgFile, 0640);

        // ---------- 建表与初始化 ----------
        try {
            $GLOBALS['__cfg'] = $cfg;
            $GLOBALS['__need_install'] = false;
            DB::reset();
            DB::runSchema('mysql');

            require_once ROOT . '/app/Demo.php';

            $adminId = DB::insert('users', [
                'username'   => $username,
                'email'      => $email,
                'password'   => password_hash($password, PASSWORD_BCRYPT),
                'bio'        => '站点管理员',
                'signature'  => '保持好奇，持续创造。',
                'role'       => 'admin',
                'points'     => 1000,
                'status'     => 'active',
                'created_at' => now_str(),
            ]);

            Demo::installBase();
            if ($withDemo) {
                Demo::installDemo();
            }

            add_points($adminId, 0, '安装完成');
        } catch (Throwable $ex) {
            // 回滚配置，避免留下半安装状态
            @unlink($cfgFile);
            DB::reset();
            $GLOBALS['__need_install'] = true;
            app_log('install failed: ' . $ex->getMessage());
            fail('初始化失败：' . $ex->getMessage(), 500);
        }

        json_out([
            'ok'            => true,
            'adminId'       => $adminId,
            'site'          => $siteName,
            'adminUsername' => $username,
            'loginUrl'      => 'login.html',
            'message'       => '安装完成',
        ], 201);
    }
}

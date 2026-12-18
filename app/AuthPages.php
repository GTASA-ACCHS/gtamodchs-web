<?php
/**
 * 登录页 / 注册页可编辑配置
 *
 * 存在 storage/authpages.json，与视觉外观（appearance.json）分开维护；
 * 登录页与注册页各自一套完整配置，读取时与默认值合并，新增字段不会让旧配置失效。
 */
class AuthPages
{
    private const FILE = '/storage/authpages.json';

    public const PAGES = ['login', 'register'];

    /** 上传图片只允许放在这个目录下（相对站点根目录） */
    private const UPLOAD_DIR = 'uploads/authpages/';
    private const LOGO_DEFAULT = 'gta-logo.png';

    private static ?array $cache = null;

    /** 默认内容与当前 login.html / register.html 保持一致 */
    public const DEFAULTS = [
        'login' => [
            'brandMain'          => 'GTAmod',
            'brandAccent'        => '中文组',
            'logo'               => 'gta-logo.png',
            'title'              => '登录账号',
            'subtitle'           => '使用用户名或邮箱登录 GTAmod中文组',
            'visualTitle'        => "欢迎回来\n探索者",
            'visualDesc'         => "GTA5 模组、载具、地图与脚本，都在这里等你。\n每一次下载，都是对创作者的一次支持。",
            'feats'              => [
                '精选 GTA MOD 资源，全部人工审核',
                '下载产生的积分 80% 归创作者',
                '安装教程与问答区，真实不灌水的交流',
            ],
            'copyright'          => '© 2026 GTAmod中文组',
            'accountLabel'       => '用户名 / 邮箱',
            'accountPlaceholder' => 'admin 或 you@example.com',
            'passwordLabel'      => '密码',
            'passwordPlaceholder'=> '请输入密码',
            'rememberText'       => '7 天内免登录',
            'forgotText'         => '忘记密码？',
            'forgotHref'         => 'help.html',
            'submitText'         => '登录',
            'altText'            => '还没有账号？',
            'altLinkText'        => '免费注册 →',
            'altHref'            => 'register.html',
            'bgMedia'            => '',
            'bgVeil'             => 40,
            'showVisual'         => true,
            'showFeats'          => true,
            'showRemember'       => true,
            'showForgot'         => true,
            'showAlt'            => true,
            'customCss'          => '',
        ],
        'register' => [
            'brandMain'             => 'GTAmod',
            'brandAccent'           => '中文组',
            'logo'                  => 'gta-logo.png',
            'title'                 => '创建账号',
            'subtitle'              => '30 秒完成注册，立即开始探索',
            'visualTitle'           => "现在加入\nGTAmod 中文组",
            'visualDesc'            => "注册即送 100 积分，可直接下载 MOD 资源。\n上传模组资源，还能持续获得下载分成。",
            'feats'                 => [
                '注册奖励 100 积分，立即可用',
                'MOD 资源被下载可持续获得积分收益',
                '积分升级等级，解锁社区荣誉',
            ],
            'copyright'             => '© 2026 GTAmod中文组',
            'usernameLabel'         => '用户名',
            'usernamePlaceholder'   => '3-20 位，中英文/数字/下划线',
            'emailLabel'            => '邮箱',
            'emailPlaceholder'      => 'you@example.com',
            'codeLabel'             => '邮箱验证码',
            'codePlaceholder'       => '6 位数字',
            'codeBtnText'           => '获取验证码',
            'passwordLabel'         => '密码',
            'passwordPlaceholder'   => '至少 8 位，含字母与数字',
            'password2Label'        => '确认密码',
            'passwordPlaceholder2'  => '再次输入密码',
            'agreeBefore'           => '我已阅读并同意',
            'agreeLinkText'         => '社区规则',
            'agreeHref'             => 'help.html',
            'submitText'            => '注册并登录',
            'altText'               => '已有账号？',
            'altLinkText'           => '直接登录 →',
            'altHref'               => 'login.html',
            'bgMedia'               => '',
            'bgVeil'                => 40,
            'showVisual'            => true,
            'showFeats'             => true,
            'showAlt'               => true,
            'customCss'             => '',
        ],
    ];

    /** 各文案字段最大长度（按字段收口，避免撑爆版面） */
    private const MAX_LEN = [
        'brandMain' => 24, 'brandAccent' => 24, 'title' => 30, 'subtitle' => 80,
        'copyright' => 80,
        'accountLabel' => 20, 'accountPlaceholder' => 60,
        'passwordLabel' => 20, 'passwordPlaceholder' => 60, 'rememberText' => 30,
        'forgotText' => 20, 'submitText' => 20,
        'altText' => 30, 'altLinkText' => 30,
        'usernameLabel' => 20, 'usernamePlaceholder' => 60,
        'emailLabel' => 20, 'emailPlaceholder' => 60,
        'codeLabel' => 20, 'codePlaceholder' => 30, 'codeBtnText' => 20,
        'password2Label' => 20, 'passwordPlaceholder2' => 60,
        'agreeBefore' => 40, 'agreeLinkText' => 30,
    ];

    private const HREF_KEYS = ['altHref', 'forgotHref', 'agreeHref'];
    private const MEDIA_KEYS = ['logo', 'bgMedia'];

    public static function path(): string
    {
        return ROOT . self::FILE;
    }

    /** 读配置（与默认值合并并按字段清洗） */
    public static function get(): array
    {
        if (self::$cache !== null) return self::$cache;

        $saved = [];
        $file = self::path();
        if (is_file($file)) {
            $raw = @file_get_contents($file);
            $decoded = json_decode((string) $raw, true);
            if (is_array($decoded)) $saved = $decoded;
        }

        $out = [];
        foreach (self::PAGES as $pg) {
            $over = is_array($saved[$pg] ?? null) ? self::migrateLegacy($saved[$pg]) : [];
            $out[$pg] = self::sanitizePage($pg, array_merge(self::DEFAULTS[$pg], $over));
        }
        $out['updatedAt'] = (string) ($saved['updatedAt'] ?? '');
        self::$cache = $out;
        return self::$cache;
    }

    /** 保存（只认默认值里定义过的字段，逐项清洗） */
    public static function save(array $input): array
    {
        $out = [];
        foreach (self::PAGES as $pg) {
            $in = is_array($input[$pg] ?? null) ? self::migrateLegacy($input[$pg]) : [];
            $out[$pg] = self::sanitizePage($pg, array_merge(self::DEFAULTS[$pg], $in));
        }
        $out['updatedAt'] = date('Y-m-d H:i:s');
        self::writeConfig($out);
        return $out;
    }

    /** 恢复默认：$page 传 login/register 只恢复该页，传 null 恢复两页 */
    public static function reset(?string $page = null): array
    {
        $cur = self::get();
        $out = [];
        foreach (self::PAGES as $pg) {
            $src = ($page === null || $page === $pg) ? self::DEFAULTS[$pg] : $cur[$pg];
            $out[$pg] = self::sanitizePage($pg, $src);
        }
        $out['updatedAt'] = date('Y-m-d H:i:s');
        self::writeConfig($out);
        return $out;
    }

    /**
     * 旧配置兼容：左侧背景图 visualMedia + 卡片背景图 cardMedia 合并为统一背景图 bgMedia；
     * 遮罩 bgVeil 取原左侧遮罩（没有则取卡片遮罩）；旧字段不再保留。
     */
    private static function migrateLegacy(array $in): array
    {
        if (!array_key_exists('bgMedia', $in) || trim((string) $in['bgMedia']) === '') {
            foreach (['visualMedia', 'cardMedia'] as $legacy) {
                $u = self::safeMedia((string) ($in[$legacy] ?? ''), '');
                if ($u !== '') { $in['bgMedia'] = $u; break; }
            }
        }
        if (!array_key_exists('bgVeil', $in)) {
            if (array_key_exists('visualVeil', $in)) $in['bgVeil'] = $in['visualVeil'];
            elseif (array_key_exists('cardVeil', $in)) $in['bgVeil'] = $in['cardVeil'];
        }
        unset($in['visualMedia'], $in['visualVeil'], $in['cardMedia'], $in['cardVeil']);
        return $in;
    }

    /** 规范化单页配置 */
    private static function sanitizePage(string $page, array $in): array
    {
        $defs = self::DEFAULTS[$page];
        $out = [];
        foreach ($defs as $k => $dv) {
            $v = $in[$k] ?? $dv;

            if (is_bool($dv)) {
                $out[$k] = (bool) $v;
                continue;
            }
            if (is_int($dv)) {
                // 目前整型字段只有遮罩深浅，统一收敛到 0-90
                $out[$k] = max(0, min(90, (int) $v));
                continue;
            }
            if (is_array($dv)) {
                $list = is_array($v) ? $v : [];
                $clean = [];
                foreach ($list as $item) {
                    $s = preg_replace('/[\r\n\t]+/', ' ', trim((string) $item));
                    $s = mb_substr((string) $s, 0, 60, 'UTF-8');
                    if ($s !== '') $clean[] = $s;
                    if (count($clean) >= 6) break;
                }
                $out[$k] = $clean;
                continue;
            }

            $s = (string) $v;
            if ($k === 'visualTitle' || $k === 'visualDesc') {
                $s = str_replace(["\r\n", "\r"], "\n", $s);
                $lines = array_map(static fn($l) => trim($l), explode("\n", $s));
                while ($lines && $lines[0] === '') array_shift($lines);
                while ($lines && end($lines) === '') array_pop($lines);
                $out[$k] = mb_substr(implode("\n", $lines), 0, $k === 'visualTitle' ? 60 : 180, 'UTF-8');
                continue;
            }
            if ($k === 'customCss') {
                // 禁止 style 标签（大小写不敏感），防止从 style 里逃逸
                $s = preg_replace('~</?style~i', '', $s);
                $out[$k] = mb_substr((string) $s, 0, 8000, 'UTF-8');
                continue;
            }
            if (in_array($k, self::HREF_KEYS, true)) {
                $out[$k] = self::safeHref($s, $dv);
                continue;
            }
            if (in_array($k, self::MEDIA_KEYS, true)) {
                $out[$k] = self::safeMedia($s, $dv);
                continue;
            }

            $s = preg_replace('/[\x00-\x1f\x7f]+/', ' ', $s);
            $max = self::MAX_LEN[$k] ?? 60;
            $out[$k] = mb_substr(trim((string) $s), 0, $max, 'UTF-8');
        }
        return $out;
    }

    /** 链接只允许站内相对地址或 http(s)，拒绝 javascript: 等危险协议 */
    private static function safeHref(string $url, string $default): string
    {
        $s = trim(preg_replace('/[\x00-\x1f\x7f]+/', '', $url));
        if ($s === '') return $default;
        if (mb_strlen($s, 'UTF-8') > 200) return $default;
        if (preg_match('~^(?:https?://|\#|/)?[A-Za-z0-9_\-./?=&%#]*$~i', $s)) {
            return $s;
        }
        return $default;
    }

    /** 图片只允许默认 Logo 或本功能上传目录里的文件 */
    private static function safeMedia(string $path, string $default): string
    {
        $s = trim($path);
        if ($s === '') return $default === self::LOGO_DEFAULT ? self::LOGO_DEFAULT : '';
        if ($s === self::LOGO_DEFAULT) return self::LOGO_DEFAULT;
        if (preg_match('#^' . preg_quote(self::UPLOAD_DIR, '#') . '[A-Za-z0-9._\-]+$#', $s) && !str_contains($s, '..')) {
            return $s;
        }
        return $default;
    }

    /** 写回 authpages.json 并刷新内存缓存 */
    private static function writeConfig(array $cfg): void
    {
        $dir = dirname(self::path());
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        @file_put_contents(
            self::path(),
            json_encode($cfg, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT),
            LOCK_EX
        );
        self::$cache = $cfg;
    }
}

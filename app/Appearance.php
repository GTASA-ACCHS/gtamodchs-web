<?php
/**
 * 站点外观配置
 *
 * 存在 storage/appearance.json，不进数据库 —— 它属于"设计稿"，改动频繁、
 * 结构可能随版本演进，用 JSON 比塞进 settings 表更好维护，也方便直接备份/迁移。
 *
 * 读取时永远与默认值合并，所以新增字段不会让老配置失效。
 */
class Appearance
{
    private const FILE = '/storage/appearance.json';

    /** 默认外观：与现在线上一致的暖白风格，空配置时不会突然变样 */
    public const DEFAULTS = [
        'preset' => 'warm',
        'colors' => [
            'brand'   => '#d94f6d',
            'accent'  => '#7c6cf0',
            'bg'      => '#fbfaf9',
            'surface' => '#ffffff',
            'text'    => '#2b2630',
            'muted'   => '#7c7483',
            'border'  => '#e7e2e1',
            'radius'  => 14,
        ],
        'hero' => [
            'title'             => '资源无限',
            'titleAccent'       => '思想有声',
            'lead'              => '找资源、问问题、发帖子。资源经过审核，发帖与回复都有积分。',
            'searchPlaceholder' => '搜索资源、模板或帖子…',
            // 首页各区块标题下的说明文字
            'catDesc'           => '8 个分类，覆盖设计、开发、AI 与素材',
            'featuredDesc'      => '由团队人工挑选，质量经过验证',
            'latestDesc'        => '刚刚通过审核的优质内容',
            'topicsDesc'        => '来自 6 个板块的真实讨论',
            'tags'              => ['Figma', 'UI Kit', 'PSD', 'Blender', 'Notion', '字体'],
            'media'             => '',      // 背景图路径（相对根目录）
            'veil'              => 35,      // 遮罩浓度 %
            'showSearch'        => true,
        ],
        'modules' => [
            'stats'          => true,
            'categories'     => true,
            'latestResource' => true,
            'topics'         => true,
            'announcement'   => true,
        ],
        'customCss' => '',
        'cursor' => [
            'enabled'       => true,
            'style'         => 'hard',   // hard | violet | mono | custom
            'size'          => 24,       // 20 | 24 | 28 | 32
            'customDefault' => '',       // 自定义箭头源图（相对根目录）
            'customPointer' => '',       // 自定义手型源图（相对根目录）
        ],
        'updatedAt' => '',
    ];

    /** 内置预设风格 */
    public const PRESETS = [
        'warm' => [
            'name' => '暖白',
            'desc' => '默认。米白底 + 玫瑰粉，柔和耐看',
            'colors' => [
                'brand' => '#d94f6d', 'accent' => '#7c6cf0', 'bg' => '#fbfaf9',
                'surface' => '#ffffff', 'text' => '#2b2630', 'muted' => '#7c7483',
                'border' => '#e7e2e1', 'radius' => 14,
            ],
        ],
        'midnight' => [
            'name' => '深夜',
            'desc' => '深紫底色 + 霓虹粉，适合科技与游戏资源站',
            'colors' => [
                'brand' => '#fb7185', 'accent' => '#8b7cf6', 'bg' => '#12101a',
                'surface' => '#1c1926', 'text' => '#ece8f2', 'muted' => '#9d95ab',
                'border' => '#2e2838', 'radius' => 16,
            ],
        ],
        'ocean' => [
            'name' => '海盐',
            'desc' => '冷白底 + 青蓝，干净清爽，适合素材与设计站',
            'colors' => [
                'brand' => '#0ea5a4', 'accent' => '#3b82f6', 'bg' => '#f7fafb',
                'surface' => '#ffffff', 'text' => '#16232a', 'muted' => '#6b8089',
                'border' => '#dde7ea', 'radius' => 12,
            ],
        ],
        'forest' => [
            'name' => '松林',
            'desc' => '暖木底 + 墨绿，安静沉稳，适合教程与文档站',
            'colors' => [
                'brand' => '#2f855a', 'accent' => '#b7791f', 'bg' => '#faf9f5',
                'surface' => '#ffffff', 'text' => '#242a22', 'muted' => '#77816f',
                'border' => '#e4e2d8', 'radius' => 10,
            ],
        ],
        'ink' => [
            'name' => '墨纸',
            'desc' => '纯白底 + 墨黑，极简排版，字小但清晰',
            'colors' => [
                'brand' => '#1f1f22', 'accent' => '#6b6b73', 'bg' => '#ffffff',
                'surface' => '#fafafa', 'text' => '#141416', 'muted' => '#78787f',
                'border' => '#e6e6e8', 'radius' => 6,
            ],
        ],
        'sunset' => [
            'name' => '暮霞',
            'desc' => '奶油底 + 橘红，热烈一点，适合游戏与影视资源',
            'colors' => [
                'brand' => '#e8563f', 'accent' => '#e0a800', 'bg' => '#fffaf6',
                'surface' => '#ffffff', 'text' => '#2b2119', 'muted' => '#8a7668',
                'border' => '#f0e5db', 'radius' => 16,
            ],
        ],
    ];

    /** 鼠标指针内置风格 */
    public const CURSOR_STYLES = [
        'hard'   => ['name' => 'GTA 硬朗风', 'desc' => '白底黑粗边 + 金色棱线'],
        'violet' => ['name' => '品牌紫青',   'desc' => '紫青渐变 + 深色描边'],
        'mono'   => ['name' => '极简黑白',   'desc' => '白底细黑边，干净耐看'],
    ];
    public const CURSOR_SIZES = [20, 24, 28, 32];

    private static ?array $cache = null;

    public static function path(): string
    {
        return ROOT . self::FILE;
    }

    /** 读配置（与默认值深度合并） */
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

        self::$cache = self::merge(self::DEFAULTS, $saved);
        return self::$cache;
    }

    /** 保存（做字段白名单与取值范围收敛，防止写进乱七八糟的东西） */
    public static function save(array $input): array
    {
        $cur = self::get();
        $cfg = self::merge($cur, $input);

        // 颜色必须是合法色值
        foreach (['brand', 'accent', 'bg', 'surface', 'text', 'muted', 'border'] as $k) {
            $v = (string) ($cfg['colors'][$k] ?? '');
            if (!preg_match('/^#[0-9a-fA-F]{3,8}$/', $v)) {
                $cfg['colors'][$k] = self::DEFAULTS['colors'][$k];
            }
        }
        $cfg['colors']['radius'] = max(0, min(28, (int) ($cfg['colors']['radius'] ?? 14)));
        $cfg['hero']['veil'] = max(0, min(90, (int) ($cfg['hero']['veil'] ?? 35)));

        // 文案限长，避免撑爆版面
        $cfg['hero']['title'] = mb_substr(trim((string) $cfg['hero']['title']), 0, 20, 'UTF-8');
        $cfg['hero']['titleAccent'] = mb_substr(trim((string) $cfg['hero']['titleAccent']), 0, 20, 'UTF-8');
        $cfg['hero']['lead'] = mb_substr(trim((string) $cfg['hero']['lead']), 0, 120, 'UTF-8');
        $cfg['hero']['searchPlaceholder'] = mb_substr(trim((string) $cfg['hero']['searchPlaceholder']), 0, 40, 'UTF-8');
        // 区块说明文字限长，避免撑破版式
        foreach (['catDesc', 'featuredDesc', 'latestDesc', 'topicsDesc'] as $k) {
            $cfg['hero'][$k] = mb_substr(trim((string) ($cfg['hero'][$k] ?? '')), 0, 60, 'UTF-8');
        }

        // 标签：数组、去重、限 8 个
        if (!is_array($cfg['hero']['tags'])) $cfg['hero']['tags'] = [];
        $cfg['hero']['tags'] = array_slice(array_values(array_unique(array_filter(array_map(
            static fn($t) => mb_substr(trim((string) $t), 0, 12, 'UTF-8'),
            $cfg['hero']['tags']
        )))), 0, 8);

        // 预设必须是内置的，否则归为自定义
        $presets = array_keys(self::PRESETS);
        if (!in_array($cfg['preset'], $presets, true)) $cfg['preset'] = 'custom';

        // 自定义 CSS 限长，且禁止闭合标签（防止逃逸出 style）
        $cfg['customCss'] = str_replace(['</style', '<style'], '', (string) $cfg['customCss']);
        $cfg['customCss'] = mb_substr($cfg['customCss'], 0, 8000, 'UTF-8');

        // 背景图只允许站内相对路径
        $media = trim((string) $cfg['hero']['media']);
        $cfg['hero']['media'] = preg_match('#^[a-zA-Z0-9_\-/\.]+$#', $media) && !str_contains($media, '..') ? $media : '';

        // 鼠标指针：开关 / 风格 / 尺寸 / 自定义源图路径
        $cu = is_array($cfg['cursor'] ?? null) ? $cfg['cursor'] : [];
        $cu['enabled'] = !empty($cu['enabled']);
        $cuStyle = (string) ($cu['style'] ?? 'hard');
        if ($cuStyle !== 'custom' && !isset(self::CURSOR_STYLES[$cuStyle])) $cuStyle = 'hard';
        $cu['style'] = $cuStyle;
        $cu['size'] = in_array((int) ($cu['size'] ?? 24), self::CURSOR_SIZES, true) ? (int) $cu['size'] : 24;
        foreach (['customDefault', 'customPointer'] as $ck) {
            $v = (string) ($cu[$ck] ?? '');
            $cu[$ck] = preg_match('#^uploads/appearance/cursor-(default|pointer)-src\.(png|jpg|jpeg|webp)$#', $v) ? $v : '';
        }
        if ($cu['style'] === 'custom') {
            $hasSrc = $cu['customDefault'] !== '' && $cu['customPointer'] !== ''
                && is_file(ROOT . '/' . $cu['customDefault']) && is_file(ROOT . '/' . $cu['customPointer']);
            $hasDst = is_file(ROOT . '/uploads/appearance/cursor-default.png') && is_file(ROOT . '/uploads/appearance/cursor-pointer.png');
            if (!$hasSrc || !$hasDst) $cu['style'] = 'hard';
        }
        $cfg['cursor'] = $cu;

        $cfg['updatedAt'] = date('Y-m-d H:i:s');

        $dir = dirname(self::path());
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        @file_put_contents(self::path(), json_encode($cfg, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT));

        self::$cache = $cfg;
        return $cfg;
    }

    /** 生成覆盖用的 CSS（注入到前台） */
    public static function css(array $cfg = null): string
    {
        $c = ($cfg ?? self::get())['colors'];

        $hex = static fn(string $h): string => self::hexToRgbTriplet($h);

        $lines = [];
        // 主题用 [data-theme="sakura"] 定义变量，与 :root 同特异性(0,1,0)，
        // 谁后加载谁赢 —— 实测会被主题压住。用 :root:root 把特异性提到 0,2,0，稳定覆盖。
        $lines[] = ':root:root{';
        // 品牌色及其 RGB 通道（项目里大量用 rgb(var(--brand-rgb) / a) 做透明叠加）
        $lines[] = '--brand:' . $c['brand'] . ';--brand-rgb:' . $hex($c['brand']) . ';';
        $lines[] = '--accent:' . $c['accent'] . ';--blue-rgb:' . $hex($c['accent']) . ';';
        $lines[] = '--bg:' . $c['bg'] . ';';
        $lines[] = '--surface:' . $c['surface'] . ';--surface-solid:' . $c['surface'] . ';';
        $lines[] = '--text:' . $c['text'] . ';--text-2:' . $c['muted'] . ';--text-3:' . $c['muted'] . ';';
        $lines[] = '--border:' . $c['border'] . ';--border-strong:' . self::darken($c['border'], 12) . ';';
        $lines[] = '--radius:' . (int) $c['radius'] . 'px;--radius-lg:' . ((int) $c['radius'] + 6) . 'px;';

        // 这些是页面里容易被忽略的"配套"变量：导航条、下拉菜单、弹窗、代码块。
        // 只改 --bg 不改它们，切到深色预设时会露出一条白导航和白色下拉框。
        $surfaceRgb = $hex($c['surface']);
        $bgRgb      = $hex($c['bg']);
        $lines[] = '--chrome:rgb(' . $surfaceRgb . ' / .72);';
        $lines[] = '--chrome-solid:' . $c['surface'] . ';';
        $lines[] = '--deep:' . $c['surface'] . ';';
        $lines[] = '--code-bg:rgb(' . $bgRgb . ' / .55);';
        $lines[] = '--overlay:rgb(' . $hex($c['text']) . ' / .45);';
        $lines[] = '}';

        // 深色主题下的变量由主题自己管，这里只覆盖用户显式改过的部分
        $css = implode('', $lines);

        $custom = trim((string) ($cfg ?? self::get())['customCss']);
        if ($custom !== '') $css .= "\n/* 自定义 */\n" . $custom;

        return $css;
    }

    /** 指针热点（按 32 网格比例换算取整）：[箭头x, 箭头y, 手型x, 手型y] */
    public static function cursorHotspots(array $c): array
    {
        $sz = (int) ($c['size'] ?? 24);
        return [
            (int) round(2 * $sz / 32), (int) round(2 * $sz / 32),
            (int) round(8 * $sz / 32), (int) round(2 * $sz / 32),
        ];
    }

    /** 当前配置对应的指针图片（相对根目录，不含前导 /）；自定义文件不完整时回退 hard */
    public static function cursorFiles(array $c): array
    {
        $style = (string) ($c['style'] ?? 'hard');
        $size  = (int) ($c['size'] ?? 24);
        if (!in_array($size, self::CURSOR_SIZES, true)) $size = 24;
        if ($style === 'custom') {
            $d = 'uploads/appearance/cursor-default.png';
            $p = 'uploads/appearance/cursor-pointer.png';
            if (is_file(ROOT . '/' . $d) && is_file(ROOT . '/' . $p)) return [$d, $p];
            $style = 'hard';
        }
        if (!isset(self::CURSOR_STYLES[$style])) $style = 'hard';
        return ["assets/cursors/{$style}-default-{$size}.png", "assets/cursors/{$style}-pointer-{$size}.png"];
    }

    /** 全局鼠标指针 CSS（由 theme-boot.php 输出；关闭时覆盖回系统原生） */
    public static function cursorCss(array $cfg = null): string
    {
        $c = ($cfg ?? self::get())['cursor'] ?? self::DEFAULTS['cursor'];
        if (empty($c['enabled'])) {
            return ':root:root{--cursor-default:auto;--cursor-pointer:pointer;}';
        }
        [$def, $ptr] = self::cursorFiles($c);
        [$ax, $ay, $px, $py] = self::cursorHotspots($c);
        $vt = static fn(string $rel): string => is_file(ROOT . '/' . $rel) ? (string) filemtime(ROOT . '/' . $rel) : '0';
        return ':root:root{'
            . '--cursor-default:url("/' . $def . '?v=' . $vt($def) . '") ' . $ax . ' ' . $ay . ',auto;'
            . '--cursor-pointer:url("/' . $ptr . '?v=' . $vt($ptr) . '") ' . $px . ' ' . $py . ',pointer;}'
            ;
    }

    /** #d94f6d → "217 79 109" */
    private static function hexToRgbTriplet(string $hex): string
    {
        $h = ltrim($hex, '#');
        if (strlen($h) === 3) {
            $h = $h[0] . $h[0] . $h[1] . $h[1] . $h[2] . $h[2];
        }
        if (strlen($h) < 6) return '217 79 109';
        return hexdec(substr($h, 0, 2)) . ' ' . hexdec(substr($h, 2, 2)) . ' ' . hexdec(substr($h, 4, 2));
    }

    /** 把颜色压暗，用于 border-strong */
    private static function darken(string $hex, int $percent): string
    {
        $h = ltrim($hex, '#');
        if (strlen($h) === 3) $h = $h[0] . $h[0] . $h[1] . $h[1] . $h[2] . $h[2];
        if (strlen($h) < 6) return $hex;
        $f = 1 - max(0, min(100, $percent)) / 100;
        $r = (int) round(hexdec(substr($h, 0, 2)) * $f);
        $g = (int) round(hexdec(substr($h, 2, 2)) * $f);
        $b = (int) round(hexdec(substr($h, 4, 2)) * $f);
        return sprintf('#%02x%02x%02x', $r, $g, $b);
    }

    /** 深合并：只覆盖传入的键，未传的保持原值 */
    /** 列表型字段：整体替换，不能按下标深度合并 */
    private const LIST_KEYS = ['tags'];

    private static function merge(array $base, array $over): array
    {
        foreach ($over as $k => $v) {
            if (in_array($k, self::LIST_KEYS, true) && is_array($v)) {
                // 否则 ["A","B"] 会与旧值 ["A","B","C"] 按下标合并，
                // 尾部 "C" 永远删不掉；传空数组也会被当成"没改"。
                $base[$k] = array_values($v);
            } elseif (is_array($v) && isset($base[$k]) && is_array($base[$k])) {
                $base[$k] = self::merge($base[$k], $v);
            } else {
                $base[$k] = $v;
            }
        }
        return $base;
    }
}

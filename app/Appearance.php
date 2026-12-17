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
            'customId'      => '',       // 当前选中的自定义指针库条目 id
            'customDefault' => '',       // 旧版兼容：自定义箭头源图（已迁移到指针库）
            'customPointer' => '',       // 旧版兼容：自定义手型源图（已迁移到指针库）
            'customs'       => [],       // 自定义指针库：[{id,name,createdAt,defaultSrc,pointerSrc}]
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

    /** 自定义指针库目录（每组一个子目录：<id>/default-src.*、pointer-src.*、default.png、pointer.png） */
    public const CUSTOMS_DIR = 'uploads/appearance/customs';
    public const CURSOR_NAME_MAX = 30;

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
        self::migrateLegacyCursor();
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

        // 鼠标指针：开关 / 风格 / 尺寸 / 自定义指针库选中项
        // 指针库列表由专用接口维护（上传 / 重命名 / 删除），这里以磁盘里现有的库为准，忽略客户端提交的 customs
        $cu = is_array($cfg['cursor'] ?? null) ? $cfg['cursor'] : [];
        $cu['enabled'] = !empty($cu['enabled']);
        $cuStyle = (string) ($cu['style'] ?? 'hard');
        if ($cuStyle !== 'custom' && !isset(self::CURSOR_STYLES[$cuStyle])) $cuStyle = 'hard';
        $cu['style'] = $cuStyle;
        $cu['size'] = in_array((int) ($cu['size'] ?? 24), self::CURSOR_SIZES, true) ? (int) $cu['size'] : 24;
        $library = self::sanitizeCustoms($cur['cursor']['customs'] ?? []);
        $cu['customs'] = $library;
        $ids = array_column($library, 'id');
        $cid = (string) ($cu['customId'] ?? '');
        if (!in_array($cid, $ids, true)) $cid = $ids[0] ?? '';
        $cu['customId'] = $cid;
        $cu['customDefault'] = '';
        $cu['customPointer'] = '';
        if ($cu['style'] === 'custom') {
            $entry = null;
            foreach ($library as $it) {
                if ($it['id'] === $cid) { $entry = $it; break; }
            }
            $hasDst = $entry
                && is_file(ROOT . '/' . self::customFinalRel($entry, 'default'))
                && is_file(ROOT . '/' . self::customFinalRel($entry, 'pointer'))
                && is_file(ROOT . '/' . $entry['defaultSrc'])
                && is_file(ROOT . '/' . $entry['pointerSrc']);
            if (!$hasDst) $cu['style'] = 'hard';
        }
        $cfg['cursor'] = $cu;

        $cfg['updatedAt'] = date('Y-m-d H:i:s');

        self::writeConfig($cfg);
        return $cfg;
    }

    /** 写回 appearance.json 并刷新内存缓存 */
    private static function writeConfig(array $cfg): void
    {
        $dir = dirname(self::path());
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        @file_put_contents(self::path(), json_encode($cfg, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT));
        self::$cache = $cfg;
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
            $entry = self::activeCustom($c);
            if ($entry) {
                $d = self::customFinalRel($entry, 'default');
                $p = self::customFinalRel($entry, 'pointer');
                if (is_file(ROOT . '/' . $d) && is_file(ROOT . '/' . $p)) return [$d, $p];
            }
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

    /** 指针库条目成品 PNG 路径（相对根目录） */
    public static function customFinalRel(array $entry, string $type): string
    {
        return self::CUSTOMS_DIR . '/' . $entry['id'] . '/' . $type . '.png';
    }

    /** 指针库源图路径白名单校验 */
    private static function isCustomSrc(string $id, string $type, string $path): bool
    {
        return (bool) preg_match('#^' . preg_quote(self::CUSTOMS_DIR, '#') . '/' . $id . '/' . $type . '-src\.(png|jpg|jpeg|webp)$#', $path);
    }

    /** 规范化指针库列表（id / 名称 / 路径白名单） */
    public static function sanitizeCustoms($list): array
    {
        if (!is_array($list)) return [];
        $out = [];
        $seen = [];
        foreach ($list as $it) {
            if (!is_array($it)) continue;
            $id = (string) ($it['id'] ?? '');
            if (!preg_match('/^[a-f0-9]{8,16}$/', $id) || isset($seen[$id])) continue;
            $d = (string) ($it['defaultSrc'] ?? '');
            $p = (string) ($it['pointerSrc'] ?? '');
            if (!self::isCustomSrc($id, 'default', $d) || !self::isCustomSrc($id, 'pointer', $p)) continue;
            $seen[$id] = true;
            $name = self::cleanCursorName((string) ($it['name'] ?? ''));
            if ($name === '') $name = '我的指针';
            $created = (string) ($it['createdAt'] ?? '');
            if (!preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $created)) $created = date('Y-m-d H:i:s');
            $out[] = [
                'id'         => $id,
                'name'       => $name,
                'createdAt'  => $created,
                'defaultSrc' => $d,
                'pointerSrc' => $p,
            ];
        }
        return $out;
    }

    /** 清理指针名称：去控制字符、斜杠，限长 */
    private static function cleanCursorName(string $name): string
    {
        $name = str_replace(['/', '\\'], '', $name);
        $name = preg_replace('/[\x00-\x1F\x7F]+/u', '', $name) ?? '';
        return mb_substr(trim($name), 0, self::CURSOR_NAME_MAX, 'UTF-8');
    }

    /** 指针库中源图文件仍在的条目（按保存顺序） */
    public static function cursorLibrary(?array $c = null): array
    {
        $c = $c ?? (self::get()['cursor'] ?? []);
        $out = [];
        foreach (self::sanitizeCustoms($c['customs'] ?? []) as $it) {
            if (is_file(ROOT . '/' . $it['defaultSrc']) && is_file(ROOT . '/' . $it['pointerSrc'])) $out[] = $it;
        }
        return $out;
    }

    /** 当前选中的自定义指针条目（customId 不在库中时回退到第一条；无则 null） */
    public static function activeCustom(array $c): ?array
    {
        $lib = self::cursorLibrary($c);
        if (!$lib) return null;
        $cid = (string) ($c['customId'] ?? '');
        foreach ($lib as $it) {
            if ($it['id'] === $cid) return $it;
        }
        return $lib[0];
    }

    /** 生成不重复的指针库条目 id（8 位十六进制） */
    public static function genCustomId(array $customs = []): string
    {
        $used = [];
        foreach ($customs as $it) $used[(string) ($it['id'] ?? '')] = true;
        do {
            $id = bin2hex(random_bytes(4));
        } while (isset($used[$id]));
        return $id;
    }

    /** 生成库内不重复的显示名（超出上限自动截断，重名追加 2、3…） */
    public static function nextCursorName(string $base, array $customs = []): string
    {
        $base = preg_replace('/\.(zip|png|jpe?g|webp)$/i', '', trim($base)) ?? '';
        $base = self::cleanCursorName($base);
        if ($base === '') $base = '我的指针';
        $used = [];
        foreach ($customs as $it) $used[mb_strtolower((string) ($it['name'] ?? ''), 'UTF-8')] = true;
        if (!isset($used[mb_strtolower($base, 'UTF-8')])) return $base;
        for ($n = 2; $n < 1000; $n++) {
            $suffix = ' ' . $n;
            $cand = mb_substr($base, 0, self::CURSOR_NAME_MAX - mb_strlen($suffix, 'UTF-8'), 'UTF-8') . $suffix;
            if (!isset($used[mb_strtolower($cand, 'UTF-8')])) return $cand;
        }
        return $base;
    }

    /** 追加一条指针库条目并持久化（不改变已保存的选中项） */
    public static function addCursorEntry(array $entry): array
    {
        $clean = self::sanitizeCustoms([$entry]);
        if (!$clean) throw new InvalidArgumentException('指针条目无效');
        $entry = $clean[0];
        $cfg = self::get();
        $cu = $cfg['cursor'];
        $lib = self::sanitizeCustoms($cu['customs'] ?? []);
        $lib[] = $entry;
        $cu['customs'] = $lib;
        $cfg['cursor'] = $cu;
        $cfg['updatedAt'] = date('Y-m-d H:i:s');
        self::writeConfig($cfg);
        return ['entry' => $entry, 'customs' => self::cursorLibrary($cu)];
    }

    /** 重命名指针库条目并持久化 */
    public static function renameCursorEntry(string $id, string $name): array
    {
        $name = self::cleanCursorName($name);
        if ($name === '') throw new InvalidArgumentException('名称不能为空');
        $cfg = self::get();
        $cu = $cfg['cursor'];
        $lib = self::sanitizeCustoms($cu['customs'] ?? []);
        $found = false;
        foreach ($lib as &$it) {
            if ($it['id'] === $id) {
                $it['name'] = $name;
                $found = true;
                break;
            }
        }
        unset($it);
        if (!$found) throw new InvalidArgumentException('指针条目不存在或已被删除');
        $cu['customs'] = $lib;
        $cfg['cursor'] = $cu;
        $cfg['updatedAt'] = date('Y-m-d H:i:s');
        self::writeConfig($cfg);
        $entry = null;
        foreach ($lib as $it) {
            if ($it['id'] === $id) { $entry = $it; break; }
        }
        return ['entry' => $entry, 'customs' => self::cursorLibrary($cu)];
    }

    /** 更新条目某一侧的源图路径并持久化（单图替换时调用） */
    public static function updateCursorEntrySource(string $id, string $type, string $srcRel): array
    {
        if (!in_array($type, ['default', 'pointer'], true)) throw new InvalidArgumentException('指针类型不正确');
        $cfg = self::get();
        $cu = $cfg['cursor'];
        $lib = self::sanitizeCustoms($cu['customs'] ?? []);
        $found = false;
        foreach ($lib as &$it) {
            if ($it['id'] === $id) {
                if (!self::isCustomSrc($id, $type, $srcRel)) throw new InvalidArgumentException('源图路径不合法');
                $it[$type . 'Src'] = $srcRel;
                $found = true;
                break;
            }
        }
        unset($it);
        if (!$found) throw new InvalidArgumentException('指针条目不存在或已被删除');
        $cu['customs'] = $lib;
        $cfg['cursor'] = $cu;
        $cfg['updatedAt'] = date('Y-m-d H:i:s');
        self::writeConfig($cfg);
        $entry = null;
        foreach ($lib as $it) {
            if ($it['id'] === $id) { $entry = $it; break; }
        }
        return ['entry' => $entry, 'customs' => self::cursorLibrary($cu)];
    }

    /** 删除指针库条目（含磁盘文件）并持久化；若删的是选中项则顺延到第一条或回退内置硬朗风 */
    public static function removeCursorEntry(string $id): array
    {
        $cfg = self::get();
        $cu = $cfg['cursor'];
        $lib = self::sanitizeCustoms($cu['customs'] ?? []);
        $target = null;
        $rest = [];
        foreach ($lib as $it) {
            if ($it['id'] === $id) $target = $it;
            else $rest[] = $it;
        }
        if (!$target) throw new InvalidArgumentException('指针条目不存在或已被删除');

        $dir = ROOT . '/' . self::CUSTOMS_DIR . '/' . $target['id'];
        if (is_dir($dir)) {
            foreach (glob($dir . '/*') ?: [] as $f) {
                if (is_file($f)) @unlink($f);
            }
            @rmdir($dir);
        }

        $cu['customs'] = $rest;
        $ids = array_column($rest, 'id');
        if (!in_array((string) ($cu['customId'] ?? ''), $ids, true)) {
            $cu['customId'] = $ids[0] ?? '';
        }
        if (!$rest && ($cu['style'] ?? '') === 'custom') $cu['style'] = 'hard';
        $cfg['cursor'] = $cu;
        $cfg['updatedAt'] = date('Y-m-d H:i:s');
        self::writeConfig($cfg);
        return [
            'removed'    => $target['name'],
            'customs'    => self::cursorLibrary($cu),
            'selectedId' => (string) $cu['customId'],
            'style'      => (string) ($cu['style'] ?? 'hard'),
        ];
    }

    /** 迁移旧版单组自定义指针（uploads/appearance/cursor-*-src.* + cursor-*.png）到指针库，一次生效 */
    private static function migrateLegacyCursor(): void
    {
        $cfg = self::$cache;
        $cu = $cfg['cursor'] ?? [];
        if (!empty($cu['customs'])) return;
        $legacy = [
            'default' => (string) ($cu['customDefault'] ?? ''),
            'pointer' => (string) ($cu['customPointer'] ?? ''),
        ];
        foreach (['default', 'pointer'] as $t) {
            if (!preg_match('#^uploads/appearance/cursor-' . $t . '-src\.(png|jpg|jpeg|webp)$#', $legacy[$t])) return;
            if (!is_file(ROOT . '/' . $legacy[$t]) || !is_file(ROOT . '/uploads/appearance/cursor-' . $t . '.png')) return;
        }
        $id = self::genCustomId([]);
        $dirRel = self::CUSTOMS_DIR . '/' . $id;
        $dir = ROOT . '/' . $dirRel;
        if (!is_dir($dir) && !@mkdir($dir, 0755, true)) return;
        $entry = ['id' => $id, 'name' => '我的指针', 'createdAt' => date('Y-m-d H:i:s')];
        foreach (['default', 'pointer'] as $t) {
            $ext = strtolower((string) pathinfo($legacy[$t], PATHINFO_EXTENSION));
            $oldSrc = ROOT . '/' . $legacy[$t];
            $newSrc = $dir . '/' . $t . '-src.' . $ext;
            $oldFinal = ROOT . '/uploads/appearance/cursor-' . $t . '.png';
            $newFinal = $dir . '/' . $t . '.png';
            $okSrc = @rename($oldSrc, $newSrc);
            if (!$okSrc) $okSrc = @copy($oldSrc, $newSrc);
            $okFinal = @rename($oldFinal, $newFinal);
            if (!$okFinal) $okFinal = @copy($oldFinal, $newFinal);
            if (!$okSrc || !$okFinal) return;
            @unlink($oldSrc);
            @unlink($oldFinal);
            $entry[$t . 'Src'] = $dirRel . '/' . $t . '-src.' . $ext;
        }
        $cu['customs'] = [$entry];
        $cu['customId'] = $id;
        $cu['customDefault'] = '';
        $cu['customPointer'] = '';
        $cfg['cursor'] = $cu;
        self::writeConfig($cfg);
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

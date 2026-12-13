<?php
/**
 * 图标库（后台「图标库」）
 *
 * 站点自带的线性图标（js/ui.js 的 ICON_PATHS）与 GTA 位图标识是代码内置的，
 * 这里只管理站长自己加的图标：SVG 线条、上传的图片、单个 Emoji。
 *
 * 三者共用同一个「标识字符串」保存进分类 / 板块的 icon 字段，
 * 所以前台渲染、图标选择器都不用区分来源，只要认得这个标识即可。
 */

class Icons
{
    public const KINDS = ['svg', 'image', 'emoji'];

    /** SVG 内联代码上限（字符） */
    public const MAX_SVG = 4000;
    /** 图片图标上限 */
    public const MAX_IMAGE = 512 * 1024;
    public const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'];

    /** 内置标识：自定义图标不允许占用，避免和代码里的图标打架 */
    public const RESERVED = [
        'search', 'bell', 'menu', 'close', 'down', 'download', 'upload', 'star', 'heart',
        'eye', 'chat', 'clock', 'user', 'settings', 'logout', 'plus', 'check', 'fire',
        'layers', 'sparkle', 'pin', 'lock', 'eyeOff', 'award', 'reply', 'quote', 'edit',
        'trash', 'link', 'copy', 'trend', 'grid', 'hash', 'users', 'calendar', 'info',
        'alert', 'help', 'megaphone', 'server', 'palette', 'bold', 'code', 'list',
        'filter', 'arrowRight', 'pen', 'bookmark', 'book', 'film', 'cube', 'sheet',
        'pad', 'compass', 'ban', 'inbox', 'file', 'gift', 'globe', 'lockOpen', 'image',
        'write', 'envelope',
        'gta-iii', 'gta-iv', 'gta-sa', 'gta-v', 'gta-vi', 'gta-vc', 'gta-vcs', 'gta-lcs',
    ];

    /** SVG 只留纯图形标签，脚本、样式、外链一律丢弃 */
    private const SVG_TAGS = [
        'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'g',
    ];
    private const SVG_ATTRS = [
        'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2',
        'width', 'height', 'points', 'transform', 'fill', 'fill-rule', 'clip-rule',
        'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray',
        'opacity', 'fill-opacity', 'stroke-opacity',
    ];

    /* ---------------- 建表 ---------------- */

    /** 幂等建表：老站升级无需重装 */
    public static function ensureTable(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;

        try {
            DB::conn();                       // 先连一次，driver 才是真实值（sqlite / mysql）
            $driver = DB::driver();
            if ($driver === 'sqlite') {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS icon_library (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  label      TEXT NOT NULL,
  keywords   TEXT,
  kind       TEXT NOT NULL DEFAULT 'svg',
  payload    TEXT,
  sort       INTEGER NOT NULL DEFAULT 0,
  enabled    INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
)");
            } else {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS icon_library (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name       VARCHAR(40) NOT NULL,
  label      VARCHAR(60) NOT NULL,
  keywords   VARCHAR(200) DEFAULT NULL,
  kind       VARCHAR(10) NOT NULL DEFAULT 'svg',
  payload    LONGTEXT,
  sort       INT NOT NULL DEFAULT 0,
  enabled    TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $t) {
            app_log('icon_library ensure failed: ' . $t->getMessage());
        }
    }

    /* ---------------- 读取 ---------------- */

    public static function all(bool $onlyEnabled = false): array
    {
        self::ensureTable();
        $sql = 'SELECT * FROM icon_library';
        if ($onlyEnabled) $sql .= ' WHERE enabled = 1';
        $sql .= ' ORDER BY sort ASC, id ASC';
        $rows = DB::all($sql);
        return array_map([self::class, 'decorate'], $rows);
    }

    /** 给前端的精简结构，字段名与图标选择器一一对应 */
    public static function publicList(): array
    {
        $out = [];
        foreach (self::all(true) as $r) {
            $item = [
                'name'     => $r['name'],
                'label'    => $r['label'],
                'keywords' => $r['keywords'],
                'kind'     => $r['kind'],
            ];
            if ($r['kind'] === 'image') $item['url'] = $r['url'];
            elseif ($r['kind'] === 'emoji') $item['text'] = $r['payload'];
            else $item['svg'] = $r['payload'];
            $out[] = $item;
        }
        return $out;
    }

    public static function find(int $id): ?array
    {
        self::ensureTable();
        $row = DB::one('SELECT * FROM icon_library WHERE id = ?', [$id]);
        return $row ? self::decorate($row) : null;
    }

    public static function byName(string $name): ?array
    {
        self::ensureTable();
        $row = DB::one('SELECT * FROM icon_library WHERE name = ?', [$name]);
        return $row ? self::decorate($row) : null;
    }

    private static function decorate(array $r): array
    {
        $r['id']      = (int) $r['id'];
        $r['sort']    = (int) $r['sort'];
        $r['enabled'] = (int) $r['enabled'];
        if (($r['kind'] ?? '') === 'image') {
            $r['url'] = (string) $r['payload'];
        }
        return $r;
    }

    /* ---------------- 写入 ---------------- */

    /** 校验并规整输入；$id 为 0 表示新建 */
    public static function prepare(array $in, int $id = 0): array
    {
        $name = strtolower(trim((string) ($in['name'] ?? '')));
        if ($name === '') throw new ApiError('请填写图标标识');
        if (!preg_match('/^[a-z0-9][a-z0-9-]{0,29}$/', $name)) {
            throw new ApiError('图标标识只能用小写字母、数字与连字符，且以字母或数字开头');
        }
        if (in_array($name, self::RESERVED, true)) {
            throw new ApiError('「' . $name . '」已被内置图标占用，换一个标识');
        }
        $dup = DB::one('SELECT id FROM icon_library WHERE name = ?', [$name]);
        if ($dup && (int) $dup['id'] !== $id) throw new ApiError('标识「' . $name . '」已经存在');

        $label = trim((string) ($in['label'] ?? ''));
        if ($label === '') throw new ApiError('请填写显示名称');
        if (mb_strlen($label) > 20) throw new ApiError('显示名称最多 20 个字');

        $keywords = trim((string) ($in['keywords'] ?? ''));
        if (mb_strlen($keywords) > 100) throw new ApiError('搜索关键词最多 100 个字');

        $kind = strtolower(trim((string) ($in['kind'] ?? 'svg')));
        if (!in_array($kind, self::KINDS, true)) throw new ApiError('不支持的图标类型');

        $payload = trim((string) ($in['payload'] ?? ''));
        if ($kind === 'svg') {
            $payload = self::sanitizeSvg($payload);
            if ($payload === '') throw new ApiError('SVG 代码里没有可用的图形，请检查 path / circle 等标签');
        } elseif ($kind === 'image') {
            if ($payload === '' || !preg_match('#^uploads/icons/[a-z0-9]+\.[a-z0-9]{2,5}$#i', $payload)) {
                throw new ApiError('请先上传图标图片');
            }
            if (!is_file(ROOT . '/' . $payload)) throw new ApiError('图标图片不存在，请重新上传');
        } else {
            if ($payload === '') throw new ApiError('请填写一个 Emoji 字符');
            if (mb_strlen($payload) > 4) throw new ApiError('Emoji 最多 4 个字符');
        }

        return [
            'name'     => $name,
            'label'    => $label,
            'keywords' => $keywords,
            'kind'     => $kind,
            'payload'  => $payload,
            'sort'     => (int) ($in['sort'] ?? 0),
            'enabled'  => array_key_exists('enabled', $in) && !$in['enabled'] ? 0 : 1,
        ];
    }

    public static function create(array $in): array
    {
        self::ensureTable();
        $d = self::prepare($in, 0);
        $now = now_str();
        $id = DB::insert('icon_library', $d + ['created_at' => $now, 'updated_at' => $now]);
        return self::find($id) ?? [];
    }

    public static function update(int $id, array $in): array
    {
        self::ensureTable();
        $old = self::find($id);
        if (!$old) throw new ApiError('图标不存在', 404);

        $d = self::prepare($in, $id);
        $d['enabled'] = array_key_exists('enabled', $in)
            ? (!empty($in['enabled']) ? 1 : 0)
            : (int) $old['enabled'];
        $d['updated_at'] = now_str();
        DB::update('icon_library', $d, 'id = ?', [$id]);

        // 换了图形就把旧图片文件删掉，避免 uploads 里堆垃圾
        if ($old['kind'] === 'image' && $old['payload'] !== $d['payload']) {
            self::removeImage((string) $old['payload']);
        }
        return self::find($id) ?? [];
    }

    public static function setEnabled(int $id, bool $on): array
    {
        self::ensureTable();
        $old = self::find($id);
        if (!$old) throw new ApiError('图标不存在', 404);
        DB::update('icon_library', ['enabled' => $on ? 1 : 0, 'updated_at' => now_str()], 'id = ?', [$id]);
        return self::find($id) ?? [];
    }

    public static function destroy(int $id): void
    {
        self::ensureTable();
        $old = self::find($id);
        if (!$old) throw new ApiError('图标不存在', 404);
        DB::exec('DELETE FROM icon_library WHERE id = ?', [$id]);
        if ($old['kind'] === 'image') self::removeImage((string) $old['payload']);
    }

    /* ---------------- 图片上传 ---------------- */

    public static function saveImage(array $file): array
    {
        if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            throw new ApiError('请选择要上传的图标图片');
        }
        if ((int) $file['size'] > self::MAX_IMAGE) throw new ApiError('图标图片不能超过 512KB');

        $ext = safe_ext((string) ($file['name'] ?? ''));
        if (!in_array($ext, self::IMAGE_EXT, true)) {
            throw new ApiError('图标仅支持 PNG / JPG / WEBP / GIF / SVG');
        }
        if ($ext !== 'svg') {
            $info = @getimagesize($file['tmp_name']);
            if (!$info) throw new ApiError('这个文件不是有效的图片');
        }

        $name = random_name(8) . '.' . $ext;
        $dir = upload_dir('icons');
        if (!@move_uploaded_file($file['tmp_name'], $dir . '/' . $name)) {
            throw new ApiError('图标保存失败，请检查 uploads 目录权限', 500);
        }

        // 上传的 SVG 也可能带脚本，落盘前按行内图形的白名单清洗一遍
        if ($ext === 'svg') {
            $raw = (string) @file_get_contents($dir . '/' . $name);
            $inner = self::sanitizeSvg($raw);
            if ($inner === '') {
                @unlink($dir . '/' . $name);
                throw new ApiError('SVG 里没有可用的图形');
            }
            $body = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' . $inner . '</svg>';
            @file_put_contents($dir . '/' . $name, $body);
        }

        return ['url' => 'uploads/icons/' . $name, 'name' => $name];
    }

    public static function removeImage(string $path): void
    {
        if (!preg_match('#^uploads/icons/[a-z0-9]+\.[a-z0-9]{2,5}$#i', $path)) return;
        $abs = ROOT . '/' . $path;
        if (is_file($abs)) @unlink($abs);
    }

    /* ---------------- SVG 清洗 ---------------- */

    /**
     * 只保留图形标签与几何/描边属性。
     * 站点会把这段代码内联进 <svg>，所以 script、on*、href 一律不能留。
     */
    public static function sanitizeSvg(string $raw): string
    {
        $raw = trim($raw);
        if ($raw === '') return '';
        if (mb_strlen($raw) > self::MAX_SVG) throw new ApiError('SVG 代码太长了，最多 ' . self::MAX_SVG . ' 个字符');

        // 兼容整段粘贴的 <svg>…</svg>，只取内部图形
        if (preg_match('#^\s*<svg\b[^>]*>(.*)</svg>\s*$#is', $raw, $m)) $raw = $m[1];
        $raw = preg_replace('#<!--.*?-->#s', '', $raw);
        $raw = preg_replace('#<\?xml\b[^>]*\?>#i', '', $raw);

        // 只收白名单标签，标签之间的文字（脚本残留等）一并丢掉
        if (!preg_match_all(
            '#<\s*(/?)\s*([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"\']|"[^"]*"|\'[^\']*\')*)>#',
            $raw,
            $tags,
            PREG_SET_ORDER
        )) {
            return '';
        }

        $out = '';
        foreach ($tags as $m) {
            $tag = strtolower($m[2]);
            if (!in_array($tag, self::SVG_TAGS, true)) continue;
            if ($m[1] === '/') {
                $out .= '</' . $tag . '>';
                continue;
            }

            $attrs = '';
            preg_match_all('#([a-zA-Z][a-zA-Z0-9:-]*)\s*=\s*("[^"]*"|\'[^\']*\'|[^\s>]+)#', $m[3], $mm, PREG_SET_ORDER);
            foreach ($mm as $a) {
                $key = strtolower($a[1]);
                if (!in_array($key, self::SVG_ATTRS, true)) continue;
                $val = trim($a[2], "\"'");
                // 数值、路径、颜色都能覆盖；带引号、尖括号或函数调用的一律丢弃
                if ($val === '' || preg_match('#[<>"\';{}]#', $val)) continue;
                $attrs .= ' ' . $key . '="' . htmlspecialchars($val, ENT_QUOTES, 'UTF-8') . '"';
            }
            $selfClose = str_ends_with(rtrim($m[3]), '/');
            $out .= '<' . $tag . $attrs . ($selfClose ? '/>' : '>');
        }

        $out = trim($out);
        // 只有一个空 <g> 之类的情况也视为无效
        if (!preg_match('#<(path|circle|rect|line|polyline|polygon|ellipse)\b#i', $out)) return '';
        return $out;
    }
}

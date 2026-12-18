<?php
/**
 * 表情包库（后台「素材库 → 表情包」）
 *
 * 站长上传的图片/GIF/SVG 表情存在 uploads/stickers/，数据库 stickers 表记录名称、分组与排序。
 * 前台内容里用 [sticker:标识] 引用，展示时替换为对应图片；
 * 只认素材库里的启用项，用户无法伪造外链图片标记。
 */

class Stickers
{
    /** 单张表情上限 60MB */
    public const MAX_FILE = 60 * 1024 * 1024;
    /** ZIP 导入包上限（受 PHP upload_max_filesize 50M 限制） */
    public const MAX_ZIP = 38 * 1024 * 1024;
    /** ZIP 内最多处理的文件数 */
    public const MAX_ZIP_ENTRIES = 300;
    public const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'];

    /* ---------------- 建表 ---------------- */

    public static function ensureTable(): void
    {
        static $done = false;
        if ($done) return;

        try {
            DB::conn();
            $driver = DB::driver();
            if ($driver === 'sqlite') {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS stickers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  label      TEXT NOT NULL,
  group_name TEXT NOT NULL DEFAULT '默认',
  keywords   TEXT,
  url        TEXT NOT NULL,
  ext        TEXT NOT NULL DEFAULT 'png',
  size       INTEGER NOT NULL DEFAULT 0,
  width      INTEGER NOT NULL DEFAULT 0,
  height     INTEGER NOT NULL DEFAULT 0,
  sort       INTEGER NOT NULL DEFAULT 0,
  enabled    INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
)");
        } else {
            DB::conn()->exec("CREATE TABLE IF NOT EXISTS stickers (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name       VARCHAR(40) NOT NULL,
  label      VARCHAR(60) NOT NULL,
  group_name VARCHAR(40) NOT NULL DEFAULT '默认',
  keywords   VARCHAR(200) DEFAULT NULL,
  url        VARCHAR(200) NOT NULL,
  ext        VARCHAR(10) NOT NULL DEFAULT 'png',
  size       INT UNSIGNED NOT NULL DEFAULT 0,
  width      INT UNSIGNED NOT NULL DEFAULT 0,
  height     INT UNSIGNED NOT NULL DEFAULT 0,
  sort       INT NOT NULL DEFAULT 0,
  enabled    TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_sticker_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
            // 旧分组名迁移：gta_trilogy_stickers → GTA三巨头（一次性，成功后写设置标记）
            if (Settings::get('stickers.rename_gta_trilogy', '') !== '1') {
                DB::exec("UPDATE stickers SET group_name = ? WHERE LOWER(group_name) = 'gta_trilogy_stickers'", ['GTA三巨头']);
                Settings::put('stickers.rename_gta_trilogy', '1');
            }
            $done = true;
        } catch (Throwable $t) {
            app_log('stickers ensure failed: ' . $t->getMessage());
        }
    }

    /* ---------------- 读取 ---------------- */

    public static function all(bool $onlyEnabled = false): array
    {
        self::ensureTable();
        $sql = 'SELECT * FROM stickers';
        if ($onlyEnabled) $sql .= ' WHERE enabled = 1';
        $sql .= ' ORDER BY sort ASC, id ASC';
        $rows = DB::all($sql);
        return array_map([self::class, 'decorate'], $rows);
    }

    /** 前台清单：只给启用中的表情 */
    public static function publicList(): array
    {
        $out = [];
        foreach (self::all(true) as $r) {
            $out[] = [
                'name'     => $r['name'],
                'label'    => $r['label'],
                'group'    => $r['group'],
                'keywords' => $r['keywords'],
                'url'      => $r['url'],
                'ext'      => $r['ext'],
            ];
        }
        return $out;
    }

    public static function find(int $id): ?array
    {
        self::ensureTable();
        $row = DB::one('SELECT * FROM stickers WHERE id = ?', [$id]);
        return $row ? self::decorate($row) : null;
    }

    public static function byName(string $name): ?array
    {
        self::ensureTable();
        $row = DB::one('SELECT * FROM stickers WHERE name = ?', [$name]);
        return $row ? self::decorate($row) : null;
    }

    private static function decorate(array $r): array
    {
        $r['id']      = (int) $r['id'];
        $r['sort']    = (int) $r['sort'];
        $r['enabled'] = (int) $r['enabled'];
        $r['size']    = (int) $r['size'];
        $r['width']   = (int) $r['width'];
        $r['height']  = (int) $r['height'];
        $r['group']   = (string) ($r['group_name'] ?? '默认');
        return $r;
    }

    /* ---------------- 写入 / 编辑 ---------------- */

    public static function update(int $id, array $in): array
    {
        self::ensureTable();
        $old = self::find($id);
        if (!$old) throw new ApiError('表情包不存在', 404);

        $name = strtolower(trim((string) ($in['name'] ?? $old['name'])));
        if ($name === '') throw new ApiError('请填写表情标识');
        if (!preg_match('/^[a-z0-9][a-z0-9_-]{0,39}$/', $name)) {
            throw new ApiError('标识只能用小写字母、数字、下划线与连字符，且以字母或数字开头');
        }
        $dup = DB::one('SELECT id FROM stickers WHERE name = ?', [$name]);
        if ($dup && (int) $dup['id'] !== $id) throw new ApiError('标识「' . $name . '」已经存在');

        $label = trim((string) ($in['label'] ?? ''));
        if ($label === '') throw new ApiError('请填写显示名称');
        if (mb_strlen($label, 'UTF-8') > 20) throw new ApiError('显示名称最多 20 个字');

        $group = self::normalizeGroup((string) ($in['group'] ?? $old['group']));

        $keywords = trim((string) ($in['keywords'] ?? ''));
        if (mb_strlen($keywords, 'UTF-8') > 100) throw new ApiError('搜索关键词最多 100 个字');

        $sort = (int) ($in['sort'] ?? $old['sort']);
        $enabled = array_key_exists('enabled', $in) ? (!empty($in['enabled']) ? 1 : 0) : (int) $old['enabled'];

        DB::update('stickers', [
            'name'       => $name,
            'label'      => $label,
            'group_name' => $group,
            'keywords'   => $keywords,
            'sort'       => $sort,
            'enabled'    => $enabled,
            'updated_at' => now_str(),
        ], 'id = ?', [$id]);

        return self::find($id) ?? [];
    }

    /** 替换表情图片：校验并落盘新图，更新元数据后清理旧图（标识 / 名称 / 分组保持不变） */
    public static function replaceImage(int $id, array $file): array
    {
        self::ensureTable();
        $old = self::find($id);
        if (!$old) throw new ApiError('表情包不存在', 404);
        if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            throw new ApiError(self::uploadErrorText((int) ($file['error'] ?? UPLOAD_ERR_NO_FILE)), 400);
        }
        if ((int) ($file['size'] ?? 0) > self::MAX_FILE) throw new ApiError('单张表情不能超过 60MB');
        $tmp = (string) ($file['tmp_name'] ?? '');
        if ($tmp === '' || !is_file($tmp)) throw new ApiError('上传文件无效');
        $bytes = @file_get_contents($tmp);
        if ($bytes === false) throw new ApiError('读取上传文件失败', 500);
        $size = strlen($bytes);
        if ($size <= 0) throw new ApiError('文件内容为空');

        $ext = safe_ext((string) ($file['name'] ?? ''));
        if (!in_array($ext, self::IMAGE_EXT, true)) throw new ApiError('仅支持 PNG / JPG / WEBP / GIF / SVG');

        $width = 0;
        $height = 0;
        if ($ext === 'svg') {
            $body = self::sanitizeSvg($bytes);
            if ($body === '') throw new ApiError('SVG 里没有可用的图形或包含不安全内容');
        } else {
            $info = @getimagesizefromstring($bytes);
            if (!$info || empty($info[0]) || empty($info[1])) throw new ApiError('这个文件不是有效的图片');
            $allowed = [
                IMAGETYPE_PNG  => ['png'],
                IMAGETYPE_JPEG => ['jpg', 'jpeg'],
                IMAGETYPE_WEBP => ['webp'],
                IMAGETYPE_GIF  => ['gif'],
            ];
            $type = (int) $info[2];
            if (!isset($allowed[$type]) || !in_array($ext, $allowed[$type], true)) {
                throw new ApiError('图片内容与扩展名不一致');
            }
            $body = $bytes;
            $width = (int) $info[0];
            $height = (int) $info[1];
        }

        $dir = upload_dir('stickers');
        $name = random_name(8) . '.' . $ext;
        if (@file_put_contents($dir . '/' . $name, $body) === false) {
            throw new ApiError('表情保存失败，请检查 uploads 目录权限', 500);
        }
        $newUrl = 'uploads/stickers/' . $name;
        try {
            DB::update('stickers', [
                'url'        => $newUrl,
                'ext'        => $ext,
                'size'       => $size,
                'width'      => $width,
                'height'     => $height,
                'updated_at' => now_str(),
            ], 'id = ?', [$id]);
        } catch (Throwable $e) {
            @unlink($dir . '/' . $name);
            throw $e;
        }
        self::removeFile((string) $old['url']);
        return self::find($id) ?? [];
    }

    public static function setEnabled(int $id, bool $on): array
    {
        self::ensureTable();
        $old = self::find($id);
        if (!$old) throw new ApiError('表情包不存在', 404);
        DB::update('stickers', ['enabled' => $on ? 1 : 0, 'updated_at' => now_str()], 'id = ?', [$id]);
        return self::find($id) ?? [];
    }

    public static function destroy(int $id): void
    {
        self::ensureTable();
        $old = self::find($id);
        if (!$old) throw new ApiError('表情包不存在', 404);
        DB::exec('DELETE FROM stickers WHERE id = ?', [$id]);
        self::removeFile((string) $old['url']);
    }

    /* ---------------- 上传 ---------------- */

    /** 单文件上传（后台批量导入时前端逐个调用，避免超过 PHP 单次上传数量限制） */
    public static function saveUploaded(array $file, string $group = ''): array
    {
        if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            throw new ApiError(self::uploadErrorText((int) ($file['error'] ?? UPLOAD_ERR_NO_FILE)), 400);
        }
        if ((int) $file['size'] > self::MAX_FILE) throw new ApiError('单张表情不能超过 60MB');
        $tmp = (string) ($file['tmp_name'] ?? '');
        if ($tmp === '' || !is_file($tmp)) throw new ApiError('上传文件无效');
        $bytes = @file_get_contents($tmp);
        if ($bytes === false) throw new ApiError('读取上传文件失败', 500);
        return self::saveBytes($bytes, (string) ($file['name'] ?? 'sticker'), $group);
    }

    /** ZIP 压缩包导入：逐个条目检查并入库，返回导入结果与跳过清单 */
    public static function importZip(array $file, string $group = ''): array
    {
        if (!class_exists('ZipArchive')) {
            throw new ApiError('服务器未启用 ZipArchive 扩展，无法导入 ZIP，请改用多选图片上传');
        }
        if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            throw new ApiError(self::uploadErrorText((int) ($file['error'] ?? UPLOAD_ERR_NO_FILE)), 400);
        }
        if ((int) $file['size'] > self::MAX_ZIP) throw new ApiError('ZIP 文件不能超过 38MB');
        $ext = safe_ext((string) ($file['name'] ?? ''));
        if ($ext !== 'zip') throw new ApiError('请上传 .zip 压缩包');
        $tmp = (string) ($file['tmp_name'] ?? '');
        if ($tmp === '' || !is_file($tmp)) throw new ApiError('上传文件无效');

        $zip = new ZipArchive();
        $open = $zip->open($tmp);
        if ($open !== true) throw new ApiError('无法打开 ZIP 文件，请确认压缩包没有损坏或加密');

        $zipBase = trim((string) pathinfo((string) $file['name'], PATHINFO_FILENAME));
        $list = trim($group);
        $imported = 0;
        $items = [];
        $skipped = [];
        $processed = 0;

        try {
            $total = $zip->numFiles;
            for ($i = 0; $i < $total; $i++) {
                if ($processed >= self::MAX_ZIP_ENTRIES) {
                    $skipped[] = ['name' => '(其余文件)', 'reason' => '单次最多处理 ' . self::MAX_ZIP_ENTRIES . ' 个文件，请分批导入'];
                    break;
                }
                $stat = $zip->statIndex($i);
                if (!$stat || empty($stat['name'])) continue;
                $entry = str_replace('\\', '/', (string) $stat['name']);
                if (str_ends_with($entry, '/')) continue; // 目录
                $baseName = basename($entry);
                if ($baseName === '' || $baseName[0] === '.') continue;
                if (str_contains($entry, '__MACOSX/') || str_starts_with($baseName, '._')) continue;
                $entryExt = safe_ext($baseName);
                if (!in_array($entryExt, self::IMAGE_EXT, true)) {
                    $skipped[] = ['name' => $entry, 'reason' => '不支持的格式'];
                    continue;
                }
                if ((int) ($stat['size'] ?? 0) > self::MAX_FILE) {
                    $skipped[] = ['name' => $entry, 'reason' => '超过 60MB'];
                    continue;
                }
                $processed++;
                $bytes = $zip->getFromIndex($i);
                if ($bytes === false) {
                    $skipped[] = ['name' => $entry, 'reason' => '读取失败'];
                    continue;
                }
                // 分组优先级：弹窗填写 > 压缩包内一级目录名 > 压缩包文件名 > 默认
                $entryGroup = $list;
                if ($entryGroup === '') {
                    $parts = explode('/', trim($entry, '/'));
                    if (count($parts) > 1 && trim($parts[0]) !== '') $entryGroup = trim($parts[0]);
                    elseif ($zipBase !== '') $entryGroup = $zipBase;
                }
                try {
                    $item = self::saveBytes($bytes, $baseName, $entryGroup);
                    $imported++;
                    if (count($items) < 30) $items[] = $item;
                } catch (Throwable $e) {
                    $skipped[] = ['name' => $entry, 'reason' => $e->getMessage()];
                }
            }
        } finally {
            $zip->close();
        }

        // 最多返回前 40 条跳过原因，避免响应过大
        $skipped = array_slice($skipped, 0, 40);
        return [
            'imported' => $imported,
            'items'    => $items,
            'skipped'  => $skipped,
        ];
    }

    /** 校验图片内容、写盘、入库（单文件与 ZIP 条目共用） */
    private static function saveBytes(string $bytes, string $origName, string $group = ''): array
    {
        self::ensureTable();
        $size = strlen($bytes);
        if ($size <= 0) throw new ApiError('文件内容为空');
        if ($size > self::MAX_FILE) throw new ApiError('单张表情不能超过 5MB');

        $ext = safe_ext($origName);
        if (!in_array($ext, self::IMAGE_EXT, true)) {
            throw new ApiError('仅支持 PNG / JPG / WEBP / GIF / SVG');
        }

        $width = 0;
        $height = 0;
        $body = '';
        if ($ext === 'svg') {
            $svg = self::sanitizeSvg($bytes);
            if ($svg === '') throw new ApiError('SVG 里没有可用的图形或包含不安全内容');
            $body = $svg;
        } else {
            $info = @getimagesizefromstring($bytes);
            if (!$info || empty($info[0]) || empty($info[1])) throw new ApiError('这个文件不是有效的图片');
            $allowedTypes = [
                IMAGETYPE_PNG  => ['png'],
                IMAGETYPE_JPEG => ['jpg', 'jpeg'],
                IMAGETYPE_WEBP => ['webp'],
                IMAGETYPE_GIF  => ['gif'],
            ];
            $type = (int) $info[2];
            if (!isset($allowedTypes[$type]) || !in_array($ext, $allowedTypes[$type], true)) {
                throw new ApiError('图片内容与扩展名不一致');
            }
            $body = $bytes;
            $width = (int) $info[0];
            $height = (int) $info[1];
        }

        $dir = upload_dir('stickers');
        $file = random_name(8) . '.' . $ext;
        $abs = $dir . '/' . $file;
        if (@file_put_contents($abs, $body) === false) {
            throw new ApiError('表情保存失败，请检查 uploads 目录权限', 500);
        }

        $name = self::uniqueName($origName);
        $label = self::labelFromName($origName);
        $groupName = self::normalizeGroup($group);
        $now = now_str();
        try {
            $id = DB::insert('stickers', [
                'name'       => $name,
                'label'      => $label,
                'group_name' => $groupName,
                'keywords'   => '',
                'url'        => 'uploads/stickers/' . $file,
                'ext'        => $ext,
                'size'       => $size,
                'width'      => $width,
                'height'     => $height,
                'sort'       => 0,
                'enabled'    => 1,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        } catch (Throwable $e) {
            @unlink($abs);
            throw $e;
        }
        return self::find((int) $id) ?? [];
    }

    /* ---------------- 辅助 ---------------- */

    private static function normalizeGroup(string $group): string
    {
        $group = trim(preg_replace('/\s+/', ' ', $group));
        if ($group === '') return '默认';
        // 兼容历史素材包目录名，后续重新导入也统一显示中文分组名
        if (strtolower($group) === 'gta_trilogy_stickers') return 'GTA三巨头';
        return mb_substr($group, 0, 20, 'UTF-8');
    }

    private static function labelFromName(string $origName): string
    {
        $base = (string) pathinfo($origName, PATHINFO_FILENAME);
        $base = trim(preg_replace('/[\s_]+/', ' ', $base));
        if ($base === '') $base = '表情';
        return mb_substr($base, 0, 20, 'UTF-8');
    }

    private static function uniqueName(string $origName): string
    {
        $base = (string) pathinfo($origName, PATHINFO_FILENAME);
        $slug = strtolower($base);
        $slug = preg_replace('/[^a-z0-9_-]+/', '-', $slug);
        $slug = trim((string) $slug, '-_');
        $slug = ltrim($slug, '_-');
        if ($slug === '' || !preg_match('/^[a-z0-9]/', $slug)) {
            $slug = 's-' . strtolower(random_name(3));
        }
        if (strlen($slug) > 32) $slug = rtrim(substr($slug, 0, 32), '-_');
        $candidate = $slug;
        $i = 2;
        while (DB::val('SELECT 1 FROM stickers WHERE name = ?', [$candidate])) {
            $suffix = '-' . $i;
            $candidate = substr($slug, 0, 40 - strlen($suffix)) . $suffix;
            $i++;
            if ($i > 9999) { $candidate = 's-' . strtolower(random_name(4)); break; }
        }
        return $candidate;
    }

    private static function uploadErrorText(int $code): string
    {
        return match ($code) {
            UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => '文件超过服务器上传大小限制',
            UPLOAD_ERR_PARTIAL => '文件只上传了一部分，请重试',
            UPLOAD_ERR_NO_FILE => '请选择要上传的文件',
            default => '上传失败（错误码 ' . $code . '）',
        };
    }

    public static function removeFile(string $url): void
    {
        if (!preg_match('#^uploads/stickers/[a-z0-9]+\.[a-z0-9]{2,5}$#i', $url)) return;
        $abs = ROOT . '/' . $url;
        if (is_file($abs)) @unlink($abs);
    }

    /* ---------------- SVG 清洗（比图标库宽一些，允许渐变/裁剪） ---------------- */

    private const SVG_TAGS = [
        'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'g',
        'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask',
    ];
    private const SVG_ATTRS = [
        'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2',
        'width', 'height', 'points', 'transform', 'fill', 'fill-rule', 'fill-opacity',
        'clip-rule', 'clip-path', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
        'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'stroke-miterlimit',
        'opacity', 'offset', 'stop-color', 'stop-opacity', 'id',
        'gradientUnits', 'gradientTransform', 'viewBox', 'preserveAspectRatio',
    ];
    /** 单张 SVG 文本上限（60MB，与图片一致） */
    private const MAX_SVG_CHARS = 60 * 1024 * 1024;

    public static function sanitizeSvg(string $raw): string
    {
        if (strlen($raw) > self::MAX_SVG_CHARS) throw new ApiError('SVG 文件不能超过 60MB');
        if (!mb_check_encoding($raw, 'UTF-8')) throw new ApiError('SVG 不是有效的 UTF-8 文本');
        foreach (["\0", "\x01", "\x02", "\x03", "\x04", "\x05", "\x06", "\x07", "\x08", "\x0B", "\x0C", "\x0E", "\x0F"] as $ch) {
            $raw = str_replace($ch, '', $raw);
        }
        $raw = trim($raw);
        if ($raw === '') return '';

        $viewBox = '';
        $rootW = 0;
        $rootH = 0;
        if (preg_match('/<svg\b([^>]*)>/i', $raw, $root)) {
            $attrsRaw = (string) $root[1];
            if (preg_match('/\bviewBox\s*=\s*"([^"]+)"/i', $attrsRaw, $m)) $viewBox = trim($m[1]);
            elseif (preg_match("/\bviewBox\s*=\s*'([^']+)'/i", $attrsRaw, $m)) $viewBox = trim($m[1]);
            if (preg_match('/\bwidth\s*=\s*"(\d+(?:\.\d+)?)/i', $attrsRaw, $m)) $rootW = (float) $m[1];
            if (preg_match('/\bheight\s*=\s*"(\d+(?:\.\d+)?)/i', $attrsRaw, $m)) $rootH = (float) $m[1];
        }
        if ($viewBox !== '' && !preg_match('/^\s*-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s*$/', $viewBox)) {
            $viewBox = '';
        }
        if ($viewBox === '' && $rootW > 0 && $rootH > 0) {
            $viewBox = '0 0 ' . round($rootW) . ' ' . round($rootH);
        }
        if ($viewBox === '') $viewBox = '0 0 512 512';

        if (preg_match('#^\s*<svg\b[^>]*>(.*)</svg>\s*$#is', $raw, $m)) $raw = $m[1];
        $raw = preg_replace('#<!--.*?-->#s', '', $raw);
        $raw = preg_replace('#<\?xml\b[^>]*\?>#i', '', $raw);
        $raw = preg_replace('#<!DOCTYPE\b[^>]*>#i', '', $raw);

        if (!preg_match_all(
            '#<\s*(/?)\s*([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"\']|"[^"]*"|\'[^\']*\')*)>#',
            $raw,
            $tags,
            PREG_SET_ORDER
        )) {
            return '';
        }

        $out = '';
        $tagWhitelist = [];
        foreach (self::SVG_TAGS as $allowedTag) $tagWhitelist[strtolower($allowedTag)] = $allowedTag;
        foreach ($tags as $tagMatch) {
            $tagLower = strtolower($tagMatch[2]);
            if (!isset($tagWhitelist[$tagLower])) continue;
            // SVG 标签区分大小写（如 linearGradient / clipPath），输出时用白名单里的标准写法
            $tag = $tagWhitelist[$tagLower];
            if ($tagMatch[1] === '/') {
                $out .= '</' . $tag . '>';
                continue;
            }
            $attrs = '';
            preg_match_all('#([a-zA-Z][a-zA-Z0-9:-]*)\s*=\s*("[^"]*"|\'[^\']*\'|[^\s>]+)#', $tagMatch[3], $attrMatches, PREG_SET_ORDER);
            foreach ($attrMatches as $a) {
                $key = strtolower($a[1]);
                $canonicalKey = null;
                foreach (self::SVG_ATTRS as $allowedKey) {
                    if (strtolower($allowedKey) === $key) { $canonicalKey = $allowedKey; break; }
                }
                if ($canonicalKey === null) continue;
                $val = trim($a[2], "\"'");
                if ($val === '' || preg_match('#[<>"\'`;{}]#', $val)) continue;
                if (preg_match('#(javascript:|expression\s*\(|data:|https?:)#i', $val)) continue;
                // url(...) 只允许引用本 SVG 内的 #id
                if (preg_match('/url\s*\(/i', $val) && !preg_match_all('/url\s*\(\s*#[A-Za-z0-9_-]+\s*\)/i', $val)) continue;
                $attrs .= ' ' . $canonicalKey . '="' . htmlspecialchars($val, ENT_QUOTES, 'UTF-8') . '"';
            }
            $selfClose = str_ends_with(rtrim($tagMatch[3]), '/');
            $out .= '<' . $tag . $attrs . ($selfClose ? '/>' : '>');
        }
        $out = trim($out);
        if ($out === '' || !preg_match('#<(path|circle|rect|line|polyline|polygon|ellipse)\b#i', $out)) return '';

        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' . htmlspecialchars($viewBox, ENT_QUOTES, 'UTF-8')
            . '" preserveAspectRatio="xMidYMid meet">' . $out . '</svg>';
    }
}

<?php
/**
 * 卡片背景包（资源分类 / 论坛板块的卡片背景）
 *
 * 一个「包」= 一张整图 + 一张人物抠像。抠像在整图里与人物像素级重合，
 * 卡片静止时由它盖住整图人物，hover 只做「原点放大 + 几像素磁吸」，
 * 因此放大后依然完整包含原形状，背景人物不会从边上露出来。
 *
 * 内置包直接放在 assets/backs/<id>/（pack.json + webp），只读；
 * 站长自己传的包存 background_packs 表，图片在 uploads/backs/，
 * 对外 id 统一是字符串：内置用目录名，自定义用 "c<数字>"。
 */

class Backgrounds
{
    public const DIR = 'assets/backs';
    public const UPLOAD = 'uploads/backs';
    public const MAX_BYTES = 3 * 1024 * 1024;
    public const EXT = ['png', 'jpg', 'jpeg', 'webp'];

    private static ?array $builtinCache = null;

    /* ---------------- 建表 ---------------- */

    public static function ensureTable(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;

        try {
            DB::conn();
            if (DB::driver() === 'sqlite') {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS background_packs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE,
  label       TEXT NOT NULL,
  hint        TEXT,
  accent      TEXT NOT NULL DEFAULT '#7c5cff',
  ratio       REAL NOT NULL DEFAULT 1.7778,
  bg          TEXT NOT NULL,
  cut         TEXT,
  cut_left    REAL NOT NULL DEFAULT 50,
  cut_top     REAL NOT NULL DEFAULT 0,
  cut_h       REAL NOT NULL DEFAULT 100,
  cut_origin  TEXT NOT NULL DEFAULT '50% 60%',
  stage_top   REAL NOT NULL DEFAULT 0,
  veil        INTEGER NOT NULL DEFAULT 70,
  sort        INTEGER NOT NULL DEFAULT 0,
  enabled     INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
)");
            } else {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS background_packs (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(40) NOT NULL,
  label       VARCHAR(60) NOT NULL,
  hint        VARCHAR(200) DEFAULT NULL,
  accent      VARCHAR(20) NOT NULL DEFAULT '#7c5cff',
  ratio       DECIMAL(8,4) NOT NULL DEFAULT 1.7778,
  bg          VARCHAR(300) NOT NULL,
  cut         VARCHAR(300) DEFAULT NULL,
  cut_left    DECIMAL(6,3) NOT NULL DEFAULT 50,
  cut_top     DECIMAL(6,3) NOT NULL DEFAULT 0,
  cut_h       DECIMAL(6,3) NOT NULL DEFAULT 100,
  cut_origin  VARCHAR(24) NOT NULL DEFAULT '50% 60%',
  stage_top   DECIMAL(6,3) NOT NULL DEFAULT 0,
  veil        TINYINT NOT NULL DEFAULT 70,
  sort        INT NOT NULL DEFAULT 0,
  enabled     TINYINT(1) NOT NULL DEFAULT 1,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $t) {
            app_log('background_packs ensure failed: ' . $t->getMessage());
        }
    }

    /* ---------------- 读取 ---------------- */

    /** 内置包：扫描 assets/backs/<id>/pack.json */
    public static function builtin(): array
    {
        if (self::$builtinCache !== null) return self::$builtinCache;

        $dir = ROOT . '/' . self::DIR;
        $out = [];
        foreach (glob($dir . '/*/pack.json') ?: [] as $file) {
            $id = basename(dirname($file));
            if (!preg_match('/^[a-z0-9][a-z0-9-]{0,39}$/', $id)) continue;

            $j = json_decode((string) @file_get_contents($file), true);
            if (!is_array($j)) continue;

            $base = self::DIR . '/' . $id . '/';
            $bg = $base . (string) ($j['bg']['w1280'] ?? $j['bg']['w640'] ?? 'bg-1280.webp');
            if (!is_file(ROOT . '/' . $bg)) continue;

            $cutRel = (string) ($j['cut']['h900'] ?? $j['cut']['h560'] ?? '');
            $cut = $cutRel !== '' && is_file(ROOT . '/' . $base . $cutRel) ? $base . $cutRel : '';

            $out[] = [
                'id'        => $id,
                'source'    => 'builtin',
                'label'     => trim((string) ($j['label'] ?? $id)),
                'game'      => trim((string) ($j['game'] ?? '')),
                'desc'      => trim((string) ($j['desc'] ?? '')),
                'accent'    => self::color((string) ($j['accent'] ?? '#7c5cff')),
                'tone'      => self::color((string) ($j['tone'] ?? '#0d0f14')),
                'ratio'     => (float) ($j['ratio'] ?? 1.7778) ?: 1.7778,
                'bg'        => $bg,
                'bg640'     => self::side($base, $j['bg']['w640'] ?? ''),
                'thumb'     => self::side($base, $j['bg']['thumb'] ?? ''),
                'cut'       => $cut,
                'cut560'    => $cut !== '' ? self::side($base, $j['cut']['h560'] ?? '') : '',
                'left'      => (float) ($j['cut']['left'] ?? 50),
                'top'       => (float) ($j['cut']['top'] ?? 0),
                'height'    => (float) ($j['cut']['height'] ?? 100),
                'origin'    => (string) ($j['cut']['origin'] ?? '50% 60%'),
                'stageTop'  => (float) ($j['stageTop'] ?? 0),
                'veil'      => max(0, min(95, (int) ($j['veil'] ?? 70))),
                'sort'      => (int) ($j['sort'] ?? 0),
                'enabled'   => 1,
            ];
        }

        usort($out, static fn($a, $b) => $a['sort'] <=> $b['sort'] ?: strcmp($a['id'], $b['id']));
        return self::$builtinCache = $out;
    }

    /** 同目录下的附属文件（不存在就返回空串） */
    private static function side(string $base, string $name): string
    {
        if ($name === '') return '';
        return is_file(ROOT . '/' . $base . $name) ? $base . $name : '';
    }

    /* ---------------- 同画布对齐 ----------------
       自定义包最容易错位的情况：抠像和整图是同一张画布导出的（隐藏背景层存透明 PNG），
       尺寸比例完全一致，理论上只有 left 0 / top 0 / height 100 才是像素级重合。
       但表单默认值是 50 / 0 / 100，站长没手动拖过就会原样存下去 —— 人物整体右移半张图。
       这里按「宽高比几乎一致」判定同画布，读的时候顺手纠正，不用重新保存。 */

    private static array $sizeCache = [];

    /** 图片像素尺寸 [w, h]，读不出来返回 [0, 0]；按路径 + 修改时间缓存 */
    private static function imageSize(string $rel): array
    {
        if ($rel === '') return [0, 0];
        $abs = ROOT . '/' . $rel;
        $key = $rel . '|' . (@filemtime($abs) ?: 0);
        if (isset(self::$sizeCache[$key])) return self::$sizeCache[$key];

        $info = @getimagesize($abs);
        return self::$sizeCache[$key] = $info ? [(int) $info[0], (int) $info[1]] : [0, 0];
    }

    /** 抠像与整图是不是同一块画布（宽高比相差 1% 以内） */
    private static function isSameCanvas(string $bg, string $cut): bool
    {
        if ($bg === '' || $cut === '') return false;
        [$bw, $bh] = self::imageSize($bg);
        [$cw, $ch] = self::imageSize($cut);
        if ($bw <= 0 || $bh <= 0 || $cw <= 0 || $ch <= 0) return false;

        $rb = $bw / $bh;
        return abs($rb - $cw / $ch) / $rb <= 0.01;
    }

    /** 位置参数还是表单默认值（说明站长没调过） */
    private static function untouched(float $left, float $top, float $height): bool
    {
        return abs($left - 50) < 0.01 && abs($top) < 0.01 && abs($height - 100) < 0.01;
    }

    public static function custom(bool $onlyEnabled = false): array
    {
        self::ensureTable();
        $sql = 'SELECT * FROM background_packs';
        if ($onlyEnabled) $sql .= ' WHERE enabled = 1';
        $sql .= ' ORDER BY sort ASC, id ASC';
        return array_map([self::class, 'decorate'], DB::all($sql));
    }

    public static function all(bool $onlyEnabled = false): array
    {
        $rows = array_merge(self::builtin(), self::custom($onlyEnabled));
        return array_values(array_filter($rows, static fn($r) => !$onlyEnabled || !empty($r['enabled'])));
    }

    /** 前端要的精简结构 */
    public static function publicList(): array
    {
        $out = [];
        foreach (self::all(true) as $r) {
            $out[] = self::publicItem($r);
        }
        return $out;
    }

    public static function publicItem(array $r): array
    {
        return [
            'id'       => $r['id'],
            'label'    => $r['label'],
            'game'     => $r['game'],
            'desc'     => $r['desc'],
            'accent'   => $r['accent'],
            'tone'     => $r['tone'] ?? '#0d0f14',
            'ratio'    => (float) $r['ratio'],
            'bg'       => self::url($r['bg']),
            'bg640'    => self::url($r['bg640'] ?? '') ?: self::url($r['bg']),
            'thumb'    => self::url($r['thumb'] ?? '') ?: self::url($r['bg']),
            'cut'      => self::url($r['cut'] ?? ''),
            'cut560'   => self::url($r['cut560'] ?? '') ?: self::url($r['cut'] ?? ''),
            'left'     => (float) $r['left'],
            'top'      => (float) $r['top'],
            'height'   => (float) $r['height'],
            'origin'   => $r['origin'],
            'stageTop' => (float) $r['stageTop'],
            'veil'     => (int) $r['veil'],
        ];
    }

    /** 相对路径转可直接用的 URL（内置走静态目录，自定义走 uploads） */
    private static function url(string $path): string
    {
        return $path === '' ? '' : $path;
    }

    public static function find(string $id): ?array
    {
        $id = trim($id);
        if ($id === '') return null;
        foreach (self::builtin() as $b) {
            if ($b['id'] === $id) return $b;
        }
        if (preg_match('/^c(\d{1,10})$/', $id, $m)) {
            self::ensureTable();
            $row = DB::one('SELECT * FROM background_packs WHERE id = ?', [(int) $m[1]]);
            if ($row) return self::decorate($row);
        }
        return null;
    }

    public static function exists(string $id): bool
    {
        return self::find($id) !== null;
    }

    private static function decorate(array $r): array
    {
        $bg   = (string) $r['bg'];
        $cut  = (string) ($r['cut'] ?? '');
        $left = (float) $r['cut_left'];
        $top  = (float) $r['cut_top'];
        $h    = (float) $r['cut_h'];

        // 老数据兜底：同画布抠像被存成了默认 50 / 0 / 100，读到就纠正（前端立刻正位）
        $sameCanvas = $cut !== '' && self::isSameCanvas($bg, $cut);
        if ($cut !== '' && self::untouched($left, $top, $h) && $sameCanvas) {
            $left = 0.0;
            $top  = 0.0;
            $h    = 100.0;
        }
        // 紧裁人物却还留着默认值：位置其实没调过，后台标出来提醒站长去拖一下
        $needsAlign = $cut !== '' && !$sameCanvas && self::untouched($left, $top, $h);

        return [
            'id'       => 'c' . (int) $r['id'],
            'dbId'     => (int) $r['id'],
            'source'   => 'custom',
            'label'    => (string) $r['label'],
            'game'     => '',
            'desc'     => (string) ($r['hint'] ?? ''),
            'accent'   => self::color((string) $r['accent']),
            'tone'     => '#0d0f14',
            'ratio'    => (float) $r['ratio'] ?: 1.7778,
            'bg'       => $bg,
            'bg640'    => $bg,
            'thumb'    => $bg,
            'cut'      => $cut,
            'cut560'   => $cut,
            'left'     => $left,
            'top'      => $top,
            'height'   => $h,
            'origin'   => (string) $r['cut_origin'],
            'stageTop' => (float) $r['stage_top'],
            'veil'     => (int) $r['veil'],
            'sort'     => (int) $r['sort'],
            'enabled'  => (int) $r['enabled'],
            'needsAlign' => $needsAlign,
        ];
    }

    private static function color(string $v): string
    {
        return preg_match('/^#[0-9a-fA-F]{6}$/', $v) ? $v : '#7c5cff';
    }

    /* ---------------- 写入 ---------------- */

    public static function prepare(array $in, int $id = 0): array
    {
        $label = trim((string) ($in['label'] ?? ''));
        if ($label === '') throw new ApiError('请填写背景包名称');
        if (mb_strlen($label) > 20) throw new ApiError('名称最多 20 个字');

        $hint = trim((string) ($in['hint'] ?? ''));
        if (mb_strlen($hint) > 100) throw new ApiError('说明最多 100 个字');

        $bg = trim((string) ($in['bg'] ?? ''));
        if (!preg_match('#^' . self::UPLOAD . '/[a-z0-9]+\.(png|jpg|jpeg|webp)$#i', $bg)) {
            throw new ApiError('请先上传背景整图');
        }
        if (!is_file(ROOT . '/' . $bg)) throw new ApiError('背景整图不存在，请重新上传');

        $cut = trim((string) ($in['cut'] ?? ''));
        if ($cut !== '') {
            if (!preg_match('#^' . self::UPLOAD . '/[a-z0-9]+\.(png|jpg|jpeg|webp)$#i', $cut)) {
                throw new ApiError('人物图路径不合法');
            }
            if (!is_file(ROOT . '/' . $cut)) throw new ApiError('人物抠像不存在，请重新上传');
        }

        $num = static function ($v, float $def, float $min, float $max): float {
            $n = is_numeric($v) ? (float) $v : $def;
            return max($min, min($max, $n));
        };

        $ratio = $num($in['ratio'] ?? 0, 1.7778, 0.5, 5);
        $origin = trim((string) ($in['origin'] ?? '50% 60%'));
        if (!preg_match('/^\d{1,3}% \d{1,3}%$/', $origin)) $origin = '50% 60%';

        $left   = round($num($in['left'] ?? 50, 50, 0, 100), 3);
        $top    = round($num($in['top'] ?? 0, 0, -20, 40), 3);
        $height = round($num($in['height'] ?? 100, 100, 20, 200), 3);

        // 同画布的抠像只有 0 / 0 / 100 才对得上；没手动调过就直接归位，别把默认 50 存进去
        if ($cut !== '' && self::untouched($left, $top, $height) && self::isSameCanvas($bg, $cut)) {
            $left = 0.0;
            $top = 0.0;
            $height = 100.0;
        }

        return [
            'name'       => 'pack-' . bin2hex(random_bytes(4)),
            'label'      => $label,
            'hint'       => $hint,
            'accent'     => self::color((string) ($in['accent'] ?? '#7c5cff')),
            'ratio'      => round($ratio, 4),
            'bg'         => $bg,
            'cut'        => $cut,
            'cut_left'   => $left,
            'cut_top'    => $top,
            'cut_h'      => $height,
            'cut_origin' => $origin,
            'stage_top'  => round($num($in['stageTop'] ?? 0, 0, -20, 20), 3),
            'veil'       => (int) $num($in['veil'] ?? 70, 70, 0, 95),
            'sort'       => (int) ($in['sort'] ?? 0),
        ];
    }

    public static function create(array $in): array
    {
        self::ensureTable();
        $d = self::prepare($in);
        $now = now_str();
        $id = DB::insert('background_packs', $d + ['enabled' => 1, 'created_at' => $now, 'updated_at' => $now]);
        return self::find('c' . $id) ?? [];
    }

    public static function update(int $id, array $in): array
    {
        self::ensureTable();
        $old = DB::one('SELECT * FROM background_packs WHERE id = ?', [$id]);
        if (!$old) throw new ApiError('背景包不存在', 404);

        $d = self::prepare($in, $id);
        unset($d['name']);
        $d['updated_at'] = now_str();
        DB::update('background_packs', $d, 'id = ?', [$id]);

        // 换了图就把旧文件删掉，避免 uploads 里堆垃圾
        foreach (['bg', 'cut'] as $k) {
            if (($old[$k] ?? '') !== '' && $old[$k] !== $d[$k]) self::removeFile((string) $old[$k]);
        }
        return self::find('c' . $id) ?? [];
    }

    public static function setEnabled(int $id, bool $on): array
    {
        self::ensureTable();
        $old = DB::one('SELECT id FROM background_packs WHERE id = ?', [$id]);
        if (!$old) throw new ApiError('背景包不存在', 404);
        DB::update('background_packs', ['enabled' => $on ? 1 : 0, 'updated_at' => now_str()], 'id = ?', [$id]);
        return self::find('c' . $id) ?? [];
    }

    public static function destroy(int $id): void
    {
        self::ensureTable();
        $old = DB::one('SELECT * FROM background_packs WHERE id = ?', [$id]);
        if (!$old) throw new ApiError('背景包不存在', 404);

        // 分类 / 板块还挂着这个包时先摘掉，避免前台拿到空引用。
        // background 可能是单值（c3）或多值列表（c1,c3,c7），需逐行从列表里剔除。
        $tag = 'c' . $id;
        foreach (['resource_categories', 'boards'] as $table) {
            foreach (DB::all("SELECT id, background FROM {$table} WHERE background LIKE '%{$tag}%'") as $row) {
                $parts = function_exists('parse_background_ids')
                    ? parse_background_ids((string) $row['background'])
                    : array_filter(array_map('trim', explode(',', (string) $row['background'])), 'strlen');
                $kept = array_values(array_filter($parts, static fn($x) => $x !== $tag));
                DB::exec("UPDATE {$table} SET background = ? WHERE id = ?", [implode(',', $kept), $row['id']]);
            }
        }
        DB::exec('DELETE FROM background_packs WHERE id = ?', [$id]);

        foreach (['bg', 'cut'] as $k) {
            if (($old[$k] ?? '') !== '') self::removeFile((string) $old[$k]);
        }
    }

    /* ---------------- 上传 ---------------- */

    /** 收一张图，能转 webp 就转（体积更小），返回相对路径 */
    public static function saveImage(array $file): array
    {
        if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            throw new ApiError('请选择要上传的图片', 400);
        }
        if ((int) $file['size'] > self::MAX_BYTES) {
            throw new ApiError('单张图不能超过 ' . round(self::MAX_BYTES / 1048576) . 'MB');
        }

        $ext = safe_ext((string) ($file['name'] ?? ''));
        if (!in_array($ext, self::EXT, true)) throw new ApiError('仅支持 PNG / JPG / WEBP');
        $info = @getimagesize($file['tmp_name']);
        if (!$info) throw new ApiError('这个文件不是有效的图片');

        $dir = upload_dir('backs');
        $name = random_name(10);
        $target = $dir . '/' . $name . '.webp';

        $converted = false;
        if (function_exists('imagewebp')) {
            $converted = self::toWebp($file['tmp_name'], $ext, $target);
        }
        if (!$converted) {
            $target = $dir . '/' . $name . '.' . $ext;
            if (!@move_uploaded_file($file['tmp_name'], $target)) {
                throw new ApiError('图片保存失败，请检查 uploads 目录权限', 500);
            }
        } else {
            @unlink($file['tmp_name']);
        }

        $rel = self::UPLOAD . '/' . basename($target);
        return [
            'url'    => $rel,
            'width'  => (int) $info[0],
            'height' => (int) $info[1],
            'ratio'  => round(((int) $info[0]) / max(1, (int) $info[1]), 4),
        ];
    }

    /** GD 转 webp：长边压到 1600 以内，透明图保留 alpha */
    private static function toWebp(string $src, string $ext, string $dst): bool
    {
        try {
            $im = match ($ext) {
                'png' => @imagecreatefrompng($src),
                'jpg', 'jpeg' => @imagecreatefromjpeg($src),
                'webp' => @imagecreatefromwebp($src),
                default => null,
            };
            if (!$im) return false;

            $w = imagesx($im);
            $h = imagesy($im);
            $max = 1600;
            if (max($w, $h) > $max) {
                $s = $max / max($w, $h);
                $nw = max(1, (int) round($w * $s));
                $nh = max(1, (int) round($h * $s));
                $small = imagecreatetruecolor($nw, $nh);
                imagealphablending($small, false);
                imagesavealpha($small, true);
                imagecopyresampled($small, $im, 0, 0, 0, 0, $nw, $nh, $w, $h);
                imagedestroy($im);
                $im = $small;
            } else {
                imagepalettetotruecolor($im);
                imagealphablending($im, true);
                imagesavealpha($im, true);
            }

            $ok = imagewebp($im, $dst, 86);
            imagedestroy($im);
            return (bool) $ok;
        } catch (Throwable $t) {
            app_log('backgrounds toWebp failed: ' . $t->getMessage());
            return false;
        }
    }

    public static function removeFile(string $path): void
    {
        if (!preg_match('#^' . self::UPLOAD . '/[a-z0-9]+\.(png|jpg|jpeg|webp)$#i', $path)) return;
        $abs = ROOT . '/' . $path;
        if (is_file($abs)) @unlink($abs);
    }
}

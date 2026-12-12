<?php
/**
 * 主题管理
 *
 * 主题 = themes/<id>/ 目录，内含：
 *   theme.json   元信息（名称、作者、预览色、支持明暗、是否内置）
 *   theme.css    设计令牌与组件覆写（必需）
 *   theme.js     可选，用来替换图标/卡片/logo 等渲染
 *
 * 当前启用哪个主题存在 storage/theme.json，由站长在后台统一设定。
 */
class Theme
{
    public const DEFAULT_ID = 'sakura';
    private const ID_RE = '/^[a-z0-9][a-z0-9_-]{0,31}$/';

    /** 允许解压的文件扩展名（上传主题包时校验） */
    private const ALLOW_EXT = [
        'css', 'js', 'json', 'svg', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'ico',
        'woff', 'woff2', 'ttf', 'otf', 'txt', 'md',
    ];

    private const MAX_FILES = 300;
    private const MAX_BYTES = 20 * 1024 * 1024;

    public static function root(): string
    {
        return ROOT . '/themes';
    }

    public static function dir(string $id = ''): string
    {
        return self::root() . ($id !== '' ? '/' . $id : '');
    }

    public static function store(): string
    {
        return ROOT . '/storage/theme.json';
    }

    public static function valid(string $id): bool
    {
        return $id !== '' && preg_match(self::ID_RE, $id) === 1;
    }

    public static function exists(string $id): bool
    {
        return self::valid($id) && is_file(self::dir($id) . '/theme.json');
    }

    public static function meta(string $id): array
    {
        if (!self::valid($id)) return [];
        $f = self::dir($id) . '/theme.json';
        if (!is_file($f)) return [];
        $j = json_decode((string) @file_get_contents($f), true);
        return is_array($j) ? $j : [];
    }

    /** 当前主题 + 明暗模式 */
    /** 默认主题不存在时（被删了）退到第一个可用主题 */
    private static function fallbackId(): string
    {
        if (self::exists(self::DEFAULT_ID)) return self::DEFAULT_ID;
        foreach ((array) glob(self::dir() . '/*', GLOB_ONLYDIR) as $d) {
            $c = basename($d);
            if (self::exists($c)) return $c;
        }
        return 'aurora';
    }

    public static function current(): array
    {
        $def = ['theme' => self::DEFAULT_ID, 'mode' => 'auto'];
        if (!is_file(self::store())) return $def;

        $raw = json_decode((string) @file_get_contents(self::store()), true);
        if (!is_array($raw)) return $def;

        $id = (string) ($raw['theme'] ?? '');
        if (!self::exists($id)) $id = self::fallbackId();

        $mode = (string) ($raw['mode'] ?? 'auto');
        if (!in_array($mode, ['auto', 'light', 'dark'], true)) $mode = 'auto';

        return ['theme' => $id, 'mode' => $mode];
    }

    /** 启用主题 */
    public static function save(string $id, string $mode): array
    {
        if (!self::exists($id)) throw new ApiError('主题不存在或未正确安装', 404);
        if (!in_array($mode, ['auto', 'light', 'dark'], true)) $mode = 'auto';

        $dir = dirname(self::store());
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        if (!is_writable($dir)) throw new ApiError('storage/ 目录不可写，无法保存主题设置', 500);

        $payload = [
            'theme'      => $id,
            'mode'       => $mode,
            'updated_at' => now_str(),
        ];
        file_put_contents(
            self::store(),
            json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT),
            LOCK_EX
        );
        return self::current();
    }

    /** 主题列表（内置在前，当前启用的置顶） */
    public static function all(): array
    {
        $cur = self::current()['theme'];
        $out = [];

        foreach ((array) glob(self::dir() . '/*', GLOB_ONLYDIR) as $d) {
            $id = basename($d);
            if (!self::valid($id)) continue;
            $meta = self::meta($id);
            if (!$meta) continue;

            $meta['id']      = $id;
            $meta['builtin'] = !empty($meta['builtin']);
            $meta['active']  = ($id === $cur);
            $meta['hasCss']  = is_file($d . '/theme.css');
            $meta['hasJs']   = is_file($d . '/theme.js');
            $meta['bytes']   = self::dirSize($d);
            $meta['fileUrl'] = 'themes/' . $id . '/';
            $out[] = $meta;
        }

        usort($out, static function ($a, $b) {
            if ($a['active'] !== $b['active']) return $a['active'] ? -1 : 1;
            if ($a['builtin'] !== $b['builtin']) return $a['builtin'] ? -1 : 1;
            return strcmp((string) ($a['name'] ?? $a['id']), (string) ($b['name'] ?? $b['id']));
        });

        return $out;
    }

    /* ---------------- 安装与删除 ---------------- */

    /**
     * 从上传的 zip 安装主题
     * @return array 安装后的主题元信息
     */
    public static function installZip(string $zipFile): array
    {
        if (!class_exists('ZipArchive')) {
            throw new ApiError('服务器未启用 ZipArchive 扩展，请把主题文件夹直接上传到 themes/ 目录', 400);
        }

        $zip = new ZipArchive();
        if ($zip->open($zipFile) !== true) {
            throw new ApiError('压缩包无法读取，请确认是有效的 zip 文件', 400);
        }

        try {
            if ($zip->numFiles > self::MAX_FILES) {
                throw new ApiError('压缩包内文件过多（上限 ' . self::MAX_FILES . ' 个）', 400);
            }

            // 1) 定位 theme.json：可能直接在根，也可能套了一层目录
            $prefix = '';
            $jsonName = null;
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $name = $zip->getNameIndex($i);
                if ($name === false) continue;
                $name = str_replace('\\', '/', $name);
                if ($name === 'theme.json') { $jsonName = $name; $prefix = ''; break; }
                if (preg_match('#^([^/]+)/theme\.json$#', $name, $m)) {
                    $jsonName = $name;
                    $prefix = $m[1] . '/';
                    break;
                }
            }
            if ($jsonName === null) {
                throw new ApiError('压缩包里找不到 theme.json，请确认这是主题包', 400);
            }

            $metaRaw = $zip->getFromName($jsonName);
            $meta = json_decode((string) $metaRaw, true);
            if (!is_array($meta)) throw new ApiError('theme.json 格式不正确', 400);

            // 2) 主题标识：优先 theme.json 的 id，否则用目录名
            $id = (string) ($meta['id'] ?? ($prefix !== '' ? rtrim($prefix, '/') : ''));
            $id = strtolower(trim($id));
            if (!self::valid($id)) {
                throw new ApiError('主题标识不合法：只允许小写字母、数字、下划线和短横线，长度 1-32', 400);
            }
            if (self::exists($id)) {
                throw new ApiError('已存在同名主题「' . $id . '」，请先在后台删除旧版本，或修改包内 theme.json 的 id', 409);
            }

            // 3) 解压到 themes/<id>，逐条校验路径
            $target = self::dir($id);
            if (!is_dir($target) && !@mkdir($target, 0755, true)) {
                throw new ApiError('无法创建主题目录，请检查 themes/ 是否可写', 500);
            }

            $total = 0;
            $written = 0;
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $name = $zip->getNameIndex($i);
                if ($name === false) continue;
                $name = str_replace('\\', '/', $name);

                if ($prefix !== '' && !str_starts_with($name, $prefix)) continue;
                $rel = $prefix !== '' ? substr($name, strlen($prefix)) : $name;
                $rel = ltrim($rel, '/');
                if ($rel === '' || str_ends_with($rel, '/')) continue;   // 目录条目

                // 防目录穿越与非法路径
                if (str_contains($rel, '..') || str_starts_with($rel, '/') || preg_match('#^[a-zA-Z]:#', $rel)) {
                    throw new ApiError('压缩包含有非法路径：' . $rel, 400);
                }
                $ext = strtolower(pathinfo($rel, PATHINFO_EXTENSION));
                if (!in_array($ext, self::ALLOW_EXT, true)) {
                    throw new ApiError('主题包内含不允许的文件类型：' . $rel, 400);
                }

                $data = $zip->getFromIndex($i);
                if ($data === false) continue;
                $total += strlen($data);
                if ($total > self::MAX_BYTES) {
                    self::rmdir($target);
                    throw new ApiError('主题包解压后超过 20MB', 400);
                }

                $dest = $target . '/' . $rel;
                $dir  = dirname($dest);
                if (!is_dir($dir) && !@mkdir($dir, 0755, true)) {
                    self::rmdir($target);
                    throw new ApiError('无法创建目录：' . $rel, 500);
                }
                file_put_contents($dest, $data);
                $written++;
            }

            // 4) 必须含 theme.css
            if (!is_file($target . '/theme.css')) {
                self::rmdir($target);
                throw new ApiError('主题包缺少 theme.css，安装已回滚', 400);
            }

            return self::meta($id) + ['id' => $id, 'files' => $written];
        } finally {
            $zip->close();
            @unlink($zipFile);
        }
    }

    /** 删除自定义主题 */
    public static function remove(string $id): void
    {
        if (!self::valid($id)) throw new ApiError('主题标识不合法', 400);
        $meta = self::meta($id);
        if (!$meta) throw new ApiError('主题不存在', 404);
        if (!empty($meta['builtin'])) throw new ApiError('内置主题不能删除', 400);
        if (self::current()['theme'] === $id) {
            throw new ApiError('正在使用的主题不能删除，请先切换到其他主题', 400);
        }
        self::rmdir(self::dir($id));
    }

    /* ---------------- 工具 ---------------- */

    /** 只删除 themes/<id> 内部，杜绝越界删除 */
    private static function rmdir(string $dir): void
    {
        $dir = rtrim(str_replace('\\', '/', $dir), '/');
        $rootDir = rtrim(str_replace('\\', '/', self::root()), '/');
        if (!str_starts_with($dir . '/', $rootDir . '/') || $dir === $rootDir) return;
        if (!is_dir($dir)) return;

        $it = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS),
            RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($it as $f) {
            $f->isDir() ? @rmdir($f->getPathname()) : @unlink($f->getPathname());
        }
        @rmdir($dir);
    }

    private static function dirSize(string $dir): int
    {
        $size = 0;
        try {
            $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS));
            foreach ($it as $f) $size += $f->getSize();
        } catch (Throwable $e) {
            return 0;
        }
        return $size;
    }
}

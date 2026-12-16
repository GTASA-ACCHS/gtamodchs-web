<?php
/**
 * 站点素材槽
 *
 * 站长可以上传自己的 Logo、首页大图、页面背景与 favicon，
 * 这些属于"站点资产"而不是主题资产 —— 换主题时品牌图依然保留。
 *
 * 文件存在 storage/assets/（该目录被 .htaccess 屏蔽，不能直接访问），
 * 读取统一走 api.php?p=site/asset&slot=logo&v=<hash>，便于加长缓存。
 */
class Assets
{
    /** 槽位定义：尺寸建议、允许格式、上限 */
    public const SLOTS = [
        'logo' => [
            'label' => '站点 Logo',
            'hint'  => '导航左上角。建议正方形，透明背景 PNG 或 SVG',
            'edge'  => 512,
            'ext'   => ['png', 'svg', 'webp'],
        ],
        'hero' => [
            'label' => '首页大图',
            'hint'  => '首页顶部横幅。建议 2400×1200 以上的横图，中部不要放重要内容',
            'edge'  => 4000,
            'ext'   => ['jpg', 'jpeg', 'png', 'webp'],
        ],
        'background' => [
            'label' => '页面背景',
            'hint'  => '铺在内容之下。建议浅色低对比图，否则文字会难读',
            'edge'  => 3000,
            'ext'   => ['jpg', 'jpeg', 'png', 'webp'],
        ],
        'favicon' => [
            'label' => '站点图标',
            'hint'  => '浏览器标签上的小图标。建议 64×64 以上，正方形',
            'edge'  => 512,
            'ext'   => ['png', 'svg'],
        ],
    ];

    private const MAX_BYTES = 60 * 1024 * 1024;

    public static function dir(): string
    {
        return ROOT . '/storage/assets';
    }

    public static function manifestFile(): string
    {
        return self::dir() . '/manifest.json';
    }

    public static function manifest(): array
    {
        $f = self::manifestFile();
        if (!is_file($f)) return [];
        $j = json_decode((string) @file_get_contents($f), true);
        return is_array($j) ? $j : [];
    }

    /** 各槽位状态：{ logo: {url, ext, size, updated} | null } */
    public static function meta(): array
    {
        $mf = self::manifest();
        $out = [];
        foreach (array_keys(self::SLOTS) as $slot) {
            $item = $mf[$slot] ?? null;
            if (!$item || !is_file(self::dir() . '/' . $item['file'])) {
                $out[$slot] = null;
                continue;
            }
            $out[$slot] = [
                'url'     => 'api.php?p=site/asset&slot=' . $slot . '&v=' . substr((string) $item['hash'], 0, 10),
                'ext'     => $item['ext'],
                'size'    => (int) $item['size'],
                'updated' => $item['updated'] ?? '',
                'w'       => (int) ($item['w'] ?? 0),
                'h'       => (int) ($item['h'] ?? 0),
            ];
        }
        return $out;
    }

    public static function validSlot(string $slot): bool
    {
        return isset(self::SLOTS[$slot]);
    }

    /** 保存上传的素材 */
    public static function save(string $slot, array $file): array
    {
        if (!self::validSlot($slot)) throw new ApiError('未知的素材位置', 400);

        $def = self::SLOTS[$slot];
        $err = (int) ($file['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($err !== UPLOAD_ERR_OK) {
            if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) {
                throw new ApiError('图片超过服务器上传限制，请压缩后再传或调大 upload_max_filesize', 400);
            }
            throw new ApiError('请选择要上传的图片', 400);
        }
        if ((int) $file['size'] > self::MAX_BYTES) {
            throw new ApiError('图片不能超过 60MB', 400);
        }

        $ext = strtolower(pathinfo((string) $file['name'], PATHINFO_EXTENSION));
        if (!in_array($ext, $def['ext'], true)) {
            throw new ApiError('格式不支持：' . $def['label'] . ' 只接受 ' . implode(' / ', $def['ext']), 400);
        }

        $tmp = (string) $file['tmp_name'];
        [$w, $h] = [0, 0];

        if ($ext === 'svg') {
            // SVG 不允许脚本与外链，避免上传即 XSS
            $raw = (string) @file_get_contents($tmp);
            if (stripos($raw, '<svg') === false) throw new ApiError('这不是有效的 SVG 文件', 400);
            if (preg_match('/<script|onload=|onerror=|javascript:|xlink:href\s*=\s*["\']\s*(?:https?:|data:text\/html)/i', $raw)) {
                throw new ApiError('SVG 中含有脚本或外链，已被拒绝', 400);
            }
            if (strlen($raw) > self::MAX_BYTES) throw new ApiError('SVG 文件过大', 400);
        } else {
            $info = @getimagesize($tmp);
            if (!$info || empty($info[0])) throw new ApiError('这不是有效的图片文件', 400);
            [$w, $h] = [(int) $info[0], (int) $info[1]];
            if ($w < 16 || $h < 16) throw new ApiError('图片尺寸太小（至少 16×16）', 400);
            if (max($w, $h) > $def['edge']) {
                throw new ApiError('图片边长不要超过 ' . $def['edge'] . 'px，请压缩后再上传', 400);
            }
        }

        $dir = self::dir();
        if (!is_dir($dir) && !@mkdir($dir, 0755, true)) {
            throw new ApiError('无法创建 storage/assets 目录，请检查权限', 500);
        }
        if (!is_writable($dir)) throw new ApiError('storage/assets 不可写，请检查目录权限', 500);

        $mf = self::manifest();

        // 换格式时清掉旧文件
        $old = $mf[$slot] ?? null;
        if ($old && is_file($dir . '/' . $old['file']) && $old['ext'] !== $ext) {
            @unlink($dir . '/' . $old['file']);
        }

        $name = $slot . '.' . $ext;
        $dest = $dir . '/' . $name;
        $ok = is_uploaded_file($tmp)
            ? @move_uploaded_file($tmp, $dest)
            : @copy($tmp, $dest);
        if (!$ok) throw new ApiError('保存图片失败，请检查目录权限', 500);

        $mf[$slot] = [
            'file'    => $name,
            'ext'     => $ext,
            'size'    => (int) filesize($dest),
            'w'       => $w,
            'h'       => $h,
            'hash'    => md5_file($dest) . '-' . time(),
            'updated' => now_str(),
        ];
        file_put_contents(self::manifestFile(), json_encode($mf, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), LOCK_EX);

        return self::meta()[$slot];
    }

    /** 删除素材，回到默认样式 */
    public static function remove(string $slot): void
    {
        if (!self::validSlot($slot)) throw new ApiError('未知的素材位置', 400);
        $mf = self::manifest();
        $item = $mf[$slot] ?? null;
        if (!$item) return;

        $f = self::dir() . '/' . $item['file'];
        if (is_file($f)) @unlink($f);
        unset($mf[$slot]);
        file_put_contents(self::manifestFile(), json_encode($mf, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), LOCK_EX);
    }

    /** 输出素材（供 api.php?p=site/asset 调用） */
    public static function serve(string $slot): void
    {
        if (!self::validSlot($slot)) {
            http_response_code(404);
            exit;
        }
        $mf = self::manifest();
        $item = $mf[$slot] ?? null;
        if (!$item) {
            http_response_code(404);
            exit;
        }
        $f = self::dir() . '/' . $item['file'];
        if (!is_file($f)) {
            http_response_code(404);
            exit;
        }

        $types = [
            'png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg',
            'webp' => 'image/webp', 'gif' => 'image/gif', 'svg' => 'image/svg+xml',
        ];
        $type = $types[$item['ext']] ?? 'application/octet-stream';

        header('Content-Type: ' . $type);
        header('Content-Length: ' . filesize($f));
        // URL 自带版本号，可以长缓存
        header('Cache-Control: public, max-age=31536000, immutable');
        header('X-Content-Type-Options: nosniff');
        readfile($f);
        exit;
    }
}

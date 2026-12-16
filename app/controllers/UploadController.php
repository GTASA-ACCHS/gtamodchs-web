<?php
/**
 * 直传签名接口
 *
 * 浏览器先来这里要一个预签名地址，然后把文件直接 PUT 到对象存储。
 * 文件流不经过本站，虚拟主机的小带宽也扛得住。
 */
class UploadController
{
    /** 图片专用后缀（封面/横幅/Markdown 正文配图） */
    private const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg'];

    /**
     * 生成给前端直接 <img src> 用的地址。
     * 私有桶走后端签名接口，本地存储指向 uploads/ 相对路径。
     * 这样正文里只存稳定的对象键，永不因签名过期而裂图。
     */
    public static function imageUrl(string $key): string
    {
        $key = trim($key);
        if ($key === '') return '';
        if (preg_match('#^https?://#i', $key)) return $key; // 外链图片原样放行
        // 对象存储下 images/ 前缀的图片走实时签名接口（私有桶无法直接 <img> 访问）
        // 注意：apiUrl() 内部会 rawurlencode，这里传原始 key，不要再编码一次
        if (Storage::isRemote() && Storage::isImageKey($key)) {
            return apiUrl('/api/image?key=' . $key);
        }
        if (Storage::isRemoteKey($key)) {
            return apiUrl('/api/image?key=' . $key);
        }
        return 'uploads/' . ltrim($key, '/');
    }

    /**
     * GET image?key=...  私有桶图片的实时签名跳转（不缓存）
     * 只放行 images/ 前缀，杜绝拿它读付费资源文件。
     */
    public static function image(array $p): void
    {
        require_installed();
        // key 来自 query string（$p 只含路由占位参数，不能从 $p 取）
        $key = s_inp('key', 300);

        // 路径穿越 / 非图片前缀，一律拒绝
        if ($key === '' || str_contains($key, '..') || str_contains($key, "\0")) fail('图片地址无效', 400);
        if (!Storage::isRemote()) fail('当前非对象存储模式', 404);
        if (!Storage::isImageKey($key)) fail('只允许访问 images/ 下的图片', 403);

        $url = Storage::downloadUrl($key, 600);
        header('Cache-Control: no-store');
        header('Location: ' . $url, true, 302);
        exit;
    }

    /** POST upload/sign  { filename, size, scope=file|image } */
    public static function sign(array $p): void
    {
        require_installed();
        $u = require_login();

        if (!Storage::isRemote()) {
            json_out(['driver' => 'local', 'message' => '当前为本地存储，直接提交表单即可']);
        }
        if (!Storage::ready()) {
            fail('对象存储尚未配置完整，请联系站长', 503);
        }

        // 防止刷签名：同一账号每分钟最多 30 次
        throttle('sign_' . (int) $u['id'], 30, 60);

        $filename = s_inp('filename', 200);
        $size = max(0, i_inp('size', 0));
        $scope = s_inp('scope', 10) === 'image' ? 'image' : 'file';
        if ($filename === '') fail('缺少文件名');

        $ext = safe_ext($filename);
        if ($scope === 'image') {
            if (!in_array($ext, self::IMAGE_EXT, true)) {
                fail('图片仅支持：' . implode(' / ', self::IMAGE_EXT));
            }
        } else {
            $allow = allowed_upload_ext();
            if (!in_array($ext, $allow, true)) {
                fail('不支持的文件类型：' . ($ext ?: '未知') . '（允许：' . implode(' / ', array_slice($allow, 0, 10)) . ' 等）');
            }
        }

        $maxMb = max(1, Settings::int($scope === 'image' ? 'upload.image_max_mb' : 'upload.max_mb', 50));
        if ($size > 0 && $size > $maxMb * 1024 * 1024) {
            fail("文件超过大小限制（最大 {$maxMb}MB）");
        }

        // 图片统一放 images/ 前缀，与付费资源文件隔离，便于签名接口单独放行
        $key = $scope === 'image'
            ? Storage::makeImageKey($ext)
            : Storage::makeKey($ext);
        $cfg = Storage::config();

        json_out([
            'ok'        => true,
            'driver'    => 's3',
            'scope'     => $scope,
            'objectKey' => $key,
            'uploadUrl' => Storage::presignPut($key),
            'publicUrl' => $scope === 'image'
                ? self::imageUrl($key)
                : Storage::publicUrl($key),
            'expires'   => $cfg['ttl'],
            'maxMb'     => $maxMb,
        ]);
    }

    /** 存储状态（供发布页判断走直传还是本地表单） */
    public static function storage(array $p): void
    {
        require_installed();
        json_out([
            'driver'  => Storage::driver(),
            'remote'  => Storage::isRemote(),
            'ready'   => Storage::ready(),
            'maxMb'   => max(1, Settings::int('upload.max_mb', 50)),
            'ext'     => allowed_upload_ext(),
        ]);
    }
}

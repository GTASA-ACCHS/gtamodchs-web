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

    /** 可直接浏览器播放的视频后缀（演示视频 / 资源库视频） */
    private const VIDEO_EXT = ['mp4', 'webm'];

    /** 评论图片允许的后缀（与前端 accept 一致，不放 SVG） */
    private const COMMENT_IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'];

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
        $scopeRaw = s_inp('scope', 10);
        $scope = in_array($scopeRaw, ['image', 'video'], true) ? $scopeRaw : 'file';
        if ($filename === '') fail('缺少文件名');

        $ext = safe_ext($filename);
        if ($scope === 'image') {
            if (!in_array($ext, self::IMAGE_EXT, true)) {
                fail('图片仅支持：' . implode(' / ', self::IMAGE_EXT));
            }
        } elseif ($scope === 'video') {
            if (!in_array($ext, self::VIDEO_EXT, true)) {
                fail('视频仅支持：' . implode(' / ', self::VIDEO_EXT));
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

        // 图片放 images/、视频放 videos/，与付费资源文件 files/ 隔离，便于签名接口单独放行
        $key = $scope === 'image'
            ? Storage::makeImageKey($ext)
            : ($scope === 'video' ? Storage::makeVideoKey($ext) : Storage::makeKey($ext));
        $cfg = Storage::config();

        json_out([
            'ok'        => true,
            'driver'    => 's3',
            'scope'     => $scope,
            'objectKey' => $key,
            'uploadUrl' => Storage::presignPut($key),
            'publicUrl' => $scope === 'image'
                ? self::imageUrl($key)
                : ($scope === 'video' ? apiUrl('/api/video?key=' . $key) : Storage::publicUrl($key)),
            'expires'   => $cfg['ttl'],
            'maxMb'     => $maxMb,
        ]);
    }

    /**
     * POST upload/image  评论图片上传（multipart，file）
     * 本地存储模式直接落 uploads/images/年-月/；对象存储模式作为直传失败时的服务端兜底。
     */
    public static function uploadImage(array $p): void
    {
        require_installed();
        $u = require_login();
        throttle('comment_img_' . (int) $u['id'], 60, 60);

        if (empty($_FILES['file']) || !is_array($_FILES['file'])) {
            fail('请选择要上传的图片', 400);
        }
        $f = $_FILES['file'];
        if (($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            fail('图片上传失败（错误码 ' . (int) ($f['error'] ?? 0) . '）', 400);
        }
        $maxMb = min(10, max(1, Settings::int('upload.image_max_mb', 10)));
        if ((int) ($f['size'] ?? 0) <= 0) fail('图片文件为空', 400);
        if ((int) $f['size'] > $maxMb * 1024 * 1024) fail("单张图片不能超过 {$maxMb}MB");
        $ext = safe_ext((string) ($f['name'] ?? ''));
        if (!in_array($ext, self::COMMENT_IMAGE_EXT, true)) {
            fail('图片仅支持 PNG / JPG / WebP / GIF / AVIF');
        }
        $tmp = (string) ($f['tmp_name'] ?? '');
        if ($tmp === '' || !is_file($tmp)) fail('上传文件无效', 400);

        $info = @getimagesize($tmp);
        $typeMap = [
            IMAGETYPE_PNG => ['png', 'image/png'],
            IMAGETYPE_JPEG => ['jpg', 'image/jpeg'],
            IMAGETYPE_WEBP => ['webp', 'image/webp'],
            IMAGETYPE_GIF => ['gif', 'image/gif'],
        ];
        if (defined('IMAGETYPE_AVIF')) $typeMap[IMAGETYPE_AVIF] = ['avif', 'image/avif'];
        $detected = $info ? ($typeMap[(int) ($info[2] ?? 0)] ?? null) : null;
        if (!$detected) fail('图片内容无效或类型不支持（仅支持 PNG / JPG / WebP / GIF / AVIF）', 400);

        $key = Storage::makeImageKey($detected[0]);
        if (Storage::isRemote()) {
            $bytes = @file_get_contents($tmp);
            if ($bytes === false) fail('读取上传图片失败', 500);
            if (!Storage::put($key, $bytes, $detected[1])) {
                fail('图片保存到对象存储失败：' . Storage::lastError(), 500);
            }
        } else {
            $dest = upload_dir(dirname($key)) . '/' . basename($key);
            if (!@move_uploaded_file($tmp, $dest)) fail('图片保存失败，请检查 uploads 目录写入权限', 500);
        }
        json_out(['ok' => true, 'objectKey' => $key, 'url' => self::imageUrl($key), 'maxMb' => $maxMb]);
    }

    /**
     * GET video?key=videos/...  视频内联播放跳转
     * 只放行 videos/ 前缀（演示视频 / 资源库视频），302 到短时签名地址；
     * 不带 filename 参数 → Worker / COS 不返回 attachment，浏览器可直接内联播放并支持 Range 拖动。
     */
    public static function video(array $p): void
    {
        require_installed();
        $key = s_inp('key', 300);
        if ($key === '' || !Storage::isVideoKey($key)) fail('视频地址无效', 400);
        $ext = strtolower(pathinfo($key, PATHINFO_EXTENSION));
        if (!in_array($ext, self::VIDEO_EXT, true)) fail('视频格式不支持', 400);

        if (Storage::isRemote()) {
            if (!Storage::ready()) fail('对象存储未启用', 404);
            $url = Storage::downloadUrl($key, 600);
            header('Cache-Control: no-store');
            header('Location: ' . $url, true, 302);
            exit;
        }
        $abs = realpath(ROOT . '/uploads/' . $key);
        $base = realpath(ROOT . '/uploads');
        if (!$abs || !$base || strpos($abs, $base . DIRECTORY_SEPARATOR) !== 0 || !is_file($abs)) {
            fail('视频不存在', 404);
        }
        self::streamLocalMedia($abs, $ext);
    }

    /** 本地存储视频输出：支持单段 Range（206），与线上 CDN 行为一致，方便本地调试拖动 */
    public static function streamLocalMedia(string $abs, string $ext): void
    {
        if (function_exists('set_time_limit')) @set_time_limit(0);
        while (ob_get_level() > 0) @ob_end_clean();

        $size = filesize($abs);
        $start = 0;
        $end = $size > 0 ? $size - 1 : 0;
        $range = (string) ($_SERVER['HTTP_RANGE'] ?? '');
        if ($range !== '' && preg_match('/^bytes=(\d*)-(\d*)$/', trim($range), $m) && $size > 0) {
            if ($m[1] === '' && $m[2] === '') {
                header('HTTP/1.1 416 Range Not Satisfiable');
                header('Content-Range: bytes */' . $size);
                exit;
            }
            if ($m[1] === '') {
                $len = (int) $m[2];
                $start = max(0, $size - $len);
            } else {
                $start = (int) $m[1];
                if ($m[2] !== '') $end = min($size - 1, (int) $m[2]);
            }
            if ($start > $end || $start >= $size) {
                header('HTTP/1.1 416 Range Not Satisfiable');
                header('Content-Range: bytes */' . $size);
                exit;
            }
            http_response_code(206);
            header('Content-Range: bytes ' . $start . '-' . $end . '/' . $size);
        }
        header('Content-Type: ' . ($ext === 'webm' ? 'video/webm' : 'video/mp4'));
        header('Accept-Ranges: bytes');
        header('Content-Length: ' . ($end - $start + 1));
        header('Content-Disposition: inline');
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: private, max-age=0, must-revalidate');

        $fp = @fopen($abs, 'rb');
        if (!$fp) exit;
        fseek($fp, $start);
        $remaining = $end - $start + 1;
        while ($remaining > 0 && !feof($fp)) {
            $chunk = fread($fp, min(65536, $remaining));
            if ($chunk === false || $chunk === '') break;
            echo $chunk;
            flush();
            $remaining -= strlen($chunk);
        }
        fclose($fp);
        exit;
    }

    /**
     * POST upload/video  本地存储模式上传视频（multipart, file）
     * 对象存储优先由 /api/upload/sign + 浏览器直传；这里作为本地模式/兜底。
     */
    public static function uploadVideo(array $p): void
    {
        require_installed();
        $u = require_login();
        throttle('upload_video_' . (int) $u['id'], 30, 60);

        if (empty($_FILES['file']) || !is_array($_FILES['file'])) fail('请选择要上传的视频', 400);
        $f = $_FILES['file'];
        if (($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            fail('视频上传失败（错误码 ' . (int) ($f['error'] ?? 0) . '）', 400);
        }
        $size = (int) ($f['size'] ?? 0);
        if ($size <= 0) fail('视频文件为空', 400);
        $maxMb = max(1, Settings::int('upload.max_mb', 4096));
        if ($size > $maxMb * 1024 * 1024) fail("视频不能超过 {$maxMb}MB");
        $ext = safe_ext((string) ($f['name'] ?? ''));
        if (!in_array($ext, self::VIDEO_EXT, true)) fail('视频仅支持 MP4 / WebM');
        $tmp = (string) ($f['tmp_name'] ?? '');
        if ($tmp === '' || !is_file($tmp)) fail('上传文件无效', 400);

        $key = Storage::makeVideoKey($ext);
        if (Storage::isRemote()) {
            $bytes = @file_get_contents($tmp);
            if ($bytes === false) fail('读取上传视频失败', 500);
            if (!Storage::put($key, $bytes, $ext === 'webm' ? 'video/webm' : 'video/mp4')) {
                fail('视频保存失败：' . Storage::lastError(), 500);
            }
        } else {
            $dest = upload_dir(dirname($key)) . '/' . basename($key);
            if (!@move_uploaded_file($tmp, $dest)) fail('视频保存失败，请检查 uploads 目录写入权限', 500);
        }
        json_out(['ok' => true, 'objectKey' => $key, 'url' => apiUrl('/api/video?key=' . $key), 'maxMb' => $maxMb]);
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

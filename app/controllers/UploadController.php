<?php
/**
 * 直传签名接口
 *
 * 浏览器先来这里要一个预签名地址，然后把文件直接 PUT 到对象存储。
 * 文件流不经过本站，虚拟主机的小带宽也扛得住。
 */
class UploadController
{
    /** POST upload/sign  { filename, size } */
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
        if ($filename === '') fail('缺少文件名');

        $ext = safe_ext($filename);
        $allow = allowed_upload_ext();
        if (!in_array($ext, $allow, true)) {
            fail('不支持的文件类型：' . ($ext ?: '未知') . '（允许：' . implode(' / ', array_slice($allow, 0, 10)) . ' 等）');
        }

        $maxMb = max(1, Settings::int('upload.max_mb', 50));
        if ($size > 0 && $size > $maxMb * 1024 * 1024) {
            fail("文件超过大小限制（最大 {$maxMb}MB）");
        }

        $key = Storage::makeKey($ext);
        $cfg = Storage::config();

        json_out([
            'ok'        => true,
            'driver'    => 's3',
            'objectKey' => $key,
            'uploadUrl' => Storage::presignPut($key),
            'publicUrl' => Storage::publicUrl($key),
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

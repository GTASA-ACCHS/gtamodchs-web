<?php
/**
 * 登录页 / 注册页内容配置接口
 *
 * site/authpages       前台读取（公开，只读，可按 page=login|register 取单页）
 * admin/authpages      后台读写
 * admin/authpages/reset 恢复默认（page 传单页则只重置该页）
 * admin/authpages/upload 上传 Logo / 背景图
 */
class AuthPagesController
{
    /** 前台读取 */
    public static function show(array $p): void
    {
        header('Cache-Control: public, max-age=30');
        $cfg = AuthPages::get();
        $page = s_inp('page', 10);
        if (in_array($page, AuthPages::PAGES, true)) {
            json_out(['page' => $page, 'config' => $cfg[$page]]);
        }
        $pages = [];
        foreach (AuthPages::PAGES as $pg) $pages[$pg] = $cfg[$pg];
        json_out(['pages' => $pages]);
    }

    /** 后台读取 */
    public static function adminGet(array $p): void
    {
        require_admin();
        $cfg = AuthPages::get();
        $pages = [];
        foreach (AuthPages::PAGES as $pg) $pages[$pg] = $cfg[$pg];
        json_out(['ok' => true, 'config' => $pages, 'defaults' => AuthPages::DEFAULTS]);
    }

    /** 后台保存 */
    public static function adminSave(array $p): void
    {
        require_admin();
        $input = inp('config', []);
        if (!is_array($input)) fail('配置格式不正确');

        $cfg = AuthPages::save($input);
        audit_log('authpages.save', '', '保存登录/注册页配置');

        $pages = [];
        foreach (AuthPages::PAGES as $pg) $pages[$pg] = $cfg[$pg];
        json_out(['ok' => true, 'message' => '登录与注册页已保存', 'config' => $pages]);
    }

    /** 后台恢复默认 */
    public static function adminReset(array $p): void
    {
        require_admin();
        $page = s_inp('page', 10);
        if (!in_array($page, AuthPages::PAGES, true)) $page = null;

        $cfg = AuthPages::reset($page);
        audit_log('authpages.reset', '', $page ? '恢复默认：' . $page : '恢复默认：全部');

        $pages = [];
        foreach (AuthPages::PAGES as $pg) $pages[$pg] = $cfg[$pg];
        json_out([
            'ok' => true,
            'message' => $page ? '已恢复本页默认' : '已恢复全部默认',
            'config' => $pages,
        ]);
    }

    /** 上传图片：logo | bg（旧版 visual / card 也归到 bg） */
    public static function upload(array $p): void
    {
        require_admin();

        $page = s_inp('page', 10);
        $slot = s_inp('slot', 10);
        if (!in_array($page, AuthPages::PAGES, true)) fail('页面参数不正确');
        // 兼容旧版后台：左侧背景图 / 卡片背景图已合并为一个背景图
        if ($slot === 'visual' || $slot === 'card') $slot = 'bg';
        if (!in_array($slot, ['logo', 'bg'], true)) fail('图片位置不正确');

        if (empty($_FILES['file'])) fail('没有收到文件');
        $f = $_FILES['file'];
        if (($f['error'] ?? 0) !== UPLOAD_ERR_OK) fail('上传失败（错误码 ' . ($f['error'] ?? '?') . '）');

        $isLogo = $slot === 'logo';
        $maxBytes = ($isLogo ? 5 : 20) * 1024 * 1024;
        if (($f['size'] ?? 0) > $maxBytes) {
            fail($isLogo ? 'Logo 不要超过 5MB' : '背景图不要超过 20MB');
        }

        $ext = safe_ext((string) ($f['name'] ?? ''));
        // apng 为动态 PNG（扩展名也可能是 .png），服务端按图片签名校验，前端会原图上传保留动画
        $allowed = $isLogo ? ['png', 'apng', 'jpg', 'jpeg', 'webp'] : ['jpg', 'jpeg', 'png', 'apng', 'webp', 'avif'];
        if (!in_array($ext, $allowed, true)) {
            fail($isLogo ? 'Logo 仅支持 png / apng / jpg / webp' : '背景图仅支持 jpg / png / apng / webp / avif');
        }

        $info = @getimagesize($f['tmp_name']);
        if (!$info) fail('这个文件不是有效图片');

        $dir = ROOT . '/uploads/authpages';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);

        $name = $page . '-' . $slot . '-' . date('YmdHis') . '-' . bin2hex(random_bytes(3)) . '.' . $ext;
        if (!@move_uploaded_file($f['tmp_name'], $dir . '/' . $name)) {
            fail('保存失败，请检查 uploads 目录权限');
        }

        // 每个页面每个位置只保留最新一张
        foreach (glob($dir . '/' . $page . '-' . $slot . '-*') ?: [] as $old) {
            if (basename($old) !== $name) @unlink($old);
        }
        // 背景图合并后，顺手清掉旧版 visual / card 留下的文件
        if ($slot === 'bg') {
            foreach (['visual', 'card'] as $legacy) {
                foreach (glob($dir . '/' . $page . '-' . $legacy . '-*') ?: [] as $old) @unlink($old);
            }
        }

        $rel = 'uploads/authpages/' . $name;
        json_out(['ok' => true, 'path' => $rel, 'url' => $rel]);
    }
}

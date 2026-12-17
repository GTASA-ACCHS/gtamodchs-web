<?php
/**
 * 外观配置接口
 *
 * site/appearance      前台读取（公开，只读）
 * admin/appearance     后台读写
 * admin/appearance/presets  预设列表
 * admin/appearance/cursor   上传自定义鼠标指针（file=成品 PNG，src=原始图）
 */
class AppearanceController
{
    /** 前台读取 */
    public static function show(array $p): void
    {
        header('Cache-Control: public, max-age=30');
        json_out(Appearance::get());
    }

    /** 后台读取（带预设列表） */
    public static function adminGet(array $p): void
    {
        require_admin();
        $presets = [];
        foreach (Appearance::PRESETS as $id => $item) {
            $presets[] = [
                'id'     => $id,
                'name'   => $item['name'],
                'desc'   => $item['desc'],
                'colors' => $item['colors'],
            ];
        }
        $cursorStyles = [];
        foreach (Appearance::CURSOR_STYLES as $cid => $item) {
            $cursorStyles[] = ['id' => $cid, 'name' => $item['name'], 'desc' => $item['desc']];
        }
        json_out([
            'ok'      => true,
            'config'  => Appearance::get(),
            'presets' => $presets,
            'defaults' => Appearance::DEFAULTS,
            'cursor'  => ['styles' => $cursorStyles, 'sizes' => Appearance::CURSOR_SIZES],
        ]);
    }

    /** 后台保存 */
    public static function adminSave(array $p): void
    {
        require_admin();

        $input = inp('config', []);
        if (!is_array($input)) fail('配置格式不正确');

        $cfg = Appearance::save($input);
        audit_log('appearance.save', '', '预设：' . ($cfg['preset'] ?? ''));

        json_out(['ok' => true, 'message' => '外观已保存', 'config' => $cfg]);
    }

    /** 恢复默认 */
    public static function adminReset(array $p): void
    {
        require_admin();
        $cfg = Appearance::save(Appearance::DEFAULTS);
        audit_log('appearance.reset', '', '恢复默认外观');
        json_out(['ok' => true, 'message' => '已恢复默认外观', 'config' => $cfg]);
    }

    /** 背景图上传 */
    public static function uploadHero(array $p): void
    {
        require_admin();

        if (empty($_FILES['file'])) fail('没有收到文件');
        $f = $_FILES['file'];
        if (($f['error'] ?? 0) !== UPLOAD_ERR_OK) fail('上传失败（错误码 ' . ($f['error'] ?? '?') . '）');
        if (($f['size'] ?? 0) > 60 * 1024 * 1024) fail('背景图不要超过 60MB');

        $ext = safe_ext($f['name']);
        if (!in_array($ext, ['jpg', 'jpeg', 'png', 'webp', 'avif'], true)) {
            fail('只支持 jpg / png / webp / avif');
        }

        // 必须是图片，防止伪装成图片的脚本
        $info = @getimagesize($f['tmp_name']);
        if (!$info) fail('这个文件不是有效图片');

        $dir = ROOT . '/uploads/appearance';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);

        $name = 'hero-' . date('YmdHis') . '-' . bin2hex(random_bytes(3)) . '.' . $ext;
        if (!@move_uploaded_file($f['tmp_name'], $dir . '/' . $name)) {
            fail('保存失败，请检查 storage 目录权限');
        }

        // 清掉旧图，只留一张
        foreach (glob($dir . '/hero-*') ?: [] as $old) {
            if (basename($old) !== $name) @unlink($old);
        }

        $rel = 'uploads/appearance/' . $name;
        json_out(['ok' => true, 'path' => $rel, 'url' => $rel]);
    }

    /** 上传自定义鼠标指针（file=按当前尺寸缩放好的 PNG；src=原始图，可选） */
    public static function uploadCursor(array $p): void
    {
        require_admin();

        $type = (string) inp('type', '');
        if (!in_array($type, ['default', 'pointer'], true)) fail('指针类型不正确');
        if (empty($_FILES['file'])) fail('没有收到指针文件');
        $f = $_FILES['file'];
        if (($f['error'] ?? 0) !== UPLOAD_ERR_OK) fail('上传失败（错误码 ' . ($f['error'] ?? '?') . '）');
        if (($f['size'] ?? 0) > 256 * 1024) fail('指针文件不要超过 256KB');

        $info = @getimagesize($f['tmp_name']);
        if (!$info || ($info[2] ?? 0) !== IMAGETYPE_PNG) fail('指针文件必须是 PNG 图片');
        $w = (int) $info[0];
        $h = (int) $info[1];
        if ($w !== $h || $w < 16 || $w > 32) fail('指针尺寸需为 16–32px 的正方形（推荐 20/24/28/32）');

        $dir = ROOT . '/uploads/appearance';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        $dst = $dir . '/cursor-' . $type . '.png';
        if (!@move_uploaded_file($f['tmp_name'], $dst)) fail('保存失败，请检查 uploads 目录权限');
        @chmod($dst, 0644);

        // 原始图：保留下来，方便后台切换尺寸时重新缩放
        $srcRel = '';
        if (!empty($_FILES['src']) && ($_FILES['src']['error'] ?? 0) === UPLOAD_ERR_OK) {
            $sf = $_FILES['src'];
            if (($sf['size'] ?? 0) <= 2 * 1024 * 1024) {
                $si = @getimagesize($sf['tmp_name']);
                $map = [IMAGETYPE_PNG => 'png', IMAGETYPE_JPEG => 'jpg', IMAGETYPE_WEBP => 'webp'];
                if ($si && isset($map[$si[2] ?? 0]) && (int) $si[0] <= 1024 && (int) $si[1] <= 1024) {
                    $ext = $map[$si[2]];
                    foreach (['png', 'jpg', 'jpeg', 'webp'] as $oldExt) {
                        $old = $dir . '/cursor-' . $type . '-src.' . $oldExt;
                        if (is_file($old) && $old !== $dir . '/cursor-' . $type . '-src.' . $ext) @unlink($old);
                    }
                    $srcName = 'cursor-' . $type . '-src.' . $ext;
                    if (@move_uploaded_file($sf['tmp_name'], $dir . '/' . $srcName)) $srcRel = 'uploads/appearance/' . $srcName;
                }
            }
        }

        audit_log('appearance.cursor', '', '上传 ' . $type . ' 指针');
        json_out([
            'ok'   => true,
            'path' => 'uploads/appearance/cursor-' . $type . '.png?t=' . time(),
            'src'  => $srcRel,
        ]);
    }
}

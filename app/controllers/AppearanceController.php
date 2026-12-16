<?php
/**
 * 外观配置接口
 *
 * site/appearance      前台读取（公开，只读）
 * admin/appearance     后台读写
 * admin/appearance/presets  预设列表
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
        json_out([
            'ok'      => true,
            'config'  => Appearance::get(),
            'presets' => $presets,
            'defaults' => Appearance::DEFAULTS,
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
}

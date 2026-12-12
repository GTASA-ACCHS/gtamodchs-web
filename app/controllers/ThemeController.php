<?php
/**
 * 主题管理接口（仅超级管理员）
 */
class ThemeController
{
    /** 主题列表 + 当前设置 */
    public static function index(array $p): void
    {
        require_admin();
        json_out([
            'items'   => Theme::all(),
            'current' => Theme::current(),
            'writable' => is_writable(Theme::root()),
        ]);
    }

    /** 启用主题 / 切换明暗 */
    public static function activate(array $p): void
    {
        require_admin();
        $id = trim((string) ($_POST['theme'] ?? ''));
        $mode = trim((string) ($_POST['mode'] ?? 'auto'));

        if ($id === '') {
            throw new ApiError('请选择要启用的主题', 400);
        }

        $result = Theme::save($id, $mode);

        audit_log('theme.activate', 'theme:' . $id, '明暗模式：' . $mode);

        json_out(['ok' => true, 'current' => $result]);
    }

    /** 上传主题 zip 安装 */
    public static function upload(array $p): void
    {
        require_admin();

        if (empty($_FILES['file']) || ($_FILES['file']['error'] ?? 0) !== UPLOAD_ERR_OK) {
            $err = (int) ($_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE);
            if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) {
                throw new ApiError('主题包超过服务器上传限制，请调大 upload_max_filesize 或改用 FTP 上传', 400);
            }
            throw new ApiError('请选择要上传的主题压缩包（.zip）', 400);
        }

        $f = $_FILES['file'];
        if ($f['size'] > 20 * 1024 * 1024) {
            throw new ApiError('主题包超过 20MB', 400);
        }

        $ext = strtolower(pathinfo((string) $f['name'], PATHINFO_EXTENSION));
        if ($ext !== 'zip') {
            throw new ApiError('只支持 .zip 格式的主题包', 400);
        }

        // 先移到临时目录，检查通过后再解压（解压后文件会被删除）
        $tmp = ROOT . '/storage/tmp';
        if (!is_dir($tmp)) @mkdir($tmp, 0755, true);
        $dest = $tmp . '/theme-' . bin2hex(random_bytes(6)) . '.zip';
        if (!@move_uploaded_file($f['tmp_name'], $dest)) {
            throw new ApiError('无法接收上传文件，请检查 storage/ 目录权限', 500);
        }

        try {
            $meta = Theme::installZip($dest);
        } catch (Throwable $e) {
            @unlink($dest);
            throw $e;
        }

        audit_log('theme.install', 'theme:' . ($meta['id'] ?? ''), (string) ($meta['name'] ?? ''));

        json_out(['ok' => true, 'theme' => $meta]);
    }

    /** 删除自定义主题 */
    public static function destroy(array $p): void
    {
        require_admin();
        $id = (string) ($p['id'] ?? '');
        Theme::remove($id);

        audit_log('theme.delete', 'theme:' . $id);

        json_out(['ok' => true]);
    }

    /* ---------------- 站点素材（Logo / 大图 / 背景 / 图标） ---------------- */

    public static function assets(array $p): void
    {
        require_admin();
        json_out([
            'items'    => Assets::meta(),
            'slots'    => Assets::SLOTS,
            'writable' => is_writable(Assets::dir()) || is_writable(dirname(Assets::dir())),
        ]);
    }

    public static function uploadAsset(array $p): void
    {
        require_admin();
        $slot = (string) ($p['slot'] ?? '');
        if (empty($_FILES['file']) || !is_array($_FILES['file'])) {
            throw new ApiError('请选择要上传的图片', 400);
        }
        $item = Assets::save($slot, $_FILES['file']);
        audit_log('asset.upload', 'asset:' . $slot, '');
        json_out(['ok' => true, 'slot' => $slot, 'item' => $item, 'assets' => Assets::meta()]);
    }

    public static function removeAsset(array $p): void
    {
        require_admin();
        $slot = (string) ($p['slot'] ?? '');
        Assets::remove($slot);
        audit_log('asset.remove', 'asset:' . $slot);
        json_out(['ok' => true, 'assets' => Assets::meta()]);
    }
}

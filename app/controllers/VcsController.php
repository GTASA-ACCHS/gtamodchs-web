<?php
/**
 * VCS 20 周年页 · 庆典包管理
 *
 * 后台：上传多个资源、启用其中一个、改名/删除（admin/vcs 系列）
 * 前台：公开 GET vcs/download，按当前启用的资源现签 COS 直链并 302
 */
class VcsController
{
    /** 后台列表（管理员 / 版主可读） */
    public static function adminIndex(array $p): void
    {
        require_staff();
        json_out([
            'items'  => VcsPackages::all(),
            'active' => VcsPackages::active(),
        ]);
    }

    /** 新增资源：接收 upload/sign 返回的对象键 */
    public static function adminCreate(array $p): void
    {
        require_admin();
        $d = json_input();

        $key      = trim((string) ($d['objectKey'] ?? ''));
        $filename = Storage::sanitizeFilename(trim((string) ($d['filename'] ?? '')), 180);
        $title    = trim((string) ($d['title'] ?? ''));
        $size     = max(0, (int) ($d['size'] ?? 0));
        $mime     = trim((string) ($d['mime'] ?? ''));
        $enable   = !empty($d['enabled']);

        self::validateKey($key);
        if ($title === '') $title = $filename !== '' ? $filename : '未命名庆典包';
        if (mb_strlen($title) > 120) fail('资源名称不能超过 120 字');

        $item = VcsPackages::create([
            'title'      => $title,
            'object_key' => $key,
            'filename'   => $filename,
            'size'       => $size,
            'mime'       => $mime,
            'enabled'    => 0,
        ]);
        if ($enable) {
            VcsPackages::setEnabled((int) $item['id'], true);
            $item = VcsPackages::find((int) $item['id']) ?? $item;
        }

        audit_log('vcs.create', 'vcs:' . $item['id'], $title);
        json_out(['ok' => true, 'item' => $item]);
    }

    public static function adminRename(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $d = json_input();
        $title = trim((string) ($d['title'] ?? ''));
        if ($title === '') fail('资源名称不能为空');
        if (mb_strlen($title) > 120) fail('资源名称不能超过 120 字');

        $item = VcsPackages::rename($id, $title);
        if (!$item) fail('资源不存在', 404);
        audit_log('vcs.rename', 'vcs:' . $id, $title);
        json_out(['ok' => true, 'item' => $item]);
    }

    /** 启用 / 停用（启用时自动互斥，只保留一个在生效） */
    public static function adminToggle(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $on = b_inp('enabled', false);

        $item = VcsPackages::setEnabled($id, $on);
        if (!$item) fail('资源不存在', 404);
        audit_log('vcs.' . ($on ? 'enable' : 'disable'), 'vcs:' . $id);
        json_out(['ok' => true, 'item' => $item]);
    }

    /** 只删后台记录，不删 COS 上的对象，避免误删不可恢复 */
    public static function adminDestroy(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        VcsPackages::destroy($id);
        DownloadStats::purge('vcs', $id);
        audit_log('vcs.delete', 'vcs:' . $id);
        json_out(['ok' => true]);
    }

    /** 公开下载：签名每次现算，链接不会因过期而失效 */
    public static function download(array $p): void
    {
        require_installed();
        $item = VcsPackages::active();
        if (!$item) fail('周年庆典资源尚未配置，请联系站长', 404);

        $key = trim((string) $item['object_key']);
        self::validateKey($key);

        // 保留上传时的原始文件名；老记录没有 filename 时退回对象键末段
        $filename = trim((string) ($item['filename'] ?? ''));
        if ($filename === '') $filename = basename($key);

        if (!Storage::isRemote()) {
            $url = 'uploads/' . ltrim($key, '/');
        } else {
            if (!Storage::ready()) fail('对象存储尚未配置完整，请联系站长', 503);
            $url = Storage::downloadUrl($key, 900, $filename); // COS 预签名硬上限 900 秒
        }

        // 文件下载统计：登录用户按账号、未登录按 IP，每天一次
        DownloadStats::track('vcs', (int) $item['id']);

        header('Cache-Control: no-store, no-cache, max-age=0, must-revalidate');
        header('Location: ' . $url, true, 302);
        exit;
    }

    private static function validateKey(string $key): void
    {
        if ($key === '' || str_contains($key, '..') || str_contains($key, "\0") || str_starts_with($key, '/')) {
            fail('资源对象键无效', 400);
        }
        if (mb_strlen($key) > 300) fail('资源对象键过长', 400);
    }
}

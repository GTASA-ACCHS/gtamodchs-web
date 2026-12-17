<?php
/**
 * 管理后台：上传文件管理
 *
 * · GET  admin/uploads        清单（本地 uploads/ + 对象存储 + 数据库引用映射）、筛选、分页
 * · GET  admin/uploads/file   后台内联预览 / 下载（绕过 uploads/files 直连限制，兼容对象存储）
 * · POST admin/uploads/delete 删除未被使用中内容引用的文件（仅管理员）
 */
class AdminUploadController
{
    private const INLINE_SAFE = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'pdf', 'txt', 'md', 'mp4', 'webm', 'mp3', 'wav'];

    public static function index(array $p): void
    {
        require_staff();
        $refresh = i_inp('refresh', 0) > 0;
        $inv = UploadInventory::build($refresh);
        $all = $inv['items'];

        $q = trim(s_inp('q', 80));
        $source = s_inp('source', 20);
        if ($source !== '' && !isset(UploadInventory::SOURCE_LABELS[$source])) $source = '';
        $state = s_inp('state', 20);        // referenced | orphan | missing
        if (!in_array($state, ['', 'referenced', 'orphan', 'missing'], true)) $state = '';
        $storage = s_inp('storage', 10);
        if (!in_array($storage, ['', 'local', 'remote'], true)) $storage = '';
        $kind = s_inp('kind', 10);
        if (!in_array($kind, ['', 'image', 'file'], true)) $kind = '';
        $extFilter = strtolower(trim(s_inp('ext', 10)));
        if ($extFilter !== '' && !preg_match('/^[a-z0-9]{1,10}$/', $extFilter)) $extFilter = '';

        $filtered = [];
        $ql = $q === '' ? '' : mb_strtolower($q, 'UTF-8');
        foreach ($all as $it) {
            if ($q !== '') {
                $hay = mb_strtolower($it['path'] . ' ' . ($it['sourceLabels'][0] ?? '') . ' ' . implode(' ', $it['sources']), 'UTF-8');
                $hit = str_contains($hay, $ql);
                if (!$hit) {
                    foreach ($it['refs'] as $r) {
                        $rh = mb_strtolower(($r['label'] ?? '') . ' ' . ($r['title'] ?? ''), 'UTF-8');
                        if (str_contains($rh, $ql)) { $hit = true; break; }
                    }
                }
                if (!$hit) continue;
            }
            if ($source !== '' && !in_array($source, $it['sources'], true)) continue;
            if ($state === 'referenced' && empty($it['protected'])) continue;
            if ($state === 'orphan' && !empty($it['protected'])) continue;
            if ($state === 'missing' && empty($it['missing'])) continue;
            if ($storage !== '' && $it['storage'] !== $storage) continue;
            if ($kind === 'image' && empty($it['isImage'])) continue;
            if ($kind === 'file' && !empty($it['isImage'])) continue;
            if ($extFilter !== '' && $it['ext'] !== $extFilter) continue;
            $filtered[] = $it;
        }

        [$page, $size, $offset] = page_params(24, 100);
        $total = count($filtered);
        $items = array_slice($filtered, $offset, $size);

        json_out([
            'items'    => $items,
            'total'    => $total,
            'page'     => $page,
            'pageSize' => $size,
            'pages'    => max(1, (int) ceil($total / $size)),
            'summary'  => $inv['summary'],
            'remote'   => $inv['remote'],
            'sources'  => UploadInventory::SOURCE_LABELS,
        ]);
    }

    public static function file(array $p): void
    {
        require_staff();
        $path = UploadInventory::cleanPath(s_inp('path', 300));
        $storage = s_inp('storage', 10) === 'remote' ? 'remote' : 'local';
        $download = b_inp('download');
        if ($path === '') fail('文件路径无效');
        $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
        $fileName = basename($path);
        $inline = !$download && in_array($ext, self::INLINE_SAFE, true);

        if ($storage === 'remote') {
            if (!Storage::isRemote() || !Storage::ready()) fail('对象存储未启用', 404);
            if (!Storage::isRemoteKey($path)) fail('无效的对象键', 400);
            $url = Storage::downloadUrl($path, 600, $inline ? '' : $fileName);
            header('Cache-Control: no-store');
            header('Location: ' . $url, true, 302);
            exit;
        }

        $base = realpath(ROOT . '/uploads');
        $abs = realpath(ROOT . '/uploads/' . $path);
        if (!$abs || !$base || strpos($abs, $base . DIRECTORY_SEPARATOR) !== 0 || !is_file($abs) || $fileName === '.htaccess') {
            fail('文件不存在或已删除', 404);
        }

        if (function_exists('set_time_limit')) @set_time_limit(0);
        while (ob_get_level() > 0) @ob_end_clean();

        $mimeMap = [
            'png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'gif' => 'image/gif',
            'webp' => 'image/webp', 'avif' => 'image/avif', 'bmp' => 'image/bmp', 'svg' => 'image/svg+xml',
            'pdf' => 'application/pdf', 'zip' => 'application/zip', 'rar' => 'application/vnd.rar',
            '7z' => 'application/x-7z-compressed', 'exe' => 'application/vnd.microsoft.portable-executable',
            'txt' => 'text/plain; charset=utf-8', 'md' => 'text/markdown; charset=utf-8',
            'mp4' => 'video/mp4', 'webm' => 'video/webm', 'mp3' => 'audio/mpeg', 'wav' => 'audio/wav',
        ];
        $disp = Storage::attachmentDisposition($fileName);
        if ($inline) $disp = (string) preg_replace('/^attachment/', 'inline', $disp);

        header('Content-Type: ' . ($mimeMap[$ext] ?? 'application/octet-stream'));
        header('Content-Length: ' . filesize($abs));
        header('Content-Disposition: ' . $disp);
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: private, no-store');
        readfile($abs);
        exit;
    }

    public static function delete(array $p): void
    {
        $me = require_admin();
        $d = json_input();
        $path = UploadInventory::cleanPath($d['path'] ?? '');
        $storage = ($d['storage'] ?? '') === 'remote' ? 'remote' : 'local';
        if ($path === '') fail('文件路径无效');

        // 只要还有使用中的内容引用该文件，就拒绝删除（请先去对应内容里移除引用）
        $refs = UploadInventory::referencesFor($path);
        $active = array_values(array_filter($refs, static fn($r) => !empty($r['active'])));
        if ($active) {
            $first = $active[0];
            $where = (string) ($first['label'] ?? '');
            if (!empty($first['title'])) $where .= ($where !== '' ? ' · ' : '') . $first['title'];
            fail('该文件仍被使用中的内容引用' . ($where !== '' ? '（' . $where . '）' : '') . '，请先在对应内容里移除后再删除', 409);
        }

        if ($storage === 'remote') {
            if (!Storage::isRemote() || !Storage::ready()) fail('对象存储未启用', 400);
            if (!Storage::isRemoteKey($path)) fail('无效的对象键', 400);
            if (!Storage::delete($path)) fail('对象存储删除失败，请稍后重试', 500);
        } else {
            $base = realpath(ROOT . '/uploads');
            $abs = realpath(ROOT . '/uploads/' . $path);
            if (!$abs || !$base || strpos($abs, $base . DIRECTORY_SEPARATOR) !== 0 || !is_file($abs) || basename($abs) === '.htaccess') {
                fail('文件不存在或已删除', 404);
            }
            if (!@unlink($abs)) fail('删除本地文件失败，请检查文件权限', 500);
        }

        UploadInventory::clearRemoteCache();
        audit_log('upload.delete', $storage . ':' . $path, '删除未引用上传文件');
        json_out(['ok' => true]);
    }
}

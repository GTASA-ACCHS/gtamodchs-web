<?php
/**
 * 用户个人资源库
 *
 * 设计要点：
 * - 数据严格按 user_id 隔离，所有读写接口先 require_login，查询必带 user_id 条件；
 * - 图片走 images/ 前缀（复用 /api/image 签名预览），压缩包走 {prefix}/library/ 受保护目录，
 *   下载统一经 library/download 校验本人后 302（远端）或流式输出（本地）；
 * - 删除保护：移入回收站与彻底删除前复用 UploadInventory 的引用扫描，
 *   仍被资源/帖子/评论/私信引用时拒绝并说明来源；
 * - 容量无上限，只统计；单文件上限沿用 upload.max_mb，类型用资源库自己的白名单（排除 exe）；
 * - 回收站保留 library.trash_days 天，过期由 purgeExpired() 惰性清理（删对象 + 删记录）。
 */
class LibraryController
{
    /** 图片白名单（与评论图片一致，不含 svg/bmp） */
    private const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'];
    /** 压缩包白名单：明确排除 exe */
    private const ARCHIVE_EXT = ['zip', 'rar', '7z'];
    /** 可直接浏览器预览的视频白名单 */
    private const VIDEO_EXT = ['mp4', 'webm'];

    /* ============================================================
       建表（幂等，随请求自动执行）
       ============================================================ */
    public static function ensureSchema(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;
        try {
            if (Settings::get('db.library_v1', '') === '1') return;
            $driver = DB::driver();
            if ($driver === 'sqlite') {
                DB::conn()->exec('CREATE TABLE IF NOT EXISTS user_library_items (
                    id            INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id       INTEGER NOT NULL,
                    kind          TEXT NOT NULL,
                    storage_key   TEXT NOT NULL,
                    display_name  TEXT NOT NULL,
                    original_name TEXT NOT NULL DEFAULT \'\',
                    ext           TEXT NOT NULL DEFAULT \'\',
                    size          INTEGER NOT NULL DEFAULT 0,
                    width         INTEGER NOT NULL DEFAULT 0,
                    height        INTEGER NOT NULL DEFAULT 0,
                    source        TEXT NOT NULL DEFAULT \'upload\',
                    source_id     TEXT NOT NULL DEFAULT \'\',
                    sha256        TEXT NOT NULL DEFAULT \'\',
                    created_at    TEXT NOT NULL,
                    updated_at    TEXT NOT NULL,
                    deleted_at    TEXT
                )');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_library_user ON user_library_items (user_id, deleted_at, created_at)');
                DB::conn()->exec('CREATE INDEX IF NOT EXISTS idx_library_key ON user_library_items (user_id, storage_key)');
            } else {
                if (!DB::val("SHOW TABLES LIKE 'user_library_items'")) {
                    DB::conn()->exec('CREATE TABLE user_library_items (
                        id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
                        user_id       INT UNSIGNED NOT NULL,
                        kind          VARCHAR(10) NOT NULL,
                        storage_key   VARCHAR(500) NOT NULL,
                        display_name  VARCHAR(255) NOT NULL,
                        original_name VARCHAR(255) NOT NULL DEFAULT \'\',
                        ext           VARCHAR(16) NOT NULL DEFAULT \'\',
                        size          BIGINT UNSIGNED NOT NULL DEFAULT 0,
                        width         INT UNSIGNED NOT NULL DEFAULT 0,
                        height        INT UNSIGNED NOT NULL DEFAULT 0,
                        source        VARCHAR(24) NOT NULL DEFAULT \'upload\',
                        source_id     VARCHAR(64) NOT NULL DEFAULT \'\',
                        sha256        VARCHAR(64) NOT NULL DEFAULT \'\',
                        created_at    DATETIME NOT NULL,
                        updated_at    DATETIME NOT NULL,
                        deleted_at    DATETIME DEFAULT NULL,
                        PRIMARY KEY (id),
                        KEY idx_library_user (user_id, deleted_at, created_at),
                        KEY idx_library_key (user_id, storage_key(191))
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
                }
            }
            Settings::put('db.library_v1', '1');
        } catch (Throwable $e) {
            app_log('ensure_library_schema failed: ' . $e->getMessage());
        }
    }

    /** 回收站过期清理：每 30 分钟最多跑一次，删除对象存储/本地文件与数据库记录 */
    public static function purgeExpired(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;
        try {
            $last = (int) Settings::get('library.last_purge', '0');
            if (time() - $last < 1800) return;
            Settings::put('library.last_purge', (string) time());
            $days = max(1, min(365, Settings::int('library.trash_days', 7)));
            $cutoff = date('Y-m-d H:i:s', time() - $days * 86400);
            $rows = DB::all('SELECT id, storage_key FROM user_library_items WHERE deleted_at IS NOT NULL AND deleted_at < ?', [$cutoff]);
            foreach ($rows as $r) {
                Storage::deleteByPath((string) $r['storage_key']);
                DB::exec('DELETE FROM user_library_items WHERE id = ?', [(int) $r['id']]);
            }
            if ($rows) app_log('library purge expired: ' . count($rows));
        } catch (Throwable $e) {
            app_log('library purge failed: ' . $e->getMessage());
        }
    }

    /* ============================================================
       列表 / 统计
       ============================================================ */
    public static function items(array $p): void
    {
        require_installed();
        $u = require_login();
        self::purgeExpired();
        $uid = (int) $u['id'];

        [$page, $size, $offset] = page_params(24, 120);
        $view = s_inp('view', 10) === 'trash' ? 'trash' : 'active';
        $kind = s_inp('kind', 10);
        if (!in_array($kind, ['image', 'archive', 'video'], true)) $kind = '';
        $q = s_inp('q', 120);
        $sort = s_inp('sort', 16);
        $sortSql = match ($sort) {
            'oldest'    => 'created_at ASC',
            'size_desc' => 'size DESC, id DESC',
            'size_asc'  => 'size ASC, id DESC',
            'name'      => 'display_name ASC, id DESC',
            default     => 'created_at DESC, id DESC',
        };

        $where = 'user_id = ? AND ' . ($view === 'trash' ? 'deleted_at IS NOT NULL' : 'deleted_at IS NULL');
        $args = [$uid];
        if ($kind !== '') { $where .= ' AND kind = ?'; $args[] = $kind; }
        if ($q !== '') {
            $where .= ' AND (display_name LIKE ? OR original_name LIKE ?)';
            $like = '%' . self::escapeLike($q) . '%';
            $args[] = $like; $args[] = $like;
        }

        $total = (int) DB::val('SELECT COUNT(*) FROM user_library_items WHERE ' . $where, $args);
        $rows = DB::all(
            'SELECT * FROM user_library_items WHERE ' . $where . ' ORDER BY ' . $sortSql . ' LIMIT ' . $size . ' OFFSET ' . $offset,
            $args
        );

        $items = [];
        foreach ($rows as $r) $items[] = self::mapItem($r, $view === 'trash');

        json_out([
            'items'    => $items,
            'total'    => $total,
            'page'     => $page,
            'pageSize' => $size,
            'hasMore'  => ($offset + count($items)) < $total,
        ]);
    }

    public static function quota(array $p): void
    {
        require_installed();
        $u = require_login();
        $uid = (int) $u['id'];
        $row = DB::one(
            'SELECT COUNT(*) AS cnt, COALESCE(SUM(size),0) AS bytes FROM user_library_items WHERE user_id = ? AND deleted_at IS NULL',
            [$uid]
        );
        $trash = (int) DB::val('SELECT COUNT(*) FROM user_library_items WHERE user_id = ? AND deleted_at IS NOT NULL', [$uid]);
        $maxMb = max(1, Settings::int('upload.max_mb', 4096));
        json_out([
            'count'      => (int) ($row['cnt'] ?? 0),
            'bytes'      => (int) ($row['bytes'] ?? 0),
            'trashCount' => $trash,
            'maxMb'      => $maxMb,
            'trashDays'  => max(1, min(365, Settings::int('library.trash_days', 7))),
        ]);
    }

    /** 通用设置（供前端读取容量/回收站策略） */
    public static function config(array $p): void
    {
        require_installed();
        require_login();
        json_out([
            'maxMb'     => max(1, Settings::int('upload.max_mb', 4096)),
            'imageExt'  => self::IMAGE_EXT,
            'archiveExt'=> self::ARCHIVE_EXT,
            'videoExt'  => self::VIDEO_EXT,
            'trashDays' => max(1, min(365, Settings::int('library.trash_days', 7))),
            'remote'    => Storage::isRemote(),
        ]);
    }

    private static function mapItem(array $r, bool $trash): array
    {
        $key = (string) $r['storage_key'];
        $name = (string) $r['display_name'];
        $ext = strtolower((string) $r['ext']);
        $isImage = (string) $r['kind'] === 'image';
        $isVideo = (string) $r['kind'] === 'video';
        $preview = $isImage ? UploadController::imageUrl($key) : '';
        $remaining = null;
        if ($trash) {
            $days = max(1, min(365, Settings::int('library.trash_days', 7)));
            $ts = strtotime((string) $r['deleted_at']);
            $remaining = $ts ? max(0, $days - (int) floor((time() - $ts) / 86400)) : $days;
        }
        return [
            'id'          => (int) $r['id'],
            'kind'        => (string) $r['kind'],
            'name'        => $name,
            'originalName'=> (string) $r['original_name'],
            'ext'         => $ext,
            'size'        => (int) $r['size'],
            'width'       => (int) $r['width'],
            'height'      => (int) $r['height'],
            'source'      => (string) $r['source'],
            'sourceId'    => (string) $r['source_id'],
            'sha256'      => (string) $r['sha256'],
            'createdAt'   => (string) $r['created_at'],
            'deletedAt'   => $r['deleted_at'] ? (string) $r['deleted_at'] : null,
            'remainingDays'=> $remaining,
            'previewUrl'  => $preview,
            'streamUrl'   => $isVideo ? apiUrl('/api/library/stream?id=' . (int) $r['id']) : '',
            'downloadUrl' => apiUrl('/api/library/download?id=' . (int) $r['id']),
            'isImage'     => $isImage,
            'isVideo'     => $isVideo,
        ];
    }

    /* ============================================================
       上传（对象存储直传 / 本地表单）
       ============================================================ */
    /**
     * POST library/sign { filename, size, kind=image|archive }
     * 生成对象键与预签名 PUT；把 key 记入 session pending，confirm 时校验，防止任意 key 注入。
     */
    public static function sign(array $p): void
    {
        require_installed();
        $u = require_login();
        if (!Storage::isRemote()) {
            json_out(['driver' => 'local', 'message' => '当前为本地存储，直接提交表单即可']);
        }
        if (!Storage::ready()) fail('对象存储尚未配置完整，请联系站长', 503);
        throttle('lib_sign_' . (int) $u['id'], 60, 60);

        $filename = s_inp('filename', 200);
        $size = max(0, i_inp('size', 0));
        $kindRaw = s_inp('kind', 10);
        $kind = in_array($kindRaw, ['image', 'archive', 'video'], true) ? $kindRaw : 'image';
        $ext = safe_ext($filename);
        self::assertExtAllowed($ext, $kind);
        $maxMb = max(1, Settings::int('upload.max_mb', 4096));
        if ($size > $maxMb * 1024 * 1024) fail("文件超过大小限制（最大 {$maxMb}MB）");

        $key = $kind === 'image'
            ? Storage::makeImageKey($ext)
            : ($kind === 'video' ? Storage::makeVideoKey($ext) : Storage::makeKey($ext, 'library/' . date('Y-m')));
        self::rememberPending($key);

        $cfg = Storage::config();
        json_out([
            'ok'        => true,
            'driver'    => 's3',
            'kind'      => $kind,
            'objectKey' => $key,
            'uploadUrl' => Storage::presignPut($key),
            'expires'   => $cfg['ttl'],
            'maxMb'     => $maxMb,
        ]);
    }

    /**
     * POST library/confirm { objectKey, filename, size, width, height, sha256, source, sourceId }
     * 直传完成后确认入库；objectKey 必须在本次会话 pending 内。
     */
    public static function confirm(array $p): void
    {
        require_installed();
        $u = require_login();
        $uid = (int) $u['id'];
        $key = s_inp('objectKey', 500);
        self::assertPending($key);

        $filename = s_inp('filename', 200);
        $size = max(0, i_inp('size', 0));
        $ext = safe_ext($filename);
        $kind = in_array($ext, self::ARCHIVE_EXT, true) ? 'archive' : (in_array($ext, self::IMAGE_EXT, true) ? 'image' : (in_array($ext, self::VIDEO_EXT, true) ? 'video' : ''));
        if ($kind === '') fail('不支持的文件类型（资源库仅支持图片、MP4/WebM 视频与 zip/rar/7z）');
        $maxMb = max(1, Settings::int('upload.max_mb', 4096));
        if ($size > $maxMb * 1024 * 1024) fail("文件超过大小限制（最大 {$maxMb}MB）");

        $source = self::normalizeSource(s_inp('source', 24));
        $sourceId = s_inp('sourceId', 64);
        $width = max(0, i_inp('width', 0));
        $height = max(0, i_inp('height', 0));
        $sha = strtolower(s_inp('sha256', 64));
        if ($sha !== '' && !preg_match('/^[a-f0-9]{64}$/', $sha)) $sha = '';

        $id = self::insertItem([
            'user_id' => $uid, 'kind' => $kind, 'storage_key' => $key,
            'display_name' => self::displayName($filename), 'original_name' => $filename,
            'ext' => $ext, 'size' => $size, 'width' => $width, 'height' => $height,
            'source' => $source, 'source_id' => $sourceId, 'sha256' => $sha,
        ]);
        self::forgetPending($key);
        json_out(['ok' => true, 'id' => $id]);
    }

    /**
     * POST library/upload（multipart, file）  本地模式上传，一步入库
     */
    public static function upload(array $p): void
    {
        require_installed();
        $u = require_login();
        $uid = (int) $u['id'];
        throttle('lib_upload_' . $uid, 60, 60);

        if (empty($_FILES['file']) || !is_array($_FILES['file'])) fail('请选择要上传的文件', 400);
        $f = $_FILES['file'];
        if (($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) fail('上传失败（错误码 ' . (int) ($f['error'] ?? 0) . '）', 400);
        $size = (int) ($f['size'] ?? 0);
        if ($size <= 0) fail('文件为空', 400);
        $maxMb = max(1, Settings::int('upload.max_mb', 4096));
        if ($size > $maxMb * 1024 * 1024) fail("文件超过大小限制（最大 {$maxMb}MB）");

        $filename = s_inp('filename', 200, (string) ($f['name'] ?? ''));
        $ext = safe_ext($filename);
        $kind = in_array($ext, self::ARCHIVE_EXT, true) ? 'archive' : (in_array($ext, self::IMAGE_EXT, true) ? 'image' : (in_array($ext, self::VIDEO_EXT, true) ? 'video' : ''));
        if ($kind === '') fail('不支持的文件类型（资源库仅支持图片、MP4/WebM 视频与 zip/rar/7z）');

        $tmp = (string) ($f['tmp_name'] ?? '');
        if ($tmp === '' || !is_file($tmp)) fail('上传文件无效', 400);
        $width = $height = 0;
        if ($kind === 'image') {
            $info = @getimagesize($tmp);
            if (!$info) fail('图片内容无效或类型不支持', 400);
            $width = (int) ($info[0] ?? 0); $height = (int) ($info[1] ?? 0);
        }

        $key = $kind === 'image'
            ? Storage::makeImageKey($ext)
            : ($kind === 'video' ? Storage::makeVideoKey($ext) : Storage::makeKey($ext, 'library/' . date('Y-m')));
        if (Storage::isRemote()) {
            $bytes = @file_get_contents($tmp);
            if ($bytes === false) fail('读取上传文件失败', 500);
            if (!Storage::put($key, $bytes, self::mime($ext))) fail('保存文件失败：' . Storage::lastError(), 500);
        } else {
            // 本地存储：与 UploadController::uploadImage 一致，直接落到 uploads/<key>，
            // 保证预览(imageUrl)、下载(download)、删除(deleteByPath) 读写同一路径。
            $dest = upload_dir(dirname($key)) . '/' . basename($key);
            if (!@move_uploaded_file($tmp, $dest)) fail('保存文件失败，请检查 uploads 目录写入权限', 500);
        }

        $source = self::normalizeSource(s_inp('source', 24));
        $sha = strtolower(s_inp('sha256', 64));
        if ($sha !== '' && !preg_match('/^[a-f0-9]{64}$/', $sha)) $sha = '';
        $id = self::insertItem([
            'user_id' => $uid, 'kind' => $kind, 'storage_key' => $key,
            'display_name' => self::displayName($filename), 'original_name' => $filename,
            'ext' => $ext, 'size' => $size, 'width' => $width, 'height' => $height,
            'source' => $source, 'source_id' => s_inp('sourceId', 64), 'sha256' => $sha,
        ]);
        json_out(['ok' => true, 'id' => $id]);
    }

    /**
     * POST library/collect { objectKey, filename, size, kind, width, height, source, sourceId }
     * 资源发布 / 发帖图片上传成功后「同时存入资源库」：收录已有对象键，不重复上传。
     */
    public static function collect(array $p): void
    {
        require_installed();
        $u = require_login();
        $uid = (int) $u['id'];
        throttle('lib_collect_' . $uid, 60, 60);

        $key = s_inp('objectKey', 500);
        self::assertCollectableKey($key);
        if (DB::val('SELECT 1 FROM user_library_items WHERE user_id = ? AND storage_key = ?', [$uid, $key])) {
            json_out(['ok' => true, 'duplicate' => true]);
        }

        $filename = s_inp('filename', 200);
        $ext = safe_ext($filename);
        $kindRaw = s_inp('kind', 10);
        $kind = in_array($kindRaw, ['image', 'archive', 'video'], true) ? $kindRaw : 'image';
        self::assertExtAllowed($ext, $kind);
        $size = max(0, i_inp('size', 0));
        $maxMb = max(1, Settings::int('upload.max_mb', 4096));
        if ($size > $maxMb * 1024 * 1024) fail("文件超过大小限制（最大 {$maxMb}MB）");

        $id = self::insertItem([
            'user_id' => $uid, 'kind' => $kind, 'storage_key' => $key,
            'display_name' => self::displayName($filename), 'original_name' => $filename,
            'ext' => $ext, 'size' => $size,
            'width' => max(0, i_inp('width', 0)), 'height' => max(0, i_inp('height', 0)),
            'source' => self::normalizeSource(s_inp('source', 24)), 'source_id' => s_inp('sourceId', 64),
            'sha256' => '',
        ]);
        json_out(['ok' => true, 'id' => $id]);
    }

    /* ============================================================
       单条 / 批量操作
       ============================================================ */
    /** PATCH library/items/{id} { name }  只改显示名，不动对象键 */
    public static function rename(array $p): void
    {
        require_installed();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        $name = s_inp('name', 150);
        if ($name === '') fail('名称不能为空');
        $row = DB::one('SELECT id FROM user_library_items WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [$id, (int) $u['id']]);
        if (!$row) fail('文件不存在', 404);
        DB::exec('UPDATE user_library_items SET display_name = ?, updated_at = ? WHERE id = ?', [$name, now_str(), $id]);
        json_out(['ok' => true]);
    }

    /** DELETE library/items/{id}  移入回收站（仍被引用则拒绝） */
    public static function trash(array $p): void
    {
        require_installed();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        $row = DB::one('SELECT storage_key FROM user_library_items WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [$id, (int) $u['id']]);
        if (!$row) fail('文件不存在', 404);
        $refs = self::activeRefs((string) $row['storage_key']);
        if ($refs) fail('该文件仍被引用，请先到对应内容中解除：' . self::refSummary($refs), 409);
        DB::exec('UPDATE user_library_items SET deleted_at = ?, updated_at = ? WHERE id = ?', [now_str(), now_str(), $id]);
        json_out(['ok' => true]);
    }

    /** POST library/trash/{id}/restore  从回收站恢复 */
    public static function restore(array $p): void
    {
        require_installed();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        $row = DB::one('SELECT id FROM user_library_items WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL', [$id, (int) $u['id']]);
        if (!$row) fail('回收站中没有该文件', 404);
        DB::exec('UPDATE user_library_items SET deleted_at = NULL, updated_at = ? WHERE id = ?', [now_str(), $id]);
        json_out(['ok' => true]);
    }

    /** DELETE library/trash/{id}  彻底删除（删对象 + 删记录，仍被引用则拒绝） */
    public static function destroy(array $p): void
    {
        require_installed();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        self::destroyOne($id, (int) $u['id']);
        json_out(['ok' => true]);
    }

    /**
     * POST library/batch { action=trash|restore|destroy, ids:[...] }
     * 逐条处理，返回成功 id 与跳过原因（如被引用/不存在）。
     */
    public static function batch(array $p): void
    {
        require_installed();
        $u = require_login();
        $uid = (int) $u['id'];
        $action = s_inp('action', 12);
        if (!in_array($action, ['trash', 'restore', 'destroy'], true)) fail('不支持的批量操作');
        $ids = inp('ids', []);
        if (!is_array($ids)) fail('参数错误');
        $ids = array_values(array_unique(array_filter(array_map('intval', $ids))));
        if (!$ids) fail('请先选择文件');

        $done = []; $skipped = [];
        foreach ($ids as $id) {
            if ($id <= 0) continue;
            try {
                if ($action === 'destroy') {
                    self::destroyOne($id, $uid);
                } else {
                    $where = $action === 'trash' ? 'deleted_at IS NULL' : 'deleted_at IS NOT NULL';
                    $row = DB::one('SELECT storage_key FROM user_library_items WHERE id = ? AND user_id = ? AND ' . $where, [$id, $uid]);
                    if (!$row) { $skipped[] = ['id' => $id, 'reason' => '文件不存在或状态不符']; continue; }
                    if ($action === 'trash') {
                        $refs = self::activeRefs((string) $row['storage_key']);
                        if ($refs) { $skipped[] = ['id' => $id, 'reason' => '仍被引用：' . self::refSummary($refs)]; continue; }
                        DB::exec('UPDATE user_library_items SET deleted_at = ?, updated_at = ? WHERE id = ?', [now_str(), now_str(), $id]);
                    } else {
                        DB::exec('UPDATE user_library_items SET deleted_at = NULL, updated_at = ? WHERE id = ?', [now_str(), $id]);
                    }
                }
                $done[] = $id;
            } catch (Throwable $e) {
                $skipped[] = ['id' => $id, 'reason' => $e instanceof ApiError ? $e->getMessage() : '操作失败'];
            }
        }
        json_out(['ok' => true, 'action' => $action, 'done' => $done, 'skipped' => $skipped]);
    }

    private static function destroyOne(int $id, int $uid): void
    {
        $row = DB::one('SELECT storage_key FROM user_library_items WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL', [$id, $uid]);
        if (!$row) fail('回收站中没有该文件', 404);
        $refs = self::activeRefs((string) $row['storage_key']);
        if ($refs) fail('该文件仍被引用，请先到对应内容中解除：' . self::refSummary($refs), 409);
        Storage::deleteByPath((string) $row['storage_key']);
        DB::exec('DELETE FROM user_library_items WHERE id = ?', [$id]);
    }

    /** GET library/download?id=N  本人校验后下载 */
    public static function download(array $p): void
    {
        require_installed();
        $u = require_login();
        // id 来自 query string（$p 只含路由占位参数），必须用 i_inp 取
        $id = i_inp('id', 0);
        $row = DB::one('SELECT * FROM user_library_items WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [$id, (int) $u['id']]);
        if (!$row) fail('文件不存在', 404);
        if (!RateLimit::hit('dl:lib:u:' . (int) $u['id'], 120, 'hour')) fail('下载过于频繁，请稍后再试', 429);

        $key = (string) $row['storage_key'];
        $name = (string) ($row['display_name'] ?: $row['original_name']);
        if (!str_contains($name, '.')) $name .= '.' . (string) $row['ext'];

        if (Storage::isRemote() && Storage::isRemoteKey($key)) {
            $url = Storage::downloadUrl($key, 600, $name);
            header('Cache-Control: no-store');
            header('Location: ' . $url, true, 302);
            exit;
        }
        $abs = realpath(ROOT . '/uploads/' . $key);
        $base = realpath(ROOT . '/uploads');
        if (!$abs || !$base || strpos($abs, $base) !== 0 || !is_file($abs)) fail('文件已丢失', 404);
        self::streamLocal($abs, $name, (string) $row['ext']);
    }

    /** GET library/stream?id=N  本人校验后内联播放视频（302 到 CDN 签名地址，支持 Range 拖动） */
    public static function stream(array $p): void
    {
        require_installed();
        $u = require_login();
        $id = i_inp('id', 0);
        $row = DB::one('SELECT * FROM user_library_items WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [$id, (int) $u['id']]);
        if (!$row) fail('文件不存在', 404);
        if ((string) $row['kind'] !== 'video') fail('该文件不是视频，无法在线播放', 400);
        if (!RateLimit::hit('stream:lib:u:' . (int) $u['id'], 600, 'hour')) fail('播放过于频繁，请稍后再试', 429);

        $key = (string) $row['storage_key'];
        $ext = strtolower((string) $row['ext']);
        if (Storage::isRemote() && Storage::isRemoteKey($key)) {
            $url = Storage::downloadUrl($key, 600);   // 不带 filename → 内联播放，不强制下载
            header('Cache-Control: no-store');
            header('Location: ' . $url, true, 302);
            exit;
        }
        $abs = realpath(ROOT . '/uploads/' . $key);
        $base = realpath(ROOT . '/uploads');
        if (!$abs || !$base || strpos($abs, $base) !== 0 || !is_file($abs)) fail('文件已丢失', 404);
        UploadController::streamLocalMedia($abs, $ext === 'webm' ? 'webm' : 'mp4');
    }

    private static function streamLocal(string $abs, string $name, string $ext): void
    {
        if (function_exists('set_time_limit')) @set_time_limit(0);
        while (ob_get_level() > 0) @ob_end_clean();
        header('Content-Type: ' . self::mime($ext));
        header('Content-Length: ' . filesize($abs));
        header('Content-Disposition: ' . Storage::attachmentDisposition($name));
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: private, max-age=0, must-revalidate');
        readfile($abs);
        exit;
    }

    /* ============================================================
       引用检测（复用 UploadInventory）
       ============================================================ */
    /** 返回 "使用中" 的引用列表；rename/删除保护共用 */
    public static function activeRefs(string $key): array
    {
        $refs = UploadInventory::referencesFor($key);
        $active = [];
        foreach ($refs as $r) {
            if (!empty($r['active'])) $active[] = $r;
        }
        return $active;
    }

    public static function refs(array $p): void
    {
        require_installed();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        $row = DB::one('SELECT storage_key FROM user_library_items WHERE id = ? AND user_id = ?', [$id, (int) $u['id']]);
        if (!$row) fail('文件不存在', 404);
        $refs = self::activeRefs((string) $row['storage_key']);
        json_out(['referenced' => (bool) $refs, 'refs' => $refs]);
    }

    private static function refSummary(array $refs): string
    {
        $parts = [];
        foreach (array_slice($refs, 0, 3) as $r) {
            $label = (string) ($r['label'] ?? '');
            $title = (string) ($r['title'] ?? '');
            $parts[] = trim($label . ($title !== '' ? '《' . mb_substr($title, 0, 20, 'UTF-8') . '》' : ''));
        }
        return implode('、', $parts) . (count($refs) > 3 ? ' 等' : '');
    }

    /* ============================================================
       内部工具
       ============================================================ */
    private static function insertItem(array $d): int
    {
        $now = now_str();
        return DB::insert('user_library_items', [
            'user_id'       => $d['user_id'],
            'kind'          => $d['kind'],
            'storage_key'   => $d['storage_key'],
            'display_name'  => $d['display_name'],
            'original_name' => $d['original_name'],
            'ext'           => $d['ext'],
            'size'          => $d['size'],
            'width'         => $d['width'] ?? 0,
            'height'        => $d['height'] ?? 0,
            'source'        => $d['source'] ?? 'upload',
            'source_id'     => $d['source_id'] ?? '',
            'sha256'        => $d['sha256'] ?? '',
            'created_at'    => $now,
            'updated_at'    => $now,
            'deleted_at'    => null,
        ]);
    }

    private static function assertExtAllowed(string $ext, string $kind): void
    {
        if ($ext === '') fail('无法识别文件类型');
        $map = ['archive' => self::ARCHIVE_EXT, 'video' => self::VIDEO_EXT, 'image' => self::IMAGE_EXT];
        $labels = ['archive' => '压缩包', 'video' => '视频', 'image' => '图片'];
        $allow = $map[$kind] ?? self::IMAGE_EXT;
        if (!in_array($ext, $allow, true)) {
            fail(($labels[$kind] ?? '文件') . '仅支持：' . implode(' / ', $allow));
        }
    }

    private static function normalizeSource(string $s): string
    {
        $allow = ['upload', 'resource', 'topic', 'reply', 'comment'];
        return in_array($s, $allow, true) ? $s : 'upload';
    }

    private static function displayName(string $filename): string
    {
        $name = Storage::sanitizeFilename($filename, 150);
        return $name !== '' ? $name : '未命名文件';
    }

    private static function escapeLike(string $s): string
    {
        return str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $s);
    }

    private static function mime(string $ext): string
    {
        $map = [
            'png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg',
            'webp' => 'image/webp', 'gif' => 'image/gif', 'avif' => 'image/avif',
            'zip' => 'application/zip', 'rar' => 'application/vnd.rar', '7z' => 'application/x-7z-compressed',
            'mp4' => 'video/mp4', 'webm' => 'video/webm',
        ];
        return $map[strtolower($ext)] ?? 'application/octet-stream';
    }

    /** 直传待确认的键：存 session，短时有效 */
    private static function rememberPending(string $key): void
    {
        if (!isset($_SESSION['lib_pending']) || !is_array($_SESSION['lib_pending'])) $_SESSION['lib_pending'] = [];
        // 顺手清理 30 分钟前的旧记录
        $now = time();
        foreach ($_SESSION['lib_pending'] as $k => $ts) {
            if ($now - (int) $ts > 1800) unset($_SESSION['lib_pending'][$k]);
        }
        $_SESSION['lib_pending'][$key] = $now;
    }

    private static function assertPending(string $key): void
    {
        $ts = $_SESSION['lib_pending'][$key] ?? null;
        if (!$ts || time() - (int) $ts > 1800) fail('上传凭证已过期，请重新上传', 400);
    }

    private static function forgetPending(string $key): void
    {
        unset($_SESSION['lib_pending'][$key]);
    }

    /** collect 只允许收录站点上传接口签发的安全键：images/ 或 {prefix}/ 下，且无穿越 */
    private static function assertCollectableKey(string $key): void
    {
        if ($key === '' || str_contains($key, '..') || str_contains($key, "\0") || preg_match('#^https?://#i', $key)) {
            fail('对象键无效', 400);
        }
        $prefix = trim((string) Storage::config()['prefix'], '/');
        $ok = str_starts_with($key, 'images/') || ($prefix !== '' && str_starts_with($key, $prefix . '/'));
        if (!$ok) fail('只能收录本站上传的文件', 400);
    }
}

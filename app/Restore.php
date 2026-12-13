<?php
/**
 * 备份导入（整库恢复）
 *
 * 只接受本站 Backup 导出的 zip：database.sql + uploads/ + manifest.json
 * 安全设计：仅 admin、大小/结构校验、防 zip 路径穿越、导入前自动快照、驱动兼容检查、令牌限时
 */

class Restore
{
    private const MAX_ZIP    = 200 * 1024 * 1024;   // 与备份上限一致
    private const MAX_SQL    = 120 * 1024 * 1024;   // SQL 文本上限
    private const TOKEN_TTL  = 1800;                // 上传令牌 30 分钟有效

    /* ---------------- 阶段一：上传并预检（不改动数据） ---------------- */

    public static function precheck(array $file): array
    {
        $tmp = self::receive($file);
        try {
            $zip  = self::openZip($tmp);
            $info = self::inspect($zip, (string) ($file['name'] ?? 'backup.zip'));
            $zip->close();
        } catch (Throwable $e) {
            @unlink($tmp);
            throw $e;
        }

        $token = bin2hex(random_bytes(16));
        $meta  = ['file' => $tmp, 'created' => time(), 'size' => filesize($tmp)];
        file_put_contents(self::tmpPath($token . '.json'), json_encode($meta));
        return ['token' => $token] + $info;
    }

    /* ---------------- 阶段二：执行导入 ---------------- */

    public static function run(string $token): array
    {
        $meta = self::loadToken($token);
        $zipPath = $meta['file'];

        if (!is_file($zipPath)) fail('备份文件已丢失，请重新上传', 400);
        $zip = self::openZip($zipPath);

        try {
            $sql = $zip->getFromName('database.sql');
            if ($sql === false || $sql === '') fail('备份包内 database.sql 为空', 400);
            if (strlen($sql) > self::MAX_SQL) fail('SQL 文件过大，超出安全上限', 400);

            // 1) 导入前自动快照（当前库 + uploads），可回滚
            $snapshot = Backup::snapshotFile();

            // 2) 事务化导入 SQL
            $sqlStat = self::importSql($sql);

            // 3) 覆盖 uploads
            $fileStat = self::restoreUploads($zip);
        } finally {
            $zip->close();
        }

        // 清理临时上传
        @unlink($zipPath);
        @unlink(self::tmpPath($token . '.json'));

        if (function_exists('opcache_reset')) @opcache_reset();

        $summary = [
            'snapshot'  => basename($snapshot),
            'statements'=> $sqlStat,
            'files'     => $fileStat['files'],
            'prevUploads' => $fileStat['prev'] ? basename($fileStat['prev']) : null,
        ];
        audit_log('restore.run', $token, json_encode($summary, JSON_UNESCAPED_UNICODE));

        return $summary + ['snapshotPath' => 'storage/backups/' . basename($snapshot)];
    }

    /* ---------------- 上传接收与校验 ---------------- */

    private static function receive(array $file): string
    {
        if (!isset($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
            fail('未收到上传文件，或文件过大超出 PHP 上传限制', 400);
        }
        $err = (int) ($file['error'] ?? UPLOAD_ERR_OK);
        if ($err !== UPLOAD_ERR_OK) {
            $msg = $err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE
                ? '文件超出 PHP 上传大小限制（请调大 upload_max_filesize / post_max_size）'
                : '上传失败，错误码 ' . $err;
            fail($msg, 400);
        }
        $size = (int) ($file['size'] ?? 0);
        if ($size <= 0) fail('文件为空', 400);
        if ($size > self::MAX_ZIP) fail('备份包超过 200MB 上限', 400);

        $dir = self::tmpDir();
        if (!is_writable($dir)) fail('storage/tmp 目录不可写，无法接收备份', 500);
        $dest = $dir . '/restore-upload-' . bin2hex(random_bytes(8)) . '.zip';
        if (!move_uploaded_file($file['tmp_name'], $dest)) fail('保存上传文件失败', 500);
        return $dest;
    }

    private static function openZip(string $path): ZipArchive
    {
        if (!class_exists('ZipArchive')) fail('服务器未启用 ZipArchive 扩展', 400);
        $zip = new ZipArchive();
        if ($zip->open($path) !== true) fail('无法打开备份包，文件可能损坏或不是有效 zip', 400);
        return $zip;
    }

    /** 读取 zip 结构、manifest，做安全与兼容性校验 */
    private static function inspect(ZipArchive $zip, string $filename): array
    {
        $hasSql = $hasUploads = false;
        $uploadCount = 0;
        $manifest = null;
        $sqlBytes = 0;

        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = $zip->getNameIndex($i);
            if ($name === false) continue;
            $name = str_replace('\\', '/', $name);

            if ($name === '' || $name[0] === '/' || strpos($name, '..') !== false || preg_match('#^[A-Za-z]:#', $name)) {
                fail('备份包包含不安全的路径，已拒绝导入', 400);
            }
            // 忽略系统杂项文件
            if (str_starts_with($name, '__MACOSX/') || basename($name) === '.DS_Store') continue;

            if ($name === 'database.sql') {
                $hasSql = true;
                $sqlBytes = strlen((string) $zip->getFromIndex($i));
                continue;
            }
            if ($name === 'manifest.json') {
                $raw = $zip->getFromIndex($i);
                $manifest = $raw === false ? null : json_decode($raw, true);
                continue;
            }
            if ($name === 'uploads/' || str_starts_with($name, 'uploads/')) {
                $hasUploads = true;
                if (substr($name, -1) !== '/') $uploadCount++;
                continue;
            }
            fail('备份包包含未知文件：' . $name, 400);
        }

        if (!$hasSql) fail('备份包缺少 database.sql，不是本站导出的备份', 400);
        if ($sqlBytes > self::MAX_SQL) fail('SQL 文件过大，超出安全上限', 400);

        $backupDriver = is_array($manifest) ? (string) ($manifest['driver'] ?? '') : '';
        $curDriver    = DB::driver();
        $compatible   = $backupDriver === '' || $backupDriver === $curDriver;

        $warnings = [];
        if (!$compatible) {
            $warnings[] = "备份来自 {$backupDriver}，当前站点使用 {$curDriver}，建表语法可能不通用";
        }
        if (!is_array($manifest)) {
            $warnings[] = '缺少 manifest.json，无法确认备份来源与版本';
        }

        return [
            'filename'    => $filename,
            'site'        => is_array($manifest) ? (string) ($manifest['site'] ?? '') : '',
            'version'     => is_array($manifest) ? (string) ($manifest['version'] ?? '') : '',
            'createdAt'   => is_array($manifest) ? (string) ($manifest['created_at'] ?? '') : '',
            'driver'      => $backupDriver !== '' ? $backupDriver : '未知',
            'currentDriver' => $curDriver,
            'compatible'  => $compatible,
            'hasUploads'  => $hasUploads,
            'uploadCount' => $uploadCount,
            'sqlBytes'    => $sqlBytes,
            'warnings'    => $warnings,
        ];
    }

    /* ---------------- SQL 导入 ---------------- */

    private static function importSql(string $sql): array
    {
        $stmts = self::splitSql($sql);
        if (!$stmts) fail('SQL 文件里没有可执行语句', 400);

        $pdo = DB::conn();
        $done = 0;
        $skipped = 0;
        try {
            $pdo->beginTransaction();
            foreach ($stmts as $st) {
                $head = strtoupper(ltrim(substr(ltrim($st), 0, 12)));

                // SET / 注释类语句：能执行就执行，失败则跳过（兼容 sqlite 无 SET 语法）
                if (str_starts_with($head, 'SET ') || str_starts_with($head, '/*!')) {
                    try { $pdo->exec($st); } catch (Throwable $e) { $skipped++; }
                    continue;
                }
                $pdo->exec($st);
                $done++;
            }
            if ($pdo->inTransaction()) $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw new ApiError('导入数据库失败：' . mb_substr($e->getMessage(), 0, 200), 500);
        }
        return ['executed' => $done, 'skipped' => $skipped];
    }

    /** 按语句拆分 SQL，正确处理引号内的分号与注释 */
    private static function splitSql(string $sql): array
    {
        $out = [];
        $buf = '';
        $len = strlen($sql);
        $quote = null;
        $i = 0;

        while ($i < $len) {
            $c = $sql[$i];

            if ($quote !== null) {
                $buf .= $c;
                if ($c === '\\' && $quote !== '`' && $i + 1 < $len) {
                    $buf .= $sql[$i + 1];
                    $i += 2;
                    continue;
                }
                if ($c === $quote) {
                    if ($i + 1 < $len && $sql[$i + 1] === $quote) {
                        $buf .= $sql[$i + 1];
                        $i += 2;
                        continue;
                    }
                    $quote = null;
                }
                $i++;
                continue;
            }

            // 行注释
            if ($c === '-' && $i + 1 < $len && $sql[$i + 1] === '-' &&
                ($i + 2 >= $len || ctype_space($sql[$i + 2]))) {
                while ($i < $len && $sql[$i] !== "\n") $i++;
                continue;
            }
            // 块注释
            if ($c === '/' && $i + 1 < $len && $sql[$i + 1] === '*') {
                $end = strpos($sql, '*/', $i + 2);
                $i = $end === false ? $len : $end + 2;
                continue;
            }

            if ($c === "'" || $c === '"' || $c === '`') {
                $quote = $c;
                $buf .= $c;
                $i++;
                continue;
            }
            if ($c === ';') {
                $s = trim($buf);
                if ($s !== '') $out[] = $s;
                $buf = '';
                $i++;
                continue;
            }
            $buf .= $c;
            $i++;
        }
        $s = trim($buf);
        if ($s !== '') $out[] = $s;
        return $out;
    }

    /* ---------------- uploads 覆盖 ---------------- */

    private static function restoreUploads(ZipArchive $zip): array
    {
        $target = ROOT . '/uploads';
        $stage  = self::tmpDir() . '/uploads-restore-' . bin2hex(random_bytes(6));
        if (!@mkdir($stage, 0755, true)) fail('无法创建上传文件暂存目录', 500);

        $count = 0;
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = $zip->getNameIndex($i);
            if ($name === false) continue;
            $name = str_replace('\\', '/', $name);
            if (!str_starts_with($name, 'uploads/')) continue;

            $rel = substr($name, strlen('uploads/'));
            if ($rel === '' || substr($rel, -1) === '/') continue;
            if (strpos($rel, '..') !== false || $rel[0] === '/') fail('上传文件路径不安全，已中止', 400);

            $data = $zip->getFromIndex($i);
            if ($data === false) fail('读取上传文件失败：' . $name, 500);
            $dest = $stage . '/' . $rel;
            $parent = dirname($dest);
            if (!is_dir($parent)) @mkdir($parent, 0755, true);
            if (file_put_contents($dest, $data) === false) fail('写入上传文件失败：' . $name, 500);
            $count++;
        }

        // 旧 uploads 改名保留（可回滚），新目录替换上去
        $prev = null;
        if (is_dir($target)) {
            $prev = self::tmpDir() . '/uploads-prev-' . date('Ymd-His') . '-' . bin2hex(random_bytes(3));
            if (!@rename($target, $prev)) {
                $prev = null;  // 改名失败则直接覆盖，快照仍可回滚
            }
        }
        if (!@rename($stage, $target)) {
            @mkdir(dirname($target), 0755, true);
            if (!@rename($stage, $target)) fail('替换 uploads 目录失败，请检查目录权限', 500);
        }
        return ['files' => $count, 'prev' => $prev];
    }

    /* ---------------- 令牌与路径工具 ---------------- */

    private static function loadToken(string $token): array
    {
        if (!preg_match('/^[a-f0-9]{32}$/', $token)) fail('无效的导入令牌', 400);
        $path = self::tmpPath($token . '.json');
        if (!is_file($path)) fail('导入会话不存在，请重新上传备份', 400);
        $meta = json_decode((string) file_get_contents($path), true);
        if (!is_array($meta) || time() - (int) ($meta['created'] ?? 0) > self::TOKEN_TTL) {
            @unlink($path);
            fail('导入会话已过期（30 分钟），请重新上传备份', 400);
        }
        return $meta;
    }

    private static function tmpDir(): string
    {
        $dir = ROOT . '/storage/tmp';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        return $dir;
    }

    private static function tmpPath(string $name): string
    {
        return self::tmpDir() . '/' . $name;
    }
}

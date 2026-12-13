<?php
/**
 * 一键备份
 *
 * 虚拟主机一般没有 SSH 和 mysqldump，这里用纯 PHP 导出：
 * · database.sql  建表语句 + 全部数据（INSERT）
 * · uploads/      用户上传的文件与头像
 * · manifest.json 版本、时间、站点名，便于日后辨认
 *
 * 打包成 zip 直接下载，用完即删临时文件。
 */
class Backup
{
    private const MAX_BYTES = 200 * 1024 * 1024;   // 单个备份上限 200MB

    /** 生成并输出备份（直接 echo 给浏览器下载） */
    public static function download(): void
    {
        [$zipPath, $name, $size] = self::buildArchive();

        header('Content-Type: application/zip');
        header('Content-Disposition: attachment; filename="' . $name . '"');
        header('Content-Length: ' . $size);
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');

        readfile($zipPath);
        @unlink($zipPath);
        exit;
    }

    /**
     * 生成备份并存到服务器 storage/backups/（导入前自动快照用）
     * 返回文件绝对路径，外部只取 basename 展示，避免暴露目录结构。
     */
    public static function snapshotFile(): string
    {
        [$zipPath, $name] = self::buildArchive();
        $dir = ROOT . '/storage/backups';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        $dest = $dir . '/pre-restore-' . $name;
        if (!@rename($zipPath, $dest)) {
            @copy($zipPath, $dest);
            @unlink($zipPath);
        }
        return $dest;
    }

    /** 打包数据库 + uploads + manifest，返回 [zip路径, 文件名, 字节数] */
    private static function buildArchive(): array
    {
        if (!class_exists('ZipArchive')) {
            throw new ApiError('服务器未启用 ZipArchive 扩展，无法打包。请先把 database.sql 与 uploads 目录分别下载备份。', 400);
        }

        @set_time_limit(0);
        @ini_set('memory_limit', '512M');

        $stamp = date('Ymd-His');
        $tmpDir = ROOT . '/storage/tmp';
        if (!is_dir($tmpDir)) @mkdir($tmpDir, 0755, true);
        $zipPath = $tmpDir . '/backup-' . $stamp . '-' . bin2hex(random_bytes(4)) . '.zip';

        $zip = new ZipArchive();
        if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new ApiError('无法创建备份文件，请检查 storage/tmp 目录权限', 500);
        }

        // 1) 数据库
        $sql = self::dumpSql();
        $zip->addFromString('database.sql', $sql);

        // 2) 上传文件
        $uploads = ROOT . '/uploads';
        $fileCount = 0;
        if (is_dir($uploads)) {
            $it = new RecursiveIteratorIterator(
                new RecursiveDirectoryIterator($uploads, FilesystemIterator::SKIP_DOTS)
            );
            foreach ($it as $f) {
                if (!$f->isFile()) continue;
                $rel = 'uploads/' . ltrim(str_replace('\\', '/', substr($f->getPathname(), strlen($uploads))), '/');
                $zip->addFile($f->getPathname(), $rel);
                $fileCount++;
            }
        }

        // 3) 说明文件
        $meta = site_meta();
        $zip->addFromString('manifest.json', json_encode([
            'site'        => $meta['name'] ?? '',
            'version'     => APP_VERSION,
            'driver'      => DB::driver(),
            'created_at'  => now_str(),
            'files'       => $fileCount,
            'sql_bytes'   => strlen($sql),
            'note'        => '恢复方式：导入 database.sql，再把 uploads 覆盖回站点根目录，最后重建 config/config.php（或重新安装后导入）。',
        ], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));

        $zip->close();

        $size = @filesize($zipPath);
        if (!$size) {
            @unlink($zipPath);
            throw new ApiError('备份文件生成失败（可能超出磁盘空间）', 500);
        }

        return [$zipPath, 'nebula-backup-' . $stamp . '.zip', $size];
    }

    /** 预估备份大小，用于界面提示 */
    public static function estimate(): array
    {
        $uploads = 0;
        if (is_dir(ROOT . '/uploads')) {
            try {
                $it = new RecursiveIteratorIterator(
                    new RecursiveDirectoryIterator(ROOT . '/uploads', FilesystemIterator::SKIP_DOTS)
                );
                foreach ($it as $f) if ($f->isFile()) $uploads += $f->getSize();
            } catch (Throwable $e) {}
        }
        $rows = 0;
        foreach (self::tables() as $t) {
            try { $rows += (int) DB::val("SELECT COUNT(*) FROM {$t}"); } catch (Throwable $e) {}
        }
        return ['uploadsBytes' => $uploads, 'rows' => $rows, 'zip' => class_exists('ZipArchive')];
    }

    /* ---------------- SQL 导出 ---------------- */

    private static function tables(): array
    {
        if (DB::driver() === 'sqlite') {
            $rows = DB::all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
            return array_column($rows, 'name');
        }
        $rows = DB::all('SHOW TABLES');
        $out = [];
        foreach ($rows as $r) $out[] = (string) array_values($r)[0];
        return $out;
    }

    private static function dumpSql(): string
    {
        $driver = DB::driver();
        $out  = "-- Nebula Hub 数据库备份\n";
        $out .= "-- 站点： " . (site_meta()['name'] ?? '') . "\n";
        $out .= "-- 时间： " . now_str() . "\n";
        $out .= "-- 驱动： " . $driver . " · 版本 " . APP_VERSION . "\n";
        $out .= "-- 恢复：导入本文件后，若为 MySQL 请确认库的字符集为 utf8mb4\n\n";
        $out .= "SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\n\n";

        foreach (self::tables() as $table) {
            $out .= self::tableSql($driver, $table);
        }

        $out .= "\nSET FOREIGN_KEY_CHECKS=1;\n";
        return $out;
    }

    private static function tableSql(string $driver, string $table): string
    {
        $sql = "\n-- ----------------------------\n-- {$table}\n-- ----------------------------\n";

        // 结构
        if ($driver === 'sqlite') {
            $row = DB::one("SELECT sql FROM sqlite_master WHERE type='table' AND name = ?", [$table]);
            $create = $row['sql'] ?? '';
            if ($create) {
                $sql .= "DROP TABLE IF EXISTS {$table};\n{$create};\n";
            }
        } else {
            $row = DB::one('SHOW CREATE TABLE `' . $table . '`');
            $create = $row['Create Table'] ?? (array_values($row ?? [])[1] ?? '');
            if ($create) {
                $sql .= "DROP TABLE IF EXISTS `{$table}`;\n{$create};\n";
            }
        }

        // 数据
        $rows = DB::all("SELECT * FROM {$table}");
        if (!$rows) return $sql;

        $cols = array_keys($rows[0]);
        $colSql = $driver === 'sqlite'
            ? implode(', ', $cols)
            : implode(', ', array_map(fn($c) => '`' . $c . '`', $cols));

        // 分批 INSERT，避免单条语句过长
        $chunks = array_chunk($rows, 100);
        foreach ($chunks as $chunk) {
            $values = [];
            foreach ($chunk as $r) {
                $vals = [];
                foreach ($cols as $c) {
                    $v = $r[$c];
                    if ($v === null) {
                        $vals[] = 'NULL';
                    } elseif (is_int($v) || is_float($v)) {
                        $vals[] = (string) $v;
                    } else {
                        $vals[] = DB::conn()->quote((string) $v);
                    }
                }
                $values[] = '(' . implode(', ', $vals) . ')';
            }
            $sql .= "INSERT INTO {$table} ({$colSql}) VALUES\n" . implode(",\n", $values) . ";\n";
        }

        return $sql;
    }
}

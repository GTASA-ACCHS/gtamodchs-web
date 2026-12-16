<?php
/**
 * 在线文件编辑
 *
 * 给站长在网页里直接改代码与外观用。安全边界写在 safe_path() 里：
 *   · 只允许代码类扩展名
 *   · 禁止进入 config/ storage/ uploads/ .git/（数据库密码、用户数据、上传文件）
 *   · 路径必须落在站点根目录内，含 .. 一律拒绝
 *   · 每次保存前自动备份，所有写入记审计日志
 */
class FileController
{
    /** 禁止访问的目录前缀 */
    private const DENY_DIRS = ['config/', 'storage/', 'uploads/', '.git/', 'tools/', 'node_modules/'];

    /** 禁止单独编辑的敏感文件（含已从仓库移除、线上可能残留的旧诊断文件） */
    private const DENY_FILES = ['deploy.php', 'reset-demo.php', 'check.php', 'ping.php', 'storage-test.html', '.htaccess', '.gitignore'];

    /** 允许编辑的扩展名 */
    private const ALLOW_EXT = ['php', 'html', 'htm', 'js', 'css', 'json', 'md', 'txt', 'svg'];

    /** 单文件大小上限（字节） */
    private const MAX_BYTES = 2097152;

    /* ---------------- 开关 ---------------- */

    private static function guard(): array
    {
        $me = require_admin();
        if (!Settings::bool('editor.enabled')) {
            fail('在线编辑未开启。请到 站点设置 → 进阶 里打开「在线文件编辑」开关', 403);
        }
        return $me;
    }

    /* ---------------- 列目录 ---------------- */

    public static function tree(array $p): void
    {
        self::guard();
        $dir = trim((string) ($_GET['dir'] ?? ''), '/');

        $abs = $dir === '' ? ROOT : self::safe_dir($dir);
        if ($abs === null) fail('目录不可访问', 403);

        $items = [];
        foreach (scandir($abs) ?: [] as $name) {
            if ($name === '.' || $name === '..') continue;
            $rel = ($dir === '' ? '' : $dir . '/') . $name;
            $full = $abs . '/' . $name;

            if (is_dir($full)) {
                if (self::isDeniedDir($rel . '/')) continue;
                $items[] = ['type' => 'dir', 'name' => $name, 'path' => $rel];
            } else {
                $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
                if (!in_array($ext, self::ALLOW_EXT, true)) continue;
                if (in_array($name, self::DENY_FILES, true)) continue;
                $items[] = [
                    'type' => 'file',
                    'name' => $name,
                    'path' => $rel,
                    'size' => filesize($full),
                    'ext'  => $ext,
                ];
            }
        }

        // 目录在前，同类按名称排序
        usort($items, static function ($a, $b) {
            if ($a['type'] !== $b['type']) return $a['type'] === 'dir' ? -1 : 1;
            return strcasecmp($a['name'], $b['name']);
        });

        // 面包屑
        $crumbs = [];
        if ($dir !== '') {
            $parts = explode('/', $dir);
            $acc = '';
            foreach ($parts as $seg) {
                $acc = $acc === '' ? $seg : $acc . '/' . $seg;
                $crumbs[] = ['name' => $seg, 'path' => $acc];
            }
        }

        json_out([
            'ok'      => true,
            'dir'     => $dir,
            'crumbs'  => $crumbs,
            'items'   => $items,
            'parent'  => $dir === '' ? null : (strpos($dir, '/') === false ? '' : dirname($dir)),
        ]);
    }

    /* ---------------- 读文件 ---------------- */

    public static function read(array $p): void
    {
        self::guard();
        $rel = (string) ($_GET['path'] ?? '');
        $abs = self::safe_path($rel);
        if ($abs === null) fail('文件不可访问', 403);
        if (!is_file($abs)) fail('文件不存在', 404);

        $size = filesize($abs);
        if ($size > self::MAX_BYTES) fail('文件超过 2MB，不适合在线编辑', 400);

        $content = (string) file_get_contents($abs);
        // 非 UTF-8 内容不做处理，直接提示（避免保存时损坏二进制）
        if (!mb_check_encoding($content, 'UTF-8')) {
            fail('该文件不是 UTF-8 编码，在线编辑可能损坏它，已阻止打开', 400);
        }

        $history = self::historyOf($rel);

        json_out([
            'ok'      => true,
            'path'    => $rel,
            'content' => $content,
            'size'    => $size,
            'mtime'   => date('Y-m-d H:i:s', (int) filemtime($abs)),
            'ext'     => strtolower(pathinfo($rel, PATHINFO_EXTENSION)),
            'history' => $history,
        ]);
    }

    /* ---------------- 保存 ---------------- */

    public static function save(array $p): void
    {
        $me = self::guard();

        $rel = (string) inp('path', '');
        $content = (string) inp('content', '');

        $abs = self::safe_path($rel);
        if ($abs === null) fail('文件不可写', 403);
        if (!is_file($abs)) fail('文件不存在', 404);
        if (!is_writable($abs)) fail('文件不可写（权限不足）', 403);
        if (strlen($content) > self::MAX_BYTES) fail('内容超过 2MB', 400);

        $before = (string) file_get_contents($abs);
        if ($before === $content) {
            json_out(['ok' => true, 'message' => '内容没有变化', 'unchanged' => true]);
        }

        // PHP 文件先做语法检查，避免一保存就把站点打挂
        $ext = strtolower(pathinfo($rel, PATHINFO_EXTENSION));
        if ($ext === 'php') {
            $lint = self::lintPhp($content);
            if ($lint !== null && !$lint['ok']) {
                fail('语法错误，未保存：' . $lint['error'], 400);
            }
        }

        // 保存前备份
        $backup = self::backupFile($rel, $before);

        $ok = @file_put_contents($abs, $content, LOCK_EX);
        if ($ok === false) fail('写入失败，请检查文件权限', 500);

        // PHP 文件写完立即自检：语法错、运行时致命错误都会让接口挂掉，
        // 这时马上把备份还原回去。比语法检查可靠（不依赖 exec），也能抓到运行时错误。
        $unverified = '';
        if ($ext === 'php') {
            $health = self::selfCheck();
            if (!empty($health['unverified'])) {
                $unverified = '（' . $health['reason'] . '，请刷新前台确认页面正常）';
            }
            if (!$health['ok']) {
                @file_put_contents($abs, $before, LOCK_EX);
                audit_log('file.save.rollback', $rel, $health['error']);
                fail(
                    '保存后自检失败，文件已自动还原。原因：' . $health['error']
                    . '　（如果确实是你要的效果，请改用 FTP 上传）',
                    400
                );
            }
        }

        audit_log('file.save', $rel, $backup ? '已备份 ' . $backup : '未备份');

        json_out([
            'ok'      => true,
            'message' => '已保存' . ($ext === 'php' ? ($unverified ?: '（自检通过）') : ''),
            'backup'  => $backup,
            'bytes'   => strlen($content),
        ]);
    }

    /* ---------------- 历史版本 ---------------- */

    public static function history(array $p): void
    {
        self::guard();
        $rel = (string) ($_GET['path'] ?? '');
        if (self::safe_path($rel) === null) fail('文件不可访问', 403);
        json_out(['ok' => true, 'path' => $rel, 'history' => self::historyOf($rel)]);
    }

    public static function restore(array $p): void
    {
        $me = self::guard();

        $rel = (string) inp('path', '');
        $file = basename((string) inp('file', ''));

        $abs = self::safe_path($rel);
        if ($abs === null) fail('文件不可访问', 403);
        if (!is_file($abs)) fail('文件不存在', 404);

        $src = ROOT . '/storage/edit-backups/' . preg_replace('#[^a-zA-Z0-9_\-\.]#', '', $file);
        if (!is_file($src)) fail('该历史版本不存在', 404);

        // 恢复前也留一份当前内容
        self::backupFile($rel, (string) file_get_contents($abs));

        if (@copy($src, $abs) === false) fail('恢复失败，请检查权限', 500);

        audit_log('file.restore', $rel, $file);
        json_out(['ok' => true, 'message' => '已恢复到 ' . $file]);
    }

    /* ============================================================
       安全校验
       ============================================================ */

    private static function isDeniedDir(string $rel): bool
    {
        $rel = ltrim(str_replace('\\', '/', $rel), '/');
        foreach (self::DENY_DIRS as $d) {
            if ($rel === rtrim($d, '/') || str_starts_with($rel, $d)) return true;
        }
        return false;
    }

    private static function safe_dir(string $rel): ?string
    {
        if ($rel === '') return ROOT;
        if (self::isDeniedDir($rel . '/')) return null;
        if (preg_match('#(^|/)\.\.(/|$)#', $rel)) return null;

        $abs = realpath(ROOT . '/' . $rel);
        $root = realpath(ROOT);
        if (!$abs || !$root || strpos($abs, $root . DIRECTORY_SEPARATOR) !== 0) return null;
        return is_dir($abs) ? $abs : null;
    }

    /** 校验并返回绝对路径；任何一项不合规返回 null */
    private static function safe_path(string $rel): ?string
    {
        $rel = ltrim(str_replace('\\', '/', trim($rel)), '/');
        if ($rel === '') return null;
        if (preg_match('#(^|/)\.\.(/|$)#', $rel)) return null;

        // 目录黑名单
        if (self::isDeniedDir($rel)) return null;

        // 文件名黑名单
        if (in_array(basename($rel), self::DENY_FILES, true)) return null;

        // 扩展名白名单
        $ext = strtolower(pathinfo($rel, PATHINFO_EXTENSION));
        if (!in_array($ext, self::ALLOW_EXT, true)) return null;

        $abs = realpath(ROOT . '/' . $rel);
        $root = realpath(ROOT);
        if (!$abs || !$root || strpos($abs, $root . DIRECTORY_SEPARATOR) !== 0) return null;

        return $abs;
    }

    /* ============================================================
       备份与语法检查
       ============================================================ */

    private static function backupDir(): string
    {
        $d = ROOT . '/storage/edit-backups';
        if (!is_dir($d)) @mkdir($d, 0755, true);
        return $d;
    }

    /** 备份文件内容，返回备份文件名 */
    private static function backupFile(string $rel, string $content): ?string
    {
        $dir = self::backupDir();
        $safeName = str_replace(['/', '\\'], '_', $rel);
        $stamp = date('Ymd-His');
        $name = $stamp . '__' . $safeName;

        if (@file_put_contents($dir . '/' . $name, $content) === false) return null;

        // 只保留最近 N 份（按文件名排序，时间戳在前）
        $keep = max(5, Settings::int('editor.backup_keep', 20));
        $all = glob($dir . '/*') ?: [];
        $ofFile = array_values(array_filter($all, static fn($f) => str_contains(basename($f), '__' . $safeName)));
        sort($ofFile);
        while (count($ofFile) > $keep) {
            @unlink(array_shift($ofFile));
        }

        return $name;
    }

    private static function historyOf(string $rel): array
    {
        $dir = self::backupDir();
        $safeName = str_replace(['/', '\\'], '_', $rel);
        $out = [];
        foreach (glob($dir . '/*__' . $safeName) ?: [] as $f) {
            $base = basename($f);
            $out[] = [
                'file' => $base,
                'time' => substr($base, 0, 15),
                'size' => filesize($f),
            ];
        }
        usort($out, static fn($a, $b) => strcmp($b['file'], $a['file']));
        return array_slice($out, 0, 20);
    }

    /** PHP 语法检查：能执行命令就查；查不了返回 null，交给保存后的自检兜底 */
    private static function lintPhp(string $code): ?array
    {
        if (!function_exists('exec') && !function_exists('shell_exec')) return null;
        $disabled = array_map('trim', explode(',', (string) ini_get('disable_functions')));
        if (in_array('exec', $disabled, true) && in_array('shell_exec', $disabled, true)) return null;

        $tmp = self::backupDir() . '/lint-' . bin2hex(random_bytes(4)) . '.php';
        if (@file_put_contents($tmp, $code) === false) return null;

        $php = PHP_BINARY ?: 'php';
        $cmd = '"' . $php . '" -l "' . $tmp . '" 2>&1';
        $raw = function_exists('shell_exec') ? @shell_exec($cmd) : null;
        @unlink($tmp);

        if ($raw === null || trim((string) $raw) === '') return null;   // 查不了，交给自检
        if (stripos((string) $raw, 'No syntax errors') !== false) return ['ok' => true];

        $msg = trim(str_replace($tmp, '本次修改', (string) $raw));
        foreach (preg_split('/\R/', $msg) as $line) {
            if (stripos($line, 'error') !== false || stripos($line, 'unexpected') !== false) {
                $msg = $line;
                break;
            }
        }
        return ['ok' => false, 'error' => mb_substr($msg, 0, 300, 'UTF-8')];
    }

    /** 请求一次站点接口，判断站点是否还能正常响应 */
    private static function selfCheck(): array
    {
        $scheme = (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off') ? 'https' : 'http';
        $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
        $dir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
        $url = $scheme . '://' . $host . $dir . '/api.php?p=site/meta';

        if (!function_exists('curl_init')) return ['ok' => true];   // 没 curl 就不阻塞

        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 4,
            CURLOPT_SSL_VERIFYPEER => false,
            CURLOPT_SSL_VERIFYHOST => 0,
        ]);
        $body = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err  = curl_error($ch);
        curl_close($ch);

        if ($body === false) {
            // 超时说明不了代码有问题：单进程服务器（如 PHP 内置服务器）会因为
            // 当前请求还没结束而排队超时。这种情况不回滚，只标记为"未确认"。
            if (stripos($err, 'timed out') !== false || stripos($err, 'timeout') !== false) {
                return ['ok' => true, 'unverified' => true, 'reason' => '自检超时，未能确认'];
            }
            return ['ok' => false, 'error' => '接口无法访问（' . $err . '）'];
        }
        if ($code >= 500) return ['ok' => false, 'error' => '接口返回 HTTP ' . $code];
        if (!str_contains((string) $body, '"name"')) {
            return ['ok' => false, 'error' => '接口返回内容异常，可能已出现致命错误'];
        }
        return ['ok' => true];
    }
}

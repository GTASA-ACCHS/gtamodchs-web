<?php
/**
 * 文件下载统计（按「同一登录用户 / 同一 IP 每天一次」去重）
 *
 * 主站资源下载与 VCS 庆典包下载都会调用 track()；
 * 后台「下载统计」读取 counts() 展示每个文件的累计总数。
 * 计数失败不能影响正常下载，所以写操作与读取都吞掉异常。
 */
class DownloadStats
{
    /** 幂等建表：老站升级无需重装 */
    public static function ensureTable(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;

        try {
            DB::conn();
            $driver = DB::driver();
            if ($driver === 'sqlite') {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS download_stats (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL,
  target_id   INTEGER NOT NULL,
  visitor     TEXT NOT NULL,
  day         TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (target_type, target_id, visitor, day)
)");
                DB::conn()->exec("CREATE INDEX IF NOT EXISTS idx_download_stats_target ON download_stats (target_type, target_id)");
            } else {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS download_stats (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  target_type VARCHAR(16) NOT NULL,
  target_id   INT UNSIGNED NOT NULL,
  visitor     VARCHAR(80) NOT NULL,
  day         CHAR(10) NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_dl_stat (target_type, target_id, visitor, day),
  KEY idx_dl_stat_target (target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $t) {
            app_log('download_stats ensure failed: ' . $t->getMessage());
        }
    }

    /** 当前访客标识：登录用户按账号，未登录按 IP（均做不可逆摘要，不落原始 IP） */
    private static function visitorKey(): string
    {
        $u = current_user();
        if ($u && !empty($u['id'])) return 'u:' . (int) $u['id'];
        $ip = client_ip();
        if ($ip === '') return 'ip:unknown';
        $salt = (string) ($GLOBALS['__cfg']['app']['key'] ?? $GLOBALS['__cfg']['security']['salt'] ?? 'gtamod-download');
        return 'ip:' . substr(hash('sha256', $salt . '|' . $ip), 0, 40);
    }

    /** 记录一次下载；同一访客同一天同一文件只保留一条 */
    public static function track(string $type, int $id): void
    {
        if ($id <= 0 || !in_array($type, ['resource', 'vcs'], true)) return;
        try {
            self::ensureTable();
            $sql = DB::driver() === 'sqlite'
                ? 'INSERT OR IGNORE INTO download_stats (target_type, target_id, visitor, day, created_at) VALUES (?, ?, ?, ?, ?)'
                : 'INSERT IGNORE INTO download_stats (target_type, target_id, visitor, day, created_at) VALUES (?, ?, ?, ?, ?)';
            $st = DB::conn()->prepare($sql);
            $st->execute([$type, $id, self::visitorKey(), date('Y-m-d'), date('Y-m-d H:i:s')]);

            // 低频清理 90 天前的去重记录，避免表无限变大
            if (random_int(1, 200) === 1) {
                self::prune(90);
            }
        } catch (Throwable $t) {
            app_log('download_stats track failed: ' . $t->getMessage());
        }
    }

    /**
     * 各文件累计下载次数
     * @return array<string, array<int,int>> type => id => count
     */
    public static function counts(): array
    {
        $out = ['resource' => [], 'vcs' => []];
        try {
            self::ensureTable();
            $rows = DB::all('SELECT target_type, target_id, COUNT(*) AS cnt FROM download_stats GROUP BY target_type, target_id');
            foreach ($rows as $r) {
                $t = (string) $r['target_type'];
                if (!isset($out[$t])) continue;
                $out[$t][(int) $r['target_id']] = (int) $r['cnt'];
            }
        } catch (Throwable $t) {
            app_log('download_stats counts failed: ' . $t->getMessage());
        }
        return $out;
    }

    /** 清理 N 天前的去重记录 */
    public static function prune(int $days = 90): void
    {
        try {
            self::ensureTable();
            DB::exec('DELETE FROM download_stats WHERE day < ?', [date('Y-m-d', time() - $days * 86400)]);
        } catch (Throwable $t) {
            app_log('download_stats prune failed: ' . $t->getMessage());
        }
    }

    /** 删除资源 / 庆典包时清掉对应的统计记录 */
    public static function purge(string $type, int $id): void
    {
        if ($id <= 0 || !in_array($type, ['resource', 'vcs'], true)) return;
        try {
            self::ensureTable();
            DB::exec('DELETE FROM download_stats WHERE target_type = ? AND target_id = ?', [$type, $id]);
        } catch (Throwable $t) {
            app_log('download_stats purge failed: ' . $t->getMessage());
        }
    }
}

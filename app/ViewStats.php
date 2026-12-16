<?php
/**
 * 帖子 / 资源 / 创作中心作品浏览量统计（同一访客 / 同一 IP 每天最多计一次，作者本人浏览不计）
 *
 * 计数记录落在 view_stats 表，与 DownloadStats 同一套去重思路：
 * 唯一键 (target_type, target_id, visitor, day)，重复进入同一内容当天不再 +1。
 * 计数失败不能影响正文展示，所有读写异常都吞掉并记日志。
 */
class ViewStats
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
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS view_stats (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL,
  target_id   INTEGER NOT NULL,
  visitor     TEXT NOT NULL,
  day         TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (target_type, target_id, visitor, day)
)");
                DB::conn()->exec("CREATE INDEX IF NOT EXISTS idx_view_stats_target ON view_stats (target_type, target_id)");
            } else {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS view_stats (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  target_type VARCHAR(16) NOT NULL,
  target_id   INT UNSIGNED NOT NULL,
  visitor     VARCHAR(80) NOT NULL,
  day         CHAR(10) NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_view_stat (target_type, target_id, visitor, day),
  KEY idx_view_stat_target (target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $t) {
            app_log('view_stats ensure failed: ' . $t->getMessage());
        }
    }

    /** 当前访客标识：登录用户按账号，未登录按 IP（均做不可逆摘要，不落原始 IP） */
    private static function visitorKey(): string
    {
        $u = current_user();
        if ($u && !empty($u['id'])) return 'u:' . (int) $u['id'];
        $ip = client_ip();
        if ($ip === '') return 'ip:unknown';
        $salt = (string) ($GLOBALS['__cfg']['app']['key'] ?? $GLOBALS['__cfg']['security']['salt'] ?? 'gtamod-view');
        return 'ip:' . substr(hash('sha256', $salt . '|' . $ip), 0, 40);
    }

    /**
     * 尝试记录一次浏览：同一访客当天首次浏览同一内容时返回 true，其余情况返回 false
     * @param string $type    topic | resource | work
     * @param int    $id      内容 ID
     * @param int    $ownerId 内容作者用户 ID，作者本人浏览不计
     */
    public static function hit(string $type, int $id, int $ownerId = 0): bool
    {
        if ($id <= 0 || !in_array($type, ['topic', 'resource', 'work'], true)) return false;
        try {
            $u = current_user();
            $uid = (int) ($u['id'] ?? 0);
            if ($uid > 0 && $ownerId > 0 && $uid === $ownerId) return false;

            self::ensureTable();
            $sql = DB::driver() === 'sqlite'
                ? 'INSERT OR IGNORE INTO view_stats (target_type, target_id, visitor, day, created_at) VALUES (?, ?, ?, ?, ?)'
                : 'INSERT IGNORE INTO view_stats (target_type, target_id, visitor, day, created_at) VALUES (?, ?, ?, ?, ?)';
            $st = DB::conn()->prepare($sql);
            $st->execute([$type, $id, self::visitorKey(), date('Y-m-d'), date('Y-m-d H:i:s')]);

            // 低频清理 90 天前的去重记录，避免表无限变大
            if (random_int(1, 200) === 1) {
                self::prune(90);
            }
            return $st->rowCount() > 0;
        } catch (Throwable $t) {
            app_log('view_stats hit failed: ' . $t->getMessage());
            return false;
        }
    }

    /** 清理 N 天前的去重记录 */
    public static function prune(int $days = 90): void
    {
        try {
            self::ensureTable();
            DB::exec('DELETE FROM view_stats WHERE day < ?', [date('Y-m-d', time() - $days * 86400)]);
        } catch (Throwable $t) {
            app_log('view_stats prune failed: ' . $t->getMessage());
        }
    }

    /** 删除资源 / 帖子 / 作品时清掉对应的浏览去重记录 */
    public static function purge(string $type, int $id): void
    {
        if ($id <= 0 || !in_array($type, ['topic', 'resource', 'work'], true)) return;
        try {
            self::ensureTable();
            DB::exec('DELETE FROM view_stats WHERE target_type = ? AND target_id = ?', [$type, $id]);
        } catch (Throwable $t) {
            app_log('view_stats purge failed: ' . $t->getMessage());
        }
    }
}

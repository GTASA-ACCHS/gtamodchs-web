<?php
/**
 * 数据库级限流（下载防刷）
 *
 * helpers.php 里的 throttle() 只按 $_SESSION 计数，换浏览器 / 不带 Cookie 的脚本直接绕过；
 * 这里把「窗口内命中次数」落到数据库，同一账号 / 同一 IP 的所有请求共享同一个上限。
 * 只存聚合计数和不可逆摘要，不存原始 IP，也不记每次请求明细。
 *
 * 失败放行：限流表或数据库异常只记日志，不能因为限流本身把正常下载全部拦死。
 */
class RateLimit
{
    /** 幂等建表：老站升级无需重装 */
    public static function ensureTable(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;

        try {
            DB::conn();
            if (DB::driver() === 'sqlite') {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS rate_limits (
  bucket      TEXT NOT NULL,
  window_key  TEXT NOT NULL,
  hits        INTEGER NOT NULL DEFAULT 0,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (bucket, window_key)
)");
            } else {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS rate_limits (
  bucket      VARCHAR(80) NOT NULL,
  window_key  VARCHAR(24) NOT NULL,
  hits        INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at  DATETIME NOT NULL,
  PRIMARY KEY (bucket, window_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $t) {
            app_log('rate_limits ensure failed: ' . $t->getMessage());
        }
    }

    /** 当前窗口键：按站点时区切分（分钟 / 小时 / 自然日） */
    private static function windowKey(string $granularity): string
    {
        switch ($granularity) {
            case 'hour':
                return date('YmdH');
            case 'day':
                return date('Ymd');
            default:
                return date('YmdHi');
        }
    }

    /**
     * 记一次命中；未超过 $max 返回 true，超过返回 false。
     * $bucket 由调用方拼好，只放账号 ID 或 IP 摘要，不要放原始 IP。
     */
    public static function hit(string $bucket, int $max, string $granularity = 'minute'): bool
    {
        if ($max <= 0) return true;

        try {
            self::ensureTable();
            $bucket = substr($bucket, 0, 80);
            $win = self::windowKey($granularity);
            $now = date('Y-m-d H:i:s');

            if (DB::driver() === 'sqlite') {
                $sql = 'INSERT INTO rate_limits (bucket, window_key, hits, updated_at) VALUES (?, ?, 1, ?)
                        ON CONFLICT(bucket, window_key) DO UPDATE SET hits = hits + 1, updated_at = excluded.updated_at';
                DB::exec($sql, [$bucket, $win, $now]);
            } else {
                $sql = 'INSERT INTO rate_limits (bucket, window_key, hits, updated_at) VALUES (?, ?, 1, ?)
                        ON DUPLICATE KEY UPDATE hits = hits + 1, updated_at = ?';
                DB::exec($sql, [$bucket, $win, $now, $now]);
            }

            $hits = (int) DB::val('SELECT hits FROM rate_limits WHERE bucket = ? AND window_key = ?', [$bucket, $win]);

            // 低频清理 3 天前的旧窗口，避免表无限变大
            if (random_int(1, 200) === 1) {
                DB::exec('DELETE FROM rate_limits WHERE updated_at < ?', [date('Y-m-d H:i:s', time() - 3 * 86400)]);
            }

            return $hits <= $max;
        } catch (Throwable $t) {
            app_log('rate_limits hit failed: ' . $t->getMessage());
            return true;
        }
    }
}

<?php
/**
 * VCS 周年庆典资源包
 *
 * 后台可上传多个包，同一时间只有一个处于启用状态。
 * VCS 页面的「点燃周年庆典」按钮下载当前启用的那个。
 */
class VcsPackages
{
    /** 幂等建表：老站升级无需重装 */
    public static function ensureTable(): void
    {
        static $done = false;
        if ($done) return;
        $done = true;

        try {
            DB::conn();                       // 先连一次，driver 才是真实值
            $driver = DB::driver();
            if ($driver === 'sqlite') {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS vcs_packages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT NOT NULL,
  object_key TEXT NOT NULL,
  filename   TEXT NOT NULL DEFAULT '',
  size       INTEGER NOT NULL DEFAULT 0,
  mime       TEXT NOT NULL DEFAULT '',
  enabled    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
)");
            } else {
                DB::conn()->exec("CREATE TABLE IF NOT EXISTS vcs_packages (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  title      VARCHAR(120) NOT NULL,
  object_key VARCHAR(300) NOT NULL,
  filename   VARCHAR(200) NOT NULL DEFAULT '',
  size       BIGINT NOT NULL DEFAULT 0,
  mime       VARCHAR(120) NOT NULL DEFAULT '',
  enabled    TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_vcs_enabled (enabled)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $t) {
            app_log('vcs_packages ensure failed: ' . $t->getMessage());
        }
    }

    public static function all(): array
    {
        self::ensureTable();
        return DB::all('SELECT * FROM vcs_packages ORDER BY enabled DESC, id DESC');
    }

    public static function active(): ?array
    {
        self::ensureTable();
        return DB::one('SELECT * FROM vcs_packages WHERE enabled = 1 ORDER BY id DESC LIMIT 1');
    }

    public static function find(int $id): ?array
    {
        self::ensureTable();
        return DB::one('SELECT * FROM vcs_packages WHERE id = ?', [$id]);
    }

    public static function create(array $d): array
    {
        self::ensureTable();
        $id = DB::insert('vcs_packages', [
            'title'      => $d['title'],
            'object_key' => $d['object_key'],
            'filename'   => $d['filename'],
            'size'       => $d['size'],
            'mime'       => $d['mime'],
            'enabled'    => $d['enabled'],
            'created_at' => date('Y-m-d H:i:s'),
        ]);
        return self::find($id) ?? [];
    }

    public static function rename(int $id, string $title, ?string $filename = null): ?array
    {
        self::ensureTable();
        $data = ['title' => $title];
        if ($filename !== null) $data['filename'] = $filename;
        DB::update('vcs_packages', $data, 'id = ?', [$id]);
        return self::find($id);
    }

    /** 启用某一个时先把全部停用；传 false 则只停用它 */
    public static function setEnabled(int $id, bool $on): ?array
    {
        self::ensureTable();
        if ($on) {
            DB::update('vcs_packages', ['enabled' => 0], 'id > 0');
        }
        DB::update('vcs_packages', ['enabled' => $on ? 1 : 0], 'id = ?', [$id]);
        return self::find($id);
    }

    public static function destroy(int $id): void
    {
        self::ensureTable();
        $st = DB::conn()->prepare('DELETE FROM vcs_packages WHERE id = ?');
        $st->execute([$id]);
    }
}

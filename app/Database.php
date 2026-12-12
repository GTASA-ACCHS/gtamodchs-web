<?php
/**
 * PDO 封装：支持 mysql（生产）与 sqlite（本地开发/无 MySQL 主机）
 * SQL 只使用标准语法，避免 MySQL 方言
 */
class DB
{
    private static ?PDO $pdo = null;
    private static string $driver = 'mysql';

    public static function config(): array
    {
        return $GLOBALS['__cfg'] ?? [];
    }

    public static function driver(): string
    {
        return self::$driver;
    }

    public static function conn(): PDO
    {
        if (self::$pdo instanceof PDO) return self::$pdo;

        $cfg = self::config();
        $db = $cfg['db'] ?? [];
        $driver = $db['driver'] ?? 'mysql';
        self::$driver = $driver;

        $options = [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ];

        if ($driver === 'sqlite') {
            $path = $db['path'] ?? (ROOT . '/storage/nebula.db');
            $dir = dirname($path);
            if (!is_dir($dir)) @mkdir($dir, 0755, true);
            $dsn = 'sqlite:' . $path;
            self::$pdo = new PDO($dsn, null, null, $options);
            self::$pdo->exec('PRAGMA journal_mode = WAL');
            self::$pdo->exec('PRAGMA busy_timeout = 5000');
            return self::$pdo;
        }

        $host = $db['host'] ?? '127.0.0.1';
        $port = (int) ($db['port'] ?? 3306);
        $name = $db['name'] ?? '';
        $charset = $db['charset'] ?? 'utf8mb4';
        $dsn = "mysql:host={$host};port={$port};dbname={$name};charset={$charset}";
        try {
            self::$pdo = new PDO($dsn, $db['user'] ?? '', $db['pass'] ?? '', $options);
        } catch (PDOException $ex) {
            throw new ApiError('数据库连接失败：' . $ex->getMessage(), 500);
        }
        try {
            self::$pdo->exec("SET NAMES {$charset}");
            self::$pdo->exec("SET sql_mode = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION'");
        } catch (Throwable $t) {
            /* 部分共享主机不允许 SET，忽略 */
        }
        return self::$pdo;
    }

    public static function all(string $sql, array $params = []): array
    {
        $st = self::conn()->prepare($sql);
        $st->execute($params);
        return $st->fetchAll();
    }

    public static function one(string $sql, array $params = []): ?array
    {
        $st = self::conn()->prepare($sql);
        $st->execute($params);
        $row = $st->fetch();
        return $row === false ? null : $row;
    }

    public static function val(string $sql, array $params = [])
    {
        $st = self::conn()->prepare($sql);
        $st->execute($params);
        $v = $st->fetchColumn();
        return $v === false ? null : $v;
    }

    public static function exec(string $sql, array $params = []): int
    {
        $st = self::conn()->prepare($sql);
        $st->execute($params);
        return $st->rowCount();
    }

    public static function insert(string $table, array $data): int
    {
        $cols = array_keys($data);
        $ph = array_map(fn($c) => ':' . $c, $cols);
        $sql = 'INSERT INTO ' . $table . ' (' . implode(',', $cols) . ') VALUES (' . implode(',', $ph) . ')';
        $st = self::conn()->prepare($sql);
        foreach ($data as $k => $v) {
            $st->bindValue(':' . $k, $v, is_int($v) ? PDO::PARAM_INT : ($v === null ? PDO::PARAM_NULL : PDO::PARAM_STR));
        }
        $st->execute();
        return (int) self::conn()->lastInsertId();
    }

    /**
     * UPDATE
     * 注意：PDO 不允许命名参数与位置参数混用，WHERE 中的 ? 统一转换为 :w1/:w2
     */
    public static function update(string $table, array $data, string $where, array $whereParams = []): int
    {
        $set = [];
        foreach (array_keys($data) as $c) $set[] = $c . ' = :s_' . $c;

        $n = 0;
        $whereSql = preg_replace_callback('/\?/', function () use (&$n) {
            $n++;
            return ':w' . $n;
        }, $where);

        $sql = 'UPDATE ' . $table . ' SET ' . implode(', ', $set) . ' WHERE ' . $whereSql;
        $st = self::conn()->prepare($sql);
        foreach ($data as $k => $v) {
            $st->bindValue(':s_' . $k, $v, is_int($v) ? PDO::PARAM_INT : ($v === null ? PDO::PARAM_NULL : PDO::PARAM_STR));
        }
        $idx = 1;
        foreach ($whereParams as $v) {
            $st->bindValue(':w' . $idx, $v, is_int($v) ? PDO::PARAM_INT : PDO::PARAM_STR);
            $idx++;
        }
        $st->execute();
        return $st->rowCount();
    }

    /** 重置连接（安装时切换配置用） */
    public static function reset(): void
    {
        self::$pdo = null;
    }

    public static function begin(): void { self::conn()->beginTransaction(); }
    public static function commit(): void { if (self::conn()->inTransaction()) self::conn()->commit(); }
    public static function rollback(): void { if (self::conn()->inTransaction()) self::conn()->rollBack(); }

    /** 执行建表脚本 */
    public static function runSchema(string $driver): void
    {
        $file = ROOT . '/app/schema.' . ($driver === 'sqlite' ? 'sqlite' : 'mysql') . '.sql';
        $sql = file_get_contents($file);
        if ($sql === false) throw new RuntimeException('建表脚本不存在：' . $file);

        if ($driver === 'sqlite') {
            self::conn()->exec($sql);
            return;
        }
        // 去掉行注释后按分号拆分，兼容禁用 multi-statement 的主机
        $sql = preg_replace('/^\s*--.*$/m', '', $sql);
        foreach (explode(';', $sql) as $stmt) {
            $stmt = trim($stmt);
            if ($stmt === '') continue;
            self::conn()->exec($stmt);
        }
    }
}

<?php
/**
 * 站内搜索：MySQL 下用 ngram 全文索引加速，其余情况回退 LIKE
 *
 * 中文没有空格分词，普通 FULLTEXT 对中文几乎无效，所以索引使用 WITH PARSER ngram
 * （MySQL 5.7.6+ 内置）。首次搜索时自动补建索引；建索引失败会在 settings 里记
 * search.fulltext=0 并永久回退 LIKE，不影响搜索功能本身。
 * SQLite（本地/小型部署）直接走 LIKE。
 */
class Search
{
    /** 各表索引定义：索引名 / 建索引列 / MATCH 匹配列（表别名与调用方保持一致） */
    private const INDEXES = [
        'resources' => [
            'name'  => 'ft_resources',
            'cols'  => 'title, summary, tags',
            'match' => 'r.title, r.summary, r.tags',
        ],
        'topics' => [
            'name'  => 'ft_topics',
            'cols'  => 'title, content',
            'match' => 't.title, t.content',
        ],
    ];

    /** @var array<string,bool> 本请求内缓存各表是否可用全文检索 */
    private static $ready = [];

    /** 该表是否可用全文检索（MySQL + 索引已存在或已成功创建） */
    public static function available(string $table): bool
    {
        if (array_key_exists($table, self::$ready)) return self::$ready[$table];
        self::$ready[$table] = false;
        if (!isset(self::INDEXES[$table])) return false;

        try {
            if (DB::driver() !== 'mysql') return false;
            if (Settings::get('search.fulltext', '1') === '0') return false;

            $def = self::INDEXES[$table];
            $exists = DB::val(
                'SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? LIMIT 1',
                [$table, $def['name']]
            );
            if (!$exists) {
                try {
                    // 直接 exec：DDL 不走 prepared，兼容性更好
                    DB::conn()->exec("ALTER TABLE `{$table}` ADD FULLTEXT INDEX `{$def['name']}` ({$def['cols']}) WITH PARSER ngram");
                } catch (Throwable $t) {
                    // 版本过低 / 引擎不支持 ngram：记标记，后续不再重复尝试
                    app_log('search fulltext index failed: ' . $t->getMessage());
                    Settings::put('search.fulltext', '0');
                    return false;
                }
            }
            self::$ready[$table] = true;
        } catch (Throwable $t) {
            app_log('search fulltext check failed: ' . $t->getMessage());
        }
        return self::$ready[$table];
    }

    /**
     * 构造搜索条件：可用全文索引时返回 MATCH ... AGAINST 片段（关键词用 PDO quote 安全转义后内嵌，
     * 避免部分 MySQL 版本不支持 AGAINST 占位符）；不可用（或关键词太短）返回 null，由调用方回退 LIKE。
     */
    public static function match(string $table, string $q): ?string
    {
        if (mb_strlen($q, 'UTF-8') < 2) return null;
        if (!self::available($table)) return null;
        $literal = DB::conn()->quote($q);
        return 'MATCH(' . self::INDEXES[$table]['match'] . ') AGAINST (' . $literal . ' IN NATURAL LANGUAGE MODE)';
    }
}

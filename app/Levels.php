<?php
/**
 * 用户等级配置
 *
 * 等级规则存在 settings.levels.config（JSON），手动指定存在 settings.levels.overrides（JSON）。
 * 两处都在本请求内缓存，后台保存后调用 Levels::flush() 立即失效。
 */

class Levels
{
    /** 代码内置默认值：设置表为空、配置损坏或后台恢复默认时使用 */
    private const DEFAULT_LEVELS = [
        ['lv' => 1, 'name' => '新星',   'min' => 0,    'color' => '#94a3b8', 'desc' => ''],
        ['lv' => 2, 'name' => '探索者', 'min' => 300,  'color' => '#38bdf8', 'desc' => ''],
        ['lv' => 3, 'name' => '贡献者', 'min' => 1000, 'color' => '#a78bfa', 'desc' => ''],
        ['lv' => 4, 'name' => '专家',   'min' => 3000, 'color' => '#fbbf24', 'desc' => ''],
        ['lv' => 5, 'name' => '传奇',   'min' => 8000, 'color' => '#f472b6', 'desc' => ''],
    ];

    /** @var array|null */
    private static $config = null;
    /** @var array|null uid => lv */
    private static $overrides = null;

    public static function defaults(): array
    {
        return self::DEFAULT_LEVELS;
    }

    /** 当前等级规则（已校验） */
    public static function config(): array
    {
        if (self::$config !== null) return self::$config;
        $raw = Settings::get('levels.config', '');
        $parsed = $raw === '' ? null : json_decode((string) $raw, true);
        return self::$config = self::normalize(is_array($parsed) ? $parsed : self::DEFAULT_LEVELS);
    }

    /**
     * 清洗后台提交的数据：名称/颜色限长，门槛强制递增且非负。
     * 递增是硬要求——levelOf 从头遍历，门槛乱序会让高等级永远取不到。
     */
    public static function normalize(array $raw): array
    {
        $out = [];
        $prevMin = -1;
        foreach ($raw as $i => $row) {
            if (!is_array($row)) continue;
            $lv = max(1, min(99, (int) ($row['lv'] ?? ($i + 1))));
            $name = trim((string) ($row['name'] ?? ''));
            if ($name === '') $name = '等级 ' . $lv;
            $min = max(0, min(100000000, (int) ($row['min'] ?? 0)));
            if ($out && $min <= $prevMin) $min = $prevMin + 1;
            $color = trim((string) ($row['color'] ?? ''));
            if (!preg_match('/^#[0-9a-fA-F]{6}$/', $color)) $color = '#94a3b8';
            $desc = mb_substr(trim((string) ($row['desc'] ?? '')), 0, 100, 'UTF-8');
            $out[] = [
                'lv'    => $lv,
                'name'  => mb_substr($name, 0, 12, 'UTF-8'),
                'min'   => $min,
                'color' => $color,
                'desc'  => $desc,
            ];
            $prevMin = $min;
        }
        return $out ?: self::DEFAULT_LEVELS;
    }

    /**
     * 取积分对应的等级；传了手动等级则优先返回该等级。
     * @param int|null $overrideLv 0 / null / '' 都表示没有手动指定
     */
    public static function of($points, $overrideLv = null): array
    {
        $levels = self::config();
        if ($overrideLv !== null && $overrideLv !== '' && (int) $overrideLv > 0) {
            $lv = (int) $overrideLv;
            foreach ($levels as $l) {
                if ($l['lv'] === $lv) return $l;
            }
        }
        $points = (int) $points;
        $cur = $levels[0];
        foreach ($levels as $l) {
            if ($points >= $l['min']) $cur = $l;
        }
        return $cur;
    }

    /** 手动指定映射：uid => lv */
    public static function overrides(): array
    {
        if (self::$overrides !== null) return self::$overrides;
        $raw = Settings::get('levels.overrides', '');
        $parsed = $raw === '' ? [] : json_decode((string) $raw, true);
        if (!is_array($parsed)) $parsed = [];
        $out = [];
        foreach ($parsed as $uid => $lv) {
            $uid = (int) $uid;
            $lv = (int) $lv;
            if ($uid > 0 && $lv > 0) $out[$uid] = $lv;
        }
        return self::$overrides = $out;
    }

    public static function overrideFor(int $uid): ?int
    {
        return self::overrides()[$uid] ?? null;
    }

    /** 保存等级规则 */
    public static function setConfig(array $levels): array
    {
        $norm = self::normalize($levels);
        Settings::put('levels.config', json_encode($norm, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        self::flush();
        return $norm;
    }

    /** 设置 / 取消某个用户的手动等级（$lv 为 null 即取消） */
    public static function setOverride(int $uid, ?int $lv): void
    {
        $map = self::overrides();
        if ($lv === null || $lv <= 0) {
            unset($map[$uid]);
        } else {
            $map[$uid] = $lv;
        }
        Settings::put(
            'levels.overrides',
            $map ? json_encode((object) $map, JSON_UNESCAPED_UNICODE) : ''
        );
        self::flush();
    }

    /** 删除账号时顺手清掉手动等级，避免留下孤儿 ID */
    public static function removeUser(int $uid): void
    {
        if (!isset(self::overrides()[$uid])) return;
        self::setOverride($uid, null);
    }

    public static function flush(): void
    {
        self::$config = null;
        self::$overrides = null;
    }
}

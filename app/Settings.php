<?php
/**
 * 站点设置
 *
 * 存在 settings 表（skey / svalue），与 config/config.php 分离：
 * · config.php 只放"装完就不该动"的东西（数据库连接）
 * · 这里放站长随时要改的（站点名、备案号、开关、积分规则…）
 *
 * 每个键都有默认值，表里没有记录时直接返回默认值。
 */
class Settings
{
    /** @var array|null 本请求内缓存 */
    private static $cache = null;

    /** 全部键的默认值。新增设置项只改这里 */
    public static function defaults(): array
    {
        return [
            /* ---------- 站点信息 ---------- */
            'site.name'        => '',            // 空 = 回退 config
            'site.slogan'      => '',
            'site.desc'        => '',
            'site.intro'       => 'GTAmod中文组是面向 GTA MOD 玩家与创作者的中文社区，提供 GTA5 模组、插件、地图、载具、脚本等资源下载，以及安装教程、问题解答与技术交流。', // 首页展示的站点简介（支持少量安全 HTML），同时作为 SEO 描述兜底；清空即隐藏该区块
            'site.copyright'   => '',            // 空 = 「© 年份 站点名」
            'site.icp'         => '',            // 备案号
            'site.email'       => '',            // 联系邮箱
            'site.qq'          => '',            // 客服 QQ / 群号
            'site.footer_html' => '',            // 页脚自定义 HTML（统计代码等）

            /* ---------- SEO 与分享 ---------- */
            'seo.title'       => '',             // 空 = 用站点名
            'seo.keywords'    => '',
            'seo.description' => '',
            'seo.verify'      => '',             // 站长平台验证 meta
            'seo.indexnow_key' => '',            // IndexNow Key（8-128 位字母/数字/短横线）
            'seo.baidu_token' => '',             // 百度普通收录推送 token
            'search.fulltext' => '1',            // 1 = MySQL 自动启用 ngram 全文索引；0 = 索引建立失败后回退 LIKE
            'db.indexes_v1'   => '',             // 1 = 老库复合索引已补齐（一次性迁移标记）
            'db.schema_v2'    => '',             // 1 = api.php 的全部 ensure_* 已集中跑过一遍，后续请求不再重复建表检查

            /* ---------- 公告弹窗 ---------- */
            'notice.enabled'  => '0',
            'notice.title'    => '',
            'notice.content'  => '',
            'notice.freq'     => 'session',      // session | day | once

            /* ---------- 独立页面（二级域名） ---------- */
            'pages.root_domain' => '',           // 主域名，如 gtamod.com（不含协议与 www）

            /* ---------- 论坛展示 ---------- */
            'forum.rules'     => "发帖前先搜索，避免重复\n标题清晰，正文给足上下文\n禁止侵权、破解与广告\n对事不对人，友善表达",
            'forum.rules_link'=> 'post.html?id=1',
            'forum.help_title'=> '有资源找不到？',
            'forum.help_desc' => '发到「资源求助」板块，通常 24 小时内有人回应。',
            'forum.help_board'=> 'request',

            /* ---------- 注册与内容 ---------- */
            'reg.enabled'     => '1',
            'reg.hint'        => '暂时关闭注册，请稍后再来',
            'reg.verify_email'=> '1',          // 1 = 注册需邮箱验证码（需开启 SMTP）
            'resource.auto_approve' => '0',      // 1 = 投稿直接上线
            'resource.need_points'  => '0',      // 1 = 发布资源必须设积分

            /* ---------- 用户等级 ---------- */
            'levels.config'    => '',           // JSON：等级规则（名称/门槛/颜色/说明），空 = 用 Levels::defaults()
            'levels.overrides' => '',           // JSON：手动指定等级 {uid: lv}，空 = 全部按积分自动

            /* ---------- 签到 / 积分 ---------- */
            'checkin.enabled' => '1',
            'points.enabled'  => '1',
            'points.register' => '100',
            'points.checkin'  => '10',
            'points.checkin_bonus_3'  => '5',     // 正好连续第 3 天额外给一次
            'points.checkin_bonus_7'  => '20',    // 正好连续第 7 天
            'points.checkin_bonus_30' => '100',   // 正好连续第 30 天
            'points.topic'    => '5',
            'points.reply'    => '2',
            'points.approved' => '50',
            'points.like'     => '2',

            /* ---------- 上传与频率 ---------- */
            'upload.max_mb'   => '4096',     // 单文件上限 4GB（资源库与站点直传共用同一值）
            'upload.ext'      => 'zip,rar,7z,exe',
            'limit.topic_per_day'    => '10',
            'limit.resource_per_day' => '5',
            'limit.comment_per_day'  => '50',

            /* ---------- 维护模式（测试阶段公告） ---------- */
            'maintenance.enabled' => '0',
            'maintenance.message' => '主站正在内部测试，暂不对外开放，敬请期待。',

            /* ---------- 敏感词 ---------- */
            'sensitive.enabled' => '0',
            'sensitive.action'  => 'block',      // block | replace
            'sensitive.words'   => '',           // 每行一个

            /* ---------- 用户资源库 ---------- */
            'library.trash_days' => '7',    // 回收站保留天数（过期自动清理对象与记录）

            /* ---------- 在线文件编辑 ---------- */
            'editor.enabled'   => '0',      // 默认关闭，需显式开启
            'editor.backup_keep' => '20',   // 保留多少份历史版本

            /* ---------- 代码部署（Git） ---------- */
            'deploy.secret'  => '',          // Webhook 密钥，后台生成
            'repo.provider'  => 'gitee',     // gitee | github
            'repo.owner'     => '',
            'repo.name'      => '',
            'repo.branch'    => 'main',
            'repo.token'     => '',          // 私有仓库访问令牌

            /* ---------- 对象存储 ---------- */
            'storage.driver'      => 'local',      // local | s3
            'storage.endpoint'    => '',           // 含协议，如 https://xxx.r2.cloudflarestorage.com
            'storage.bucket'      => '',
            'storage.region'      => 'auto',       // R2 填 auto；COS/OSS 填地域
            'storage.key'         => '',
            'storage.secret'      => '',
            'storage.cdn'         => '',           // 公开访问域名，如 https://cdn.example.com
            'storage.download_cdn'=> '',           // 私有下载 CDN 域名（Cloudflare Worker），如 https://cdn.example.com
            'storage.dl_secret'   => '',           // 私有下载 token 的 HMAC 共享密钥（与 Worker 一致，不入库不进 Git）
            'storage.prefix'      => 'files',
            'storage.path_style'  => '0',          // 1 = MinIO 等需要 {endpoint}/{bucket}/{key}
            'storage.private'     => '1',          // 1 = 私有桶，下载走签名 URL
            'storage.presign_ttl' => '900',        // 上传签名有效期（秒）；腾讯云 COS 上限 900

            /* ---------- 邮件 ---------- */
            'smtp.enabled'   => '0',
            'smtp.host'      => '',
            'smtp.port'      => '465',
            'smtp.secure'    => 'ssl',           // ssl | tls | none
            'smtp.user'      => '',
            'smtp.pass'      => '',
            'smtp.from'      => '',
            'smtp.from_name' => '',
        ];
    }

    /** 全部设置（默认值 + 数据库覆盖） */
    public static function all(): array
    {
        if (self::$cache !== null) return self::$cache;

        $out = self::defaults();
        try {
            foreach (DB::all('SELECT skey, svalue FROM settings') as $r) {
                $out[$r['skey']] = (string) $r['svalue'];
            }
        } catch (Throwable $e) {
            // 未安装或表不存在：只用默认值
        }
        // 旧库升级：维护文案若仍是旧默认值，视为未自定义，统一换成新版“测试中”公告
        if ($out['maintenance.message'] === '站点正在升级维护，预计很快恢复。') {
            $out['maintenance.message'] = self::defaults()['maintenance.message'];
        }
        return self::$cache = $out;
    }

    /** 丢弃缓存（保存后调用） */
    public static function flush(): void
    {
        self::$cache = null;
    }

    public static function get(string $key, $default = null)
    {
        $all = self::all();
        if (array_key_exists($key, $all)) {
            $v = $all[$key];
            return $v === '' && $default !== null ? $default : $v;
        }
        return $default;
    }

    public static function bool(string $key, bool $default = false): bool
    {
        $v = self::get($key, null);
        if ($v === null || $v === '') return $default;
        return in_array(strtolower((string) $v), ['1', 'true', 'on', 'yes'], true);
    }

    public static function int(string $key, int $default = 0): int
    {
        $v = self::get($key, null);
        return ($v === null || $v === '') ? $default : (int) $v;
    }

    /** 取某一前缀下的所有键（去掉前缀） */
    public static function group(string $prefix): array
    {
        $out = [];
        foreach (self::all() as $k => $v) {
            if (strpos($k, $prefix . '.') === 0) {
                $out[substr($k, strlen($prefix) + 1)] = $v;
            }
        }
        return $out;
    }

    /** 批量保存：只接受 defaults 里存在的键 */
    public static function setMany(array $pairs): int
    {
        $known = self::defaults();
        $n = 0;
        foreach ($pairs as $k => $v) {
            if (!array_key_exists($k, $known)) continue;
            if (is_bool($v)) $v = $v ? '1' : '0';
            if (is_array($v)) $v = implode(',', $v);
            self::put((string) $k, (string) $v);
            $n++;
        }
        self::flush();
        return $n;
    }

    /** 写单个键（有则更新，无则插入） */
    public static function put(string $key, string $value): void
    {
        $exists = DB::val('SELECT 1 FROM settings WHERE skey = ?', [$key]);
        if ($exists) {
            DB::exec('UPDATE settings SET svalue = ? WHERE skey = ?', [$value, $key]);
        } else {
            DB::insert('settings', ['skey' => $key, 'svalue' => $value]);
        }
        self::flush();
    }

    /** 恢复某组（或全部）为默认值 */
    public static function reset(?string $prefix = null): int
    {
        $known = self::defaults();
        $n = 0;
        foreach ($known as $k => $v) {
            if ($prefix !== null && strpos($k, $prefix . '.') !== 0) continue;
            self::put($k, $v);
            $n++;
        }
        self::flush();
        return $n;
    }
}

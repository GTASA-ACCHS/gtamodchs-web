<?php
/**
 * 站点设置接口（仅超级管理员）
 */
class SettingsController
{
    /** 需要掩码返回的敏感字段 */
    private const SECRET_KEYS = ['smtp.pass', 'storage.secret', 'repo.token', 'seo.baidu_token'];
    private const MASK = '__UNCHANGED__';

    /** 读取全部设置（敏感字段掩码） */
    public static function index(array $p): void
    {
        require_admin();

        $values = Settings::all();
        $masked = [];
        foreach ($values as $k => $v) {
            $masked[$k] = (in_array($k, self::SECRET_KEYS, true) && $v !== '') ? self::MASK : $v;
        }

        $meta = site_meta();
        json_out([
            'values'   => $masked,
            'defaults' => Settings::defaults(),
            // 实际生效的值（留空时回退安装配置），用于界面提示
            'effective' => [
                'name'   => $meta['name'],
                'slogan' => $meta['slogan'],
                'desc'   => $meta['description'],
            ],
            'env'      => [
                'phpVersion'   => PHP_VERSION,
                'uploadMax'    => ini_get('upload_max_filesize'),
                'postMax'      => ini_get('post_max_size'),
                'zip'          => class_exists('ZipArchive'),
                'openssl'      => extension_loaded('openssl'),
                'theme'        => Theme::current(),
            ],
        ]);
    }

    /** 保存设置（只提交需要改的键） */
    public static function save(array $p): void
    {
        require_admin();

        $input = inp('values', []);
        if (!is_array($input)) fail('参数格式不正确');

        $pairs = [];
        foreach ($input as $k => $v) {
            $k = (string) $k;
            if ($v === self::MASK) continue;            // 掩码表示"不修改"
            if (is_array($v)) $v = implode(',', $v);
            $pairs[$k] = is_string($v) ? $v : (string) $v;
        }

        // 数值类做范围保护，避免填出离谱值
        $ranges = [
            'points.register'        => [0, 100000],
            'points.checkin'         => [0, 10000],
            'points.topic'           => [0, 10000],
            'points.reply'           => [0, 10000],
            'points.approved'        => [0, 100000],
            'points.like'            => [0, 10000],
            'upload.max_mb'          => [1, 4096],
            'library.trash_days'     => [1, 365],
            'limit.topic_per_day'    => [0, 1000],
            'limit.resource_per_day' => [0, 1000],
            'limit.comment_per_day'  => [0, 10000],
        ];
        foreach ($ranges as $key => [$min, $max]) {
            if (!isset($pairs[$key])) continue;
            $n = (int) $pairs[$key];
            if ($n < $min) $n = $min;
            if ($n > $max) $n = $max;
            $pairs[$key] = (string) $n;
        }

        $n = Settings::setMany($pairs);
        audit_log('settings.save', '', implode(',', array_slice(array_keys($pairs), 0, 12)));

        json_out(['ok' => true, 'saved' => $n]);
    }

    /** 恢复默认：可指定组（site / seo / points …），不传则全部 */
    public static function reset(array $p): void
    {
        require_admin();
        $prefix = trim((string) inp('group', ''));
        $n = Settings::reset($prefix !== '' ? $prefix : null);
        audit_log('settings.reset', $prefix ?: 'all', (string) $n);
        json_out(['ok' => true, 'reset' => $n]);
    }

    /** 发送一封测试邮件，验证 SMTP 配置 */
    public static function testMail(array $p): void
    {
        require_admin();
        $to = trim((string) inp('to', ''));
        if ($to === '') $me = current_user();
        if ($to === '' && $me) $to = (string) ($me['email'] ?? '');
        if ($to === '') fail('请填写收件邮箱（或在个人资料里补上邮箱）');

        if (!Settings::bool('smtp.enabled')) fail('请先开启并保存 SMTP 配置');

        $mailer = new Mailer();
        $ok = $mailer->send(
            $to,
            '【' . (Settings::get('site.name') ?: 'GTAmod中文组') . '】SMTP 测试邮件',
            '<p>这是一封测试邮件。</p><p>如果你收到了它，说明邮件配置可用，前台「忘记密码」功能也会正常工作。</p>'
            . '<p style="color:#888;font-size:12px">发送时间：' . now_str() . '</p>'
        );

        if (!$ok) fail('发送失败：' . $mailer->lastError());

        audit_log('settings.test_mail', $to);
        json_out(['ok' => true, 'to' => $to]);
    }

    /* ---------------- 数据备份 ---------------- */

    /** 备份信息（大小预估） */
    public static function backupInfo(array $p): void
    {
        require_admin();
        json_out(['ok' => true] + Backup::estimate());
    }

    /** 下载备份 zip */
    public static function backupDownload(array $p): void
    {
        $me = require_admin();
        audit_log('backup.download', '', '');
        Backup::download();
    }

    /** 上传备份包并预检（返回 token + manifest 信息，不改动数据） */
    public static function restorePrecheck(array $p): void
    {
        $me = require_admin();
        if (!isset($_FILES['file'])) fail('请选择备份文件', 400);
        throttle('restore_' . (int) $me['id'], 20, 3600);
        json_out(Restore::precheck($_FILES['file']));
    }

    /** 执行导入（整库恢复，会覆盖当前数据与 uploads） */
    public static function restoreRun(array $p): void
    {
        $me = require_admin();
        throttle('restore_run_' . (int) $me['id'], 5, 3600);
        $token = s_inp('token', 64);
        if ($token === '') fail('缺少导入令牌，请重新上传备份', 400);
        json_out(Restore::run($token));
    }

    /* ---------------- SEO 主动推送 ---------------- */

    /** 把站点公开 URL 推送到已配置的搜索引擎（IndexNow / 百度普通收录） */
    public static function seoPush(array $p): void
    {
        require_admin();
        $hasIndexNow = trim((string) Settings::get('seo.indexnow_key', '')) !== '';
        $hasBaidu = trim((string) Settings::get('seo.baidu_token', '')) !== '';
        if (!$hasIndexNow && !$hasBaidu) {
            fail('请先在 SEO 设置中填写 IndexNow Key 或百度推送 Token 并保存');
        }
        $urls = Seo::publicUrls(2000);
        if (!$urls) fail('当前没有可推送的公开 URL');

        $results = [];
        if ($hasIndexNow) $results[] = Seo::pushIndexNow($urls);
        if ($hasBaidu) $results[] = Seo::pushBaidu($urls);

        $summary = implode(' | ', array_map(static function ($r) {
            return ($r['engine'] ?? '') . ':' . (!empty($r['ok']) ? 'ok' : 'fail') . ' ' . ($r['message'] ?? '');
        }, $results));
        audit_log('seo.push', '', mb_substr($summary, 0, 500, 'UTF-8'));
        json_out(['ok' => true, 'results' => $results]);
    }

    /* ---------------- 对象存储 ---------------- */

    public static function testStorage(array $p): void
    {
        require_admin();
        $r = Storage::test();
        if (!$r['ok']) {
            json_out(['error' => $r['message'], 'debug' => $r['debug'] ?? null], 400);
        }
        audit_log('storage.test', '', $r['message'] ?? '');
        json_out($r);
    }
}

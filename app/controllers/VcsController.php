<?php
/**
 * VCS 20 周年页 · 庆典包管理
 *
 * 后台：上传多个资源、启用其中一个、改名/删除（admin/vcs 系列）
 * 前台：公开 GET vcs/download，按当前启用的资源现签 COS 直链并 302
 */
class VcsController
{
    /** 后台列表（管理员 / 版主可读） */
    public static function adminIndex(array $p): void
    {
        require_staff();
        json_out([
            'items'  => VcsPackages::all(),
            'active' => VcsPackages::active(),
        ]);
    }

    /** 新增资源：接收 upload/sign 返回的对象键 */
    public static function adminCreate(array $p): void
    {
        require_admin();
        $d = json_input();

        $key      = trim((string) ($d['objectKey'] ?? ''));
        $filename = Storage::sanitizeFilename(trim((string) ($d['filename'] ?? '')), 180);
        $title    = trim((string) ($d['title'] ?? ''));
        $size     = max(0, (int) ($d['size'] ?? 0));
        $mime     = trim((string) ($d['mime'] ?? ''));
        $enable   = !empty($d['enabled']);

        self::validateKey($key);
        if ($title === '') $title = $filename !== '' ? $filename : '未命名庆典包';
        if (mb_strlen($title) > 120) fail('资源名称不能超过 120 字');

        $item = VcsPackages::create([
            'title'      => $title,
            'object_key' => $key,
            'filename'   => $filename,
            'size'       => $size,
            'mime'       => $mime,
            'enabled'    => 0,
        ]);
        if ($enable) {
            VcsPackages::setEnabled((int) $item['id'], true);
            $item = VcsPackages::find((int) $item['id']) ?? $item;
        }

        audit_log('vcs.create', 'vcs:' . $item['id'], $title);
        json_out(['ok' => true, 'item' => $item]);
    }

    public static function adminRename(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $d = json_input();
        $title = trim((string) ($d['title'] ?? ''));
        if ($title === '') fail('资源名称不能为空');
        if (mb_strlen($title) > 120) fail('资源名称不能超过 120 字');
        $filename = null;
        if (array_key_exists('filename', $d)) {
            $filename = trim((string) $d['filename']);
            if (mb_strlen($filename, 'UTF-8') > 200) fail('下载文件名不能超过 200 字');
            if (str_contains($filename, '/') || str_contains($filename, '\\') || str_contains($filename, '..')) {
                fail('下载文件名不能包含路径或 ..');
            }
        }

        $item = VcsPackages::rename($id, $title, $filename);
        if (!$item) fail('资源不存在', 404);
        audit_log('vcs.rename', 'vcs:' . $id, $title . ($filename !== null ? ' · ' . $filename : ''));
        json_out(['ok' => true, 'item' => $item]);
    }

    /** 启用 / 停用（启用时自动互斥，只保留一个在生效） */
    public static function adminToggle(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $on = b_inp('enabled', false);

        $item = VcsPackages::setEnabled($id, $on);
        if (!$item) fail('资源不存在', 404);
        audit_log('vcs.' . ($on ? 'enable' : 'disable'), 'vcs:' . $id);
        json_out(['ok' => true, 'item' => $item]);
    }

    /** 同步删除后台记录与 R2/本地存储的对象文件 */
    public static function adminDestroy(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $item = VcsPackages::find($id);
        if ($item) {
            $key = trim((string) ($item['object_key'] ?? ''));
            if ($key !== '') {
                // 先删存储上的对象，失败静默吞掉（网络波动或对象已不存在都不应阻断 DB 删除）
                Storage::deleteByPath($key);
            }
        }
        VcsPackages::destroy($id);
        DownloadStats::purge('vcs', $id);
        audit_log('vcs.delete', 'vcs:' . $id);
        json_out(['ok' => true]);
    }

    /* ---------- 下载防刷：滑块人机验证 + 按 IP 频率/每日上限 ---------- */

    /** 当前访客 IP 的不可逆摘要（限流键不落原始 IP） */
    private static function ipHash(): string
    {
        $salt = (string) ($GLOBALS['__cfg']['app']['key'] ?? $GLOBALS['__cfg']['security']['salt'] ?? 'gtamod-vcs');
        return substr(hash('sha256', $salt . '|vcs|' . client_ip()), 0, 32);
    }

    private static function downloadVerified(): bool
    {
        $v = $_SESSION['vcs_dl_verify'] ?? null;
        if (!$v || time() > (int) ($v['exp'] ?? 0)) return false;
        return hash_equals((string) ($v['ip'] ?? ''), self::ipHash());
    }

    /** 生成滑块挑战令牌（公开接口，按 IP 限频，不依赖登录） */
    public static function verifyChallenge(array $p): void
    {
        require_installed();
        header('Cache-Control: no-store, no-cache, max-age=0, must-revalidate');
        header('Pragma: no-cache');
        if (!RateLimit::hit('dl:vcs:vq:' . self::ipHash(), 20, 'minute')) {
            fail('操作过于频繁，请稍后再试', 429);
        }
        $token = bin2hex(random_bytes(16));
        $_SESSION['vcs_slide_challenge'] = [
            'token' => $token,
            'exp'   => time() + 120,
        ];
        json_out(['token' => $token, 'serverTime' => (int) round(microtime(true) * 1000)]);
    }

    /** 校验拖动轨迹，通过则签发 5 分钟下载凭证（绑定当前 IP） */
    public static function verifyCheck(array $p): void
    {
        require_installed();
        header('Cache-Control: no-store, no-cache, max-age=0, must-revalidate');
        header('Pragma: no-cache');
        $ip = self::ipHash();
        if (!RateLimit::hit('dl:vcs:vc:' . $ip, 15, 'minute')) {
            fail('操作过于频繁，请稍后再试', 429);
        }

        $token = s_inp('token', 80);
        $duration = max(0, i_inp('duration', 0));
        $rawPoints = inp('points', []);
        $points = is_array($rawPoints) ? array_slice($rawPoints, 0, 150) : [];

        $c = $_SESSION['vcs_slide_challenge'] ?? null;
        unset($_SESSION['vcs_slide_challenge']); // 挑战一次性消费，防重放
        if (!$c || !hash_equals((string) ($c['token'] ?? ''), $token)) fail('验证已失效，请重试', 400);
        if (time() > (int) ($c['exp'] ?? 0)) fail('验证超时，请重试', 400);

        // 行为校验：真人拖动有采样点、有加减速；脚本瞬移没有
        if (count($points) < 6) fail('轨迹异常，请按住滑块缓慢拖动到缺口', 403);
        if ($duration < 300) fail('操作过快，请按住滑块拖动', 403);
        if ($duration > 30000) fail('操作超时，请重试', 403);

        $deltas = [];
        for ($i = 1; $i < count($points); $i++) {
            $d = abs((float) $points[$i] - (float) $points[$i - 1]);
            if ($d > 0.3) $deltas[] = $d;
        }
        if (count($deltas) < 4) fail('轨迹异常，请按住滑块拖动', 403);
        $avg = array_sum($deltas) / count($deltas);
        $variance = 0.0;
        foreach ($deltas as $d) $variance += ($d - $avg) * ($d - $avg);
        $variance /= count($deltas);
        if ($avg > 0 && $variance < 0.3) fail('轨迹异常，请重试', 403);

        $_SESSION['vcs_dl_verify'] = ['at' => time(), 'exp' => time() + 300, 'ip' => $ip];
        json_out(['ok' => true, 'expiresIn' => 300]);
    }

    /** 公开下载：滑块验证通过后，签名每次现算，链接不会因过期而失效 */
    public static function download(array $p): void
    {
        require_installed();

        // 防刷：必须先通过滑块验证；同一 IP 每分钟最多 3 次、每天最多 20 次
        if (!self::downloadVerified()) fail('请先完成人机验证后再下载', 403);
        $ip = self::ipHash();
        if (!RateLimit::hit('dl:vcs:ip:' . $ip . ':m', 3, 'minute')) {
            fail('下载过于频繁，请稍后再试', 429);
        }
        if (!RateLimit::hit('dl:vcs:ip:' . $ip . ':d', 20, 'day')) {
            fail('今日下载次数已达上限，请明天再来', 429);
        }

        $item = VcsPackages::active();
        if (!$item) fail('周年庆典资源尚未配置，请联系站长', 404);

        $key = trim((string) $item['object_key']);
        self::validateKey($key);

        // 保留上传时的原始文件名；老记录没有 filename 时退回对象键末段
        $filename = trim((string) ($item['filename'] ?? ''));
        if ($filename === '') $filename = basename($key);

        if (!Storage::isRemote()) {
            $url = 'uploads/' . ltrim($key, '/');
        } else {
            if (!Storage::ready()) fail('对象存储尚未配置完整，请联系站长', 503);
            $url = Storage::downloadUrl($key, 600, $filename); // 600 秒短时效预签名（COS 硬上限 900 秒）
        }

        // 文件下载统计：登录用户按账号、未登录按 IP，每天一次
        DownloadStats::track('vcs', (int) $item['id']);

        header('Cache-Control: no-store, no-cache, max-age=0, must-revalidate');
        header('Location: ' . $url, true, 302);
        exit;
    }

    private static function validateKey(string $key): void
    {
        if ($key === '' || str_contains($key, '..') || str_contains($key, "\0") || str_starts_with($key, '/')) {
            fail('资源对象键无效', 400);
        }
        if (mb_strlen($key) > 300) fail('资源对象键过长', 400);
    }
}

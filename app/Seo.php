<?php
/**
 * SEO 公共逻辑：
 *  · 汇总站点公开可收录的 URL（sitemap 与主动推送共用一套，避免两边口径不一致）
 *  · 搜索引擎主动推送：IndexNow（Bing / Yandex 等）与百度普通收录 API
 */
class Seo
{
    /**
     * 汇总公开可收录 URL 条目：[loc, lastmod, changefreq, priority]
     * 注意：列表页参数要与前端保持一致（资源分类 ?category=slug、论坛板块 ?board=slug）
     */
    public static function sitemapEntries(): array
    {
        $base = rtrim(site_base_url(), '/');
        $today = date('Y-m-d');
        $urls = [];

        // 固定页面
        $static = [
            '/'                 => '1.0',
            '/resources.html'   => '0.9',
            '/forum.html'       => '0.8',
            '/orgs.html'        => '0.7',
            '/leaderboard.html' => '0.5',
            '/help.html'        => '0.4',
        ];
        foreach ($static as $path => $prio) {
            $urls[] = [$base . $path, $today, 'daily', $prio];
        }

        // 资源分类（前端使用 ?category=slug）
        try {
            foreach (DB::all("SELECT slug FROM resource_categories ORDER BY id") as $c) {
                $slug = trim((string) ($c['slug'] ?? ''));
                if ($slug === '') continue;
                $urls[] = [$base . '/resources.html?category=' . rawurlencode($slug), $today, 'weekly', '0.6'];
            }
        } catch (Throwable $e) {}

        // 论坛板块（前端使用 ?board=slug）
        try {
            foreach (DB::all("SELECT slug FROM boards ORDER BY id") as $b) {
                $slug = trim((string) ($b['slug'] ?? ''));
                if ($slug === '') continue;
                $urls[] = [$base . '/forum.html?board=' . rawurlencode($slug), $today, 'weekly', '0.6'];
            }
        } catch (Throwable $e) {}

        // 资源（只收录已通过审核的）
        try {
            $rows = DB::all(
                "SELECT id, updated_at, created_at FROM resources
                 WHERE status = 'approved' ORDER BY id DESC LIMIT 5000"
            );
            foreach ($rows as $r) {
                $lm = substr((string) (($r['updated_at'] ?? '') ?: ($r['created_at'] ?? '')), 0, 10) ?: $today;
                $urls[] = [$base . '/resource.html?id=' . (int) $r['id'], $lm, 'monthly', '0.8'];
            }
        } catch (Throwable $e) {}

        // 帖子（已发布的，最后活跃时间作为 lastmod）
        try {
            $rows = DB::all(
                "SELECT id, created_at, last_reply_at FROM topics
                 WHERE status = 'published' ORDER BY id DESC LIMIT 3000"
            );
            foreach ($rows as $r) {
                $lm = substr((string) (($r['last_reply_at'] ?? '') ?: ($r['created_at'] ?? '')), 0, 10) ?: $today;
                $urls[] = [$base . '/post.html?id=' . (int) $r['id'], $lm, 'weekly', '0.7'];
            }
        } catch (Throwable $e) {}

        // 创作中心作品（已发布）
        try {
            $rows = DB::all(
                "SELECT id, updated_at, published_at FROM creator_works
                 WHERE status = 'published' ORDER BY id DESC LIMIT 1000"
            );
            foreach ($rows as $r) {
                $lm = substr((string) (($r['updated_at'] ?? '') ?: ($r['published_at'] ?? '')), 0, 10) ?: $today;
                $urls[] = [$base . '/work.html?id=' . (int) $r['id'], $lm, 'monthly', '0.6'];
            }
        } catch (Throwable $e) {}

        // 组织主页（已认证）
        try {
            $rows = DB::all(
                "SELECT slug, updated_at, approved_at FROM orgs
                 WHERE status = 'active' ORDER BY id DESC LIMIT 1000"
            );
            foreach ($rows as $r) {
                $slug = trim((string) ($r['slug'] ?? ''));
                if ($slug === '') continue;
                $lm = substr((string) (($r['updated_at'] ?? '') ?: ($r['approved_at'] ?? '')), 0, 10) ?: $today;
                $urls[] = [$base . '/org.html?o=' . rawurlencode($slug), $lm, 'weekly', '0.7'];
            }
        } catch (Throwable $e) {}

        return $urls;
    }

    /** 公开 URL 列表（去重，按上限截断） */
    public static function publicUrls(int $limit = 5000): array
    {
        $out = [];
        $seen = [];
        foreach (self::sitemapEntries() as $row) {
            $loc = (string) ($row[0] ?? '');
            if ($loc === '' || isset($seen[$loc])) continue;
            $seen[$loc] = true;
            $out[] = $loc;
            if (count($out) >= $limit) break;
        }
        return $out;
    }

    /* ---------------- 主动推送 ---------------- */

    /** IndexNow（Bing / Yandex / Seznam 等共用协议） */
    public static function pushIndexNow(array $urls): array
    {
        $key = trim((string) Settings::get('seo.indexnow_key', ''));
        $engine = 'indexnow';
        if ($key === '') {
            return ['ok' => false, 'engine' => $engine, 'count' => 0, 'message' => '未配置 IndexNow Key'];
        }
        if (!preg_match('/^[A-Za-z0-9-]{8,128}$/', $key)) {
            return ['ok' => false, 'engine' => $engine, 'count' => 0, 'message' => 'IndexNow Key 格式不正确（需 8-128 位字母、数字或短横线）'];
        }
        $base = rtrim(site_base_url(), '/');
        $host = (string) parse_url($base, PHP_URL_HOST);
        if ($host === '') {
            return ['ok' => false, 'engine' => $engine, 'count' => 0, 'message' => '无法识别站点域名'];
        }
        $filtered = self::sameSiteUrls($urls, $base);
        if (!$filtered) {
            return ['ok' => false, 'engine' => $engine, 'count' => 0, 'message' => '没有可推送的 URL'];
        }
        $filtered = array_slice($filtered, 0, 10000);
        $payload = json_encode([
            'host'        => $host,
            'key'         => $key,
            'keyLocation' => $base . '/' . $key . '.txt',
            'urlList'     => $filtered,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $res = self::httpPost('https://api.indexnow.org/indexnow', (string) $payload, ['Content-Type: application/json; charset=utf-8']);
        $status = (int) $res['status'];
        $ok = in_array($status, [200, 202], true);
        $count = count($filtered);
        if ($ok) {
            $msg = '已提交 ' . $count . ' 条 URL（HTTP ' . $status . '）';
        } else {
            $detail = (string) $res['error'];
            if ($detail === '' && $res['body'] !== '') {
                $detail = 'HTTP ' . $status . ' ' . mb_substr(trim(strip_tags((string) $res['body'])), 0, 140, 'UTF-8');
            }
            $msg = '推送失败：' . ($detail !== '' ? $detail : '网络异常');
        }
        return [
            'ok'      => $ok,
            'engine'  => $engine,
            'count'   => $ok ? $count : 0,
            'status'  => $status,
            'message' => $msg,
        ];
    }

    /** 百度搜索资源平台 · 普通收录 API（推送接口，受每日配额限制） */
    public static function pushBaidu(array $urls): array
    {
        $token = trim((string) Settings::get('seo.baidu_token', ''));
        $engine = 'baidu';
        if ($token === '') {
            return ['ok' => false, 'engine' => $engine, 'count' => 0, 'message' => '未配置百度推送 Token'];
        }
        $base = rtrim(site_base_url(), '/');
        $host = (string) parse_url($base, PHP_URL_HOST);
        if ($host === '') {
            return ['ok' => false, 'engine' => $engine, 'count' => 0, 'message' => '无法识别站点域名'];
        }
        $filtered = self::sameSiteUrls($urls, $base);
        if (!$filtered) {
            return ['ok' => false, 'engine' => $engine, 'count' => 0, 'message' => '没有可推送的 URL'];
        }
        $filtered = array_slice($filtered, 0, 2000);
        $api = 'http://data.zz.baidu.com/urls?site=' . rawurlencode($host) . '&token=' . rawurlencode($token);
        $res = self::httpPost($api, implode("\n", $filtered), ['Content-Type: text/plain; charset=utf-8']);
        $data = json_decode((string) $res['body'], true);
        $status = (int) $res['status'];
        if (is_array($data) && isset($data['success'])) {
            $success = (int) $data['success'];
            $msg = '成功推送 ' . $success . ' 条';
            if (isset($data['remain'])) $msg .= '，今日剩余额度 ' . (int) $data['remain'] . ' 条';
            if (!empty($data['not_same_site']) && is_array($data['not_same_site'])) {
                $msg .= '，' . count($data['not_same_site']) . ' 条非本站 URL 被忽略';
            }
            return [
                'ok'      => $success > 0,
                'engine'  => $engine,
                'count'   => $success,
                'status'  => $status,
                'message' => $msg,
            ];
        }
        $err = '';
        if (is_array($data)) {
            if (!empty($data['message'])) $err = (string) $data['message'];
            elseif (!empty($data['error'])) $err = (string) $data['error'];
        }
        if ($err === '') $err = (string) $res['error'];
        if ($err === '') $err = 'HTTP ' . $status . ($res['body'] !== '' ? ' ' . mb_substr(trim((string) $res['body']), 0, 140, 'UTF-8') : '');
        return [
            'ok'      => false,
            'engine'  => $engine,
            'count'   => 0,
            'status'  => $status,
            'message' => '推送失败：' . $err,
        ];
    }

    /* ---------------- 辅助 ---------------- */

    private static function sameSiteUrls(array $urls, string $base): array
    {
        $out = [];
        $seen = [];
        foreach ($urls as $u) {
            $u = trim((string) $u);
            if ($u === '' || isset($seen[$u])) continue;
            if (stripos($u, $base) !== 0) continue;
            $seen[$u] = true;
            $out[] = $u;
        }
        return $out;
    }

    /** 发送 POST 请求（优先 curl，其次 stream），返回 [ok, status, body, error] */
    private static function httpPost(string $url, string $body, array $headers = []): array
    {
        if (function_exists('curl_init')) {
            $ch = curl_init($url);
            curl_setopt_array($ch, [
                CURLOPT_POST           => true,
                CURLOPT_POSTFIELDS     => $body,
                CURLOPT_HTTPHEADER     => $headers,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_FOLLOWLOCATION => false,
                CURLOPT_CONNECTTIMEOUT => 8,
                CURLOPT_TIMEOUT        => 15,
            ]);
            $resp = curl_exec($ch);
            $errno = curl_errno($ch);
            $err = curl_error($ch);
            $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);
            if ($errno) {
                return ['ok' => false, 'status' => $status, 'body' => '', 'error' => $err !== '' ? $err : '网络请求失败'];
            }
            return ['ok' => $status >= 200 && $status < 300, 'status' => $status, 'body' => (string) $resp, 'error' => ''];
        }

        $ctx = stream_context_create([
            'http' => [
                'method'        => 'POST',
                'header'        => implode("\r\n", array_merge($headers, ['Content-Length: ' . strlen($body)])),
                'content'       => $body,
                'timeout'       => 15,
                'ignore_errors' => true,
            ],
        ]);
        $resp = @file_get_contents($url, false, $ctx);
        if ($resp === false) {
            return ['ok' => false, 'status' => 0, 'body' => '', 'error' => '网络请求失败（主机可能禁用了 allow_url_fopen）'];
        }
        $status = 0;
        foreach (($http_response_header ?? []) as $h) {
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', (string) $h, $m)) $status = (int) $m[1];
        }
        return ['ok' => $status >= 200 && $status < 300, 'status' => $status, 'body' => (string) $resp, 'error' => ''];
    }
}

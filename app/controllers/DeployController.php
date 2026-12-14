<?php
/**
 * 代码部署的后台接口
 *
 * 真正干活的逻辑在根目录 deploy.php（独立于 app/，业务代码改坏时仍能救场）。
 * 这里只做三件事：生成密钥、代理调用 deploy.php、把结果整理给后台页面。
 */
class DeployController
{
    /** 状态：当前版本、历史、可用备份 */
    public static function status(array $p): void
    {
        require_admin();

        $secret = (string) Settings::get('deploy.secret', '');
        $cfg = [
            'provider' => Settings::get('repo.provider', 'gitee'),
            'owner'    => Settings::get('repo.owner', ''),
            'name'     => Settings::get('repo.name', ''),
            'branch'   => Settings::get('repo.branch', 'main'),
            'hasToken' => Settings::get('repo.token', '') !== '',
            'secret'   => $secret !== '',
        ];

        // 通道自检只探测状态，超时给短一点，别让后台页面一直转圈
        $remote = $secret === '' ? null : self::call('action=status', 8);
        $stateFile = ROOT . '/storage/deploy-state.json';
        $state = is_file($stateFile)
            ? (json_decode((string) @file_get_contents($stateFile), true) ?: [])
            : [];

        json_out([
            'ok'      => true,
            'config'  => $cfg,
            'secret'  => $secret,
            'webhook' => site_base_url() . '/deploy.php?key=' . ($secret !== '' ? $secret : '（先生成密钥）'),
            'remote'  => $remote,
            'last'    => $state['last'] ?? null,
            'history' => array_slice($state['history'] ?? [], 0, 12),
            'backups' => $remote['backups'] ?? [],
            'env'     => [
                'zip'     => class_exists('ZipArchive'),
                'canExec' => function_exists('exec')
                    && !in_array('exec', array_map('trim', explode(',', (string) ini_get('disable_functions'))), true),
                'git'     => is_dir(ROOT . '/.git'),
            ],
        ]);
    }

    /** 生成（或重置）部署密钥 */
    public static function makeSecret(array $p): void
    {
        require_admin();
        $secret = bin2hex(random_bytes(24));
        Settings::put('deploy.secret', $secret);
        audit_log('deploy.secret', '', '重新生成部署密钥');
        json_out(['ok' => true, 'secret' => $secret]);
    }

    /** 立即部署一次 */
    public static function run(array $p): void
    {
        require_admin();

        // 部署要跑十几秒到一分钟。PHP 的 session 文件是排他锁，这个请求一直握到最后，
        // 后台那边的进度轮询（同一会话）就会全部卡住，日志永远不刷新 —— 身份读完了立刻放开。
        if (session_status() === PHP_SESSION_ACTIVE) @session_write_close();

        $secret = (string) Settings::get('deploy.secret', '');
        if ($secret === '') fail('请先生成部署密钥');

        $r = self::call('', 180);
        if ($r === null) fail('无法访问 deploy.php，请检查文件是否存在', 500);

        audit_log('deploy.run', '', ($r['ok'] ?? false) ? '成功' : '失败');
        json_out($r, ($r['ok'] ?? false) ? 200 : 400);
    }

    /**
     * 部署进度（后台「部署中」面板每 0.4 秒轮询一次）
     *
     * 只读一个 JSON Lines 文件，按字节偏移增量返回，所以轮询本身很轻。
     * 前端带 since=<上次读到的字节数>，返回 next 作为下一次的 since。
     */
    public static function progress(array $p): void
    {
        require_admin();
        if (session_status() === PHP_SESSION_ACTIVE) @session_write_close();

        $file = ROOT . '/storage/deploy-progress.log';
        $size = is_file($file) ? (int) @filesize($file) : 0;

        $since = (int) ($_GET['since'] ?? 0);
        $since = max(0, $since);

        // 文件比上次读到的还小 → 新的一轮已经把日志清空重写了，从头再来
        $reset = false;
        if ($since > $size) {
            $since = 0;
            $reset = true;
        }

        $lines = [];
        $next = $since;
        if ($size > 0 && $since < $size) {
            $fh = @fopen($file, 'rb');
            if ($fh) {
                @fseek($fh, $since);
                $chunk = (string) @fread($fh, 262144);
                @fclose($fh);

                // 最后一行可能正在被写，只读到最后一个换行，剩下的下次再读
                $cut = strrpos($chunk, "\n");
                if ($cut !== false) {
                    $body = substr($chunk, 0, $cut + 1);
                    $next = $since + strlen($body);
                    foreach (explode("\n", $body) as $raw) {
                        $raw = trim($raw);
                        if ($raw === '') continue;
                        $one = json_decode($raw, true);
                        if (is_array($one)) {
                            $lines[] = $one;
                        } else {
                            // 写坏的行也照原样显示，别让日志静默丢内容
                            $lines[] = ['t' => '', 'ms' => 0, 'level' => 'info', 'pct' => 0, 'msg' => $raw];
                        }
                    }
                }
            }
        }

        // 整体状态看文件尾部最后一条（本次没有新行时也要知道跑到哪了）
        $tail = self::progressTail($file, $size);

        $level = (string) ($tail['level'] ?? '');
        $finished = $level === 'done';
        $running = self::deployRunning();

        json_out([
            'ok'       => true,
            'since'    => $since,
            'next'     => $next,
            'size'     => $size,
            'reset'    => $reset,
            'lines'    => $lines,
            'percent'  => (int) ($tail['pct'] ?? 0),
            'ms'       => (int) ($tail['ms'] ?? 0),
            'level'    => $level,
            'running'  => $running,
            'finished' => $finished,
            // done 行里带 ok；panel 用它决定标题是「部署成功」还是「部署失败」
            'result'   => $finished ? ['ok' => (bool) ($tail['ok'] ?? false), 'message' => (string) ($tail['msg'] ?? '')] : null,
        ]);
    }

    /** 读日志尾部最后一条有效记录 */
    private static function progressTail(string $file, int $size): array
    {
        if ($size <= 0 || !is_file($file)) return [];
        $fh = @fopen($file, 'rb');
        if (!$fh) return [];
        $len = min($size, 8192);
        @fseek($fh, -$len, SEEK_END);
        $tail = (string) @fread($fh, $len);
        @fclose($fh);

        $rows = preg_split('/\r?\n/', trim($tail)) ?: [];
        for ($i = count($rows) - 1; $i >= 0; $i--) {
            $one = json_decode($rows[$i], true);
            if (is_array($one)) return $one;
        }
        return [];
    }

    /** 有没有部署正在跑（deploy.php 用的是 flock，这里探一下就知道） */
    private static function deployRunning(): bool
    {
        $f = @fopen(ROOT . '/storage/deploy.lock', 'c');
        if (!$f) return false;
        $free = @flock($f, LOCK_EX | LOCK_NB);
        if ($free) @flock($f, LOCK_UN);
        @fclose($f);
        return !$free;
    }

    /** 回滚到某个备份 */
    public static function rollback(array $p): void
    {
        require_admin();
        if (session_status() === PHP_SESSION_ACTIVE) @session_write_close();

        $secret = (string) Settings::get('deploy.secret', '');
        if ($secret === '') fail('请先生成部署密钥');

        $id = trim((string) inp('id', ''));
        if ($id === '') fail('请选择要回滚到的备份');

        $r = self::call('action=rollback&id=' . urlencode($id), 120);
        if ($r === null) fail('无法访问 deploy.php', 500);

        audit_log('deploy.rollback', $id, ($r['ok'] ?? false) ? '成功' : '失败');
        json_out($r, ($r['ok'] ?? false) ? 200 : 400);
    }

    /** 内部调用 deploy.php（带密钥） */
    private static function call(string $query, int $timeout = 20): ?array
    {
        // 优先在当前 PHP 进程里直接执行 deploy.php。
        // 后台「立即部署」以前是让服务器 curl 自己，主机防火墙一拦就是 403，
        // 跟代码本身没有任何关系；直调从根上绕开这条自请求。
        $inline = self::callInline($query);
        if ($inline === null) {
            // 直调根本没跑起来（缺文件、没有密钥），只能走 HTTP
            return self::callHttp($query, $timeout);
        }
        if (empty($inline['inlineFailed'])) {
            return $inline;
        }

        // 直调跑了一半失败：HTTP 那条路大概率也是 403，但试一次不亏；
        // 失败时把直调的真实原因报出去，不再用一句"非 JSON 内容"盖掉它
        $http = self::callHttp($query, $timeout);
        if ($http !== null && !empty($http['ok'])) return $http;
        return $inline;
    }

    /**
     * 进程内直调：伪造 $_GET 后 include deploy.php，out() 会抛 DeployInlineResult 把结果交回来。
     * 每个请求只跑一次 —— 重复 require 会撞上函数重定义。
     */
    private static function callInline(string $query): ?array
    {
        static $used = false;
        if ($used) return null;
        $used = true;

        $secret = (string) Settings::get('deploy.secret', '');
        $file = ROOT . '/deploy.php';
        if ($secret === '' || !is_file($file)) return null;

        // 部署要下载仓库压缩包、覆盖几百个文件、再给 css/js 打指纹，比普通请求慢得多。
        // 被 PHP 默认 30 秒上限打断时请求会直接中断，前端只能看到主机返回的错误页（常被当成 403）。
        @set_time_limit(0);
        @ignore_user_abort(true);
        @ini_set('memory_limit', '512M');

        $oldGet = $_GET;
        try {
            $_GET = ['key' => $secret];
            parse_str($query, $extra);
            foreach ($extra as $k => $v) $_GET[$k] = $v;

            if (!defined('DEPLOY_INLINE')) define('DEPLOY_INLINE', true);
            require $file;
            return null;                                  // 正常路径一定会从 out() 抛出
        } catch (DeployInlineResult $e) {
            return $e->payload;
        } catch (Throwable $e) {
            // 把原因带回去：不然前端只会看到"非 JSON 内容"，永远查不到根
            $msg = '进程内执行 deploy.php 失败：' . $e->getMessage()
                 . '（' . basename($e->getFile()) . ':' . $e->getLine() . '）';
            app_log($msg);
            return ['ok' => false, 'error' => $msg, 'inlineFailed' => true];
        } finally {
            $_GET = $oldGet;
        }
    }

    /** HTTP 通道（站内请求，带密钥），仅作兜底与 Webhook 使用 */
    private static function callHttp(string $query, int $timeout): ?array
    {
        $secret = (string) Settings::get('deploy.secret', '');
        if ($secret === '') return null;

        if (!is_file(ROOT . '/deploy.php')) return null;

        $qs = 'key=' . urlencode($secret) . ($query !== '' ? '&' . $query : '');
        $base = site_base_url();
        $url  = $base . '/deploy.php?' . $qs;

        $first = self::fetch($url, $timeout);
        if ($first['data'] !== null) return $first['data'];

        // 站内自请求被主机防火墙 / CDN 挡下（大量虚拟主机对非浏览器来源直接回 403）时，
        // 改走本机回环再试一次：请求路径相同，只是 Host 头保持原域名。
        // 只在 401/403 时回退，避免「已执行但响应异常」的请求被重复跑一遍。
        if ($first['code'] === 401 || $first['code'] === 403) {
            foreach (self::loopback($base, $qs) as $alt) {
                if ($alt === $url) continue;
                $r = self::fetch($alt, $timeout, true);
                if ($r['data'] !== null) return $r['data'];
            }
        }

        if ($first['code'] === 0 && $first['snippet'] !== '') {
            app_log('deploy call failed: ' . $first['snippet']);
            return null;                                  // 连不上：交给上层报"无法访问"
        }

        $hint = $first['code'] === 401 || $first['code'] === 403
            ? '。这个状态码来自 Web 服务器或防火墙，不是 deploy.php 输出的：'
              . '常见的拦截点是主机的「网站防火墙 / 防跨站」，以及 CDN 对回源请求的限制。'
              . '可以在服务器上直接跑 curl 访问同一条 URL 验证，或在主机面板把本站 URL 加入放行。'
            : '';
        $snippet = $first['snippet'] !== '' ? '，返回：' . rtrim($first['snippet'], '。. ') : '';
        app_log('deploy call failed: HTTP ' . $first['code'] . ' ' . $snippet);

        return [
            'ok'    => false,
            'error' => 'deploy.php 返回了非 JSON 内容（HTTP ' . $first['code'] . '）' . $snippet . $hint,
        ];
    }

    /** 发一次请求，data 为解析出的 JSON（解析不出来是 null） */
    private static function fetch(string $url, int $timeout, bool $keepHost = false): array
    {
        $headers = ['Accept: application/json, text/plain, */*', 'Cache-Control: no-cache'];
        // 部分主机的防盗链 / 防跨站会拒绝没有 Referer 的请求
        $headers[] = 'Referer: ' . site_base_url() . '/';
        if ($keepHost) {
            $h = parse_url($url, PHP_URL_HOST);
            $host = (string) parse_url(site_base_url(), PHP_URL_HOST);
            if ($host !== '' && $h !== $host) $headers[] = 'Host: ' . $host;
        }

        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => $timeout,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS      => 3,
            CURLOPT_SSL_VERIFYPEER => false,   // 自签证书的站点也能用
            CURLOPT_SSL_VERIFYHOST => 0,
            // 默认 UA 是 curl/x.y，很多 WAF 会直接拒绝
            CURLOPT_USERAGENT      => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
                                    . '(KHTML, like Gecko) Chrome/122.0 Safari/537.36',
            CURLOPT_HTTPHEADER     => $headers,
        ]);
        $body = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err  = (string) curl_error($ch);
        curl_close($ch);

        if ($body === false) {
            return ['data' => null, 'code' => 0, 'snippet' => $err];
        }

        $data = self::parseJson((string) $body);
        return [
            'data'    => $data,
            'code'    => $code,
            'snippet' => $data === null ? self::snippet((string) $body) : '',
        ];
    }

    /** 本机回环地址（http/https 各一条，端口与路径都跟着原站点走） */
    private static function loopback(string $base, string $qs): array
    {
        $path = rtrim((string) parse_url($base, PHP_URL_PATH), '/');
        $port = parse_url($base, PHP_URL_PORT);
        $port = $port ? ':' . (int) $port : '';
        return [
            'http://127.0.0.1' . $port . $path . '/deploy.php?' . $qs,
            'https://127.0.0.1' . $port . $path . '/deploy.php?' . $qs,
        ];
    }

    /** 解析 JSON：容忍前面混进来的 BOM / warning / 空白 */
    private static function parseJson(string $body): ?array
    {
        if (str_starts_with($body, "\xEF\xBB\xBF")) $body = substr($body, 3);

        $direct = json_decode(trim($body), true);
        if (is_array($direct)) return $direct;

        // 前置了 notices / warning 时，从第一个 { 截到最后一个 } 再试一次
        $a = strpos($body, '{');
        $b = strrpos($body, '}');
        if ($a !== false && $b !== false && $b > $a) {
            $retry = json_decode(substr($body, $a, $b - $a + 1), true);
            if (is_array($retry)) return $retry;
        }
        return null;
    }

    /** 把非 JSON 响应压成一句可读的提示（去标签、压空白、截断） */
    private static function snippet(string $body): string
    {
        $t = (string) preg_replace('/<(script|style)[^>]*>.*?<\/\1>/is', ' ', $body);
        $t = strip_tags($t);
        $t = html_entity_decode($t, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $t = trim((string) preg_replace('/\s+/u', ' ', $t));
        if ($t === '') {
            $t = trim((string) preg_replace('/\s+/', ' ', $body));
        }
        return mb_substr($t, 0, 200, 'UTF-8');
    }
}

<?php
/**
 * 存储抽象层
 *
 * 两种模式：
 *   local — 文件存本站 uploads/（默认，虚拟主机可用）
 *   s3    — 存到 S3 兼容对象存储，走 AWS Signature V4 预签名
 *
 * 之所以只做 S3 协议：Cloudflare R2、腾讯 COS、阿里 OSS、七牛、MinIO、B2
 * 都提供 S3 兼容端点，一套签名代码就能覆盖，不必为每家写客户端。
 *
 * 文件不经过本站：浏览器拿预签名地址直接 PUT，本机只负责签名与记数据库。
 */
class Storage
{
    public const DRIVER_LOCAL = 'local';
    public const DRIVER_S3    = 's3';

    public static function driver(): string
    {
        $d = (string) Settings::get('storage.driver', self::DRIVER_LOCAL);
        return in_array($d, [self::DRIVER_LOCAL, self::DRIVER_S3], true) ? $d : self::DRIVER_LOCAL;
    }

    public static function isRemote(): bool
    {
        return self::driver() === self::DRIVER_S3;
    }

    /** 远端配置；缺关键项时抛错（调用方负责兜底） */
    public static function config(): array
    {
        $endpoint = trim((string) Settings::get('storage.endpoint', ''));
        $cfg = [
            'endpoint'   => rtrim($endpoint, '/'),
            'bucket'     => trim((string) Settings::get('storage.bucket', '')),
            'region'     => trim((string) Settings::get('storage.region', 'auto')) ?: 'auto',
            'key'        => (string) Settings::get('storage.key', ''),
            'secret'     => (string) Settings::get('storage.secret', ''),
            'cdn'        => rtrim(trim((string) Settings::get('storage.cdn', '')), '/'),
            // 私有下载走 Cloudflare Worker：域名与 HMAC 共享密钥都配了才生效，否则保持原生预签名
            'downloadCdn'=> rtrim(trim((string) Settings::get('storage.download_cdn', '')), '/'),
            'dlSecret'   => (string) Settings::get('storage.dl_secret', ''),
            'prefix'     => trim(trim((string) Settings::get('storage.prefix', 'files')), '/'),
            'pathStyle'  => Settings::bool('storage.path_style'),
            'private'    => Settings::bool('storage.private', true),
            // 腾讯云 COS 预签名有效期硬上限 900 秒，超过会被服务端拒绝，
        // 这里统一收口，避免用户填了 1800 之后上传全军覆没
            'ttl'        => min(3600, max(60, Settings::int('storage.presign_ttl', 900))),
        ];
        return $cfg;
    }

    /** 配置是否齐全 */
    public static function ready(): bool
    {
        if (!self::isRemote()) return true;
        $c = self::config();
        return $c['endpoint'] !== '' && $c['bucket'] !== '' && $c['key'] !== '' && $c['secret'] !== '';
    }

    /* ============================================================
       对外方法
       ============================================================ */

    /**
     * 生成对象键：files/2026-12/xxxxx.zip
     * 与本地模式的相对路径保持同样的层级习惯
     */
    public static function makeKey(string $ext = '', string $dir = ''): string
    {
        $c = self::config();
        $sub = $dir !== '' ? trim($dir, '/') : date('Y-m');
        $name = bin2hex(random_bytes(12)) . ($ext !== '' ? '.' . strtolower($ext) : '');
        $parts = array_filter([$c['prefix'], $sub, $name], static fn($v) => $v !== '');
        return implode('/', $parts);
    }

    /**
     * 图片专用对象键：images/年-月/随机名.ext
     * 图片不带资源前缀（files/），确保 /api/image 与封面校验的 images/ 前缀规则一致
     */
    public static function makeImageKey(string $ext = ''): string
    {
        $name = bin2hex(random_bytes(12)) . ($ext !== '' ? '.' . strtolower($ext) : '');
        return 'images/' . date('Y-m') . '/' . $name;
    }

    /** 是否为图片对象键：images/...（兼容历史误带前缀的 {prefix}/images/...） */
    public static function isImageKey(string $key): bool
    {
        $key = ltrim(trim($key), '/');
        if (str_starts_with($key, 'images/')) return true;
        $prefix = trim((string) (self::config()['prefix'] ?? ''), '/');
        return $prefix !== '' && str_starts_with($key, $prefix . '/images/');
    }

    /** 视频专用对象键：videos/年-月/随机名.ext（公开签名播放，与付费资源 files/ 隔离） */
    public static function makeVideoKey(string $ext = ''): string
    {
        $name = bin2hex(random_bytes(12)) . ($ext !== '' ? '.' . strtolower($ext) : '');
        return 'videos/' . date('Y-m') . '/' . $name;
    }

    /** 是否为可公开签名播放的视频对象键：videos/... */
    public static function isVideoKey(string $key): bool
    {
        $key = ltrim(trim($key), '/');
        return str_starts_with($key, 'videos/')
            && !str_contains($key, '..')
            && !str_contains($key, "\0");
    }

    /** 浏览器上传用的预签名 PUT 地址 */
    public static function presignPut(string $key, int $ttl = 0): string
    {
        $c = self::config();
        $ttl = $ttl > 0 ? $ttl : $c['ttl'];
        return self::presign('PUT', $key, $ttl);
    }

    /** 私有桶下载用的预签名 GET 地址；$disposition 非空时让 COS 回传附件头 */
    public static function presignGet(string $key, int $ttl = 3600, string $disposition = ''): string
    {
        // 腾讯云 COS 预签名有效期上限 900 秒，超过会被服务端拒绝
        $ttl = min(900, max(60, $ttl));
        $extra = $disposition !== '' ? ['response-content-disposition' => $disposition] : [];
        return self::presign('GET', $key, $ttl, $extra);
    }

    /** 公开访问地址（配了 CDN 域名就走 CDN，否则用存储原生地址） */
    public static function publicUrl(string $key): string
    {
        $c = self::config();
        $key = ltrim($key, '/');

        if ($c['cdn'] !== '') {
            return $c['cdn'] . '/' . $key;
        }

        if (!self::isRemote() || $c['endpoint'] === '') {
            return 'uploads/' . $key;
        }

        return self::objectUrl($key);
    }

    /**
     * 下载地址：公开桶给直链，私有桶给签名地址。
     * 传入 $filename 时附带 Content-Disposition，下载时保留原始文件名（支持中文）。
     */
    public static function downloadUrl(string $key, int $ttl = 7200, string $filename = ''): string
    {
        $c = self::config();
        // 私有桶 + 配好 CDN 下载域名与共享密钥时，改用 Worker 域名（HMAC token），
        // 让私有下载也能走 Cloudflare 缓存；未配好则保持原来的 B2 原生预签名。
        if (self::isRemote() && self::ready() && $c['private']
            && $c['downloadCdn'] !== '' && strlen($c['dlSecret']) >= 16) {
            return self::cdnDownloadUrl($key, $ttl, $filename, $c);
        }
        $disp = $filename !== '' ? self::attachmentDisposition($filename) : '';
        // 指定下载文件名时必须走预签名：腾讯云 COS 的公开桶匿名 GET 不允许使用
        // response-content-disposition 等响应头覆盖参数（否则报 InvalidRequest）。
        // 预签名请求带签名，公开桶同样可用，且不受匿名限制。
        if ($disp !== '' && self::isRemote() && self::ready()) {
            return self::presignGet($key, $ttl, $disp);
        }
        if (!$c['private']) return self::publicUrl($key);
        return self::presignGet($key, $ttl, $disp);
    }

    /**
     * 生成私有下载 CDN 链接：https://cdn.example.com/<key>?exp=<秒>&sig=<HMAC>&fn=<原文件名>
     * sig = HMAC-SHA256(共享密钥, key + "\n" + exp + "\n" + fn)
     * Worker 用同一把密钥校验后再向 B2 重新签名，站点不下发 B2 密钥。
     */
    private static function cdnDownloadUrl(string $key, int $ttl, string $filename, array $c): string
    {
        $exp  = time() + max(60, min(86400, $ttl));
        $fn   = $filename !== '' ? self::sanitizeFilename($filename) : '';
        $sig  = hash_hmac('sha256', $key . "\n" . $exp . "\n" . $fn, $c['dlSecret']);
        $q    = 'exp=' . $exp . '&sig=' . $sig;
        if ($fn !== '') $q .= '&fn=' . rawurlencode($fn);
        return $c['downloadCdn'] . '/' . self::encodeKey($key) . '?' . $q;
    }

    /** 清理原始文件名：去路径、控制字符与危险引号，限制长度并保留扩展名 */
    public static function sanitizeFilename(string $filename, int $maxLen = 150): string
    {
        $name = str_replace('\\', '/', $filename);
        $name = basename($name);
        $name = preg_replace('/[\x00-\x1f\x7f]/', '', $name);
        $name = str_replace(['"', ';'], '', $name);
        $name = trim($name, " .\t");
        if ($name === '' || $name === '.' || $name === '..') return '';
        if (function_exists('mb_strlen') && mb_strlen($name, 'UTF-8') > $maxLen) {
            $ext = pathinfo($name, PATHINFO_EXTENSION);
            $extLen = $ext !== '' ? mb_strlen($ext, 'UTF-8') + 1 : 0;
            $base = $extLen ? mb_substr($name, 0, mb_strlen($name, 'UTF-8') - $extLen, 'UTF-8') : $name;
            $name = mb_substr($base, 0, max(1, $maxLen - $extLen), 'UTF-8') . ($ext !== '' ? '.' . $ext : '');
        }
        return $name;
    }

    /** 生成兼容中英文文件名的附件响应头 */
    public static function attachmentDisposition(string $filename): string
    {
        $name = self::sanitizeFilename($filename);
        if ($name === '') return 'attachment';
        $ascii = preg_replace('/[^\x20-\x7e]/', '_', $name);
        $ascii = trim(str_replace(['\\', '"', ';'], '_', (string) $ascii));
        $ext = preg_replace('/[^A-Za-z0-9]/', '', pathinfo($name, PATHINFO_EXTENSION));
        $stem = $ext !== '' ? preg_replace('/\.' . preg_quote($ext, '/') . '$/', '', $ascii) : $ascii;
        if (trim($stem, "_ .") === '') {
            $ascii = 'download' . ($ext !== '' ? '.' . $ext : '');
        }
        return 'attachment; filename="' . $ascii . '"; filename*=UTF-8\'\'' . rawurlencode($name);
    }

    /** 服务端直接写入；失败时把存储返回的原始错误留在 $lastError */
    public static function put(string $key, string $body, string $contentType = 'application/octet-stream'): bool
    {
        $r = self::putDetailed($key, $body, $contentType);
        self::$lastError = $r['ok'] ? '' : $r['message'];
        return $r['ok'];
    }

    private static $lastError = '';

    public static function lastError(): string
    {
        return self::$lastError;
    }

    /** 带完整诊断的写入：返回 HTTP 码、存储侧错误码与请求地址（脱敏） */
    public static function putDetailed(string $key, string $body, string $contentType = 'application/octet-stream'): array
    {
        $c = self::config();
        if ($c['endpoint'] === '') {
            return ['ok' => false, 'message' => '端点 Endpoint 未填写'];
        }

        $url = self::presign('PUT', $key, 300);
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST  => 'PUT',
            CURLOPT_POSTFIELDS     => $body,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 45,
            CURLOPT_HTTPHEADER     => ['Content-Type: ' . $contentType],
        ]);
        $resp = curl_exec($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlErr  = curl_error($ch);
        curl_close($ch);

        // 去掉签名参数，只保留主机与路径，便于核对 host 拼得对不对
        $safeUrl = preg_replace('/X-Amz-Signature=[a-f0-9]+/', 'X-Amz-Signature=***', $url);
        $safeUrl = preg_replace('/X-Amz-Credential=([^&]{0,40})[^&]*/', 'X-Amz-Credential=$1...', $safeUrl);

        if ($resp === false) {
            return ['ok' => false, 'message' => '网络层失败：' . $curlErr . '（检查端点地址、服务器能否访问外网、是否要用代理）', 'url' => $safeUrl];
        }

        $body = (string) $resp;
        $code = '';
        $msg = '';
        if (preg_match('/<Code>([^<]+)<\/Code>/', $body, $m)) $code = $m[1];
        if (preg_match('/<Message>([^<]+)<\/Message>/', $body, $m)) $msg = $m[1];

        if ($httpCode >= 200 && $httpCode < 300) {
            return ['ok' => true, 'message' => 'HTTP ' . $httpCode, 'url' => $safeUrl];
        }

        $hint = '';
        $lowCode = strtolower($code);
        if (str_contains($lowCode, 'signature')) {
            $hint = '签名不匹配 —— 多半是 Region 与桶所在地域不一致，或 Endpoint 里写的地域与 Region 不同';
        } elseif (str_contains($lowCode, 'accessdenied')) {
            $hint = '权限不足 —— 子账号策略里的 resource 要写成 qcs::cos:<地域>:uid/<APPID>:<完整桶名>/*';
        } elseif (str_contains($lowCode, 'nosuchbucket')) {
            $hint = '桶不存在 —— Bucket 要填带 APPID 后缀的完整名字，如 nebula-1250000000';
        } elseif (str_contains($lowCode, 'expired') || str_contains($lowCode, 'skew')) {
            $hint = '时间问题 —— 服务器时间与该云服务相差超过 15 分钟';
        } elseif (str_contains($lowCode, 'unsupported')) {
            $hint = '参数不支持 —— 可能签名方式或寻址风格与该服务不符';
        }

        $detail = trim(($code !== '' ? $code . '：' : '') . mb_substr($msg, 0, 180, 'UTF-8'));
        return [
            'ok'      => false,
            'message' => 'HTTP ' . $httpCode . ($detail !== '' ? ' · ' . $detail : '') . ($hint !== '' ? '\n' . $hint : ''),
            'code'    => $code,
            'url'     => $safeUrl,
            'body'    => mb_substr(strip_tags($body), 0, 300, 'UTF-8'),
        ];
    }

    /**
     * 列举对象存储桶内对象（S3 ListObjectsV2）。
     * @return array{ok:bool,objects:array<int,array{key:string,size:int,mtime:?int}>,truncated:bool,next:string,error:string}
     */
    public static function listObjects(string $prefix = '', string $continuation = '', int $maxKeys = 1000): array
    {
        $bad = static fn(string $msg): array => ['ok' => false, 'objects' => [], 'truncated' => false, 'next' => '', 'error' => $msg];
        if (!self::isRemote()) return $bad('当前不是对象存储模式');
        if (!self::ready()) return $bad('对象存储配置不完整');
        if (!extension_loaded('curl')) return $bad('PHP 未启用 curl 扩展');

        $extra = ['list-type' => '2', 'max-keys' => (string) max(1, min(1000, $maxKeys))];
        if ($prefix !== '') $extra['prefix'] = $prefix;
        if ($continuation !== '') $extra['continuation-token'] = $continuation;
        $url = self::presign('GET', '', 120, $extra);

        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT        => 12,
        ]);
        $body = curl_exec($ch);
        $err = curl_error($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($body === false) return $bad('列举对象网络失败：' . $err);
        if ($code < 200 || $code >= 300) {
            $msg = trim(strip_tags((string) $body));
            return $bad('列举对象失败（HTTP ' . $code . '）' . ($msg !== '' ? '：' . mb_substr($msg, 0, 160, 'UTF-8') : ''));
        }

        $objects = [];
        $truncated = false;
        $next = '';
        $parsed = false;
        if (function_exists('simplexml_load_string')) {
            $prev = libxml_use_internal_errors(true);
            $xml = simplexml_load_string((string) $body);
            libxml_clear_errors();
            libxml_use_internal_errors($prev);
            if ($xml !== false) {
                $parsed = true;
                $nodes = $xml->xpath('//*[local-name()="Contents"]') ?: [];
                foreach ($nodes as $node) {
                    $kn = $node->xpath('./*[local-name()="Key"]');
                    if (!$kn) continue;
                    $sz = $node->xpath('./*[local-name()="Size"]');
                    $lm = $node->xpath('./*[local-name()="LastModified"]');
                    $mtime = null;
                    if ($lm) { $ts = strtotime((string) $lm[0]); if ($ts) $mtime = $ts; }
                    $objects[] = ['key' => (string) $kn[0], 'size' => $sz ? (int) $sz[0] : 0, 'mtime' => $mtime];
                }
                $isTr = $xml->xpath('//*[local-name()="IsTruncated"]');
                $truncated = $isTr && strtolower((string) $isTr[0]) === 'true';
                $nt = $xml->xpath('//*[local-name()="NextContinuationToken"]');
                if ($nt) $next = (string) $nt[0];
            }
        }
        if (!$parsed) {
            if (preg_match_all('~<Contents>(.*?)</Contents>~s', (string) $body, $blocks)) {
                foreach ($blocks[1] as $blk) {
                    $key = preg_match('~<Key>(.*?)</Key>~s', $blk, $km) ? html_entity_decode($km[1], ENT_QUOTES | ENT_XML1, 'UTF-8') : '';
                    if ($key === '') continue;
                    $size = preg_match('~<Size>(\d+)</Size>~', $blk, $sm) ? (int) $sm[1] : 0;
                    $mtime = preg_match('~<LastModified>(.*?)</LastModified>~s', $blk, $mm) ? (strtotime($mm[1]) ?: null) : null;
                    $objects[] = ['key' => $key, 'size' => $size, 'mtime' => $mtime];
                }
            }
            $truncated = (bool) preg_match('~<IsTruncated>\s*true\s*</IsTruncated>~i', (string) $body);
            $next = preg_match('~<NextContinuationToken>(.*?)</NextContinuationToken>~s', (string) $body, $nm)
                ? html_entity_decode($nm[1], ENT_QUOTES | ENT_XML1, 'UTF-8') : '';
        }

        return ['ok' => true, 'objects' => $objects, 'truncated' => $truncated, 'next' => $next, 'error' => ''];
    }

    /** 连续列举多页对象（最多 $maxPages 页、每页最多 1000 个，避免拖慢后台） */
    public static function listAllObjects(int $maxPages = 3, int $maxKeys = 1000): array
    {
        $maxPages = max(1, min(10, $maxPages));
        $maxKeys = max(1, min(1000, $maxKeys));
        $all = [];
        $token = '';
        $truncated = false;
        $error = '';
        $ok = true;
        for ($i = 0; $i < $maxPages; $i++) {
            $r = self::listObjects('', $token, $maxKeys);
            if (empty($r['ok'])) {
                $ok = $i > 0;
                $error = (string) ($r['error'] ?? '列举失败');
                break;
            }
            foreach ($r['objects'] as $obj) $all[] = $obj;
            if (!empty($r['truncated']) && !empty($r['next'])) {
                $token = (string) $r['next'];
                $truncated = true;
            } else {
                $truncated = false;
                break;
            }
            if ($i === $maxPages - 1) $truncated = true;
        }
        return ['ok' => $ok, 'objects' => $all, 'truncated' => $truncated, 'error' => $error];
    }

    /** 删除对象 */
    public static function delete(string $key): bool
    {
        $c = self::config();
        if ($c['endpoint'] === '') return false;

        $url = self::presign('DELETE', $key, 120);
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST  => 'DELETE',
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 30,
        ]);
        curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        return $code >= 200 && $code < 300;
    }

    /**
     * 读探测：请求一个确定不存在的对象
     * · 返回 NoSuchKey / 404  → 说明签名是对的，问题在写权限
     * · 返回 SignatureDoesNotMatch → 签名本身就不对（Region / 端点 / 寻址风格）
     */
    public static function probeRead(): array
    {
        $c = self::config();
        if ($c['endpoint'] === '') return ['ok' => false, 'message' => '未配置'];

        $key = $c['prefix'] . '/__probe_not_exists__' . bin2hex(random_bytes(4)) . '.txt';
        $url = self::presign('GET', $key, 120);
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 30,
        ]);
        $resp = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        $errCode = '';
        if (is_string($resp) && preg_match('/<Code>([^<]+)<\/Code>/', $resp, $m)) $errCode = $m[1];

        if ($errCode !== '') {
            $low = strtolower($errCode);
            if (str_contains($low, 'nosuchkey') || str_contains($low, 'nosuchbucket') && false) {
                return ['ok' => true, 'sig' => true, 'code' => $errCode, 'message' => '签名有效（对象不存在，符合预期）'];
            }
            if (str_contains($low, 'signature')) {
                return ['ok' => false, 'sig' => false, 'code' => $errCode, 'message' => '签名不匹配：Region / 端点 / 寻址风格有误'];
            }
            if (str_contains($low, 'accessdenied')) {
                return ['ok' => false, 'sig' => true, 'code' => $errCode, 'message' => '签名有效，但该子账号没有读取权限'];
            }
        }
        if ($code === 404) {
            return ['ok' => true, 'sig' => true, 'code' => '404', 'message' => '签名有效（对象不存在，符合预期）'];
        }
        if ($code === 403) {
            return ['ok' => false, 'sig' => false, 'code' => '403', 'message' => '被拒绝（403），多半是签名不匹配或策略未生效'];
        }
        return ['ok' => $code >= 200 && $code < 300, 'sig' => null, 'code' => (string) $code, 'message' => 'HTTP ' . $code];
    }

    /** 判断某个 file_path 是不是对象存储的键 */
    public static function isRemoteKey(string $path): bool
    {
        if ($path === '' || !self::isRemote()) return false;
        if (str_contains($path, '..')) return false;
        if (self::isImageKey($path)) return true;
        $prefix = trim(self::config()['prefix'], '/');
        return $prefix === '' || str_starts_with($path, $prefix . '/');
    }

    /**
     * 删文件：本地就 unlink，对象存储就调接口删。
     * 之前删除资源只 unlink 本地路径，直传的文件在 COS 上会变成孤儿，白占空间。
     */
    public static function deleteByPath(string $path): bool
    {
        if ($path === '') return false;

        if (self::isRemoteKey($path)) {
            return self::delete($path);
        }

        $abs = ROOT . '/uploads/' . ltrim($path, '/');
        return is_file($abs) ? @unlink($abs) : false;
    }

    /** 连通性测试：写一个探针对象再删掉 */
    public static function test(): array
    {
        if (!self::isRemote()) {
            return ['ok' => true, 'message' => '当前为本地存储，无需连接测试'];
        }
        if (!self::ready()) {
            return ['ok' => false, 'message' => '配置不完整：端点、Bucket、AccessKey、SecretKey 都要填'];
        }
        if (!extension_loaded('curl')) {
            return ['ok' => false, 'message' => 'PHP 未启用 curl 扩展，无法测试'];
        }

        $key  = self::makeKey('txt', 'probe');
        $body = 'nebula-hub storage probe ' . now_str();

        $r = self::putDetailed($key, $body, 'text/plain');
        if (!$r['ok']) {
            $c = self::config();
            $probe = self::probeRead();
            return [
                'ok'      => false,
                'message' => '写入失败：' . $r['message'],
                'debug'   => [
                    '实际请求地址' => $r['url'] ?? '',
                    'bucket'   => $c['bucket'],
                    'region'   => $c['region'],
                    'region 与端点是否一致' => (strpos($c['endpoint'], $c['region']) !== false) ? '是' : '否 ← 这两处必须对应同一个地域',
                    'path-style' => $c['pathStyle'] ? '已开启（COS/OSS/R2 请关闭，MinIO 才需要开）' : '已关闭',
                    '读探测结论' => $probe['message'] . ($probe['code'] !== '' ? '（' . $probe['code'] . '）' : ''),
                    '判定' => $probe['sig'] === true
                        ? '签名没问题，是"写"权限不足 → 检查策略是否包含 cos:PutObject'
                        : ($probe['sig'] === false
                            ? '签名不通过 → 检查 Region 与桶地域是否一致、Path-Style 是否该关'
                            : '无法判定'),
                    '响应原文' => $r['body'] ?? '',
                ],
            ];
        }

        self::delete($key);
        return ['ok' => true, 'message' => '连接正常，读写都可用', 'key' => $key];
    }

    /* ============================================================
       AWS Signature V4 预签名
       ============================================================ */

    private static function objectUrl(string $key): string
    {
        $c = self::config();
        $host = preg_replace('#^https?://#', '', $c['endpoint']);

        if ($c['pathStyle']) {
            return 'https://' . $host . '/' . $c['bucket'] . '/' . self::encodeKey($key);
        }
        // virtual-hosted-style：bucket 拼到域名前面
        return 'https://' . $c['bucket'] . '.' . $host . '/' . self::encodeKey($key);
    }

    /** 逐段 RFC3986 编码，保留 / */
    private static function encodeKey(string $key): string
    {
        $segs = explode('/', ltrim($key, '/'));
        return implode('/', array_map(static fn($s) => rawurlencode($s), $segs));
    }

    /**
     * 生成预签名 URL（query 签名，不需要额外请求头）
     * 参考 AWS S3 SigV4 文档的 "Authenticating Requests: Using Query Parameters"
     */
    private static function presign(string $method, string $key, int $expires, array $extraQuery = []): string
    {
        $c = self::config();
        $host = preg_replace('#^https?://#', '', $c['endpoint']);
        $uriPath = '/' . self::encodeKey($key);

        if ($c['pathStyle']) {
            $host = $host;
            $uriPath = '/' . $c['bucket'] . $uriPath;
        } else {
            $host = $c['bucket'] . '.' . $host;
        }

        $now = new DateTimeImmutable('now', new DateTimeZone('UTC'));
        $amzDate   = $now->format('Ymd\THis\Z');
        $dateStamp = $now->format('Ymd');

        $scope = $dateStamp . '/' . $c['region'] . '/s3/aws4_request';

        $query = array_merge([
            'X-Amz-Algorithm'     => 'AWS4-HMAC-SHA256',
            'X-Amz-Credential'    => $c['key'] . '/' . $scope,
            'X-Amz-Date'          => $amzDate,
            'X-Amz-Expires'       => (string) $expires,
            'X-Amz-SignedHeaders' => 'host',
        ], $extraQuery);
        ksort($query);

        $pairs = [];
        foreach ($query as $k => $v) {
            $pairs[] = rawurlencode($k) . '=' . rawurlencode($v);
        }
        $canonicalQuery = implode('&', $pairs);

        $canonicalRequest = implode("\n", [
            $method,
            $uriPath,
            $canonicalQuery,
            'host:' . $host,
            '',
            'host',
            'UNSIGNED-PAYLOAD',
        ]);

        $stringToSign = implode("\n", [
            'AWS4-HMAC-SHA256',
            $amzDate,
            $scope,
            hash('sha256', $canonicalRequest),
        ]);

        $kDate    = hash_hmac('sha256', $dateStamp, 'AWS4' . $c['secret'], true);
        $kRegion  = hash_hmac('sha256', $c['region'], $kDate, true);
        $kService = hash_hmac('sha256', 's3', $kRegion, true);
        $kSigning = hash_hmac('sha256', 'aws4_request', $kService, true);
        $signature = hash_hmac('sha256', $stringToSign, $kSigning);

        return 'https://' . $host . $uriPath . '?' . $canonicalQuery . '&X-Amz-Signature=' . $signature;
    }
}

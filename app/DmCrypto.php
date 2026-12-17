<?php
/**
 * 私信正文加密（站点可解：数据库只存密文，服务器按需解密）
 *
 * 方案（混合加密）：
 *   · 前端用站点公钥（RSA-OAEP，Web Crypto 以 SPKI 导入，哈希 SHA-1 对齐 PHP openssl 的 OAEP 默认值）
 *     包裹每条消息随机生成的 AES-256 密钥；
 *   · 正文用 AES-256-GCM 加密（12 字节随机 IV，密文末尾附 16 字节 tag）；
 *   · 密文格式：enc:v1:<base64(json {"k":"base64(包裹后的AES密钥)","iv":"base64(IV)","c":"base64(密文+tag)"})>
 *
 * 数据库 messages.content 只保存上述密文：
 *   · 发送接口（DmController::send）先解密校验（长度 / 敏感词 / 净化），再重新加密后入库；
 *   · 读取接口（前台私信 history / conversations、后台私信管理、举报审核）由服务器解密后经 HTTPS 返回。
 *
 * 密钥对保存在 storage/dm-crypto.key（不进仓库、不随部署覆盖，storage/.htaccess 已禁止外网访问）。
 * ⚠️ 该私钥丢失或更换后，旧私信密文将无法解密；备份站点时务必连同 storage/dm-crypto.key 一起备份。
 * 注意：这属于「服务器可解」的存储加密（防拖库 / 备份泄露），不是端到端加密，站长与拿到服务器权限的人仍可解密。
 */
final class DmCrypto
{
    public const PREFIX = 'enc:v1:';
    public const FAILED_TEXT = '[消息无法解密]';

    /** 单次请求最多加密的旧明文消息条数（避免首次迁移请求超时，剩余的下次请求继续） */
    private const MIGRATE_PER_RUN = 1000;
    private const MIGRATE_BATCH = 200;

    /** @var array{private:mixed,publicPem:string,publicB64:string}|false|null */
    private static $keys = null;

    public static function available(): bool
    {
        return extension_loaded('openssl');
    }

    private static function storageDir(): string
    {
        return dirname(__DIR__) . '/storage';
    }

    /** 私钥文件绝对路径（仅用于排查与备份提示） */
    public static function keyFile(): string
    {
        return self::storageDir() . '/dm-crypto.key';
    }

    /** 生成密钥对：加文件锁 + 临时文件原子重命名，避免并发首次请求各自生成导致旧消息解不开 */
    private static function generate(): void
    {
        $dir = self::storageDir();
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        $lock = @fopen($dir . '/dm-crypto.lock', 'c');
        if ($lock) @flock($lock, LOCK_EX);
        try {
            if (is_file(self::keyFile())) return;
            $res = @openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
            if (!$res) { self::log('openssl_pkey_new failed'); return; }
            $pem = '';
            if (!@openssl_pkey_export($res, $pem) || !is_string($pem) || $pem === '') {
                self::log('openssl_pkey_export failed');
                return;
            }
            $tmp = self::keyFile() . '.' . bin2hex(random_bytes(6)) . '.tmp';
            if (@file_put_contents($tmp, $pem, LOCK_EX) === false) {
                self::log('write dm-crypto.key failed');
                return;
            }
            @chmod($tmp, 0600);
            if (!@rename($tmp, self::keyFile())) {
                @unlink($tmp);
                self::log('rename dm-crypto.key failed');
            }
        } finally {
            if ($lock) { @flock($lock, LOCK_UN); @fclose($lock); }
        }
    }

    /** @return array{private:mixed,publicPem:string,publicB64:string}|null */
    private static function keys(): ?array
    {
        if (self::$keys !== null) return self::$keys === false ? null : self::$keys;
        if (!self::available()) { self::$keys = false; return null; }
        if (!is_file(self::keyFile())) self::generate();
        $pem = is_file(self::keyFile()) ? @file_get_contents(self::keyFile()) : '';
        $priv = (is_string($pem) && $pem !== '') ? @openssl_pkey_get_private($pem) : false;
        if (!$priv) { self::$keys = false; return null; }
        $det = @openssl_pkey_get_details($priv);
        $pubPem = is_array($det) ? (string) ($det['key'] ?? '') : '';
        $b64 = preg_replace('/-----[^-]+-----|\s+/', '', $pubPem);
        if ($pubPem === '' || !is_string($b64) || $b64 === '') { self::$keys = false; return null; }
        self::$keys = ['private' => $priv, 'publicPem' => $pubPem, 'publicB64' => $b64];
        return self::$keys;
    }

    /** 提供给前端的站点公钥（SPKI DER 的 Base64，Web Crypto importKey('spki') 直接用） */
    public static function publicKeyB64(): ?string
    {
        $k = self::keys();
        return $k ? $k['publicB64'] : null;
    }

    public static function isEncrypted($value): bool
    {
        return is_string($value) && str_starts_with($value, self::PREFIX);
    }

    /** 加密 UTF-8 明文；空串原样返回 ''；失败返回 null */
    public static function encrypt(string $plain): ?string
    {
        if ($plain === '') return '';
        $k = self::keys();
        if (!$k) return null;
        try {
            $aes = random_bytes(32);
            $iv = random_bytes(12);
            $tag = '';
            $ct = openssl_encrypt($plain, 'aes-256-gcm', $aes, OPENSSL_RAW_DATA, $iv, $tag, '', 16);
            if ($ct === false || strlen($tag) !== 16) return null;
            $wrapped = '';
            if (!openssl_public_encrypt($aes, $wrapped, $k['publicPem'], OPENSSL_PKCS1_OAEP_PADDING)) return null;
            $box = [
                'k'  => base64_encode($wrapped),
                'iv' => base64_encode($iv),
                'c'  => base64_encode($ct . $tag),
            ];
            return self::PREFIX . base64_encode((string) json_encode($box));
        } catch (Throwable $e) {
            self::log('encrypt failed: ' . $e->getMessage());
            return null;
        }
    }

    /** 解密；非密文原样返回；失败返回 null */
    public static function decrypt(string $value): ?string
    {
        if (!self::isEncrypted($value)) return $value;
        $k = self::keys();
        if (!$k) return null;
        try {
            $raw = base64_decode(substr($value, strlen(self::PREFIX)), true);
            if (!is_string($raw) || $raw === '') return null;
            $box = json_decode($raw, true);
            if (!is_array($box)) return null;
            $wrapped = base64_decode((string) ($box['k'] ?? ''), true);
            $iv = base64_decode((string) ($box['iv'] ?? ''), true);
            $blob = base64_decode((string) ($box['c'] ?? ''), true);
            if (!is_string($wrapped) || !is_string($iv) || !is_string($blob)) return null;
            if (strlen($iv) !== 12 || strlen($blob) <= 16) return null;
            $aes = '';
            if (!openssl_private_decrypt($wrapped, $aes, $k['private'], OPENSSL_PKCS1_OAEP_PADDING)) return null;
            if (strlen($aes) !== 32) return null;
            $tag = substr($blob, -16);
            $ct = substr($blob, 0, -16);
            $plain = openssl_decrypt($ct, 'aes-256-gcm', $aes, OPENSSL_RAW_DATA, $iv, $tag);
            return $plain === false ? null : $plain;
        } catch (Throwable $e) {
            self::log('decrypt failed: ' . $e->getMessage());
            return null;
        }
    }

    /** 读取用：密文自动解密，失败显示占位文案；非密文（旧数据 / 图片消息的空串）原样返回 */
    public static function decryptOrRaw($value): string
    {
        $v = (string) $value;
        if (!self::isEncrypted($v)) return $v;
        $p = self::decrypt($v);
        if ($p === null) {
            self::log('decrypt failed: 密文损坏或私钥不匹配');
            return self::FAILED_TEXT;
        }
        return $p;
    }

    /**
     * 旧明文私信迁移：把 messages.content 中尚未加密的正文逐条加密（每次请求最多处理 MIGRATE_PER_RUN 条）。
     * 全部处理完后写入 settings.dm.crypto_v1=1，之后每次请求只多一次内存缓存中的设置判断。
     */
    public static function migrateLegacy(): void
    {
        try {
            if (!self::available()) return;
            if (Settings::get('dm.crypto_v1', '') === '1') return;
            if (self::publicKeyB64() === null) return;
            $budget = self::MIGRATE_PER_RUN;
            $drained = false;
            while ($budget > 0) {
                $rows = DB::all(
                    "SELECT id, content FROM messages WHERE content <> '' AND content NOT LIKE 'enc:v1:%' ORDER BY id ASC LIMIT " . self::MIGRATE_BATCH
                );
                if (!$rows) { $drained = true; break; }
                foreach ($rows as $r) {
                    $enc = self::encrypt((string) $r['content']);
                    if ($enc === null) {
                        self::log('migrate legacy failed: encrypt returned null');
                        return;
                    }
                    DB::exec('UPDATE messages SET content = ? WHERE id = ?', [$enc, (int) $r['id']]);
                    $budget--;
                }
                if (count($rows) < self::MIGRATE_BATCH) { $drained = true; break; }
            }
            if ($drained) Settings::put('dm.crypto_v1', '1');
        } catch (Throwable $e) {
            self::log('migrate legacy failed: ' . $e->getMessage());
        }
    }

    private static function log(string $msg): void
    {
        if (function_exists('app_log')) app_log('DmCrypto: ' . $msg);
    }
}

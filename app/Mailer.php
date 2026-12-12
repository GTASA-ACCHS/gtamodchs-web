<?php
/**
 * 极简 SMTP 客户端
 *
 * 虚拟主机通常没有 Composer，也不允许调用外部命令，所以这里直接用 socket 实现：
 * 支持 SSL（465）、STARTTLS（587）、明文（25）三种连接方式，AUTH LOGIN 认证。
 *
 * 只做一件事：发一封 HTML 邮件。够用即可。
 */
class Mailer
{
    private $err = '';
    private $fp = null;
    private $timeout = 15;

    public function lastError(): string
    {
        return $this->err;
    }

    /** 发送一封 HTML 邮件；返回是否成功 */
    public function send(string $to, string $subject, string $html): bool
    {
        $this->err = '';

        $cfg = [
            'host'      => trim((string) Settings::get('smtp.host', '')),
            'port'      => Settings::int('smtp.port', 465),
            'secure'    => strtolower((string) Settings::get('smtp.secure', 'ssl')),
            'user'      => (string) Settings::get('smtp.user', ''),
            'pass'      => (string) Settings::get('smtp.pass', ''),
            'from'      => trim((string) Settings::get('smtp.from', '')),
            'from_name' => (string) Settings::get('smtp.from_name', ''),
        ];

        if ($cfg['host'] === '') return $this->fail('未配置 SMTP 服务器');
        if (!filter_var($to, FILTER_VALIDATE_EMAIL)) return $this->fail('收件邮箱格式不正确');

        $from = $cfg['from'] !== '' ? $cfg['from'] : $cfg['user'];
        if (!filter_var($from, FILTER_VALIDATE_EMAIL)) return $this->fail('发件邮箱未配置或不合法');

        $secure = $cfg['secure'];
        $host   = $cfg['host'];
        $port   = $cfg['port'] > 0 ? $cfg['port'] : ($secure === 'ssl' ? 465 : 587);

        // 建立连接（ssl 直接加密握手，tls 先明文再 STARTTLS）
        $remote = ($secure === 'ssl' ? 'ssl://' : '') . $host . ':' . $port;
        $ctx = stream_context_create([
            'ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'allow_self_signed' => false],
        ]);
        $fp = @stream_socket_client($remote, $errno, $errstr, $this->timeout, STREAM_CLIENT_CONNECT, $ctx);
        if (!$fp) return $this->fail("无法连接 {$host}:{$port} —— {$errstr}（{$errno}）");
        $this->fp = $fp;
        stream_set_timeout($fp, $this->timeout);

        if (!$this->expect(220)) return false;

        $ehloHost = $this->ehloName();
        $this->cmd('EHLO ' . $ehloHost, 250) || $this->cmd('HELO ' . $ehloHost, 250);

        // STARTTLS
        if ($secure === 'tls') {
            if (!$this->cmd('STARTTLS', 220)) return false;
            $ok = @stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT);
            if (!$ok) return $this->fail('STARTTLS 握手失败（服务器可能不支持 TLS）');
            $this->cmd('EHLO ' . $ehloHost, 250);
        }

        // 认证
        if ($cfg['user'] !== '') {
            if (!$this->cmd('AUTH LOGIN', 334)) return false;
            if (!$this->cmd(base64_encode($cfg['user']), 334)) return false;
            if (!$this->cmd(base64_encode($cfg['pass']), 235)) {
                return $this->fail('SMTP 认证失败，请检查账号与授权码（QQ/163 邮箱要用授权码，不是登录密码）');
            }
        }

        // 信封
        if (!$this->cmd('MAIL FROM:<' . $from . '>', 250)) return false;
        if (!$this->cmd('RCPT TO:<' . $to . '>', [250, 251])) return false;
        if (!$this->cmd('DATA', 354)) return false;

        // 正文
        $boundary = 'nb' . bin2hex(random_bytes(8));
        $fromName = $cfg['from_name'] !== '' ? $cfg['from_name'] : (Settings::get('site.name') ?: 'Nebula Hub');
        $encodedName = '=?UTF-8?B?' . base64_encode($fromName) . '?=';
        $encodedSubj = '=?UTF-8?B?' . base64_encode($subject) . '?=';

        $headers = [
            'Date: ' . date('r'),
            'From: ' . $encodedName . ' <' . $from . '>',
            'To: <' . $to . '>',
            'Subject: ' . $encodedSubj,
            'Message-ID: <' . bin2hex(random_bytes(10)) . '@' . $host . '>',
            'MIME-Version: 1.0',
            'Content-Type: text/html; charset=UTF-8',
            'Content-Transfer-Encoding: base64',
        ];

        $body = chunk_split(base64_encode($html), 76, "\r\n");
        $data = implode("\r\n", $headers) . "\r\n\r\n" . $body;

        fwrite($fp, $data . "\r\n.\r\n");
        if (!$this->expect(250)) return false;

        $this->cmd('QUIT', 221);
        fclose($fp);
        $this->fp = null;
        return true;
    }

    /* ---------------- 内部 ---------------- */

    private function ehloName(): string
    {
        $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
        $host = preg_replace('/:\d+$/', '', $host);
        return $host !== '' ? $host : 'localhost';
    }

    private function fail(string $msg): bool
    {
        $this->err = $msg;
        if ($this->fp) {
            @fclose($this->fp);
            $this->fp = null;
        }
        return false;
    }

    /** 发一条命令并检查期望的状态码 */
    private function cmd(string $line, $expect): bool
    {
        fwrite($this->fp, $line . "\r\n");
        return $this->expect($expect);
    }

    /** 读响应，$expect 可以是 int 或数组 */
    private function expect($expect): bool
    {
        $code = 0;
        $text = '';
        // 多行响应以 "250-" 开头，最后一行是 "250 "
        while (($line = fgets($this->fp, 515)) !== false) {
            $text .= $line;
            if (preg_match('/^(\d{3})[ ]/', $line, $m)) {
                $code = (int) $m[1];
                break;
            }
            if (strlen($text) > 8192) break;
        }
        if ($line === false) {
            return $this->fail('SMTP 服务器无响应或连接被断开');
        }

        $wanted = is_array($expect) ? $expect : [$expect];
        if (!in_array($code, $wanted, true)) {
            $clean = trim(preg_replace('/\s+/', ' ', $text));
            return $this->fail('SMTP 返回 ' . $code . '：' . mb_substr($clean, 0, 160, 'UTF-8'));
        }
        return true;
    }
}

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

        $remote = $secret === '' ? null : self::call('action=status');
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

        $secret = (string) Settings::get('deploy.secret', '');
        if ($secret === '') fail('请先生成部署密钥');

        $r = self::call('', 180);
        if ($r === null) fail('无法访问 deploy.php，请检查文件是否存在', 500);

        audit_log('deploy.run', '', ($r['ok'] ?? false) ? '成功' : '失败');
        json_out($r, ($r['ok'] ?? false) ? 200 : 400);
    }

    /** 回滚到某个备份 */
    public static function rollback(array $p): void
    {
        require_admin();

        $secret = (string) Settings::get('deploy.secret', '');
        if ($secret === '') fail('请先生成部署密钥');

        $id = trim((string) inp('id', ''));
        if ($id === '') fail('请选择要回滚到的备份');

        $r = self::call('action=rollback&id=' . urlencode($id), 120);
        if ($r === null) fail('无法访问 deploy.php', 500);

        audit_log('deploy.rollback', $id, ($r['ok'] ?? false) ? '成功' : '失败');
        json_out($r, ($r['ok'] ?? false) ? 200 : 400);
    }

    /** 内部调用 deploy.php（本机请求，带密钥） */
    private static function call(string $query, int $timeout = 20): ?array
    {
        $secret = (string) Settings::get('deploy.secret', '');
        if ($secret === '') return null;

        if (!is_file(ROOT . '/deploy.php')) return null;

        $url = site_base_url() . '/deploy.php?key=' . urlencode($secret);
        if ($query !== '') $url .= '&' . $query;

        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => $timeout,
            CURLOPT_SSL_VERIFYPEER => false,   // 自签证书的站点也能用
            CURLOPT_SSL_VERIFYHOST => 0,
        ]);
        $body = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err  = curl_error($ch);
        curl_close($ch);

        if ($body === false) {
            app_log('deploy call failed: ' . $err);
            return null;
        }

        $data = json_decode((string) $body, true);
        if (!is_array($data)) {
            return ['ok' => false, 'error' => 'deploy.php 返回了非 JSON 内容（HTTP ' . $code . '）'];
        }
        return $data;
    }
}

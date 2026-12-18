<?php
/**
 * 资源订阅：订阅 / 取消 / 我的订阅 / 关闭全部邮件 / 邮件退订页
 */
class SubscriptionController
{
    /** 订阅或修改渠道：POST resources/{id}/subscribe  { site, email } */
    public static function subscribe(array $p): void
    {
        require_installed();
        $u = require_login();
        $rid = (int) ($p['id'] ?? 0);
        $site = inp('site') !== null ? b_inp('site') : true;
        $email = b_inp('email', false);
        $res = ResourceSubscriptions::subscribe((int) $u['id'], $rid, $site, $email);
        json_out([
            'ok'              => true,
            'subscribed'      => true,
            'subscription'    => $res['subscription'],
            'subscriberCount' => $res['subscriberCount'],
        ]);
    }

    /** 取消订阅：DELETE resources/{id}/subscribe */
    public static function unsubscribe(array $p): void
    {
        require_installed();
        $u = require_login();
        $rid = (int) ($p['id'] ?? 0);
        if ($rid <= 0) fail('资源不存在', 404);
        $res = ResourceSubscriptions::unsubscribe((int) $u['id'], $rid);
        json_out([
            'ok'              => true,
            'subscribed'      => false,
            'subscriberCount' => $res['subscriberCount'],
        ]);
    }

    /** 我的订阅列表：GET users/me/subscriptions */
    public static function mine(array $p): void
    {
        require_installed();
        $u = require_login();
        [$page, $size, $offset] = page_params(12, 50);
        $data = ResourceSubscriptions::listForUser((int) $u['id'], $size, $offset);
        $items = [];
        foreach ($data['items'] as $it) {
            $key = (string) ($it['coverImageKey'] ?? '');
            unset($it['coverImageKey']);
            $it['coverImage'] = $key !== ''
                ? (class_exists('UploadController') ? UploadController::imageUrl($key) : $key)
                : '';
            $items[] = $it;
        }
        $total = (int) $data['total'];
        json_out([
            'items'         => $items,
            'total'         => $total,
            'page'          => $page,
            'pageSize'      => $size,
            'pages'         => max(1, (int) ceil($total / $size)),
            'canEmail'      => ResourceSubscriptions::canEmail($u),
            'mailAvailable' => ResourceSubscriptions::mailAvailable(),
        ]);
    }

    /** 关闭全部资源更新邮件：POST users/me/subscriptions/mail-off */
    public static function mailOff(array $p): void
    {
        require_installed();
        $u = require_login();
        $n = ResourceSubscriptions::mailOffAll((int) $u['id']);
        json_out(['ok' => true, 'changed' => $n]);
    }

    /** 邮件退订链接打开后的确认页（GET，避免邮件安全扫描器误触直接退订） */
    public static function unsubscribePage(array $p): void
    {
        require_installed();
        $token = trim((string) ($_GET['token'] ?? ''));
        $info = ResourceSubscriptions::parseUnsubscribeToken($token);
        if (!$info) {
            self::renderPage('退订链接无效', 400,
                '<h1>退订链接无效</h1>'
                . '<p>这个退订链接不完整或已被修改。请回到邮件重新点击，或登录后在个人中心的「订阅」里管理邮件通知。</p>'
                . '<div class="actions"><a href="user.html#subscriptions">管理我的订阅</a></div>');
            return;
        }

        $rid = (int) $info['resourceId'];
        $title = self::resourceTitle($rid);
        $what = $rid > 0
            ? '将关闭《' . e($title !== '' ? $title : '该资源') . '》的更新邮件通知。'
            : '将关闭你全部订阅资源的更新邮件通知。';

        $body = '<h1>' . ($rid > 0 ? '退订该资源的更新邮件？' : '关闭全部资源更新邮件？') . '</h1>'
            . '<p>' . $what . '站内消息订阅会继续保留，你仍能在消息中心收到更新；之后可随时登录个人中心重新开启或取消订阅。</p>'
            . '<form method="post" action="api.php?p=unsubscribe">'
            . '<input type="hidden" name="token" value="' . e($token) . '">'
            . '<div class="actions">'
            . '<button type="submit">确认退订邮件</button>'
            . '<a href="user.html#subscriptions">管理我的订阅</a>'
            . '</div></form>'
            . '<p class="muted">如果不想退订，关闭本页即可。</p>';
        self::renderPage('退订资源更新邮件', 200, $body);
    }

    /** 确认退订（POST 表单，token 已签名） */
    public static function unsubscribeSubmit(array $p): void
    {
        require_installed();
        $token = s_inp('token', 200);
        $info = ResourceSubscriptions::parseUnsubscribeToken($token);
        if (!$info) {
            self::renderPage('退订链接无效', 400,
                '<h1>退订链接无效</h1>'
                . '<p>这个退订链接不完整或已被修改。请回到邮件重新点击，或登录后在个人中心管理邮件通知。</p>'
                . '<div class="actions"><a href="user.html#subscriptions">管理我的订阅</a></div>');
            return;
        }

        $uid = (int) $info['userId'];
        $rid = (int) $info['resourceId'];
        $title = $rid > 0 ? self::resourceTitle($rid) : '';
        ResourceSubscriptions::unsubscribeEmail($uid, $rid);

        if ($rid > 0) {
            $h1 = '已关闭该资源的更新邮件';
            $msg = '《' . e($title !== '' ? $title : '该资源') . '》后续更新不会再发邮件给你；站内消息订阅仍然保留。';
            $extra = '<a href="resource.html?id=' . $rid . '">返回资源页</a>';
        } else {
            $h1 = '已关闭全部资源更新邮件';
            $msg = '你所有订阅的资源更新都不会再发送邮件；站内消息通知仍然保留，可随时在个人中心重新开启。';
            $extra = '';
        }
        self::renderPage('已退订资源更新邮件', 200,
            '<h1>' . $h1 . '</h1>'
            . '<p>' . $msg . '</p>'
            . '<div class="actions"><a href="user.html#subscriptions">管理我的订阅</a>' . $extra . '</div>');
    }

    private static function resourceTitle(int $rid): string
    {
        if ($rid <= 0) return '';
        try {
            $r = DB::one('SELECT title FROM resources WHERE id = ?', [$rid]);
            return $r ? (string) $r['title'] : '';
        } catch (Throwable $e) {
            return '';
        }
    }

    /** 轻量独立页面（退订链接来自邮件，不依赖登录态与前台样式） */
    private static function renderPage(string $title, int $status, string $bodyHtml): void
    {
        http_response_code($status);
        header('Content-Type: text/html; charset=utf-8');
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: no-referrer');
        header('Cache-Control: no-store');
        $site = site_meta();
        $siteName = (string) ($site['name'] ?: 'GTAmod中文组');
        $sn = e($siteName);
        $t = e($title);
        echo '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">'
            . '<meta name="viewport" content="width=device-width, initial-scale=1">'
            . '<meta name="robots" content="noindex"><title>' . $t . ' — ' . $sn . '</title>'
            . '<style>'
            . '*{box-sizing:border-box}'
            . 'body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#f4f5f8;color:#1f2430;'
            . 'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",Arial,sans-serif;line-height:1.7}'
            . '.card{width:100%;max-width:520px;background:#fff;border:1px solid #e6e8ef;border-radius:16px;padding:30px 28px;box-shadow:0 16px 44px rgb(15 23 42 / .08)}'
            . '.kicker{font-size:12.5px;color:#6b7280;margin-bottom:4px}'
            . 'h1{margin:0 0 12px;font-size:22px;line-height:1.4;color:#16181f}'
            . 'p{margin:0 0 12px;font-size:14.5px;color:#4b5563}'
            . '.actions{display:flex;gap:14px;flex-wrap:wrap;align-items:center;margin-top:20px}'
            . 'button{appearance:none;border:1px solid #d94f6d;background:#d94f6d;color:#fff;font:inherit;font-weight:600;font-size:14.5px;padding:10px 20px;border-radius:10px;cursor:pointer}'
            . 'button:hover{background:#bf3f5c}'
            . 'button:focus-visible,a:focus-visible{outline:3px solid #7c5cff;outline-offset:2px}'
            . 'a{color:#b23a55;font-size:14px;text-underline-offset:3px}'
            . '.muted{font-size:12.5px;color:#6b7280;margin-top:18px}'
            . '</style></head><body><main class="card">'
            . '<div class="kicker">' . $sn . ' · 资源更新邮件</div>'
            . $bodyHtml
            . '</main></body></html>';
        exit;
    }
}

<?php
/**
 * 动态站点图标入口
 *
 * 为什么需要它：
 * 静态 HTML 里的 <link rel="icon"> 原本写死 favicon.svg，后台上传的站点图标
 * 要等页面 JS 请求 /api/site/meta 后才由 applyAssets() 替换，
 * 表现为每次打开页面标签图标先闪一下默认图标、再变成站长上传的图标。
 * 这里在服务端直接按后台素材清单输出当前图标，浏览器第一次请求拿到的就是最终图标。
 *
 * 缓存策略：no-cache + ETag（每次都向服务器确认，未变更返回 304），
 * 这样换图标后立即生效，又不会重复传输文件内容。
 */
require __DIR__ . '/app/bootstrap.php';

$file = '';
$ext  = 'svg';
$hash = 'default';

if (empty($GLOBALS['__need_install'])) {
    $mf   = Assets::manifest();
    $item = $mf['favicon'] ?? null;
    if ($item) {
        $candidate = Assets::dir() . '/' . (string) ($item['file'] ?? '');
        if (!empty($item['file']) && is_file($candidate)) {
            $file = $candidate;
            $ext  = strtolower((string) ($item['ext'] ?? pathinfo($candidate, PATHINFO_EXTENSION)));
            $hash = (string) ($item['hash'] ?? md5_file($candidate));
        }
    }
}

// 未上传时回退仓库自带的默认图标
if ($file === '') {
    $file = __DIR__ . '/favicon.svg';
    $ext  = 'svg';
    if (!is_file($file)) {
        http_response_code(404);
        exit;
    }
}

$types = [
    'png'  => 'image/png',
    'svg'  => 'image/svg+xml',
    'webp' => 'image/webp',
    'jpg'  => 'image/jpeg',
    'jpeg' => 'image/jpeg',
    'gif'  => 'image/gif',
    'ico'  => 'image/x-icon',
];
$type = $types[$ext] ?? 'image/png';

$etag = '"' . substr(md5($hash . '|' . $ext), 0, 16) . '"';

header('Content-Type: ' . $type);
header('Cache-Control: no-cache, must-revalidate');
header('ETag: ' . $etag);
header('X-Content-Type-Options: nosniff');

$ifNoneMatch = trim((string) ($_SERVER['HTTP_IF_NONE_MATCH'] ?? ''));
if ($ifNoneMatch !== '' && strpos($ifNoneMatch, $etag) !== false) {
    http_response_code(304);
    exit;
}

header('Content-Length: ' . filesize($file));
readfile($file);
exit;

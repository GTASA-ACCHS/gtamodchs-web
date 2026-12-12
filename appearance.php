<?php
/**
 * 输出外观 CSS
 *
 * 前台用 <link rel="stylesheet" href="appearance.php"> 引入。
 * 之所以不写成静态 css：站长在后台改了配色要立刻生效，不能每次都生成文件。
 */
require __DIR__ . '/app/bootstrap.php';
if (!empty($GLOBALS['__need_install'])) {
    http_response_code(204);
    exit;
}

header('Content-Type: text/css; charset=utf-8');
header('Cache-Control: public, max-age=60');

$cfg = Appearance::get();
echo Appearance::css($cfg);

<?php
/**
 * 首屏主题样式（防黑屏 / 防闪烁）
 *
 * 原来主题 CSS 由 js/theme.js 在接口返回后再动态插入，页面又要等 data-ready
 * 才解除隐藏；这期间 <html> 只有 base.css 的暗色默认令牌 —— 除首页外都没有
 * appearance.php 的暖白覆盖，于是先黑屏一秒多再刷成亮色。
 *
 * 这里在服务端直接把当前启用主题的 theme.css 输出成阻塞样式：
 *   · [data-theme="当前主题"] → :root（不再依赖 JS 打属性）
 *   · [data-theme="当前主题"][data-mode="dark"] → :root[data-mode="dark"]
 *     （auto 模式再补一段 prefers-color-scheme: dark 媒体查询）
 * 选择器特异性保持不变，层级顺序与原先动态插入在 </head> 末尾一致，
 * 所以视觉结果不变，但首帧就是正确主题。
 */
require __DIR__ . '/app/bootstrap.php';
if (!empty($GLOBALS['__need_install'])) {
    http_response_code(204);
    exit;
}

header('Content-Type: text/css; charset=utf-8');
header('Cache-Control: public, max-age=60');

/** 输出主题样式，并追加全局鼠标指针 CSS（Appearance 指针配置） */
function tb_emit(string $css): void
{
    echo $css;
    echo "\n" . Appearance::cursorCss() . "\n";
}

$cur = Theme::current();
$id = (string) ($cur['theme'] ?? '');
$mode = (string) ($cur['mode'] ?? 'auto');

if ($id === '' || $id === 'aurora' || !Theme::valid($id)) {
    // 内置星云主题的令牌就在 css/base.css 里，无需额外首屏样式
    tb_emit("/* theme-boot: built-in theme */\n");
    exit;
}
$file = Theme::dir($id) . '/theme.css';
if (!is_file($file)) {
    tb_emit("/* theme-boot: theme.css not found */\n");
    exit;
}

/** 跳过字符串字面量（含转义），返回结束引号之后的位置 */
function tb_skip_string(string $css, int $i): int
{
    $q = $css[$i];
    $len = strlen($css);
    $i++;
    while ($i < $len) {
        $c = $css[$i];
        if ($c === '\\') { $i += 2; continue; }
        if ($c === $q) return $i + 1;
        $i++;
    }
    return $len;
}

/**
 * 把样式表拆成顶层规则：[prelude, block] 或 [raw]
 * 只处理顶层块，@ 规则原样保留。
 */
function tb_parse_rules(string $css): array
{
    $rules = [];
    $len = strlen($css);
    $i = 0;
    $buf = '';
    while ($i < $len) {
        $ch = $css[$i];
        if ($ch === '/' && $i + 1 < $len && $css[$i + 1] === '*') {
            $end = strpos($css, '*/', $i + 2);
            if ($end === false) { $buf .= substr($css, $i); break; }
            $buf .= substr($css, $i, $end + 2 - $i);
            $i = $end + 2;
            continue;
        }
        if ($ch === '"' || $ch === "'") {
            $j = tb_skip_string($css, $i);
            $buf .= substr($css, $i, $j - $i);
            $i = $j;
            continue;
        }
        if ($ch === '{') {
            $prelude = trim($buf);
            $buf = '';
            $start = $i;
            $depth = 0;
            $j = $i;
            while ($j < $len) {
                $c = $css[$j];
                if ($c === '/' && $j + 1 < $len && $css[$j + 1] === '*') {
                    $end = strpos($css, '*/', $j + 2);
                    if ($end === false) { $j = $len; break; }
                    $j = $end + 2;
                    continue;
                }
                if ($c === '"' || $c === "'") { $j = tb_skip_string($css, $j); continue; }
                if ($c === '{') { $depth++; }
                elseif ($c === '}') {
                    $depth--;
                    if ($depth === 0) { $j++; break; }
                }
                $j++;
            }
            $rules[] = ['prelude' => $prelude, 'block' => substr($css, $start, $j - $start)];
            $i = $j;
            continue;
        }
        if ($ch === '}') { $buf .= $ch; $i++; continue; }
        $buf .= $ch;
        $i++;
    }
    if (trim($buf) !== '') $rules[] = ['raw' => $buf];
    return $rules;
}

/**
 * 重写一批规则的选择器。
 * @param bool $onlyDark 只输出深色规则（用于 auto 的媒体查询副本）
 * @param bool $touched  是否有规则命中
 */
function tb_render_rules(array $rules, string $id, string $darkSel, bool $onlyDark, bool &$touched = false): string
{
    $qId = preg_quote($id, '/');
    // [data-theme="sakura"]
    $themeAttr = '/\[data-theme\s*=\s*(["\']?)' . $qId . '\1\s*\]/';
    // [data-theme="sakura"][data-mode="dark"]（允许中间空白）
    $darkPair = '/\[data-theme\s*=\s*(["\']?)' . $qId . '\1\s*\]\s*\[data-mode\s*=\s*(["\']?)dark\2\s*\]/';

    $out = '';
    foreach ($rules as $r) {
        if (isset($r['raw'])) {
            if (!$onlyDark) $out .= $r['raw'];
            continue;
        }
        $prelude = $r['prelude'];
        $block = $r['block'];

        // 不处理 @ 规则（当前主题包未使用；保留原样避免误改嵌套结构）
        if (str_starts_with(ltrim($prelude), '@')) {
            if (!$onlyDark) $out .= $prelude . $block . "\n";
            continue;
        }

        $hasTheme = preg_match($themeAttr, $prelude) === 1;
        $hasDark = preg_match($darkPair, $prelude) === 1;

        if ($onlyDark) {
            if (!$hasTheme || !$hasDark) continue;
        } elseif (!$hasTheme) {
            $out .= $prelude . $block . "\n";
            continue;
        }

        $touched = true;
        $sel = preg_replace($darkPair, "\x01TB_ROOT\x01", $prelude);
        $sel = preg_replace($themeAttr, ':root', $sel);
        $sel = str_replace("\x01TB_ROOT\x01", $darkSel, $sel);
        $out .= $sel . $block . "\n";
    }
    return $out;
}

$raw = (string) file_get_contents($file);
$rules = tb_parse_rules($raw);

// 正常层：深色只在“明确为深色”时生效；
// 若站长强制 dark，则默认就是深色（除非访客本地选了浅色）。
$normalDark = ($mode === 'dark')
    ? ':root:not([data-mode="light"])'
    : ':root[data-mode="dark"]';

$hit = false;
$out = tb_render_rules($rules, $id, $normalDark, false, $hit);

// auto：未写本地偏好时跟随系统深色。
// 媒体查询副本只针对 :not([data-mode="light"])，不会盖过访客手动选的浅色。
if ($mode === 'auto') {
    $altHit = false;
    $alt = tb_render_rules($rules, $id, ':root:not([data-mode="light"])', true, $altHit);
    if (trim($alt) !== '') {
        $out .= "\n/* auto 模式：跟随系统深色（访客未手动指定明暗时） */\n"
              . "@media (prefers-color-scheme: dark) {\n" . $alt . "}\n";
    }
}

if (!$hit) {
    // 主题包选择器不是 [data-theme="id"] 形式时，保留原样交给 JS 处理
    // （此时回退到原有动态加载路径，不影响功能）
    tb_emit("/* theme-boot: unrecognized selector pattern, fallback to runtime */\n");
    exit;
}

tb_emit($out);

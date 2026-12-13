<?php
/**
 * Nebula Hub · 环境诊断探针（单文件，不依赖项目其他代码）
 *
 * 用途：安装页 404 / 500 / 白屏时，上传本文件到站点根目录，浏览器访问 check.php
 * 安全：只输出环境信息，不显示任何密码；排查完请删除本文件
 */
declare(strict_types=1);

$dir     = __DIR__;
$selfUrl = $_SERVER['REQUEST_URI'] ?? '/check.php';
$rows    = [];

/* ---------- 1. 路径定位：我到底被放在哪 ---------- */
$apiHere       = is_file($dir . '/api.php');
$installHere   = is_file($dir . '/install.php');
$indexHere     = is_file($dir . '/index.html');
$subWithApp    = [];
foreach ((array) glob($dir . '/*', GLOB_ONLYDIR) as $d) {
    if (is_file($d . '/api.php') && is_file($d . '/install.php')) {
        $subWithApp[] = basename($d);
    }
}

$rows[] = [
    'title'  => '本文件所在目录',
    'value'  => (is_file($dir . '/config/config.php') && ($_GET['full'] ?? '') !== '1') ? '已安装 · 路径已隐藏' : $dir,
    'ok'     => true,
    'note'   => is_file($dir . '/config/config.php')
        ? '出于安全考虑，站点装好后不再显示服务器绝对路径；排查目录问题时可在地址后加 ?full=1'
        : '这就是当前 PHP 实际运行的目录',
];
$rows[] = [
    'title'  => '同目录下是否有 install.php',
    'value'  => $installHere ? '有' : '没有',
    'ok'     => $installHere,
    'note'   => $installHere ? '' : '说明 install.php 不在这里 —— 地址层级不对',
];
$rows[] = [
    'title'  => '同目录下是否有 api.php / index.html',
    'value'  => ($apiHere ? 'api.php 正常 ' : 'api.php 缺失 ') . ($indexHere ? 'index.html 正常' : 'index.html 缺失'),
    'ok'     => $apiHere && $indexHere,
    'note'   => '',
];

if (!$installHere && $subWithApp) {
    $rows[] = [
        'title'  => '注意：发现程序在子目录里',
        'value'  => implode('、', $subWithApp),
        'ok'     => false,
        'note'   => '正确地址应为：' . rtrim(dirname($selfUrl), '/\\') . '/' . $subWithApp[0] . '/install.php',
    ];
}

/* ---------- 2. PHP 运行环境 ---------- */
$ver  = PHP_VERSION;
$rows[] = [
    'title'  => 'PHP 版本',
    'value'  => $ver . '（' . PHP_SAPI . '）',
    'ok'     => version_compare($ver, '7.4', '>='),
    'note'   => version_compare($ver, '7.4', '>=') ? '' : '需要 PHP 7.4 及以上，推荐 8.1/8.2',
];

// 本程序实际只用这三个；fileinfo 未使用，缺失不影响任何功能
$need = ['pdo', 'mbstring', 'json'];
$miss = [];
foreach ($need as $e) {
    if (!extension_loaded($e)) $miss[] = $e;
}
$rows[] = [
    'title'  => '必需扩展（pdo / mbstring / json）',
    'value'  => $miss ? '缺少：' . implode('、', $miss) : '全部已开启',
    'ok'     => !$miss,
    'note'   => $miss ? '在面板「PHP 设置 → 安装扩展」里勾选后重启 PHP' : '',
];
if (!extension_loaded('fileinfo')) {
    $rows[] = [
        'title'  => 'fileinfo 扩展（可选）',
        'value'  => '未开启 —— 不影响运行',
        'ok'     => true,
        'note'   => '本程序不使用 fileinfo，图片校验走 getimagesize，可以忽略',
    ];
}

$drivers = [];
if (extension_loaded('pdo_mysql'))  $drivers[] = 'MySQL';
if (extension_loaded('pdo_sqlite')) $drivers[] = 'SQLite';
$rows[] = [
    'title'  => 'PDO 数据库驱动',
    'value'  => $drivers ? implode(' / ', $drivers) : '一个都没有',
    'ok'     => (bool) $drivers,
    'note'   => in_array('MySQL', $drivers, true) ? '' : '虚拟主机请确认已开启 pdo_mysql',
];

/* ---------- 3. 目录权限 ---------- */
foreach (['config' => '配置写入', 'storage' => '数据库与日志', 'uploads' => '文件上传'] as $sub => $why) {
    $p = $dir . '/' . $sub;
    $exists = is_dir($p);
    $writable = $exists && is_writable($p);
    $rows[] = [
        'title'  => '目录可写：' . $sub . '/（' . $why . '）',
        'value'  => !$exists ? '目录不存在' : ($writable ? '可写' : '不可写'),
        'ok'     => $writable,
        'note'   => $writable ? '' : '在面板文件管理里把权限设为 755，属主设为运行用户',
    ];
}

/* ---------- 4. 关键文件 ---------- */
$files = [
    'app/bootstrap.php'          => '程序引导',
    'app/Database.php'           => '数据层',
    'app/Theme.php'              => '主题系统',
    'app/Assets.php'             => '素材槽',
    'app/schema.mysql.sql'       => 'MySQL 建表脚本',
    'js/api.js'                  => '前端接口层',
    'js/ui.js'                   => '前端布局',
    'js/theme.js'                => '主题引擎',
    'css/base.css'               => '样式',
    'themes/aurora/theme.json'   => '内置主题',
    'themes/sakura/theme.css'    => '默认主题样式',
];
$missing = [];
foreach ($files as $f => $why) {
    if (!is_file($dir . '/' . $f)) $missing[] = $f;
}
$rows[] = [
    'title'  => '关键文件完整性（抽查 ' . count($files) . ' 个）',
    'value'  => $missing ? '缺少 ' . count($missing) . ' 个' : '完整',
    'ok'     => !$missing,
    'note'   => $missing ? '缺少：' . implode('、', $missing) . '（覆盖升级时最容易漏掉 v1.1 新增的 js/theme.js 与 themes/ 目录）' : '',
];

/* ---------- 4.1 当前主题是否可用 ---------- */
$themeFile = $dir . '/storage/theme.json';
$themeId = 'sakura';
$themeMode = 'auto';
if (is_file($themeFile)) {
    $t = json_decode((string) @file_get_contents($themeFile), true);
    if (is_array($t)) {
        $themeId = (string) ($t['theme'] ?? 'sakura');
        $themeMode = (string) ($t['mode'] ?? 'auto');
    }
}
$themeOk = is_file($dir . '/themes/' . $themeId . '/theme.css') || $themeId === 'aurora';
$rows[] = [
    'title'  => '当前启用的主题',
    'value'  => $themeId . '（' . $themeMode . '）' . ($themeOk ? '' : ' — 样式文件缺失'),
    'ok'     => $themeOk,
    'note'   => $themeOk
        ? '切换主题在 后台 → 外观'
        : 'themes/' . $themeId . '/theme.css 不存在，页面会缺少样式。把 themes/ 目录补传，或在后台切回「星云暗夜」',
];

/* ---------- 4.2 前端脚本能否加载 ---------- */
$jsProbe = $dir . '/js/theme.js';
$rows[] = [
    'title'  => '主题引擎 js/theme.js',
    'value'  => is_file($jsProbe) ? '存在' : '缺失',
    'ok'     => is_file($jsProbe),
    'note'   => is_file($jsProbe)
        ? ''
        : 'v1.1 新增文件。缺失时（v1.1.2 之前）会导致整站空白 —— 因为所有页面都依赖 js/ui.js，而它引用了主题模块。升级到 v1.1.3 后即便缺失也只是主题不生效',
];

/* ---------- 5. 安装状态 ---------- */
$cfgFile = $dir . '/config/config.php';
$installed = is_file($cfgFile);
$rows[] = [
    'title'  => '安装状态',
    'value'  => $installed ? '已安装（config/config.php 存在）' : '未安装（可以进入安装向导）',
    'ok'     => true,
    'note'   => $installed ? '若要重装：删除 config/config.php 后刷新 install.php' : '',
];

/* ---------- 6. 运行限制 ---------- */
$rows[] = [
    'title'  => '上传限制 upload_max_filesize / post_max_size',
    'value'  => ini_get('upload_max_filesize') . ' / ' . ini_get('post_max_size'),
    'ok'     => true,
    'note'   => '资源文件超过此值会上传失败，可在 PHP 设置里调大，或改用网盘外链',
];
$rows[] = [
    'title'  => '最大执行时间 / 内存',
    'value'  => ini_get('max_execution_time') . 's / ' . ini_get('memory_limit'),
    'ok'     => (int) ini_get('max_execution_time') >= 30,
    'note'   => '安装导入演示数据需要 30s 以上',
];
$ob = ini_get('open_basedir');
$rows[] = [
    'title'  => 'open_basedir 限制',
    'value'  => $ob ? $ob : '未限制',
    'ok'     => !$ob || strpos($ob, $dir) !== false || strpos($dir, rtrim(explode(':', $ob)[0], '/')) === 0,
    'note'   => $ob ? '若上面有目录不可写，很可能是它导致的' : '',
];

/* ---------- 7. 请求链路 ---------- */
$rows[] = [
    'title'  => '当前请求 URI',
    'value'  => $selfUrl,
    'ok'     => true,
    'note'   => '',
];
$rows[] = [
    'title'  => '服务器软件',
    'value'  => $_SERVER['SERVER_SOFTWARE'] ?? '未知',
    'ok'     => true,
    'note'   => '',
];
$rows[] = [
    'title'  => '文档根目录 DOCUMENT_ROOT',
    'value'  => $_SERVER['DOCUMENT_ROOT'] ?? '未知',
    'ok'     => true,
    'note'   => '站点「网站目录」应指向这里',
];

/* ---------- 版本与缓存 ---------- */
$verFile = $dir . '/app/bootstrap.php';
$ver = '未知';
if (is_file($verFile)) {
    if (preg_match("/define\\('APP_VERSION',\\s*'([^']+)'\\)/", (string) @file_get_contents($verFile), $m)) {
        $ver = $m[1];
    }
}
$rows[] = [
    'title'  => '程序版本 app/bootstrap.php',
    'value'  => $ver,
    'ok'     => true,
    'note'   => '覆盖升级后请核对这里的版本号，与压缩包一致说明文件已更新',
];

/* ---------- 结论 ---------- */
$fails = array_filter($rows, static fn($r) => !$r['ok']);
$verdict = '';
if (!$installHere && $subWithApp) {
    $verdict = '问题找到了：程序被多套了一层目录。请在浏览器访问 '
        . rtrim(dirname($selfUrl), '/\\') . '/' . $subWithApp[0] . '/install.php'
        . '，或把子目录里的全部文件移动到站点根目录。';
} elseif ($missing) {
    $verdict = '关键文件缺失，说明上传没有完整完成。缺 js/theme.js 或 themes/ 会让前台空白，'
        . '请把新版本的 js/ 与 themes/ 目录整体补传。';
} elseif (!$themeOk) {
    $verdict = '主题样式文件缺失（themes/' . $themeId . '/theme.css）。页面会没有样式，'
        . '请补传 themes/ 目录，或在后台「外观」里切回内置主题。';
} elseif (count($fails) === 0) {
    $verdict = '环境一切正常。如果你访问 install.php 仍是 404，说明请求没有到达 PHP —— '
        . '几乎可以确定是「站点没启用 PHP（选了纯静态）」或「旧的反向代理还开着」。请看下方说明。';
} else {
    $verdict = '发现 ' . count($fails) . ' 项异常，按红色项处理后重试。';
}
?>
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>环境诊断 — Nebula Hub</title>
<style>
  :root { --bg:#0b0d14; --surface:#141822; --border:#242a38; --text:#e6e9f0; --muted:#8b93a6;
          --ok:#34d399; --bad:#fb7185; --warn:#fbbf24; --brand:#a78bfa; }
  * { box-sizing: border-box; }
  body { margin:0; padding:32px 16px 64px; background:var(--bg); color:var(--text);
         font:14px/1.6 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif; }
  .wrap { max-width: 900px; margin: 0 auto; }
  h1 { font-size: 20px; margin: 0 0 4px; letter-spacing: -.02em; }
  .sub { color: var(--muted); font-size: 13px; margin-bottom: 22px; }
  .verdict { padding: 14px 16px; border-radius: 10px; margin-bottom: 22px; font-size: 13.5px;
             border: 1px solid rgba(167,139,250,.35); background: rgba(167,139,250,.1); line-height: 1.7; }
  table { width:100%; border-collapse: collapse; background: var(--surface);
          border:1px solid var(--border); border-radius: 10px; overflow: hidden; }
  th, td { padding: 10px 14px; text-align: left; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { font-size: 11.5px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); font-weight: 600; }
  tr:last-child td { border-bottom: none; }
  td.k { width: 42%; color: var(--muted); }
  td.v { font-family: ui-monospace, Consolas, monospace; font-size: 12.5px; word-break: break-all; }
  .dot { display:inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 8px; vertical-align: 1px; }
  .ok  .dot { background: var(--ok); }  .ok  td.k { color: var(--text); }
  .bad .dot { background: var(--bad); } .bad td.k { color: var(--bad); font-weight: 600; }
  .note { color: var(--muted); font-size: 12px; margin-top: 3px; font-family: inherit; }
  .hint { margin-top: 26px; padding: 16px 18px; border-radius: 10px; background: var(--surface);
          border: 1px solid var(--border); font-size: 13px; color: #c3cad8; line-height: 1.8; }
  .hint b { color: var(--text); }
  code { font-family: ui-monospace, Consolas, monospace; background: rgba(255,255,255,.07);
         padding: 1px 5px; border-radius: 4px; font-size: 12px; }
  .warn { margin-top: 18px; font-size: 12px; color: var(--warn); }
</style>
</head>
<body>
<div class="wrap">
  <h1>Nebula Hub · 环境诊断</h1>
  <div class="sub">本页只读，不修改任何文件。排查完成后请删除 check.php。</div>

  <div class="verdict"><?= htmlspecialchars($verdict, ENT_QUOTES) ?></div>

  <table>
    <tr><th>检测项</th><th>结果</th></tr>
    <?php foreach ($rows as $r): ?>
    <tr class="<?= $r['ok'] ? 'ok' : 'bad' ?>">
      <td class="k"><span class="dot"></span><?= htmlspecialchars($r['title'], ENT_QUOTES) ?></td>
      <td class="v">
        <?= htmlspecialchars((string) $r['value'], ENT_QUOTES) ?>
        <?php if (!empty($r['note'])): ?><div class="note"><?= htmlspecialchars($r['note'], ENT_QUOTES) ?></div><?php endif; ?>
      </td>
    </tr>
    <?php endforeach; ?>
  </table>

  <div class="hint" style="margin-bottom:26px">
    <b>前端运行时自检</b>
    <span class="text-3" style="font-size:12px">（这一项能直接定位"页面空白"的原因）</span>
    <div id="rt-list" style="margin-top:10px;font-family:ui-monospace,Consolas,monospace;font-size:12px;line-height:1.9;color:#8b93a6">
      检测中…
    </div>
  </div>

  <div class="hint">
    <b>如果上面全是绿色的，但 install.php 打不开，按这个顺序查：</b><br>
    1. <b>站点没启用 PHP</b>：宝塔建站时 PHP 版本选了「纯静态」→ <code>.php</code> 文件不会被解析，Nginx 找不到静态文件就回 404。
       改法：网站设置 → PHP 版本 → 选 8.1 或 8.2（会重建配置）。<br>
    2. <b>旧的反向代理还在</b>：之前部署过 Node 版的话，Nginx 里还有 <code>proxy_pass http://127.0.0.1:3000</code>，
       所有请求都被转给 Node，Node 自然说 404。改法：网站设置 → 反向代理 → 删除该条。<br>
    3. <b>网站目录指错</b>：对比上面的「本文件所在目录」与「站点网站目录」，两者应一致（站点已装好时路径默认隐藏，可在地址后加 <code>?full=1</code> 查看）。<br>
    4. <b>伪静态规则冲突</b>：宝塔「伪静态」里若选过 thinkphp/laravel 等规则，会改写所有请求，先清空再试。
  </div>

  <div class="warn">排查完成后请立即删除 check.php，避免暴露服务器环境信息。</div>
</div>
<script>
(function () {
  const rows = [];
  const host = document.getElementById('rt-list');
  function render() {
    host.innerHTML = rows.map((r) =>
      '<div style="padding:2px 0">'
      + '<span style="color:' + (r.ok ? '#34d399' : '#fb7185') + '">' + (r.ok ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>' : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>') + '</span> '
      + '<span style="color:#e6e9f0">' + r.name + '</span> '
      + '<span style="color:#8b93a6">' + r.detail + '</span>'
      + '</div>'
    ).join('');
  }
  function add(name, ok, detail) { rows.push({ name, ok, detail: detail || '' }); render(); }
  const esc = (s) => String(s).replace(/[<>&]/g, '').slice(0, 110);

  (async function () {
    // 1) 静态资源 MIME —— ES module 要求 application/javascript 或 text/javascript
    for (const f of ['js/api.js', 'js/ui.js', 'js/theme.js']) {
      try {
        const res = await fetch(f + '?probe=' + Date.now(), { cache: 'no-store' });
        const ct = res.headers.get('content-type') || '(未返回)';
        const cc = res.headers.get('cache-control') || '(未设置)';
        const isJs = /javascript|ecmascript/i.test(ct);
        add(f + ' MIME', isJs, ct + (isJs ? '' : ' ← 必须是 javascript 类型，否则模块无法执行') + ' · 缓存: ' + cc);
      } catch (e) {
        add(f + ' MIME', false, e.message);
      }
    }

    // 2) 真正尝试 import 一次（浏览器层面的最终判定）
    try {
      await import('./js/ui.js?probe=' + Date.now());
      add('js/ui.js 模块可执行', true, '');
    } catch (e) {
      add('js/ui.js 模块可执行', false, esc(e.message));
    }

    // 3) 接口连通性
    for (const p of ['site/meta', 'auth/me', 'site/overview']) {
      try {
        const res = await fetch('api.php?p=' + p, { credentials: 'same-origin', cache: 'no-store' });
        const txt = await res.text();
        add('接口 ' + p, res.ok, res.status + ' ' + esc(txt));
      } catch (e) {
        add('接口 ' + p, false, esc(e.message));
      }
    }

    // 4) 主题样式是否可取
    try {
      const t = await fetch('storage/theme.json', { cache: 'no-store' });
      add('storage/theme.json', t.ok, t.ok ? '可读' : '读取失败（不影响运行）');
    } catch (e) { add('storage/theme.json', false, esc(e.message)); }
  })();
})();
</script>
</body>
</html>

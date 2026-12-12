<?php
/**
 * 数据抢救扫描（临时工具，用完请删除）
 *
 * 用途：站点装坏了、数据库找不到时，先看清楚服务器上还剩下什么。
 * 只读不写，不会修改任何文件。
 *
 * 访问：你的域名/salvage.php
 * 安全：站点正常时要求管理员登录；站点未安装（无法登录）时允许直接运行。
 */
declare(strict_types=1);

$ROOT = __DIR__;
// config/config.php 开头有「未定义 ROOT 就 404」的守卫，独立脚本必须先定义
if (!defined('ROOT')) define('ROOT', $ROOT);

/* ---------- 权限 ---------- */
$installed = is_file($ROOT . '/config/config.php');
$isAdmin = false;

if ($installed) {
    // 站点正常：必须管理员登录后才能看。
    // 本站的会话名是 nebula_sid，不是默认的 PHPSESSID —— 直接 session_start()
    // 会读错会话，表现为"刚登录却被要求登录"。
    session_name('nebula_sid');
    session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax']);
    session_start();
    $uid = (int) ($_SESSION['uid'] ?? 0);
    if ($uid > 0) {
        try {
            $cfg = require $ROOT . '/config/config.php';
            $db = $cfg['db'] ?? [];
            if (($db['driver'] ?? 'sqlite') === 'sqlite') {
                $pdo = new PDO('sqlite:' . ($db['path'] ?? $ROOT . '/storage/nebula.db'));
            } else {
                $pdo = new PDO(
                    sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
                        $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306), $db['name'] ?? ''),
                    $db['user'] ?? '', $db['pass'] ?? ''
                );
            }
            $st = $pdo->prepare('SELECT role FROM users WHERE id = ?');
            $st->execute([$uid]);
            $isAdmin = ($st->fetchColumn() === 'admin');
        } catch (Throwable $e) {}
    }
    if (!$isAdmin) {
        http_response_code(403);
        exit('<div style="font:14px/1.8 system-ui;padding:40px">需要管理员登录后访问。<a href="login.html">去登录</a></div>');
    }
}

/* ---------- 扫描 ---------- */
$found = [];
$dirs = [];

function scan_dir(string $base, string $label, int $depth = 2): array
{
    $hits = [];
    if (!is_dir($base)) return $hits;

    $it = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($base, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::SELF_FIRST
    );
    $it->setMaxDepth($depth);

    foreach ($it as $f) {
        if (!$f->isFile()) continue;
        $name = strtolower($f->getFilename());
        $ext = pathinfo($name, PATHINFO_EXTENSION);

        // 数据库文件、SQL 导出、可能的备份包
        $isDb = in_array($ext, ['db', 'sqlite', 'sqlite3', 'db3', 's3db'], true);
        $isSql = in_array($ext, ['sql'], true);
        $isBak = preg_match('/\.(bak|backup|old|orig)$/', $name) === 1
              || preg_match('/backup/i', $name) === 1;

        if (!$isDb && !$isSql && !$isBak) continue;

        $hits[] = [
            'where' => $label,
            'path'  => str_replace('\\', '/', substr($f->getPathname(), strlen($base))),
            'full'  => str_replace('\\', '/', $f->getPathname()),
            'size'  => $f->getSize(),
            'time'  => date('Y-m-d H:i:s', $f->getMTime()),
            'kind'  => $isDb ? 'db' : ($isSql ? 'sql' : 'bak'),
        ];
    }
    return $hits;
}

// 1) 站点目录
$found = array_merge($found, scan_dir($ROOT, '站点目录', 3));

// 2) 站点上一级（有些主机把站点放在 public_html 里，备份在旁边）
$parent = dirname($ROOT);
if ($parent !== $ROOT && is_dir($parent)) {
    $found = array_merge($found, scan_dir($parent, '上级目录', 1));
}

// 去重
$seen = [];
$uniq = [];
foreach ($found as $f) {
    if (isset($seen[$f['full']])) continue;
    $seen[$f['full']] = true;
    $uniq[] = $f;
}
$found = $uniq;
usort($found, static fn($a, $b) => $b['size'] <=> $a['size']);

/* ---------- 检查每个 db 是否可用 ---------- */
function inspect_db(string $path): array
{
    try {
        $pdo = new PDO('sqlite:' . $path);
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $tables = [];
        foreach ($pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'") as $r) {
            $tables[] = $r['name'];
        }
        $users = 0;
        $resources = 0;
        $topics = 0;
        try { $users = (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn(); } catch (Throwable $e) {}
        try { $resources = (int) $pdo->query('SELECT COUNT(*) FROM resources')->fetchColumn(); } catch (Throwable $e) {}
        try { $topics = (int) $pdo->query('SELECT COUNT(*) FROM topics')->fetchColumn(); } catch (Throwable $e) {}
        return ['ok' => true, 'tables' => count($tables), 'users' => $users, 'resources' => $resources, 'topics' => $topics];
    } catch (Throwable $e) {
        return ['ok' => false, 'error' => $e->getMessage()];
    }
}

/* ---------- 输出 ---------- */
header('Content-Type: text/html; charset=utf-8');
$fmt = static fn($n) => $n > 1048576 ? round($n / 1048576, 2) . ' MB' : round($n / 1024, 1) . ' KB';
?>
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>数据抢救扫描</title>
<style>
  body { font: 14px/1.8 system-ui, -apple-system, "Segoe UI", sans-serif; color: #2b2630; background: #fbfaf9; margin: 0; padding: 36px 20px; }
  .wrap { max-width: 900px; margin: 0 auto; }
  h1 { font-size: 21px; margin: 0 0 6px; }
  .sub { color: #7c7483; font-size: 13px; margin-bottom: 24px; }
  .card { background: #fff; border: 1px solid #e7e2e1; border-radius: 14px; padding: 22px; margin-bottom: 18px; }
  h2 { font-size: 15px; margin: 0 0 14px; display: flex; align-items: center; gap: 8px; }
  h2::before { content: ""; width: 3px; height: 14px; background: #d94f6d; border-radius: 2px; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid #efe9e8; vertical-align: top; }
  th { background: #f6f3f3; font-size: 11.5px; font-weight: 600; }
  td.mono { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11.5px; word-break: break-all; color: #4a4452; }
  .tag { display: inline-block; padding: 1px 7px; border-radius: 5px; font-size: 11px; }
  .tag.db { background: #e8f4ff; color: #1565c0; }
  .tag.sql { background: #fff3e0; color: #b26a00; }
  .tag.bak { background: #f0f0f0; color: #555; }
  .ok { color: #1c6b33; }
  .bad { color: #a32336; }
  .empty { padding: 20px; text-align: center; color: #8c8494; font-size: 13px; background: #faf8f8; border-radius: 10px; }
  .note { font-size: 12.5px; line-height: 1.9; color: #5c5566; }
  code { background: #f4f1f0; padding: 2px 6px; border-radius: 4px; font-size: 12px; }
  .warn { background: #fff7ed; border: 1px solid #fed7aa; color: #9a3412; padding: 12px 14px; border-radius: 10px; font-size: 12.5px; margin-bottom: 18px; }
</style>
</head>
<body>
<div class="wrap">
  <h1>数据抢救扫描</h1>
  <div class="sub">只读扫描，不会修改任何东西。把这一页截图发出来即可。</div>

  <?php if (!$installed): ?>
    <div class="warn">
      当前 <code>config/config.php</code> 不存在，说明站点处于「未安装」状态。
      <?php if (!$found): ?>
        下面的扫描没有找到任何数据库文件。
      <?php endif; ?>
    </div>
  <?php endif; ?>

  <div class="card">
    <h2>1. 找到的数据库 / 备份文件（<?= count($found) ?> 个）</h2>
    <?php if (!$found): ?>
      <div class="empty">
        站点目录与上级目录里都没有找到 <code>.db</code> / <code>.sql</code> / 备份包。<br>
        这种情况数据大概率已经随文件一起被删掉了，只能靠主机面板的自动备份或你之前下载的备份包恢复。
      </div>
    <?php else: ?>
      <table>
        <tr><th style="width:52px">类型</th><th>位置</th><th style="width:88px">大小</th><th style="width:140px">修改时间</th><th>内容</th></tr>
        <?php foreach ($found as $f):
          $info = $f['kind'] === 'db' ? inspect_db($f['full']) : null;
        ?>
        <tr>
          <td><span class="tag <?= $f['kind'] ?>"><?= strtoupper($f['kind']) ?></span></td>
          <td class="mono"><?= htmlspecialchars($f['where'] . ' → ' . $f['path']) ?></td>
          <td><?= $fmt($f['size']) ?></td>
          <td class="mono"><?= htmlspecialchars($f['time']) ?></td>
          <td>
            <?php if ($info === null): ?>
              <span style="color:#8c8494">—</span>
            <?php elseif (!$info['ok']): ?>
              <span class="bad">打不开：<?= htmlspecialchars(mb_substr($info['error'], 0, 40)) ?></span>
            <?php else: ?>
              <span class="<?= $info['users'] > 0 ? 'ok' : 'bad' ?>">
                <?= $info['tables'] ?> 张表 ·
                用户 <b><?= $info['users'] ?></b> ·
                资源 <b><?= $info['resources'] ?></b> ·
                帖子 <b><?= $info['topics'] ?></b>
              </span>
            <?php endif; ?>
          </td>
        </tr>
        <?php endforeach; ?>
      </table>
      <div class="note" style="margin-top:14px">
        <b>用户数大于 0 的那个文件就是你要找的数据库。</b> 把它改名成 <code>nebula.db</code> 放进 <code>storage/</code> 目录，再访问 <code>check.php</code> 确认能连上。
      </div>
    <?php endif; ?>
  </div>

  <div class="card">
    <h2>2. 当前环境</h2>
    <table>
      <tr><th style="width:160px">项目</th><th>值</th></tr>
      <tr><td>站点根目录</td><td class="mono"><?= htmlspecialchars($ROOT) ?></td></tr>
      <tr><td>config/config.php</td><td><?= $installed ? '<span class="ok">存在</span>' : '<span class="bad">不存在</span>' ?></td></tr>
      <tr><td>storage/ 目录</td><td><?= is_dir($ROOT . '/storage') ? '<span class="ok">存在</span>' : '<span class="bad">不存在</span>' ?></td></tr>
      <tr><td>storage/nebula.db</td>
        <td><?php
          $dbp = $ROOT . '/storage/nebula.db';
          echo is_file($dbp) ? '<span class="ok">存在（' . $fmt(filesize($dbp)) . '）</span>' : '<span class="bad">不存在</span>';
        ?></td></tr>
      <tr><td>uploads/ 上传文件</td>
        <td><?php
          $n = 0;
          if (is_dir($ROOT . '/uploads')) {
            foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($ROOT . '/uploads', FilesystemIterator::SKIP_DOTS)) as $f) {
              if ($f->isFile()) $n++;
            }
          }
          echo $n > 0 ? '<span class="ok">' . $n . ' 个文件</span>' : '<span class="bad">空</span>';
        ?></td></tr>
      <tr><td>MySQL 相关信息</td>
        <td><?= $installed ? '见 config/config.php' : '<span class="bad">配置文件不存在；如果原来用的是 MySQL，数据仍在数据库服务器上，</span>' ?></td></tr>
    </table>
    <?php if (!$installed): ?>
      <div class="note" style="margin-top:12px">
        如果原来用的是 <b>MySQL</b>：数据还在数据库里，只要在主机面板新建一个 <code>config/config.php</code>，填对数据库名、账号、密码，
        或重新跑一次安装向导并<b>选择「已有数据库」</b>，数据就能接回来。
      </div>
    <?php endif; ?>
  </div>

  <div class="card">
    <h2>3. 接下来怎么办</h2>
    <div class="note">
      <b>① 找到可用的 .db（用户数 &gt; 0）</b><br>
      改名为 <code>nebula.db</code> 放到 <code>storage/</code>，打开 <code>check.php</code> 确认数据库正常，然后登录。
      <br><br>
      <b>② 一个都没找到</b><br>
      按这个顺序找：主机面板的「备份 / 快照 / 自动备份」→ 你之前下载过的备份 zip（文件名像 <code>nebula-backup-20261212-2145.zip</code>）→ 联系主机商问有没有站点快照。
      <br><br>
      <b>③ 找到备份 zip</b><br>
      里面有两个东西：<code>database.sql</code>（数据库）和 <code>uploads/</code>（上传文件）。
      database.sql 导入方法：如果是 SQLite 站点，把 <code>.sql</code> 内容导进去需要转换，把文件发我，我给你转好。
    </div>
  </div>

  <div class="note" style="text-align:center;margin-top:24px;color:#a098aa">
    用完请删除 <code>salvage.php</code> 与 <code>check.php</code>
  </div>
</div>
</body>
</html>

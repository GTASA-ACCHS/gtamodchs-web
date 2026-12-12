<?php
/**
 * 清空演示数据（上线前用）
 *
 * 访问方式：管理员登录后打开本文件
 *   第一次打开 → 显示确认页，列出将要删除的内容
 *   点确认（带 ?confirm=RESET）→ 执行
 *
 * 会删：所有非管理员账号、全部资源/帖子/回复/评论/收藏/下载记录/积分流水/通知
 * 保留：管理员账号、站点设置、分类与板块、公告、主题配置
 */
require __DIR__ . '/app/bootstrap.php';

if (!empty($GLOBALS['__need_install'])) {
    http_response_code(503);
    exit('站点尚未安装');
}

// 必须管理员本人操作
$me = current_user();
if (!$me || ($me['role'] ?? '') !== 'admin') {
    http_response_code(403);
    header('Content-Type: text/html; charset=utf-8');
    exit('<div style="font:14px/1.8 system-ui;padding:40px;max-width:560px;margin:0 auto">'
        . '<h2 style="margin-bottom:12px">需要管理员登录</h2>'
        . '<p style="color:#666">这个脚本会删除全部内容数据，只允许管理员访问。请先 <a href="login.html">登录</a> 后再打开。</p>'
        . '</div>');
}

$counts = [];
foreach ([
    'users'      => "SELECT COUNT(*) FROM users WHERE role <> 'admin'",
    'resources'  => 'SELECT COUNT(*) FROM resources',
    'topics'     => 'SELECT COUNT(*) FROM topics',
    'replies'    => 'SELECT COUNT(*) FROM replies',
    'comments'   => 'SELECT COUNT(*) FROM resource_comments',
    'downloads'  => 'SELECT COUNT(*) FROM downloads',
] as $label => $sql) {
    try { $counts[$label] = (int) DB::val($sql); } catch (Throwable $e) { $counts[$label] = 0; }
}

$done = false;
if (($_GET['confirm'] ?? '') === 'RESET') {
    DB::begin();
    try {
        DB::exec('DELETE FROM resource_comments');
        DB::exec('DELETE FROM downloads');
        DB::exec('DELETE FROM favorites');
        DB::exec('DELETE FROM likes');
        DB::exec('DELETE FROM replies');
        DB::exec('DELETE FROM topics');
        DB::exec('DELETE FROM resources');
        DB::exec('DELETE FROM notifications');
        DB::exec('DELETE FROM point_logs');
        DB::exec('DELETE FROM checkins');
        DB::exec('DELETE FROM admin_logs');
        DB::exec('DELETE FROM password_resets');
        DB::exec("DELETE FROM users WHERE role <> 'admin'");
        DB::exec('UPDATE resource_categories SET resource_count = 0');
        DB::exec('UPDATE boards SET topic_count = 0, post_count = 0');
        DB::exec('UPDATE users SET resource_count = 0, topic_count = 0, reply_count = 0');
        DB::commit();
        $done = true;
    } catch (Throwable $e) {
        DB::rollback();
        $err = $e->getMessage();
    }

    // 顺手清掉演示资源文件
    foreach (glob(__DIR__ . '/uploads/demo/*') ?: [] as $f) {
        if (is_file($f)) @unlink($f);
    }
    @rmdir(__DIR__ . '/uploads/demo');
}

header('Content-Type: text/html; charset=utf-8');
?>
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>清空演示数据</title>
<style>
  :root { color-scheme: light; }
  body { font: 14px/1.8 system-ui, -apple-system, "Segoe UI", sans-serif; color: #2b2630; background: #fbfaf9; margin: 0; padding: 40px 20px; }
  .card { max-width: 620px; margin: 0 auto; background: #fff; border: 1px solid #e7e2e1; border-radius: 14px; padding: 28px; }
  h1 { font-size: 20px; margin: 0 0 6px; }
  .sub { color: #7c7483; font-size: 13px; margin-bottom: 22px; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0 22px; font-size: 13px; }
  th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid #efe9e8; }
  th { background: #f6f3f3; font-weight: 600; font-size: 12px; }
  td.n { text-align: right; font-variant-numeric: tabular-nums; }
  .warn { background: #fff4f4; border: 1px solid #f3c6cb; color: #a32336; padding: 12px 14px; border-radius: 9px; font-size: 13px; margin-bottom: 18px; }
  .ok { background: #f1fbf3; border: 1px solid #b7e4c2; color: #1c6b33; padding: 12px 14px; border-radius: 9px; font-size: 13px; margin-bottom: 18px; }
  .btn { display: inline-block; padding: 10px 20px; border-radius: 9px; text-decoration: none; font-size: 13.5px; font-weight: 600; }
  .btn-danger { background: #d94f6d; color: #fff; }
  .btn-ghost { background: #f6f3f3; color: #2b2630; border: 1px solid #e7e2e1; margin-left: 8px; }
  code { background: #f6f3f3; padding: 1px 5px; border-radius: 4px; font-size: 12px; }
</style>
</head>
<body>
<div class="card">
<?php if ($done): ?>
  <h1>已清空</h1>
  <div class="ok">演示数据已删除，管理员账号与站点设置都保留着。现在可以开始发真实内容了。</div>
  <a class="btn btn-ghost" href="index.html">回到首页</a>
<?php else: ?>
  <h1>清空演示数据</h1>
  <div class="sub">上线前用。清理完站点就是干净的，管理员账号和设置不受影响。</div>

  <div class="warn">
    这个操作不可撤销。下面这些数据会被永久删除，建议先到后台「数据备份」下载一份。
  </div>

  <table>
    <tr><th>内容</th><th style="text-align:right">数量</th></tr>
    <?php
    $names = [
        'users' => '普通用户', 'resources' => '资源', 'topics' => '帖子',
        'replies' => '回复', 'comments' => '评论', 'downloads' => '下载记录',
    ];
    foreach ($names as $k => $label):
    ?>
    <tr><td><?= $label ?></td><td class="n"><?= (int) $counts[$k] ?></td></tr>
    <?php endforeach; ?>
  </table>

  <p style="font-size:12.5px;color:#7c7483;margin-bottom:18px">
    保留：管理员账号、站点设置、分类与板块、公告、主题与素材。
  </p>

  <?php if (!empty($err)): ?>
    <div class="warn">执行失败：<?= htmlspecialchars($err) ?></div>
  <?php endif; ?>

  <a class="btn btn-danger" href="?confirm=RESET"
     onclick="return confirm('确认删除全部内容数据？此操作不可恢复。')">确认清空</a>
  <a class="btn btn-ghost" href="admin.html">先去做备份</a>
<?php endif; ?>
</div>
</body>
</html>

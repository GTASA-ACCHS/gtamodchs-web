<?php
/**
 * 安装向导页面（PHP 版）
 * 环境检测在服务端渲染，表单用 fetch 提交到 api.php
 */
require __DIR__ . '/app/bootstrap.php';
require_once ROOT . '/app/controllers/InstallController.php';

// 已安装：不要静默跳走，否则站长会以为"装不上"，得明确告知原因与重装方式
if (!$GLOBALS['__need_install']) {
    $meta = site_meta();
    ?><!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>站点已安装 — <?= htmlspecialchars($meta['name'], ENT_QUOTES) ?></title>
<meta name="robots" content="noindex">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="css/base.css">
<link rel="stylesheet" href="css/install.css">
</head>
<body class="install-body-bg">
<div class="install-wrap">
  <header class="install-head">
    <span class="brand">
      <span class="brand-mark"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><ellipse cx="12" cy="12" rx="10" ry="4.4" transform="rotate(-28 12 12)"/></svg></span>
      <span><?= htmlspecialchars($meta['name'], ENT_QUOTES) ?></span>
    </span>
    <span class="install-badge">已安装</span>
  </header>

  <div class="install-card" style="max-width:640px;margin:40px auto">
    <div class="install-title">这个站点已经安装过了</div>
    <p class="install-sub">
      检测到 <code>config/config.php</code> 存在，安装向导已锁定 —— 这是正常的，
      现有数据和账号都没有被影响。
    </p>

    <div class="tips-box" style="margin:18px 0;background:rgb(var(--white) / .04);border-color:var(--border);color:var(--text-2)">
      <div>
        <b style="color:var(--text)">如果只是想升级到新版本：</b>覆盖文件后<b style="color:var(--text)">不需要重新安装</b>，
        直接访问首页即可。升级只替换程序文件，<code>config/</code>、<code>storage/</code>、<code>uploads/</code> 应当保留。
      </div>
    </div>

    <div class="tips-box" style="margin:18px 0">
      <div>
        <b>如果确实要重装（会清空所有数据）：</b><br>
        1. 删除 <code>config/config.php</code><br>
        2. <b>清空数据库</b>（phpMyAdmin 里选中该库的所有表 → 删除）<br>
        3. 刷新本页，重新填写安装信息<br>
        <span style="opacity:.75">只删 config.php 而不清库，提交时会提示"数据库里已经有站点数据"。</span>
      </div>
    </div>

    <div class="row gap-8" style="margin-top:22px">
      <a class="btn btn-primary" href="index.html">进入站点</a>
      <a class="btn btn-ghost" href="admin.html">管理后台</a>
    </div>
  </div>
</div>
</body>
</html>
<?php
    exit;
}

$env = InstallController::envChecks();
?>
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>安装向导 — Nebula Hub</title>
<meta name="robots" content="noindex">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="css/base.css">
<link rel="stylesheet" href="css/install.css">
</head>
<body class="install-body-bg">

<div class="install-wrap">
  <header class="install-head">
    <span class="brand">
      <span class="brand-mark"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><ellipse cx="12" cy="12" rx="10" ry="4.4" transform="rotate(-28 12 12)"/></svg></span>
      <span>Nebula <span class="hl">Hub</span></span>
    </span>
    <span class="install-badge">PHP 版 · 安装向导 v<?= APP_VERSION ?></span>
  </header>

  <div class="install-grid">
    <aside class="steps">
      <div class="step active"><span class="step-dot">1</span><span><span class="step-name">环境检测</span><span class="step-desc">PHP / 扩展 / 权限</span></span></div>
      <div class="step" id="step-ind-2"><span class="step-dot">2</span><span><span class="step-name">站点与数据库</span><span class="step-desc">MySQL 连接信息</span></span></div>
      <div class="step" id="step-ind-3"><span class="step-dot">3</span><span><span class="step-name">管理员账号</span><span class="step-desc">后台登录凭据</span></span></div>
      <div class="step" id="step-ind-4"><span class="step-dot">4</span><span><span class="step-name">完成</span><span class="step-desc">进入站点</span></span></div>
    </aside>

    <main class="install-card">
      <!-- 环境 -->
      <section id="panel-1">
        <h1 class="install-title">开始安装</h1>
        <p class="install-sub">安装程序会先检查 PHP 环境，然后创建数据表、管理员账号与基础数据。整个过程不超过 1 分钟。</p>

        <div class="check-list">
          <?php foreach ($env['checks'] as $c): ?>
          <div class="check-item <?= $c['ok'] ? 'ok' : 'bad' ?>">
            <span class="check-ico"><?= $c['ok'] ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>' : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.5 3 19.5h18z"/><path d="M12 10v4M12 17h.01"/></svg>' ?></span>
            <div>
              <div class="check-label"><?= e($c['label']) ?></div>
              <div class="check-hint"><?= e($c['hint']) ?></div>
            </div>
            <span class="check-value"><?= e($c['value']) ?></span>
          </div>
          <?php endforeach; ?>
        </div>

        <div class="install-actions">
          <span style="font-size:12px" class="<?= $env['ok'] ? '' : 'text-3' ?>">
            <?php if ($env['ok']): ?>
              <span style="color:#6ee7b7"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg> 环境检测通过，可以继续</span>
            <?php else: ?>
              <span style="color:#fda4af"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg> 请先解决标红的问题</span>
            <?php endif; ?>
          </span>
          <div class="right">
            <button class="btn btn-primary" id="to-step-2" <?= $env['ok'] ? '' : 'disabled' ?>>下一步</button>
          </div>
        </div>
      </section>

      <!-- 站点 + 数据库 + 管理员 -->
      <section id="panel-2" class="step-panel">
        <h1 class="install-title">站点与数据库</h1>
        <p class="install-sub">数据库信息由主机服务商提供（宝塔：数据库 → 添加数据库）。没有现成数据库时，程序会尝试自动创建。</p>

        <form class="install-form" id="install-form" autocomplete="off">
          <div class="field">
            <label class="label">站点名称 <span class="req">*</span></label>
            <input class="input" name="siteName" id="siteName" maxlength="20" value="Nebula Hub">
          </div>
          <div class="field">
            <label class="label">站点标语</label>
            <input class="input" name="siteSlogan" id="siteSlogan" maxlength="40" value="资源无限 · 思想有声">
          </div>
          <div class="field">
            <label class="label">站点简介</label>
            <textarea class="textarea" name="siteDesc" id="siteDesc" rows="2" maxlength="200">高质量资源下载与技术社区，连接每一个创造者。</textarea>
          </div>

          <div class="divider" style="margin:6px 0"></div>

          <div class="form-grid-2" style="display:grid;grid-template-columns:1fr 130px;gap:12px">
            <div class="field">
              <label class="label">数据库地址 <span class="req">*</span></label>
              <input class="input" name="dbHost" id="dbHost" value="localhost" placeholder="localhost 或 127.0.0.1">
            </div>
            <div class="field">
              <label class="label">端口</label>
              <input class="input" name="dbPort" id="dbPort" value="3306">
            </div>
          </div>
          <div class="field">
            <label class="label">数据库名 <span class="req">*</span></label>
            <input class="input" name="dbName" id="dbName" placeholder="例如 nebula_hub">
          </div>
          <div class="form-grid-2" style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="field">
              <label class="label">数据库用户名 <span class="req">*</span></label>
              <input class="input" name="dbUser" id="dbUser" placeholder="数据库账号">
            </div>
            <div class="field">
              <label class="label">数据库密码</label>
              <input class="input" name="dbPass" id="dbPass" type="password" placeholder="数据库密码">
            </div>
          </div>

          <div class="divider" style="margin:6px 0"></div>

          <div class="field">
            <label class="label">管理员用户名 <span class="req">*</span></label>
            <input class="input" name="adminUsername" id="adminUsername" value="admin" maxlength="20">
          </div>
          <div class="field">
            <label class="label">管理员邮箱 <span class="req">*</span></label>
            <input class="input" name="adminEmail" id="adminEmail" type="email" placeholder="you@example.com">
          </div>
          <div class="form-grid-2" style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="field">
              <label class="label">密码 <span class="req">*</span></label>
              <input class="input" name="adminPassword" id="adminPassword" type="password" placeholder="至少 8 位，含字母与数字">
            </div>
            <div class="field">
              <label class="label">确认密码 <span class="req">*</span></label>
              <input class="input" name="adminPassword2" id="adminPassword2" type="password" placeholder="再次输入">
            </div>
          </div>

          <label class="checkbox" style="margin-top:4px">
            <input type="checkbox" id="demo" checked>
            <span>导入示例内容（30 位演示用户、21 个资源、13 个主题）</span>
          </label>

          <div id="install-error" class="tips-box hidden" style="background:rgba(251,113,133,.08);border-color:rgba(251,113,133,.3);color:#fda4af">
            <span><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></span><span id="install-error-text"></span>
          </div>
        </form>

        <div class="install-actions">
          <button class="btn btn-ghost" id="back-1">上一步</button>
          <div class="right">
            <button class="btn btn-primary btn-lg" id="do-install">开始安装</button>
          </div>
        </div>
      </section>

      <!-- 完成 -->
      <section id="panel-3" class="step-panel">
        <div class="done-hero">
          <div class="done-circle">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
          </div>
          <div class="done-title">安装完成</div>
          <div class="done-sub">站点已经就绪，现在可以登录后台开始配置了</div>
        </div>

        <div class="summary" id="done-summary"></div>

        <div class="tips-box">
          <span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.5 3 19.5h18z"/><path d="M12 10v4M12 17h.01"/></svg></span>
          <span>配置文件位于 <b class="mono">config/config.php</b>（含数据库密码，请勿公开）。建议把 <b class="mono">data</b> 无此目录；定期备份数据库与 <b class="mono">uploads/</b>。</span>
        </div>

        <div class="install-actions" style="justify-content:flex-end">
          <a class="btn btn-ghost" href="index.html">访问首页</a>
          <a class="btn btn-primary" href="login.html">前往登录 →</a>
        </div>
      </section>
    </main>
  </div>

  <p class="text-3" style="font-size:11.5px;margin-top:26px;text-align:center">Nebula Hub · PHP <?= e(PHP_VERSION) ?> + MySQL · 安装向导</p>
</div>

<script>
(function () {
  const $ = (s) => document.querySelector(s);
  const panels = { 1: $('#panel-1'), 2: $('#panel-2'), 3: $('#panel-3') };
  const inds = { 1: null, 2: $('#step-ind-2'), 3: $('#step-ind-3'), 4: $('#step-ind-4') };

  function go(step) {
    Object.entries(panels).forEach(([k, el]) => el.classList.toggle('step-panel', +k !== step));
    Object.values(panels).forEach((el) => el.classList.toggle('show', false));
    panels[step].classList.add('show');
    document.querySelectorAll('.step').forEach((s, i) => {
      s.classList.toggle('active', i === step - 1);
      s.classList.toggle('done', i < step - 1);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  $('#panel-1').classList.add('show');
  $('#to-step-2').addEventListener('click', () => go(2));
  $('#back-1').addEventListener('click', () => go(1));

  function showError(msg) {
    const box = $('#install-error');
    // .hidden 带 !important，只改 style.display 是无效的，必须摘掉这个类
    box.classList.remove('hidden');
    $('#install-error-text').textContent = msg;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function hideError() {
    $('#install-error').classList.add('hidden');
    $('#install-error-text').textContent = '';
  }

  $('#do-install').addEventListener('click', async () => {
    const v = (id) => $('#' + id).value.trim();
    const siteName = v('siteName');
    const dbName = v('dbName');
    const dbUser = v('dbUser');
    const username = v('adminUsername');
    const email = v('adminEmail');
    const pwd = $('#adminPassword').value;
    const pwd2 = $('#adminPassword2').value;

    if (siteName.length < 2) return showError('站点名称至少 2 个字');
    if (!dbName) return showError('请填写数据库名');
    if (!dbUser) return showError('请填写数据库用户名');
    if (!/^[a-zA-Z0-9_\u4e00-\u9fa5]{3,20}$/.test(username)) return showError('用户名需 3-20 位，仅限中英文、数字、下划线');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return showError('请填写正确的邮箱');
    if (pwd.length < 8 || !/[a-zA-Z]/.test(pwd) || !/\d/.test(pwd)) return showError('密码至少 8 位，且需包含字母与数字');
    if (pwd !== pwd2) return showError('两次输入的密码不一致');

    const btn = $('#do-install');
    btn.disabled = true;
    btn.textContent = '安装中…';
    hideError();

    // 数据库连接 + 导入示例数据可能要十几秒，先给个进度反馈
    let slowTimer = setTimeout(() => {
      btn.textContent = '正在建表与导入数据…';
    }, 3000);

    try {
      const res = await fetch('api.php?p=install/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          siteName: siteName,
          siteSlogan: v('siteSlogan'),
          siteDesc: v('siteDesc'),
          dbHost: v('dbHost') || 'localhost',
          dbPort: Number(v('dbPort') || 3306),
          dbName: dbName,
          dbUser: dbUser,
          dbPass: $('#dbPass').value,
          adminUsername: username,
          adminEmail: email,
          adminPassword: pwd,
          demo: $('#demo').checked,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || ('安装失败（' + res.status + '）'));

      $('#done-summary').innerHTML = `
        <div class="summary-row"><span>站点名称</span><span>${siteName.replace(/[<>&]/g, '')}</span></div>
        <div class="summary-row"><span>访问地址</span><span class="mono">${location.origin}${location.pathname.replace(/install\.php$/, '')}</span></div>
        <div class="summary-row"><span>管理员</span><span class="mono">${username.replace(/[<>&]/g, '')}</span></div>
        <div class="summary-row"><span>数据库</span><span class="mono">${dbName}</span></div>
        <div class="summary-row"><span>内容</span><span>${$('#demo').checked ? '已导入示例数据' : '空白站点（需自行发布）'}</span></div>`;
      go(3);
    } catch (e) {
      showError(e.message || '安装请求失败，请检查网络或稍后重试');
      btn.disabled = false;
      btn.textContent = '开始安装';
    } finally {
      clearTimeout(slowTimer);
    }
  });
})();
</script>
</body>
</html>

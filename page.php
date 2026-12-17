<?php
/**
 * 独立页面渲染入口（二级域名）
 * 服务器需把 *.主域名.com 的泛解析全部指向站点根目录，由本文件按 Host 查库渲染
 */
require __DIR__ . '/app/bootstrap.php';
require_once ROOT . '/app/Pages.php';
require_installed();
ensure_pages_table();

$root = pages_root_domain();
$slug = pages_subdomain_from_host((string) ($_SERVER['HTTP_HOST'] ?? ''), $root);

// 临时兼容：虚拟主机尚未配置子域名时，可用 /page.php?slug=xxx 访问
if ($slug === null && isset($_GET['slug'])) {
    $slug = pages_clean_slug((string) $_GET['slug']);
}

/**
 * VCS 分站极简下载页（直接作用于数据库里的 HTML，旧页面也立即生效）：
 * · 全页只保留主视觉背景、简短标题与一个「立即下载」按钮
 * · 导航、其余内容区块、资源库卡片与非下载按钮全部隐藏并移除
 * · 按钮直接指向 api.php?p=vcs/download，保留下载逻辑与统计
 */
function page_vcs_enhance(string $content, string $slug): string
{
    $isVcs = in_array($slug, ['vcs', 'anniversary'], true)
        || strpos($content, 'vcs20th') !== false
        || strpos($content, 'id="celebrateBtn"') !== false;
    if (!$isVcs) return $content;

    // 去掉旧版可能注入过的资源区样式与脚本
    $content = preg_replace('#<link\b[^>]*vcs-resources\.css[^>]*>\s*#i', '', $content);
    $content = preg_replace('#<script\b[^>]*vcs-resources\.js[^>]*>\s*</script>\s*#i', '', $content);

    // 1) 把主按钮替换成「立即下载」直链（原按钮绑定会被脚本清理掉）
    $btn = '<a class="btn btn-primary vcs-download-btn" id="celebrateBtn" href="api.php?p=vcs/download">立即下载 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg></a>';
    $content = preg_replace('#<button\b[^>]*\bid=["\']celebrateBtn["\'][^>]*>.*?</button>#is', $btn, $content, 1);

    // 2) 极简样式：黑底 + 顶部横幅图（保持比例）+ 下方立即下载按钮
    $style = <<<'HTML'
<style id="vcs-minimal">
/* VCS 极简下载页：网页背景黑色，横幅图保持比例放在上方，下载按钮位于下方 */
html, body { background: #000 !important; }
header.nav, footer.footer, #toTop, #confettiLayer, #miniPlayer, #bgm,
main > *:not(.hero), .marquee,
.hero::before, .hero > *:not(.hero-content),
#vcs-res, .vcs-res { display: none !important; }
.hero .hero-content > *:not(.vcs-banner):not(.hero-actions) { display: none !important; }
.hero {
  min-height: 100dvh; padding: 0 0 56px !important;
  background: #000 !important; overflow: hidden;
  display: flex; align-items: flex-start; justify-content: center;
}
.hero .hero-content {
  width: 100% !important; max-width: none; margin: 0 !important; padding: 0 !important;
  display: flex; flex-direction: column; align-items: center; text-align: center;
}
.hero .vcs-banner { width: 100%; max-width: 1600px; margin: 0 auto; }
.hero .vcs-banner img { display: block; width: 100%; height: auto; }
.hero .hero-actions {
  flex-direction: column; align-items: center; justify-content: center;
  margin: clamp(20px, 3.2vw, 40px) 0 0 !important; padding: 0 20px;
}
.hero .hero-actions > a:not(.vcs-download-btn) { display: none !important; }
.hero #celebrateBtn.vcs-download-btn {
  position: relative; z-index: 0;
  min-height: 46px; padding: 0 34px; gap: 8px; font-size: 14px; letter-spacing: .14em;
  font-weight: 900; color: #fff; border: 0; border-radius: 0;
  background: #ff9ec4;
  /* 手工感四边形：默认取第 1 套，加载后由 vcs-minimal-js 随机换一套（6 套预制形状） */
  -webkit-clip-path: var(--vcs-btn-clip, polygon(0 0, 100% 0, calc(100% - 16px) 100%, 16px 100%));
  clip-path: var(--vcs-btn-clip, polygon(0 0, 100% 0, calc(100% - 16px) 100%, 16px 100%));
  box-shadow: none;
  transition: transform .25s, filter .25s;
}
.hero #celebrateBtn.vcs-download-btn::before {
  content: ""; position: absolute; z-index: -1; inset: 2px;
  background: #ff4f87;
  -webkit-clip-path: var(--vcs-btn-clip-in, polygon(0 0, 100% 0, calc(100% - 15px) 100%, 15px 100%));
  clip-path: var(--vcs-btn-clip-in, polygon(0 0, 100% 0, calc(100% - 15px) 100%, 15px 100%));
  transition: background .25s;
}
.hero #celebrateBtn.vcs-download-btn:hover {
  color: #fff; transform: translateY(-3px) scale(1.02);
}
.hero #celebrateBtn.vcs-download-btn:hover::before { background: #ff6a9b; }
.hero #celebrateBtn.vcs-download-btn:active { transform: translateY(0) scale(.98); }
.hero #celebrateBtn.vcs-download-btn svg { width: 15px; height: 15px; }
/* 下载按钮下方的两个跳转链接：modx 资源站下载 / 加入 QQ 交流群 */
.hero .vcs-extra-links {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px 12px;
}
.hero .vcs-extra-link {
  display: inline-flex; align-items: center; gap: 6px;
  min-height: 36px; padding: 0 16px; border-radius: 999px;
  border: 1px solid rgba(255, 158, 196, .45);
  background: rgba(255, 79, 135, .12);
  color: #ffd6e6; font-size: 13px; font-weight: 700; line-height: 1; letter-spacing: .03em;
  text-decoration: none;
  transition: background .2s, border-color .2s, color .2s, transform .2s;
}
.hero .vcs-extra-link:hover {
  background: rgba(255, 79, 135, .3); border-color: #ff9ec4; color: #fff; transform: translateY(-1px);
}
.hero .vcs-extra-link svg { width: 14px; height: 14px; flex: none; }
/* 下载按钮下方常驻的捐赠支持区：细分隔线 + 文案 + 支付宝/微信赞赏码 */
.hero .vcs-donate {
  width: min(600px, calc(100vw - 40px)); margin: clamp(30px, 4.5vw, 48px) auto 0;
  padding-top: clamp(24px, 3.2vw, 34px);
  border-top: 1px solid rgba(255, 158, 196, .22);
  display: flex; flex-direction: column; align-items: center; text-align: center;
}
.hero .vcs-donate-kicker {
  margin: 0 0 8px; font-size: 10px; font-weight: 800; letter-spacing: .34em; text-indent: .34em;
  color: rgba(255, 158, 196, .76);
}
.hero .vcs-donate-title {
  margin: 0 0 12px; font-size: clamp(17px, 2.2vw, 21px); font-weight: 800;
  line-height: 1.45; letter-spacing: .02em; color: #fff;
}
.hero .vcs-donate-desc {
  margin: 0 0 22px; max-width: 540px; font-size: 13px; line-height: 1.9;
  color: rgba(255, 255, 255, .64);
}
.hero .vcs-donate-codes {
  display: flex; align-items: flex-start; justify-content: center; gap: clamp(18px, 5vw, 40px);
}
.hero .vcs-donate-code {
  margin: 0; flex: 0 0 auto; display: flex; flex-direction: column; align-items: center; gap: 9px;
}
.hero .vcs-donate-qr {
  width: clamp(140px, 40vw, 180px); aspect-ratio: 1 / 1; padding: 9px; box-sizing: border-box;
  background: #fff; border-radius: 14px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, .5), 0 0 0 1px rgba(255, 158, 196, .22);
  display: flex; align-items: center; justify-content: center;
  transition: transform .22s, box-shadow .22s;
}
.hero .vcs-donate-code:hover .vcs-donate-qr {
  transform: translateY(-3px);
  box-shadow: 0 18px 42px rgba(0, 0, 0, .55), 0 0 0 1px rgba(255, 158, 196, .45);
}
.hero .vcs-donate-qr img { display: block; width: 100%; height: 100%; object-fit: contain; }
.hero .vcs-donate-code figcaption {
  font-size: 12px; font-weight: 700; letter-spacing: .1em; color: #ffd6e6;
}
.hero .vcs-donate-note {
  margin: 18px 0 0; font-size: 11px; line-height: 1.8; color: rgba(255, 255, 255, .48);
}
@media (max-width: 640px) {
  .hero { padding-bottom: 40px !important; }
  .hero #celebrateBtn.vcs-download-btn { min-height: 42px; padding: 0 28px; font-size: 13px; }
  .hero .vcs-extra-link { min-height: 34px; padding: 0 13px; font-size: 12px; }
  .hero .vcs-donate { margin-top: 30px; padding-top: 24px; }
  .hero .vcs-donate-title { font-size: 17px; }
  .hero .vcs-donate-desc { margin-bottom: 18px; font-size: 12px; }
  .hero .vcs-donate-codes { gap: 18px; }
  .hero .vcs-donate-qr { border-radius: 12px; }
}
@media (max-width: 360px) {
  .hero .vcs-donate-codes { gap: 10px; }
  .hero .vcs-donate-qr { width: 128px; padding: 7px; border-radius: 10px; }
  .hero .vcs-donate-code { gap: 7px; }
  .hero .vcs-donate-code figcaption { font-size: 11px; }
}
/* 下载前滑块人机验证弹层（复用 js/slide-verify.js 的 DOM 结构，独立配色避免依赖主题变量） */
.slide-verify-mask { position:fixed; inset:0; z-index:99999; background:rgba(4,6,12,.72); display:flex; align-items:center; justify-content:center; padding:20px; -webkit-backdrop-filter:blur(4px); backdrop-filter:blur(4px); }
.slide-verify-box { width:340px; max-width:100%; box-sizing:border-box; background:#14161f; border:1px solid rgba(255,255,255,.14); border-radius:16px; padding:20px; box-shadow:0 20px 60px rgba(0,0,0,.5); color:#fff; font:inherit; text-align:left; }
.slide-verify-box * { box-sizing:border-box; }
.sv-title { font-size:16px; font-weight:700; color:#fff; }
.sv-sub { font-size:12px; color:rgba(255,255,255,.55); margin-top:3px; margin-bottom:14px; }
.sv-picture { position:relative; border-radius:10px; overflow:hidden; border:1px solid rgba(255,255,255,.14); }
.sv-picture canvas { display:block; }
.sv-bg, .sv-gap { position:absolute; left:0; top:0; }
.sv-piece { position:absolute; pointer-events:none; }
.sv-hint { position:absolute; top:8px; left:50%; transform:translateX(-50%); background:rgba(0,0,0,.55); color:#fff; font-size:11px; padding:3px 10px; border-radius:20px; white-space:nowrap; }
.sv-track { position:relative; height:42px; margin-top:14px; border-radius:22px; background:#1b1e2a; border:1px solid rgba(255,255,255,.14); overflow:hidden; touch-action:none; }
.sv-fill { position:absolute; left:0; top:0; bottom:0; width:0; background:rgba(255,79,135,.35); transition:background .2s; }
.sv-handle { position:absolute; left:2px; top:2px; width:38px; height:38px; border-radius:50%; background:#ff4f87; color:#fff; display:flex; align-items:center; justify-content:center; cursor:grab; user-select:none; -webkit-user-select:none; box-shadow:0 2px 10px rgba(255,79,135,.45); touch-action:none; }
.sv-handle:active { cursor:grabbing; }
.sv-track-text { position:absolute; left:0; right:0; top:0; bottom:0; display:flex; align-items:center; justify-content:center; font-size:12px; color:rgba(255,255,255,.55); pointer-events:none; }
.sv-actions { display:flex; justify-content:flex-end; margin-top:14px; }
.slide-verify-box .sv-cancel { background:transparent; border:1px solid rgba(255,255,255,.2); color:rgba(255,255,255,.75); border-radius:8px; padding:6px 14px; font-size:12px; cursor:var(--cursor-pointer,pointer); }
.slide-verify-box .sv-cancel:hover { color:#fff; border-color:rgba(255,255,255,.45); }
</style>
HTML;
    if (stripos($content, '</head>') !== false) {
        $content = preg_replace('/<\/head>/i', $style . "\n</head>", $content, 1);
    } else {
        $content = $style . $content;
    }

    // 2.5) 在 hero 内容顶部注入横幅图（黑底融为一体的原始 PNG，随页面宽度等比缩放）
    if (strpos($content, 'class="vcs-banner"') === false && preg_match(
        '/<div\b[^>]*\bclass=["\'][^"\']*\bhero-content\b[^"\']*["\'][^>]*>/i',
        $content,
        $m,
        PREG_OFFSET_CAPTURE
    )) {
        $banner = '<div class="vcs-banner"><img src="/assets/vcs/vcs20-banner.png" alt="Grand Theft Auto: Vice City Stories 20th Anniversary Edition" width="3840" height="1536" decoding="async"></div>';
        $insertAt = $m[0][1] + strlen($m[0][0]);
        $content = substr_replace($content, $banner, $insertAt, 0);
    }

    // 2.6) 下载按钮下方注入两个跳转链接（modx 资源站下载 / 加入 QQ 交流群）
    if (strpos($content, 'class="vcs-extra-links"') === false && preg_match(
        '#(<div\b[^>]*\bclass=["\'][^"\']*\bhero-actions\b[^"\']*["\'][^>]*>)([\s\S]*?)(</div>)#i',
        $content,
        $m
    ) && stripos($m[2], '<div') === false) {
        $extraLinks = '<div class="vcs-extra-links">'
            . '<a class="vcs-extra-link" href="https://gtamodx.com/mods/YrFHAgZ9hc4D" target="_blank" rel="noopener noreferrer">'
            . '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7"/><path d="M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg>'
            . 'modx资源站下载</a>'
            . '<a class="vcs-extra-link" href="https://qm.qq.com/q/O6HewoXC8i" target="_blank" rel="noopener noreferrer">'
            . '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8"/><path d="M8 13h5"/></svg>'
            . '加入QQ交流群</a>'
            . '</div>';
        $pos = strpos($content, $m[0]);
        $innerClose = $pos !== false ? $pos + strlen($m[1]) + strlen($m[2]) : false;
        if ($innerClose !== false) {
            $content = substr_replace($content, $extraLinks, $innerClose, 0);
        }
    }

    // 2.7) 两个跳转链接下方常驻展示捐赠支持区：版本 A 文案 + 支付宝/微信赞赏码
    if (strpos($content, 'class="vcs-donate"') === false && preg_match(
        '#<div\b[^>]*\bclass=["\'][^"\']*\bvcs-extra-links\b[^"\']*["\'][^>]*>[\s\S]*?</div>#i',
        $content,
        $dm,
        PREG_OFFSET_CAPTURE
    )) {
        $donate = <<<'HTML'
<div class="vcs-donate" id="vcsDonate">
  <p class="vcs-donate-kicker">SUPPORT US</p>
  <h2 class="vcs-donate-title">如果这里帮到了你，可以请我们喝杯可乐</h2>
  <p class="vcs-donate-desc">GTAmod 中文组一直是个用爱发电的小站。服务器、存储流量、域名和证书，每一笔都是真金白银。VCS 二十周年庆典包和站里的资源如果能让你玩得开心，欢迎顺手支持一下——多少都是心意，我们会把它继续花在站点维护上。</p>
  <div class="vcs-donate-codes">
    <figure class="vcs-donate-code">
      <div class="vcs-donate-qr"><img src="/assets/vcs/donate-alipay.png" alt="支付宝收款码" width="365" height="347" loading="lazy" decoding="async"></div>
      <figcaption>支付宝</figcaption>
    </figure>
    <figure class="vcs-donate-code">
      <div class="vcs-donate-qr"><img src="/assets/vcs/donate-wechat.png" alt="微信赞赏码" width="544" height="544" loading="lazy" decoding="async"></div>
      <figcaption>微信赞赏码</figcaption>
    </figure>
  </div>
  <p class="vcs-donate-note">支持完全自愿，不影响任何资源的下载与使用。感谢每一位 GTA 玩家。</p>
</div>
HTML;
        $donateAt = $dm[0][1] + strlen($dm[0][0]);
        $content = substr_replace($content, "\n" . $donate, $donateAt, 0);
    }

    // 3) 清理多余区块与旧按钮事件，确保页面上只剩一个可点的下载按钮
    $script = <<<'HTML'
<script id="vcs-minimal-js">
(function () {
  // 6 套预制手工四边形：加载时随机选一套，避免所有站点按钮形状一致（减少“AI 味”）。
  // 每套四角轻微不对称、倾角各异；裁切控制在边缘 ~15px 内，不碰到“立即下载”文字。
  var VCS_BTN_SHAPES = [
    { o: 'polygon(2px 0, 100% 3px, calc(100% - 15px) 100%, 0 calc(100% - 2px))',
      i: 'polygon(2px 0, 100% 3px, calc(100% - 14px) 100%, 0 calc(100% - 2px))' },
    { o: 'polygon(0 4px, calc(100% - 3px) 0, 100% 100%, 13px calc(100% - 2px))',
      i: 'polygon(0 4px, calc(100% - 3px) 0, 100% 100%, 12px calc(100% - 2px))' },
    { o: 'polygon(6px 2px, 100% 0, calc(100% - 2px) calc(100% - 5px), 0 100%)',
      i: 'polygon(6px 2px, 100% 0, calc(100% - 2px) calc(100% - 5px), 0 100%)' },
    { o: 'polygon(0 0, 100% 6px, calc(100% - 11px) calc(100% - 3px), 3px 100%)',
      i: 'polygon(0 0, 100% 6px, calc(100% - 10px) calc(100% - 3px), 3px 100%)' },
    { o: 'polygon(10px 3px, calc(100% - 2px) 0, 100% calc(100% - 6px), 0 100%)',
      i: 'polygon(10px 3px, calc(100% - 2px) 0, 100% calc(100% - 6px), 0 100%)' },
    { o: 'polygon(0 5px, 100% 0, calc(100% - 13px) 100%, 4px calc(100% - 4px))',
      i: 'polygon(0 5px, 100% 0, calc(100% - 12px) 100%, 4px calc(100% - 4px))' }
  ];
  try {
    document.querySelectorAll('header.nav, footer.footer, #toTop, #confettiLayer, main > *:not(.hero), #vcs-res, .vcs-res, #miniPlayer, #bgm, audio').forEach(function (el) { el.remove(); });
    var hero = document.querySelector('.hero');
    if (hero) {
      hero.querySelectorAll('.seal, .hero-bottom, .hero-lead').forEach(function (el) { el.remove(); });
      var acts = hero.querySelector('.hero-actions');
      if (acts) {
        acts.querySelectorAll('a.btn, button').forEach(function (el) {
          if (el.id !== 'celebrateBtn') el.remove();
        });
      }
    }
    var btn = document.getElementById('celebrateBtn');
    if (btn) {
      // 随机选一套手工四边形，写入按钮 CSS 变量（::before 内层同步）
      var pick = VCS_BTN_SHAPES[Math.floor(Math.random() * VCS_BTN_SHAPES.length)];
      btn.style.setProperty('--vcs-btn-clip', pick.o);
      btn.style.setProperty('--vcs-btn-clip-in', pick.i);
      // clone 去掉原按钮绑定的旧事件
      var clean = btn.cloneNode(true);
      btn.parentNode.replaceChild(clean, btn);
    }
  } catch (e) {}
})();
</script>
HTML;
    // 4) 下载前先过滑块人机验证：通过后才跳到 api.php?p=vcs/download（后端同时校验凭证与 IP 限频）
    $verifyScript = <<<'HTML'
<script id="vcs-verify-js">
(function () {
  function bind() {
    var btn = document.getElementById('celebrateBtn');
    if (!btn || btn.dataset.vcsBound === '1') return;
    btn.dataset.vcsBound = '1';
    btn.addEventListener('click', async function (e) {
      e.preventDefault();
      if (btn.dataset.busy === '1') return;
      btn.dataset.busy = '1';
      try {
        var mod = await import('/js/slide-verify.js?v=b3f7d1e9');
        var ok = await mod.slideVerify({
          challengePath: '/api/vcs/verify/challenge',
          checkPath: '/api/vcs/verify/check'
        });
        if (ok) window.location.href = 'api.php?p=vcs/download';
      } catch (err) {
        window.alert((err && err.message) ? err.message : '验证加载失败，请刷新页面重试');
      } finally {
        btn.dataset.busy = '0';
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
</script>
HTML;
    if (stripos($content, '</body>') !== false) {
        $content = preg_replace('/<\/body>/i', $script . "\n" . $verifyScript . "\n</body>", $content, 1);
    } else {
        $content .= $script . "\n" . $verifyScript;
    }

    return $content;
}

/**
 * 输出一个完整的 HTML 页面（含内联样式，独立于主站主题）
 */
function page_render(string $title, string $body, string $css = '', string $desc = '', string $keywords = '', int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    $name = e(Settings::get('site.name') ?: ($GLOBALS['__cfg']['site']['name'] ?? 'GTAmod中文组'));
    $title = e($title);
    $desc = e($desc);
    $keywords = e($keywords);
    $css = pages_clean_css($css);
    echo <<<HTML
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="/favicon.php">
<title>{$title}</title>
<meta name="description" content="{$desc}">
<meta name="keywords" content="{$keywords}">
<meta property="og:title" content="{$title}">
<meta property="og:description" content="{$desc}">
<style>
:root{--bg:#0d0b14;--surface:#151221;--text:#e8e6f0;--muted:#9d98ad;--line:#3b3550;--brand:#a78bfa;--brand2:#f472b6}
*{box-sizing:border-box;border-radius:0}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.8 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;min-height:100vh}
.wrap{max-width:820px;margin:0 auto;padding:56px 22px 90px}
.brand{display:inline-flex;align-items:center;gap:10px;font-size:12px;letter-spacing:.08em;color:var(--muted);text-transform:uppercase;margin-bottom:28px}
.brand b{font-weight:700;color:var(--brand)}
.article{background:var(--surface);border:1px solid var(--line);border-left:3px solid var(--brand);padding:38px 40px;box-shadow:none}
.article h1{font-size:30px;line-height:1.35;margin:0 0 10px;letter-spacing:-.035em;color:var(--text)}
.summary{color:var(--muted);margin:0 0 26px;font-size:15px}
.md-body h2{font-size:21px;margin:34px 0 12px;padding-bottom:8px;border-bottom:1px solid var(--line)}
.md-body h3{font-size:18px;margin:26px 0 10px}
.md-body h4{font-size:16px;margin:22px 0 8px}
.md-body p{margin:0 0 16px;color:#d9d6e4}
.md-body a{color:var(--brand);text-decoration:none;border-bottom:1px solid rgba(167,139,250,.35)}
.md-body a:hover{color:var(--brand2)}
.md-body ul,.md-body ol{padding-left:22px;margin:0 0 16px;color:#d9d6e4}
.md-body li{margin:6px 0}
.md-body code{background:rgba(167,139,250,.12);color:#c9b8ff;padding:2px 6px;font-size:13px}
.code-block{position:relative;background:#0a0810;border:1px solid var(--line);padding:16px 18px;overflow:auto;margin:0 0 18px}
.code-block code{background:none;color:#cdd6f4;padding:0;font-size:13px}
.code-lang{position:absolute;top:8px;right:12px;font-size:10px;letter-spacing:.1em;color:var(--muted);text-transform:uppercase}
blockquote{margin:0 0 18px;padding:10px 18px;border-left:3px solid var(--brand);background:rgba(167,139,250,.06);color:var(--muted)}
blockquote p{margin:0}
hr{border:none;border-top:1px solid var(--line);margin:30px 0}
.md-table{overflow:auto;margin:0 0 18px}
.md-table table{border-collapse:collapse;width:100%;font-size:14px}
.md-table th,.md-table td{border:1px solid var(--line);padding:9px 12px;text-align:left}
.md-table th{background:rgba(167,139,250,.08);color:#fff}
.foot{text-align:center;color:#5f5a70;font-size:11px;margin-top:26px}
.gate{max-width:420px;margin:80px auto;text-align:center}
.gate .lock{font-size:38px;margin-bottom:14px}
.gate h1{font-size:20px;margin:0 0 8px}
.gate p{color:var(--muted);font-size:13px;margin:0 0 22px}
.gate input{width:100%;padding:12px 14px;border:1px solid var(--line);background:var(--surface);color:var(--text);font-size:14px;outline:none;margin-bottom:12px}
.gate input:focus{border-color:var(--brand);box-shadow:0 0 0 2px rgba(167,139,250,.25)}
.gate button{width:100%;padding:12px;border:1px solid var(--line);background:var(--brand);color:#fff;font-weight:600;font-size:14px;cursor:var(--cursor-pointer,pointer)}
.err{text-align:center;padding:80px 20px;color:var(--muted)}
.err .big{font-size:52px;margin-bottom:16px}
.err h1{color:var(--text);font-size:22px;margin:0 0 10px}
@media(max-width:640px){.wrap{padding:30px 14px 60px}.article{padding:24px 20px}.article h1{font-size:24px}}
{$css}
</style>
</head>
<body>
<div class="wrap">
{$body}
<div class="foot">Powered by {$name}</div>
</div>
</body>
</html>
HTML;
    exit;
}

if ($slug === null) {
    page_render(
        '页面不存在',
        '<div class="err"><div class="big"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8z"/></svg></div><h1>这里没有可用的页面</h1><p>请确认你访问的是正确的子域名，或联系站点管理员。</p></div>',
        '', '', '', 404
    );
}

ensure_pages_table();
$row = DB::one("SELECT * FROM pages WHERE slug = ? AND status = 'published'", [$slug]);
if (!$row) {
    page_render('页面不存在', '<div class="err"><div class="big"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg></div><h1>页面不存在或未发布</h1><p>子域名 <code>' . e($slug) . '</code> 尚未绑定已发布的页面。</p></div>', '', '', '', 404);
}

// 密码保护
$sessKey = 'page_auth_' . $row['id'];
if (!empty($row['password_hash'])) {
    if (empty($_SESSION[$sessKey])) {
        $pw = (string) ($_POST['password'] ?? '');
        if ($pw !== '' && password_verify($pw, (string) $row['password_hash'])) {
            $_SESSION[$sessKey] = 1;
        } else {
            $err = ($_SERVER['REQUEST_METHOD'] === 'POST') ? '<p style="color:#fb7185">密码不正确，请重试</p>' : '';
            page_render(
                '需要密码 — ' . $row['title'],
                '<div class="gate"><div class="lock"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="9.5" rx="2.2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg></div><h1>' . e($row['title']) . '</h1><p>这个页面受密码保护，请输入访问密码</p>' . $err . '
                 <form method="post"><input type="password" name="password" placeholder="访问密码" autofocus required><button type="submit">进入页面</button></form></div>',
                '', '', '', 200
            );
        }
    }
}

// 浏览量 +1
DB::exec('UPDATE pages SET view_count = view_count + 1 WHERE id = ?', [(int) $row['id']]);

$seoTitle = (string) ($row['seo_title'] ?: $row['title']);
$seoDesc = (string) ($row['seo_description'] ?: $row['summary'] ?: '');
$seoKeywords = (string) ($row['seo_keywords'] ?: '');
$content = (string) ($row['content'] ?? '');
$customCss = (string) ($row['custom_css'] ?? '');
$isHtml = ($row['content_format'] ?? 'markdown') === 'html';

// HTML 模式：完整文档直接输出（SEO 与脚本由文档自行管理），片段嵌入统一模板
if ($isHtml && preg_match('/<!DOCTYPE\s+html|<html[\s>]/i', $content) === 1) {
    if ($customCss !== '') {
        $styleTag = '<style>' . pages_clean_css($customCss) . '</style>';
        if (stripos($content, '</head>') !== false) {
            $content = preg_replace('/<\/head>/i', $styleTag . '</head>', $content, 1);
        } else {
            $content = $styleTag . $content;
        }
    }
    // VCS 20周年预告页：后台 HTML 漏存内联脚本时，自动注入外部脚本
    if ($slug === 'vcs' && strpos($content, 'id="miniPlayer"') !== false && stripos($content, '<script') === false) {
        $scriptTag = '<script src="/js/vcs20th.js"></script>';
        if (stripos($content, '</body>') !== false) {
            $content = preg_replace('/<\/body>/i', $scriptTag . '</body>', $content, 1);
        } else {
            $content .= $scriptTag;
        }
    }
    // 图标统一走服务端动态入口，避免先闪默认图标再被脚本替换
    $content = preg_replace('#<link\s+rel=["\'](?:shortcut )?icon["\'][^>]*>#i', '', $content);
    $iconTag = '<link rel="icon" href="/favicon.php">';
    if (stripos($content, '</head>') !== false) {
        $content = preg_replace('/<\/head>/i', $iconTag . "\n</head>", $content, 1);
    } else {
        $content = $iconTag . $content;
    }
    http_response_code(200);
    header('Content-Type: text/html; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    $content = page_vcs_enhance($content, $slug);
    echo $content;
    exit;
}

if ($isHtml) {
    $inner = '<div class="html-body">' . $content . '</div>';
} else {
    $inner = '<div class="md-body">' . pages_md_to_html($content) . '</div>';
}

$body = '<div class="article">'
    . '<div class="brand"><b>GTAmod中文组</b> · 独立页面</div>'
    . '<h1>' . e($row['title']) . '</h1>'
    . ($row['summary'] ? '<p class="summary">' . e($row['summary']) . '</p>' : '')
    . $inner
    . '</div>';

page_render($seoTitle, $body, $customCss, $seoDesc, $seoKeywords);

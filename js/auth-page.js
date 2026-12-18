/**
 * 登录页 / 注册页可编辑内容应用
 *
 * · 正常访问：拉取 api.php?p=site/authpages&page=login|register 应用到 DOM
 * · 后台预览（?preview=1）：不拉接口，等待父窗口 postMessage 发来临时配置
 *   （type: 'authpage-preview'）；禁用链接与提交，避免预览时误跳走
 */
const PAGE = document.body.dataset.page || 'login';
const PREVIEW = new URLSearchParams(location.search).has('preview');
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/** 多行文本转成安全 HTML（换行 → <br>） */
function toLines(s) {
  return esc(String(s || '').replace(/\r\n?/g, '\n')).replace(/\n/g, '<br>');
}

/** 只接受站内上传目录或默认 Logo，防止配置注入外链/危险协议 */
function safeMediaUrl(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  if (!/^(?:uploads\/authpages\/[A-Za-z0-9._\-]+|gta-logo\.png)$/.test(s)) return '';
  return s;
}

function safeHref(u) {
  const s = String(u || '').trim();
  if (!s || /^\s*javascript:/i.test(s)) return '#';
  return s;
}

/** 背景图层：底色遮罩（按主题底色混合） + 图片，遮罩越深文字越清楚 */
function bgLayers(url, veil) {
  const v = Math.max(0, Math.min(90, Number(veil) || 0));
  const safe = String(url).replace(/["\\\n\r]/g, '');
  const overlay = `color-mix(in srgb, var(--bg, #111) ${v}%, transparent)`;
  return `linear-gradient(${overlay}, ${overlay}), url("${safe}")`;
}

function applyConfig(cfg) {
  if (!cfg) return;

  /* 单行文案 */
  $$('[data-ap]').forEach((el) => {
    const key = el.dataset.ap;
    if (!(key in cfg)) return;
    el.textContent = cfg[key] == null ? '' : String(cfg[key]);
  });

  /* 多行文案（保留换行） */
  $$('[data-ap-html]').forEach((el) => {
    const key = el.dataset.apHtml;
    if (!(key in cfg)) return;
    el.innerHTML = toLines(cfg[key]);
  });

  /* 输入框提示语 */
  $$('[data-ap-ph]').forEach((el) => {
    const key = el.dataset.apPh;
    if (!(key in cfg)) return;
    el.placeholder = String(cfg[key] || '');
  });

  /* 链接地址 */
  $$('[data-ap-href]').forEach((el) => {
    const key = el.dataset.apHref;
    if (!(key in cfg)) return;
    el.setAttribute('href', safeHref(cfg[key]));
  });

  /* 显示开关 */
  $$('[data-ap-show]').forEach((el) => {
    el.hidden = cfg[el.dataset.apShow] === false;
  });
  $$('[data-ap-hide]').forEach((el) => {
    el.hidden = cfg[el.dataset.apHide] === false;
  });

  const wrap = $('.auth-wrap');
  if (wrap) wrap.classList.toggle('no-visual', cfg.showVisual === false);

  /* 左侧亮点列表 */
  const featsBox = $('[data-ap-feats]');
  if (featsBox) {
    const list = (Array.isArray(cfg.feats) ? cfg.feats : [])
      .map((x) => String(x == null ? '' : x).trim()).filter(Boolean).slice(0, 6);
    const show = cfg.showFeats !== false && list.length > 0;
    featsBox.hidden = !show;
    if (show) {
      featsBox.innerHTML = list.map((f) =>
        `<div class="auth-feat"><span class="fi" aria-hidden="true">✦</span><span>${esc(f)}</span></div>`
      ).join('');
    }
  }

  /* Logo */
  const logo = $('[data-ap-logo]');
  if (logo) logo.src = safeMediaUrl(cfg.logo) || 'gta-logo.png';

  /* 统一背景图：整页铺一次（兼容旧字段），左侧宣传栏透明露出背景，卡片作为磨砂面板浮在图上 */
  const bgUrl = safeMediaUrl(cfg.bgMedia || cfg.visualMedia || cfg.cardMedia);
  const bgVeil = cfg.bgVeil != null ? cfg.bgVeil : (cfg.visualVeil != null ? cfg.visualVeil : cfg.cardVeil);

  if (wrap) {
    wrap.classList.toggle('has-bg', !!bgUrl);
    wrap.style.backgroundImage = bgUrl ? bgLayers(bgUrl, bgVeil) : '';
  }

  const visual = $('.auth-visual');
  if (visual) {
    visual.classList.remove('has-bg');
    visual.style.backgroundImage = '';
  }

  const card = $('.auth-card');
  if (card) {
    card.classList.toggle('has-media', !!bgUrl);
    card.style.backgroundImage = '';
  }

  /* 验证码按钮初始文案（auth.js 倒计时结束后也回到这个文案） */
  const sendBtn = $('#send-code');
  if (sendBtn && typeof cfg.codeBtnText === 'string') {
    const label = cfg.codeBtnText || '获取验证码';
    sendBtn.dataset.codeLabel = label;
    if (!sendBtn.disabled) sendBtn.textContent = label;
  }

  /* 自定义 CSS */
  if (typeof cfg.customCss === 'string') {
    let st = document.getElementById('__authpage_style');
    if (!st) {
      st = document.createElement('style');
      st.id = '__authpage_style';
      document.head.appendChild(st);
    }
    st.textContent = cfg.customCss;
  }
}

/* ---------- 后台预览桥 ---------- */
function initPreview() {
  // 预览模式下禁用链接与提交，避免误跳走
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && a.getAttribute('href') && !a.getAttribute('href').startsWith('#')) e.preventDefault();
    if (e.target.closest('#send-code, button[type="submit"]')) e.preventDefault();
  }, true);
  document.addEventListener('submit', (e) => e.preventDefault(), true);

  const embedded = window.parent && window.parent !== window;
  if (!embedded) {
    // 新窗口单独打开预览：直接应用已保存配置，不跳登录态
    applySaved();
    return;
  }
  // 后台预览框通常比 980px 窄，标记后在桌面宽度下强制保留左侧宣传栏的紧凑两栏布局
  document.documentElement.setAttribute('data-auth-preview', '1');

  window.addEventListener('message', (ev) => {
    const d = ev.data;
    if (!d || d.type !== 'authpage-preview') return;
    if (d.page && d.page !== PAGE) return;
    applyConfig(d.config);
  });

  try { window.parent.postMessage({ type: 'authpage-ready', page: PAGE }, '*'); } catch (_) {}
}

async function applySaved() {
  try {
    const url = 'api.php?p=site/authpages&page=' + encodeURIComponent(PAGE);
    const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    applyConfig(data.config || data);
  } catch (_) {
    /* 拉取失败就保留 HTML 默认内容，不影响登录/注册 */
  }
}

async function boot() {
  if (PREVIEW) {
    initPreview();
    return;
  }
  await applySaved();
}

boot();

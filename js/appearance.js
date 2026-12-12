/**
 * 前台外观应用
 *
 * 三件事：
 *   1. 把后台配置的首页文案填进 DOM
 *   2. 按模块开关显示/隐藏首页区块
 *   3. 后台「外观设计」的实时预览：接收 postMessage，即时应用（不落库）
 *
 * CSS 变量部分由 <link href="appearance.php"> 负责，这里只管内容。
 */
const $ = (s) => document.querySelector(s);

/** 把配置应用到当前页面 */
function applyAppearance(cfg) {
  if (!cfg) return;

  const hero = cfg.hero || {};

  /* 大标题：主标题 + 强调词（强调词用渐变样式） */
  const titleEl = $('.hero-title');
  if (titleEl && (hero.title || hero.titleAccent)) {
    const main = escapeText(hero.title || '');
    const accent = escapeText(hero.titleAccent || '');
    titleEl.innerHTML = accent
      ? `${main}<br><span class="grad">${accent}</span>`
      : main;
  }

  /* 副标题 */
  const leadEl = $('.hero-lead');
  if (leadEl && hero.lead) leadEl.textContent = hero.lead;

  /* 首页各区块标题下的说明文字（按分类浏览 / 编辑精选 / 最新资源 / 社区动态） */
  document.querySelectorAll('[data-text]').forEach((el) => {
    const v = hero[el.dataset.text];
    if (v !== undefined) el.textContent = v;
  });

  /* 搜索框提示语 */
  const searchInput = $('#hero-search input[name="q"], #hero-search input');
  if (searchInput && hero.searchPlaceholder) {
    searchInput.placeholder = hero.searchPlaceholder;
  }

  /* 热门标签 */
  const tagsBox = $('.hero-tags');
  if (tagsBox && Array.isArray(hero.tags)) {
    if (!hero.tags.length) {
      // 站长清空了标签：整行隐藏，只留「热门：」没有意义
      tagsBox.style.display = 'none';
    } else {
      tagsBox.style.display = '';
      const links = hero.tags.map((t) =>
        `<a href="resources.html?q=${encodeURIComponent(t)}">${escapeText(t)}</a>`
      ).join('');
      tagsBox.innerHTML = `<span>热门：</span>${links}`;
    }
  }

  /* 背景图与遮罩 */
  const media = $('.hero-banner-media');
  if (media) {
    if (hero.media) {
      media.style.backgroundImage = `url("${hero.media.replace(/"/g, '')}")`;
      media.style.backgroundSize = 'cover';
      media.style.backgroundPosition = 'center';
    } else {
      media.style.backgroundImage = '';
    }
  }
  const veil = $('.hero-banner-veil');
  if (veil && typeof hero.veil === 'number') {
    // 遮罩用主背景色做半透明叠层，深浅由站长控制
    veil.style.background = `color-mix(in srgb, var(--bg) ${100 - hero.veil}%, transparent)`;
    veil.style.opacity = String(Math.max(0, Math.min(1, hero.veil / 100)));
  }

  /* 模块开关 */
  const mods = cfg.modules || {};
  document.querySelectorAll('[data-module]').forEach((el) => {
    const key = el.dataset.module;
    const on = mods[key] !== false;
    el.style.display = on ? '' : 'none';
  });
}

/** 预览模式：接收后台传来的临时配置 */
function initPreviewBridge() {
  const isPreview = new URLSearchParams(location.search).has('preview');
  if (!isPreview) return;

  // 预览时禁用站内跳转，避免误点跳出
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && a.getAttribute('href') && !a.getAttribute('href').startsWith('#')) {
      e.preventDefault();
    }
  }, true);

  window.addEventListener('message', (ev) => {
    const data = ev.data;
    if (!data || data.type !== 'appearance-preview') return;

    // 样式变量：动态插一段 style，优先级高于 link
    if (data.css) {
      let st = document.getElementById('__preview_style');
      if (!st) {
        st = document.createElement('style');
        st.id = '__preview_style';
        document.head.appendChild(st);
      }
      st.textContent = data.css;
    }
    applyAppearance(data.config);
    document.documentElement.style.visibility = 'visible';
  });

  // 告诉父窗口：我准备好了
  try { window.parent.postMessage({ type: 'appearance-ready' }, '*'); } catch (_) {}
}

function escapeText(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/** 启动 */
async function boot() {
  initPreviewBridge();

  // 预览模式下配置由 postMessage 给，不必自己拉
  if (new URLSearchParams(location.search).has('preview')) return;

  try {
    const res = await fetch('api.php?p=site/appearance', { credentials: 'same-origin' });
    if (!res.ok) return;
    const cfg = await res.json();
    applyAppearance(cfg);
  } catch (_) {
    /* 外观拉取失败不影响页面其余功能 */
  }
}

boot();

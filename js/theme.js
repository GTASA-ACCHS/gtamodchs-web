/**
 * 主题引擎
 *
 * 站长在后台选定主题与明暗模式，前端启动时从这里装配：
 *   1. 给 <html> 打上 data-theme / data-mode
 *   2. 动态加载 themes/<id>/theme.css 覆写设计令牌
 *   3. 动态加载 themes/<id>/theme.js，主题借此替换图标、卡片、logo 等渲染
 *
 * 主题包不需要改任何页面 HTML，也不需要构建步骤。
 */

const THEMES = new Set();      // 已装配过的主题 id
let systemWatcher = null;      // 系统深浅色监听（只注册一次）
let readyTimer = null;

/* ---------------- 明暗模式 ---------------- */

const MODE_KEY = 'nebula.mode';

/** 访客在页面上点过切换按钮时，以他的选择为准 */
function localMode() {
  try {
    const v = localStorage.getItem(MODE_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch (_) {
    return null;
  }
}

/** auto 跟随系统，其余原样返回；本地覆盖优先 */
export function resolveMode(mode) {
  const local = localMode();
  if (local) return local;
  if (mode === 'light' || mode === 'dark') return mode;
  const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
  return mq && mq.matches ? 'dark' : 'light';
}

function setMode(mode) {
  document.documentElement.dataset.mode = resolveMode(mode);
}

/** auto 模式下跟随系统切换（访客改系统主题后无需刷新） */
function watchSystem(mode) {
  if (systemWatcher || mode !== 'auto') return;
  const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
  if (!mq || !mq.addEventListener) return;
  systemWatcher = (e) => {
    // 访客手动切过之后，不再跟着系统变
    if (localMode()) return;
    document.documentElement.dataset.mode = e.matches ? 'dark' : 'light';
  };
  mq.addEventListener('change', systemWatcher);
}

/* ---------------- 资源加载 ---------------- */

function loadCss(id) {
  if (document.querySelector(`link[data-theme-css="${id}"]`)) return Promise.resolve();
  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `themes/${id}/theme.css`;
    link.dataset.themeCss = id;
    link.onload = () => resolve();
    link.onerror = () => {
      console.warn(`[theme] 主题样式加载失败：themes/${id}/theme.css`);
      resolve();
    };
    // 手工感样式层需要最后加载；主题包动态注入时插到它前面，
    // 否则主题里残留的渐变/圆角会盖掉统一后的视觉规则。
    const handmade = document.querySelector('link[href="css/handmade.css"], link[href="/css/handmade.css"]');
    if (handmade) document.head.insertBefore(link, handmade);
    else document.head.appendChild(link);
  });
}

async function loadJs(id) {
  try {
    const mod = await import(`../themes/${id}/theme.js`);
    if (typeof mod.default === 'function') await mod.default();
    else if (typeof mod.apply === 'function') await mod.apply();
  } catch (e) {
    // 主题没有 js 或脚本出错都不应该拖垮页面，样式依然生效
    console.warn(`[theme] 主题脚本未加载：themes/${id}/theme.js`, e);
  }
}

/* ---------------- 对外入口 ---------------- */

export async function applyTheme(meta) {
  const id = String((meta && meta.theme) || 'aurora');
  const mode = (meta && meta.themeMode) || 'auto';

  document.documentElement.dataset.theme = id;
  setMode(mode);
  watchSystem(mode);

  if (id === 'aurora' || THEMES.has(id)) return;
  THEMES.add(id);

  await loadCss(id);
  await loadJs(id);
  document.dispatchEvent(new CustomEvent('theme:applied', { detail: { id, mode } }));
}

/** 解除就绪前的隐藏（防闪烁） */
export function markReady() {
  if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
  const html = document.documentElement;
  if (html.dataset.ready === '1') return;
  html.dataset.ready = '1';
}

/** 兜底：任何脚本异常都不能让页面永远隐藏 */
export function armReadyFallback(ms = 2500) {
  readyTimer = setTimeout(markReady, ms);
}

/** 当前生效的主题与模式，调试用 */
export function currentTheme() {
  const h = document.documentElement;
  return { theme: h.dataset.theme, mode: h.dataset.mode };
}

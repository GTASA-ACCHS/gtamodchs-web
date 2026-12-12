/**
 * 日间 / 夜间一键切换
 *
 * 只覆盖当前访客浏览器（localStorage），不改站长的站点设置；
 * 主题引擎 applyTheme() 会读取这里的覆盖值，所以刷新页面不会跳回原模式。
 */

const KEY = 'nebula.mode';

const SUN = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/></svg>';

/** 本地覆盖值：'light' | 'dark' | null */
export function getModeOverride() {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch (_) {
    return null;
  }
}

/** 立即切换并记住，返回切换后的模式 */
export function toggleMode() {
  const cur = document.documentElement.dataset.mode === 'dark' ? 'dark' : 'light';
  const next = cur === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(KEY, next); } catch (_) {}
  document.documentElement.dataset.mode = next;
  window.dispatchEvent(new CustomEvent('mode:changed', { detail: { mode: next } }));
  return next;
}

/** 在指定容器里插入切换按钮（可传多个位置：前台导航、后台侧栏） */
export function initModeToggle(hosts) {
  for (const host of hosts) {
    if (!host || host.querySelector('[data-mode-toggle]')) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mode-toggle-btn';
    btn.dataset.modeToggle = '1';

    const sync = () => {
      const dark = document.documentElement.dataset.mode === 'dark';
      btn.innerHTML = dark ? SUN : MOON;   // 当前夜间 → 显示太阳（点它回日间）
      btn.title = dark ? '切换到日间模式' : '切换到夜间模式';
      btn.setAttribute('aria-label', btn.title);
    };

    btn.addEventListener('click', (e) => {
      // 后台按钮嵌在 logo 链接里，必须挡住冒泡，否则会跳回首页
      e.preventDefault();
      e.stopPropagation();
      toggleMode();
      sync();
    });
    window.addEventListener('mode:changed', sync);
    host.appendChild(btn);
    sync();
  }
}

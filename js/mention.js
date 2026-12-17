/* @ 提及自动补全：在 textarea 中输入 @前缀 时搜索站内用户，支持鼠标与键盘选择 */
import { get, escapeHtml } from './api.js?v=57f83653';
import { avatarHtml } from './ui.js?v=57f83653';

const CACHE_MAX = 40;
const DEBOUNCE_MS = 160;

const MIRROR_PROPS = [
  'boxSizing', 'width', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
  'borderStyle', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize', 'lineHeight', 'fontFamily',
  'textAlign', 'textTransform', 'textIndent', 'letterSpacing', 'wordSpacing', 'tabSize', 'wordBreak',
  'overflowWrap',
];

/** 计算 textarea 光标处的视口坐标（用镜像 div 测量，适配多行与滚动） */
function caretCoords(ta, pos) {
  const cs = getComputedStyle(ta);
  const div = document.createElement('div');
  for (const k of MIRROR_PROPS) div.style[k] = cs[k];
  div.style.position = 'absolute';
  div.style.top = '0';
  div.style.left = '-9999px';
  div.style.visibility = 'hidden';
  div.style.whiteSpace = 'pre-wrap';
  div.style.wordWrap = 'break-word';
  div.style.height = 'auto';
  div.textContent = ta.value.slice(0, pos);
  const marker = document.createElement('span');
  marker.textContent = '\u200b';
  div.appendChild(marker);
  document.body.appendChild(div);

  const rect = ta.getBoundingClientRect();
  const x = rect.left + marker.offsetLeft - ta.scrollLeft + (parseFloat(cs.borderLeftWidth) || 0);
  const y = rect.top + marker.offsetTop - ta.scrollTop + (parseFloat(cs.borderTopWidth) || 0);
  const lineHeight = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 14) * 1.5;
  div.remove();
  return { x, y, lineHeight };
}

/**
 * 给 textarea 挂上 @ 提及补全。返回 { destroy } 可用于清理。
 * 具体 @ 通知由后端 notify_mentions 解析正文完成，这里只负责输入辅助。
 */
export function attachMention(textarea) {
  if (!textarea) return null;

  let menu = null;
  let items = [];
  let activeIndex = -1;
  let query = '';
  let tokenStart = -1;
  let timer = 0;
  let reqSeq = 0;
  let composing = false;
  const cache = new Map();

  const context = () => {
    const pos = textarea.selectionStart ?? 0;
    if (pos !== (textarea.selectionEnd ?? pos)) return null;
    const before = textarea.value.slice(0, pos);
    const m = /(?:^|[^A-Za-z0-9_.])[@＠]([A-Za-z0-9_\u4e00-\u9fa5]{0,20})$/.exec(before);
    if (!m) return null;
    const q = m[1];
    return { q, start: pos - q.length - 1, end: pos };
  };

  const placeMenu = () => {
    if (!menu) return;
    const pos = textarea.selectionEnd ?? textarea.value.length;
    const c = caretCoords(textarea, pos);
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = c.x;
    let top = c.y + c.lineHeight + 4;
    if (left + mw > vw - 8) left = vw - mw - 8;
    if (left < 8) left = 8;
    if (top + mh > vh - 8) top = c.y - mh - 4;
    if (top < 8) top = 8;
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
  };

  const renderMenu = () => {
    if (!menu) return;
    if (!items.length) {
      menu.innerHTML = '<div class="mention-empty">没有可提及的用户</div>';
      placeMenu();
      return;
    }
    menu.innerHTML = items.map((u, i) => `
      <button type="button" class="mention-item${i === activeIndex ? ' is-active' : ''}" data-i="${i}" role="option" aria-selected="${i === activeIndex}">
        ${avatarHtml(u, 'sm')}
        <span class="mention-name">@${escapeHtml(u.username)}</span>
        ${u.role === 'admin' ? '<span class="mention-role">管理员</span>' : u.role === 'moderator' ? '<span class="mention-role">版主</span>' : ''}
      </button>`).join('');
    placeMenu();
  };

  const ensureMenu = () => {
    if (menu) return;
    menu = document.createElement('div');
    menu.className = 'mention-menu';
    menu.setAttribute('role', 'listbox');
    // 防止点击候选项时 textarea 失焦
    menu.addEventListener('mousedown', (e) => e.preventDefault());
    menu.addEventListener('click', (e) => {
      const btn = e.target.closest('.mention-item');
      if (btn) pick(Number(btn.dataset.i));
    });
    document.body.appendChild(menu);
  };

  const closeMenu = () => {
    clearTimeout(timer);
    if (menu) { menu.remove(); menu = null; }
    items = [];
    activeIndex = -1;
    query = '';
    tokenStart = -1;
  };

  const fetchUsers = async (q) => {
    const key = q.toLowerCase();
    if (cache.has(key)) return cache.get(key);
    const res = await get('/api/users/search?q=' + encodeURIComponent(q));
    const list = Array.isArray(res?.items) ? res.items : [];
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(key, list);
    return list;
  };

  const handleInput = () => {
    if (composing) return;
    const c = context();
    if (!c) { closeMenu(); return; }
    // 只输入 @ 时也打开候选（后端 q 为空会返回活跃用户列表）
    if (menu && c.q === query && c.start === tokenStart) return;

    query = c.q;
    tokenStart = c.start;
    ensureMenu();
    const cached = cache.get(query.toLowerCase());
    if (cached) {
      clearTimeout(timer);
      reqSeq++;
      items = cached;
      activeIndex = items.length ? 0 : -1;
      renderMenu();
      return;
    }

    clearTimeout(timer);
    const q = query;
    const seq = ++reqSeq;
    items = [];
    activeIndex = -1;
    menu.innerHTML = '<div class="mention-empty">搜索中…</div>';
    placeMenu();
    timer = setTimeout(async () => {
      try {
        const list = await fetchUsers(q);
        if (seq !== reqSeq) return;
        const cur = context();
        if (!cur || cur.q !== q) return;
        items = list;
        activeIndex = items.length ? 0 : -1;
        renderMenu();
      } catch (e) {
        if (seq !== reqSeq) return;
        items = [];
        activeIndex = -1;
        if (menu) {
          menu.innerHTML = `<div class="mention-empty">${escapeHtml(e?.message || '加载失败，请稍后重试')}</div>`;
          placeMenu();
        }
      }
    }, DEBOUNCE_MS);
  };

  const pick = (index) => {
    const u = items[index];
    if (!u) return;
    const end = textarea.selectionEnd ?? textarea.value.length;
    const start = context()?.start ?? tokenStart;
    closeMenu();
    if (start == null || start < 0) return;
    textarea.setRangeText('@' + u.username + ' ', start, end, 'end');
    textarea.focus();
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  };

  const onKeyDown = (e) => {
    if (composing || e.isComposing || !menu) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown') {
      if (!items.length) return;
      e.preventDefault();
      activeIndex = (activeIndex + 1) % items.length;
      renderMenu();
    } else if (e.key === 'ArrowUp') {
      if (!items.length) return;
      e.preventDefault();
      activeIndex = (activeIndex - 1 + items.length) % items.length;
      renderMenu();
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      if (!items.length || activeIndex < 0) return;
      e.preventDefault();
      pick(activeIndex);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu();
    }
  };

  const onBlur = () => closeMenu();
  const onDocDown = (e) => {
    if (!menu) return;
    if (e.target === textarea || menu.contains(e.target)) return;
    closeMenu();
  };
  const onViewport = () => { if (menu) placeMenu(); };
  const onCompStart = () => { composing = true; };
  const onCompEnd = () => { composing = false; handleInput(); };

  textarea.addEventListener('input', handleInput);
  textarea.addEventListener('keydown', onKeyDown);
  textarea.addEventListener('blur', onBlur);
  textarea.addEventListener('compositionstart', onCompStart);
  textarea.addEventListener('compositionend', onCompEnd);
  document.addEventListener('mousedown', onDocDown, true);
  window.addEventListener('resize', onViewport);
  window.addEventListener('scroll', onViewport, true);

  return {
    destroy() {
      closeMenu();
      textarea.removeEventListener('input', handleInput);
      textarea.removeEventListener('keydown', onKeyDown);
      textarea.removeEventListener('blur', onBlur);
      textarea.removeEventListener('compositionstart', onCompStart);
      textarea.removeEventListener('compositionend', onCompEnd);
      document.removeEventListener('mousedown', onDocDown, true);
      window.removeEventListener('resize', onViewport);
      window.removeEventListener('scroll', onViewport, true);
    },
  };
}

/**
 * 表情包：清单加载、内容里的 [sticker:标识] 渲染、输入框表情选择面板。
 * 仅使用站点素材库里启用中的表情；未知标记保留原文，不渲染任意外链。
 */
import { get, escapeHtml } from './api.js?v=2c221197';

let stickerList = [];
let stickerMap = new Map();
let loaded = false;
let loadPromise = null;

/** 拉取并缓存启用中的表情清单（失败不抛错，渲染时标记按原文显示） */
export async function loadStickers(force = false) {
  if (loaded && !force) return stickerList;
  if (loadPromise && !force) return loadPromise;
  loadPromise = (async () => {
    try {
      const d = await get('/api/site/stickers');
      stickerList = Array.isArray(d.stickers) ? d.stickers : [];
      stickerMap = new Map(stickerList.map((s) => [s.name, s]));
      loaded = true;
    } catch (_) {
      stickerList = [];
      stickerMap = new Map();
    }
    return stickerList;
  })();
  try {
    return await loadPromise;
  } finally {
    loadPromise = null;
  }
}

export function getStickers() {
  return stickerList;
}

/** 把文本节点里的 [sticker:name] 替换为图片；跳过链接 / 代码块等区域 */
function replaceTextNode(node) {
  const text = node.nodeValue || '';
  if (!text.includes('[sticker:')) return;
  const re = /\[sticker:([a-z0-9][a-z0-9_-]{0,39})\]/g;
  let m;
  let last = 0;
  let frag = null;
  while ((m = re.exec(text))) {
    const item = stickerMap.get(m[1]);
    if (!item) continue;
    if (!frag) frag = document.createDocumentFragment();
    if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
    const img = document.createElement('img');
    img.className = 'sticker-inline';
    img.src = item.url;
    img.alt = '[' + (item.label || '表情') + ']';
    img.title = item.label || '表情';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.dataset.sticker = item.name;
    frag.appendChild(img);
    last = m.index + m[0].length;
  }
  if (frag) {
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }
}

/** 已转义/已渲染 HTML 字符串里的表情标记替换为图片 */
export function renderStickersInHtml(html) {
  const src = String(html ?? '');
  if (!src.includes('[sticker:') || !stickerMap.size) return src;
  if (typeof document === 'undefined') return src;
  const tpl = document.createElement('template');
  tpl.innerHTML = src;
  const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const p = node.parentElement;
      // 顶层纯文本节点没有 parentElement（挂在 DocumentFragment 下），也要允许替换
      if (p && p.closest('a, code, pre, script, style, textarea')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) replaceTextNode(node);
  return tpl.innerHTML;
}

/** 纯文本（会先转义）里的表情标记替换为图片，用于私信等非 Markdown 场景 */
export function renderStickerText(text) {
  return renderStickersInHtml(escapeHtml(text ?? ''));
}

/* ============================================================
   输入框表情选择面板
   ============================================================ */

let panel = null;
let activeInput = null;
let activeButton = null;
let activeGroup = '全部';
let pickerQuery = '';
let onDocClick = null;
let onDocKey = null;
let onViewport = null;

function closePicker() {
  if (panel) panel.hidden = true;
  activeInput = null;
  activeButton = null;
  if (onDocClick) { document.removeEventListener('click', onDocClick, true); onDocClick = null; }
  if (onDocKey) { document.removeEventListener('keydown', onDocKey, true); onDocKey = null; }
  if (onViewport) {
    window.removeEventListener('resize', onViewport);
    window.removeEventListener('scroll', onViewport, true);
    onViewport = null;
  }
}

function ensurePanel() {
  if (panel) return panel;
  panel = document.createElement('div');
  panel.className = 'sticker-picker';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '选择表情包');
  panel.addEventListener('click', (e) => e.stopPropagation());
  document.body.appendChild(panel);
  return panel;
}

function groupsOf() {
  const out = [];
  for (const s of stickerList) {
    const g = s.group || '默认';
    if (!out.includes(g)) out.push(g);
  }
  return out;
}

function filteredStickers() {
  const q = pickerQuery.trim().toLowerCase();
  return stickerList.filter((s) => {
    const g = s.group || '默认';
    if (activeGroup !== '全部' && g !== activeGroup) return false;
    if (!q) return true;
    return [s.label, s.name, g, s.keywords || ''].join(' ').toLowerCase().includes(q);
  });
}

function paintPicker() {
  if (!panel) return;
  const groups = ['全部', ...groupsOf()];
  if (!groups.includes(activeGroup)) activeGroup = '全部';
  panel.innerHTML = `
    <div class="sticker-picker-tabs" role="tablist">
      ${groups.map((g) => `<button type="button" class="sticker-picker-tab${g === activeGroup ? ' is-on' : ''}" data-sg="${escapeHtml(g)}">${escapeHtml(g)}</button>`).join('')}
    </div>
    <div class="sticker-picker-search">
      <input class="input" type="search" id="sticker-picker-q" placeholder="搜索表情…" value="${escapeHtml(pickerQuery)}" autocomplete="off">
    </div>
    <div class="sticker-picker-grid" id="sticker-picker-grid"></div>`;

  const tabs = panel.querySelector('.sticker-picker-tabs');
  tabs?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sg]');
    if (!b) return;
    activeGroup = b.dataset.sg;
    panel.querySelectorAll('[data-sg]').forEach((x) => x.classList.toggle('is-on', x === b));
    paintGrid();
  });
  const input = panel.querySelector('#sticker-picker-q');
  input?.addEventListener('input', () => {
    pickerQuery = input.value;
    paintGrid();
  });
  paintGrid();
  positionPicker();
}

function paintGrid() {
  const grid = panel?.querySelector('#sticker-picker-grid');
  if (!grid) return;
  if (!stickerList.length) {
    grid.innerHTML = '<div class="sticker-picker-empty">站长还没有添加表情包</div>';
    return;
  }
  const list = filteredStickers();
  if (!list.length) {
    grid.innerHTML = '<div class="sticker-picker-empty">没有匹配的表情</div>';
    return;
  }
  grid.innerHTML = list.map((s) => `
    <button type="button" class="sticker-pick-item" data-pick="${escapeHtml(s.name)}" title="${escapeHtml(s.label || '表情')}">
      <img src="${escapeHtml(s.url)}" alt="${escapeHtml(s.label || '表情')}" loading="lazy" decoding="async">
      <span>${escapeHtml(s.label || '')}</span>
    </button>`).join('');
  grid.onclick = (e) => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    insertSticker(b.dataset.pick);
  };
}

function positionPicker() {
  if (!panel || panel.hidden) return;
  const btn = activeButton;
  const width = Math.min(344, Math.max(240, window.innerWidth - 16));
  panel.style.width = width + 'px';
  const rect = btn ? btn.getBoundingClientRect() : { left: 8, top: 200, bottom: 232 };
  const ph = Math.min(panel.offsetHeight || 340, 380);
  let left = rect.left;
  if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
  if (left < 8) left = 8;
  let top = rect.top - ph - 8;
  if (top < 8) top = Math.min(rect.bottom + 8, window.innerHeight - ph - 8);
  if (top < 8) top = 8;
  panel.style.left = left + 'px';
  panel.style.top = top + 'px';
}

function insertSticker(name) {
  if (!activeInput) return;
  const item = stickerMap.get(name);
  if (!item) return;
  const marker = `[sticker:${item.name}]`;
  const input = activeInput;
  const start = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
  const end = typeof input.selectionEnd === 'number' ? input.selectionEnd : start;
  input.value = input.value.slice(0, start) + marker + input.value.slice(end);
  const pos = start + marker.length;
  try { input.selectionStart = input.selectionEnd = pos; } catch (_) {}
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
  closePicker();
}

async function openPicker(button, input) {
  activeButton = button;
  activeInput = input;
  ensurePanel();
  if (!loaded) {
    // 首次打开时再尝试加载（失败时按空列表展示）
    panel.hidden = false;
    panel.innerHTML = '<div class="sticker-picker-empty">加载表情中…</div>';
    positionPicker();
    await loadStickers();
  }
  if (activeButton !== button) return;
  panel.hidden = false;
  paintPicker();

  onDocClick = (e) => {
    if (!panel || panel.hidden) return;
    if (panel.contains(e.target) || (activeButton && activeButton.contains(e.target))) return;
    closePicker();
  };
  onDocKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closePicker(); }
  };
  onViewport = () => { if (panel && !panel.hidden) positionPicker(); };
  document.addEventListener('click', onDocClick, true);
  document.addEventListener('keydown', onDocKey, true);
  window.addEventListener('resize', onViewport);
  window.addEventListener('scroll', onViewport, true);
}

/** 把表情按钮绑定到输入框（textarea）；可对动态重建的表单反复调用 */
export function attachStickerPicker({ input, button } = {}) {
  if (!input || !button) return;
  if (button.dataset.stickerBound === '1') return;
  button.dataset.stickerBound = '1';
  button.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (button.disabled) return;
    if (panel && !panel.hidden && activeButton === button) {
      closePicker();
      return;
    }
    await openPicker(button, input);
  });
}

/**
 * 我的资源库（前端）
 * - 依赖 api.js（请求/toast/格式化）、ui.js（认证/布局/弹窗）、image-viewer.js（图片灯箱）
 * - 数据与删除保护全在服务端；本页只负责展示与交互，不信任前端状态。
 */
import { api, get, post, patch, del, toast, fmtSize, fmtDate, escapeHtml, apiUrl } from './api.js?v=e628144e';
import { initLayout, getMe, requireLogin, initModalA11y, formModal, confirmDialog, icon } from './ui.js?v=e628144e';
import { openImageViewer } from './image-viewer.js?v=e628144e';

const MAX_UPLOAD_TIMEOUT = 5 * 60 * 1000;

const state = {
  view: 'active',        // active | trash
  kind: '',              // '' | image | archive
  q: '',
  sort: 'newest',
  page: 1,
  pageSize: 24,
  mode: localStorage.getItem('nebula.lib.mode') === 'list' ? 'list' : 'grid',
  selected: new Set(),
  items: [],
  cfg: null,
  quota: null,
};

const $ = (s) => document.querySelector(s);
const content = () => $('#lib-content');

/* ---------- 启动 ---------- */
async function boot() {
  await initLayout('creator');
  initModalA11y();
  const me = await getMe();
  if (!me) { requireLogin(); return; }

  bindToolbar();
  await loadConfig();
  await Promise.all([loadQuota(), loadItems()]);
}

async function loadConfig() {
  try {
    state.cfg = await get('/api/library/config');
  } catch (e) {
    toast(e.message, 'error');
    state.cfg = { maxMb: 4096, remote: false, imageExt: [], archiveExt: [], trashDays: 7 };
  }
}

async function loadQuota() {
  try {
    state.quota = await get('/api/library/quota');
    $('#lib-stat-count').textContent = String(state.quota.count ?? 0);
    $('#lib-stat-size').textContent = fmtSize(state.quota.bytes || 0);
    $('#lib-stat-trash').textContent = `回收站 ${state.quota.trashCount || 0} 件`;
  } catch (_) {}
}

async function loadItems() {
  const host = content();
  host.innerHTML = '<div class="skeleton lib-skeleton"></div>';
  state.selected.clear();
  const params = new URLSearchParams({
    view: state.view, page: String(state.page), pageSize: String(state.pageSize), sort: state.sort,
  });
  if (state.kind) params.set('kind', state.kind);
  if (state.q) params.set('q', state.q);
  try {
    const d = await get('/api/library/items?' + params.toString());
    state.items = d.items || [];
    render();
    renderPager(d);
    updateBatchBar();
  } catch (e) {
    host.innerHTML = `<div class="lib-empty">${escapeHtml(e.message || '加载失败')}</div>`;
  }
}

/* ---------- 渲染 ---------- */
function render() {
  const host = content();
  if (!state.items.length) {
    host.innerHTML = `<div class="lib-empty">
      <div class="lib-empty-ico">${icon('layers', 34)}</div>
      <div>${state.view === 'trash' ? '回收站是空的' : (state.q ? '没有匹配的文件' : '这里还没有文件')}</div>
      <p>${state.view === 'trash' ? '删除的文件会在这里保留 ' + (state.cfg?.trashDays || 7) + ' 天' : '上传图片或压缩包，随时在这里管理'}</p>
    </div>`;
    host.className = 'lib-content lib-empty-wrap';
    return;
  }
  host.className = 'lib-content ' + (state.mode === 'grid' ? 'lib-grid' : 'lib-list');
  host.innerHTML = state.items.map(cardHtml).join('');
  bindCards();
}

function cardHtml(it) {
  const checked = state.selected.has(it.id) ? ' checked' : '';
  const img = it.isImage
    ? `<div class="lib-thumb"><img src="${escapeHtml(it.previewUrl)}" alt="${escapeHtml(it.name)}" loading="lazy" decoding="async" data-iv-src="${escapeHtml(it.previewUrl)}"></div>`
    : `<div class="lib-thumb lib-thumb-file"><span class="lib-file-ext">${escapeHtml((it.ext || 'FILE').toUpperCase())}</span></div>`;
  const meta = state.view === 'trash'
    ? `<span>剩余 ${it.remainingDays ?? '—'} 天</span>`
    : `<span>${fmtSize(it.size)}</span><span class="lib-dot">·</span><span>${fmtDate(it.createdAt)}</span>`;
  return `<article class="lib-card${state.selected.has(it.id) ? ' is-selected' : ''}" data-id="${it.id}">
    <label class="lib-check"><input type="checkbox" data-sel="${it.id}" aria-label="选择 ${escapeHtml(it.name)}"${checked}></label>
    ${img}
    <div class="lib-card-body">
      <div class="lib-name" title="${escapeHtml(it.name)}">${escapeHtml(it.name)}</div>
      <div class="lib-meta">${meta}</div>
    </div>
    <div class="lib-card-actions">${cardActions(it)}</div>
  </article>`;
}

function cardActions(it) {
  if (state.view === 'trash') {
    return `<button type="button" class="mini-btn" data-act="restore" data-id="${it.id}">恢复</button>
      <button type="button" class="mini-btn danger" data-act="destroy" data-id="${it.id}">彻底删除</button>`;
  }
  return `${it.isImage ? `<button type="button" class="mini-btn" data-act="preview" data-id="${it.id}">预览</button>` : ''}
    <button type="button" class="mini-btn" data-act="rename" data-id="${it.id}">重命名</button>
    <button type="button" class="mini-btn" data-act="download" data-id="${it.id}">下载</button>
    <button type="button" class="mini-btn danger" data-act="trash" data-id="${it.id}">删除</button>`;
}

function bindCards() {
  content().querySelectorAll('[data-sel]').forEach((el) => {
    el.addEventListener('change', () => {
      const id = Number(el.dataset.sel);
      if (el.checked) state.selected.add(id); else state.selected.delete(id);
      el.closest('.lib-card').classList.toggle('is-selected', el.checked);
      updateBatchBar();
    });
  });
  // 图片缩略图点击 → 灯箱（同组 = 当前列表全部图片）
  content().querySelectorAll('.lib-thumb img[data-iv-src]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const imgs = state.items.filter((x) => x.isImage);
      const start = imgs.findIndex((x) => Number(el.closest('.lib-card').dataset.id) === x.id);
      openImageViewer(imgs.map((x) => ({ src: x.previewUrl, alt: x.name })), Math.max(0, start));
    });
  });
  content().querySelectorAll('[data-act]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      handleAction(btn.dataset.act, Number(btn.dataset.id));
    });
  });
}

function itemById(id) { return state.items.find((x) => x.id === id); }

async function handleAction(act, id) {
  const it = itemById(id);
  if (!it) return;
  try {
    if (act === 'preview') {
      const imgs = state.items.filter((x) => x.isImage);
      openImageViewer(imgs.map((x) => ({ src: x.previewUrl, alt: x.name })), imgs.findIndex((x) => x.id === id));
    } else if (act === 'download') {
      window.location.href = it.downloadUrl;
    } else if (act === 'rename') {
      const r = await formModal({
        title: '重命名', subtitle: '只改显示名称，不影响文件内容', submitText: '保存',
        fields: [{ name: 'name', label: '名称', value: it.name }],
        onSubmit: async (v) => {
          if (!v.name) { toast('名称不能为空', 'error'); throw new Error('empty'); }
          await patch(`/api/library/items/${id}`, { name: v.name });
          return true;
        },
      });
      if (r) { toast('已重命名'); await loadItems(); }
    } else if (act === 'trash') {
      const okDel = await confirmDialog({ title: '移入回收站', message: `将「${it.name}」移入回收站？${state.cfg?.trashDays || 7} 天后自动清理。`, confirmText: '移入', danger: true });
      if (!okDel) return;
      await del(`/api/library/items/${id}`);
      toast('已移入回收站'); await Promise.all([loadQuota(), loadItems()]);
    } else if (act === 'restore') {
      await post(`/api/library/trash/${id}/restore`, {});
      toast('已恢复'); await Promise.all([loadQuota(), loadItems()]);
    } else if (act === 'destroy') {
      const okDel = await confirmDialog({ title: '彻底删除', message: `彻底删除「${it.name}」？此操作不可恢复。`, confirmText: '删除', danger: true });
      if (!okDel) return;
      await del(`/api/library/trash/${id}`);
      toast('已彻底删除'); await Promise.all([loadQuota(), loadItems()]);
    }
  } catch (e) {
    toast(e.message || '操作失败', 'error');
  }
}

/* ---------- 批量 ---------- */
function updateBatchBar() {
  const bar = $('#lib-batchbar');
  const n = state.selected.size;
  $('#lib-sel-count').textContent = String(n);
  bar.classList.toggle('hidden', n === 0);
  const box = $('#lib-batch-actions');
  if (!n) { box.innerHTML = ''; return; }
  if (state.view === 'trash') {
    box.innerHTML = `<button type="button" class="mini-btn" data-batch="restore">恢复</button>
      <button type="button" class="mini-btn danger" data-batch="destroy">彻底删除</button>`;
  } else {
    box.innerHTML = `<button type="button" class="mini-btn" data-batch="download">下载</button>
      <button type="button" class="mini-btn danger" data-batch="trash">移入回收站</button>`;
  }
  box.querySelectorAll('[data-batch]').forEach((b) => {
    b.onclick = () => runBatch(b.dataset.batch);
  });
}

async function runBatch(action) {
  const ids = [...state.selected];
  if (!ids.length) return;
  if (action === 'download') {
    ids.forEach((id) => { const it = itemById(id); if (it) window.open(it.downloadUrl, '_blank'); });
    return;
  }
  const label = action === 'trash' ? '移入回收站' : (action === 'restore' ? '恢复' : '彻底删除');
  const okDel = await confirmDialog({
    title: `批量${label}`, message: `确定${label}选中的 ${ids.length} 个文件？${action === 'destroy' ? '此操作不可恢复。' : ''}`,
    confirmText: label, danger: action !== 'restore',
  });
  if (!okDel) return;
  try {
    const d = await post('/api/library/batch', { action, ids });
    const skipped = d.skipped || [];
    if (skipped.length) {
      toast(`成功 ${d.done.length} 项，${skipped.length} 项跳过：${skipped[0].reason}`, 'warn', 5000);
    } else {
      toast(`已${label} ${d.done.length} 项`);
    }
    await Promise.all([loadQuota(), loadItems()]);
  } catch (e) { toast(e.message, 'error'); }
}

/* ---------- 上传 ---------- */
function bindUpload() {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = [...(state.cfg?.imageExt || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif']), ...(state.cfg?.archiveExt || ['zip', 'rar', '7z'])].map((x) => '.' + x).join(',');
  input.style.display = 'none';
  document.body.appendChild(input);
  input.addEventListener('change', async () => {
    const files = [...input.files];
    input.value = '';
    if (!files.length) return;
    toast(`开始上传 ${files.length} 个文件…`);
    let ok = 0;
    for (const f of files) {
      try { await uploadOne(f); ok++; }
      catch (e) { toast(`${f.name}：${e.message}`, 'error', 5000); }
    }
    if (ok) { toast(`已上传 ${ok} 个文件`); await Promise.all([loadQuota(), loadItems()]); }
  });
  $('#lib-upload-btn').addEventListener('click', () => input.click());
}

async function uploadOne(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const isArchive = ['zip', 'rar', '7z'].includes(ext);
  if (!isArchive && !['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'].includes(ext)) {
    throw new Error('不支持的文件类型');
  }
  const kind = isArchive ? 'archive' : 'image';
  const dims = kind === 'image' ? await readDims(file) : { width: 0, height: 0 };
  const base = { filename: file.name, size: file.size, kind, source: 'upload', sourceId: '', ...dims };

  if (!state.cfg?.remote) {
    const form = new FormData();
    form.append('file', file);
    Object.entries(base).forEach(([k, v]) => form.append(k, String(v)));
    await api('/api/library/upload', { method: 'POST', form, timeout: MAX_UPLOAD_TIMEOUT });
    return;
  }
  // 对象存储：sign → PUT → confirm
  const s = await post('/api/library/sign', { filename: file.name, size: file.size, kind });
  await putDirect(s.uploadUrl, file);
  await post('/api/library/confirm', { ...base, objectKey: s.objectKey });
}

function putDirect(url, file) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.timeout = MAX_UPLOAD_TIMEOUT;
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300) ? resolve() : reject(new Error('上传到存储失败（' + xhr.status + '）'));
    xhr.onerror = () => reject(new Error('网络错误，检查存储 CORS 设置'));
    xhr.ontimeout = () => reject(new Error('上传超时'));
    xhr.send(file);
  });
}

function readDims(file) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => { resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = () => { resolve({ width: 0, height: 0 }); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

/* ---------- 工具条 / 分页 ---------- */
let qTimer = null;
function bindToolbar() {
  document.querySelectorAll('.lib-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.lib-tab').forEach((t) => { t.classList.toggle('active', t === tab); t.setAttribute('aria-selected', String(t === tab)); });
      state.kind = tab.dataset.kind; state.page = 1; loadItems();
    });
  });
  $('#lib-q').addEventListener('input', (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; loadItems(); }, 280);
  });
  $('#lib-sort').addEventListener('change', (e) => { state.sort = e.target.value; state.page = 1; loadItems(); });
  $('#lib-view-toggle').addEventListener('click', () => {
    state.mode = state.mode === 'grid' ? 'list' : 'grid';
    localStorage.setItem('nebula.lib.mode', state.mode);
    $('#lib-view-toggle').textContent = state.mode === 'grid' ? '☷' : '▦';
    render();
  });
  $('#lib-view-toggle').textContent = state.mode === 'grid' ? '☷' : '▦';
  $('#lib-trash-toggle').addEventListener('click', (e) => {
    state.view = state.view === 'active' ? 'trash' : 'active';
    state.page = 1;
    e.currentTarget.setAttribute('aria-pressed', String(state.view === 'trash'));
    e.currentTarget.textContent = state.view === 'trash' ? '返回文件' : '回收站';
    loadItems();
  });
  $('#lib-sel-clear').addEventListener('click', () => { state.selected.clear(); render(); updateBatchBar(); });
}

function renderPager(d) {
  const host = $('#lib-pager');
  const page = d.page || 1, total = d.total || 0, size = d.pageSize || state.pageSize;
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) { host.innerHTML = ''; return; }
  host.innerHTML = `<button type="button" class="mini-btn" data-pg="prev" ${page <= 1 ? 'disabled' : ''}>上一页</button>
    <span class="lib-pg-info">第 ${page} / ${pages} 页 · 共 ${total} 项</span>
    <button type="button" class="mini-btn" data-pg="next" ${page >= pages ? 'disabled' : ''}>下一页</button>`;
  host.querySelectorAll('[data-pg]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.pg === 'prev' && state.page > 1) state.page--;
      else if (b.dataset.pg === 'next' && state.page < pages) state.page++;
      else return;
      loadItems();
      content().scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  });
}

boot();

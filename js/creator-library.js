import { api, get, post, patch, del, toast, fmtNum, fmtSize, fmtDate, escapeHtml } from './api.js?v=7a6272d0';
import { icon, formModal, confirmDialog } from './ui.js?v=7a6272d0';
import { openImageViewer } from './image-viewer.js?v=7a6272d0';
import { openVideoModal } from './video-player.js?v=7a6272d0';

const MODE_KEY = 'nebula.lib.mode';
const MAX_UPLOAD_TIMEOUT = 5 * 60 * 1000;

/**
 * 创作中心「我的资源库」面板
 * - 只在创作中心内渲染，不再跳转独立 library.html
 * - 返回 { refresh }，由 creator.js 在进入面板时调用
 */
export function initCreatorLibrary({ root, me }) {
  if (!root) return { refresh() {} };
  if (root.dataset.libReady === '1' && root.__libApi) return root.__libApi;
  const $ = (s, r = root) => r.querySelector(s);
  const $$ = (s, r = root) => Array.from(r.querySelectorAll(s));

  const state = {
    view: 'active',       // active | trash
    kind: '',             // '' | image | archive
    q: '',
    sort: 'newest',
    page: 1,
    pageSize: 24,
    mode: 'grid',         // grid | list
    selected: new Set(),
    items: [],
    cfg: null,
    quota: null,
  };
  try { if (localStorage.getItem(MODE_KEY) === 'list') state.mode = 'list'; } catch (_) {}

  let loadSeq = 0;
  let qTimer = 0;
  let uploading = false;
  let uploadInput = null;
  let lastPages = 1;

  const host = $('#lib-content');
  const pager = $('#lib-pager');
  const batchbar = $('#lib-batchbar');
  const reduceMotion = () => {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; }
  };

  /* ---------- 工具条状态 ---------- */
  function applyToolbarUI() {
    $$('.lib-tab', root).forEach((tab) => {
      const on = tab.dataset.kind === state.kind;
      tab.classList.toggle('active', on);
      tab.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const trashBtn = $('#lib-trash-toggle');
    if (trashBtn) {
      const on = state.view === 'trash';
      trashBtn.classList.toggle('active', on);
      trashBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      trashBtn.textContent = on ? '返回文件' : '回收站';
      trashBtn.setAttribute('aria-label', on ? '返回文件列表' : '查看回收站');
      trashBtn.title = trashBtn.getAttribute('aria-label');
    }
    const viewBtn = $('#lib-view-toggle');
    if (viewBtn) {
      const toList = state.mode === 'grid';
      viewBtn.textContent = toList ? '切换列表' : '切换网格';
      viewBtn.setAttribute('aria-label', toList ? '切换为列表视图' : '切换为网格视图');
      viewBtn.title = viewBtn.getAttribute('aria-label');
    }
    const sortSel = $('#lib-sort');
    if (sortSel && sortSel.value !== state.sort) sortSel.value = state.sort;
  }

  /* ---------- 数据加载 ---------- */
  async function loadConfig() {
    if (state.cfg) return;
    try {
      state.cfg = await get('/api/library/config');
    } catch (_) {
      state.cfg = { maxMb: 4096, imageExt: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'], archiveExt: ['zip', 'rar', '7z'], videoExt: ['mp4', 'webm'], trashDays: 7, remote: false };
    }
  }

  async function loadQuota() {
    try {
      const q = await get('/api/library/quota');
      state.quota = q;
      const set = (sel, val) => { const el = $(sel); if (el) el.textContent = val; };
      set('#lib-stat-count', fmtNum(Number(q.count) || 0));
      set('#lib-stat-size', fmtSize(Number(q.bytes) || 0));
      set('#lib-stat-trash', fmtNum(Number(q.trashCount) || 0));
    } catch (_) { /* 配额失败不阻塞列表 */ }
  }

  function renderSkeleton() {
    if (!host) return;
    host.className = 'lib-content';
    host.setAttribute('aria-busy', 'true');
    host.innerHTML = `<div class="lib-skeleton-grid" aria-hidden="true">${'<div class="skeleton lib-skeleton"></div>'.repeat(4)}</div>`;
    if (pager) pager.innerHTML = '';
  }

  async function loadItems() {
    if (!host) return;
    const seq = ++loadSeq;
    state.selected.clear();
    updateBatchBar();
    renderSkeleton();
    const params = new URLSearchParams({
      view: state.view, page: String(state.page), pageSize: String(state.pageSize), sort: state.sort,
    });
    if (state.kind) params.set('kind', state.kind);
    if (state.q) params.set('q', state.q);
    try {
      const d = await get('/api/library/items?' + params.toString());
      if (seq !== loadSeq) return;
      state.items = Array.isArray(d.items) ? d.items : [];
      host.setAttribute('aria-busy', 'false');
      render();
      renderPager(d);
      updateBatchBar();
    } catch (e) {
      if (seq !== loadSeq) return;
      state.items = [];
      host.setAttribute('aria-busy', 'false');
      host.className = 'lib-content';
      host.innerHTML = `<div class="lib-empty" role="alert">
        <div class="lib-empty-ico" aria-hidden="true">${icon('alert', 26)}</div>
        <p class="lib-empty-title">资源库加载失败</p>
        <p class="lib-empty-desc">${escapeHtml(e.message || '请稍后重试')}</p>
        <div class="lib-empty-actions"><button type="button" class="btn btn-primary btn-sm" data-lib-retry>重新加载</button></div>
      </div>`;
      if (pager) pager.innerHTML = '';
      updateBatchBar();
    }
  }

  /* ---------- 渲染 ---------- */
  function render() {
    if (!host) return;
    if (!state.items.length) {
      host.className = 'lib-content';
      const inTrash = state.view === 'trash';
      let title = '资源库还是空的';
      let desc = '上传图片、压缩包或视频，或在发布资源、主题时勾选「同时存入我的资源库」，都会集中在这里。';
      let actions = '<button type="button" class="btn btn-primary btn-sm" data-lib-upload>上传文件</button>';
      if (inTrash) {
        title = '回收站是空的';
        desc = `删除的文件会在这里保留 ${state.cfg?.trashDays || 7} 天，可随时恢复。`;
        actions = '<button type="button" class="btn btn-ghost btn-sm" data-lib-back-active>返回文件列表</button>';
      } else if (state.q) {
        title = '没有找到匹配的文件';
        desc = `没有名称包含「${state.q}」的文件，换个关键词或清除搜索试试。`;
        actions = '<button type="button" class="btn btn-primary btn-sm" data-lib-clear-q>清除搜索</button>';
      } else if (state.kind) {
        title = state.kind === 'image' ? '还没有上传图片' : (state.kind === 'video' ? '还没有上传视频' : '还没有上传压缩包');
        desc = '换个类型看看，或直接上传新文件。';
        actions = '<button type="button" class="btn btn-ghost btn-sm" data-lib-clear-kind>查看全部</button><button type="button" class="btn btn-primary btn-sm" data-lib-upload>上传文件</button>';
      }
      host.innerHTML = `<div class="lib-empty">
        <div class="lib-empty-ico" aria-hidden="true">${icon(inTrash ? 'trash' : 'layers', 26)}</div>
        <p class="lib-empty-title">${escapeHtml(title)}</p>
        <p class="lib-empty-desc">${escapeHtml(desc)}</p>
        <div class="lib-empty-actions">${actions}</div>
      </div>`;
      return;
    }
    host.className = 'lib-content ' + (state.mode === 'grid' ? 'lib-grid' : 'lib-list');
    host.innerHTML = state.items.map(cardHtml).join('');
  }

  function cardHtml(it) {
    const id = Number(it.id);
    const name = String(it.name || '未命名');
    const checked = state.selected.has(id);
    const inTrash = state.view === 'trash';
    const thumb = (it.isImage && it.previewUrl)
      ? `<button type="button" class="lib-thumb" data-iv-id="${id}" aria-label="预览图片 ${escapeHtml(name)}" title="点击预览图片"><img src="${escapeHtml(it.previewUrl)}" alt="" loading="lazy" decoding="async"></button>`
      : (it.isVideo
        ? `<button type="button" class="lib-thumb lib-thumb-video" data-lib-play="${id}" aria-label="播放视频 ${escapeHtml(name)}" title="点击在线播放"><span class="lib-video-play" aria-hidden="true">▶</span><span class="lib-file-ext">${escapeHtml((it.ext || 'MP4').toUpperCase())}</span></button>`
        : `<div class="lib-thumb lib-thumb-file" aria-hidden="true"><span class="lib-file-ext">${escapeHtml((it.ext || 'file').toUpperCase())}</span></div>`);
    const meta = inTrash
      ? `<span>剩余 ${Number(it.remainingDays) || 0} 天</span><span class="lib-dot" aria-hidden="true">·</span><span>${fmtSize(it.size)}</span>`
      : `<span>${fmtSize(it.size)}</span><span class="lib-dot" aria-hidden="true">·</span><span>${fmtDate(it.createdAt)}</span>`;
    const actions = inTrash
      ? `<button type="button" class="lib-action-btn" data-act="restore" data-id="${id}" aria-label="恢复 ${escapeHtml(name)}">恢复</button>
         <button type="button" class="lib-action-btn danger" data-act="destroy" data-id="${id}" aria-label="彻底删除 ${escapeHtml(name)}">彻底删除</button>`
      : `${it.isImage ? `<button type="button" class="lib-action-btn" data-act="preview" data-id="${id}" aria-label="预览 ${escapeHtml(name)}">预览</button>` : ''}
         ${it.isVideo ? `<button type="button" class="lib-action-btn" data-act="play" data-id="${id}" aria-label="播放 ${escapeHtml(name)}">播放</button>` : ''}
         <button type="button" class="lib-action-btn" data-act="rename" data-id="${id}" aria-label="重命名 ${escapeHtml(name)}">重命名</button>
         <button type="button" class="lib-action-btn" data-act="download" data-id="${id}" aria-label="下载 ${escapeHtml(name)}">下载</button>
         <button type="button" class="lib-action-btn danger" data-act="trash" data-id="${id}" aria-label="将 ${escapeHtml(name)} 移入回收站">删除</button>`;
    return `<article class="lib-card${checked ? ' is-selected' : ''}" data-id="${id}">
      <label class="lib-check" title="选择 ${escapeHtml(name)}">
        <input type="checkbox" data-sel="${id}" aria-label="选择 ${escapeHtml(name)}"${checked ? ' checked' : ''}>
        <span class="lib-check-box" aria-hidden="true">${icon('check', 12)}</span>
      </label>
      ${thumb}
      <div class="lib-card-body">
        <div class="lib-name" title="${escapeHtml(name)}">${escapeHtml(name)}</div>
        <div class="lib-meta">${meta}</div>
      </div>
      <div class="lib-card-actions">${actions}</div>
    </article>`;
  }

  function renderPager(d) {
    if (!pager) return;
    const page = Number(d.page) || 1;
    const total = Number(d.total) || 0;
    const size = Number(d.pageSize) || state.pageSize;
    const pages = Math.max(1, Math.ceil(total / size));
    lastPages = pages;
    if (pages <= 1) { pager.innerHTML = ''; return; }
    pager.innerHTML = `<button type="button" class="lib-tool-btn" data-pg="prev" aria-label="上一页" ${page <= 1 ? 'disabled' : ''}>上一页</button>
      <span class="lib-pg-info">第 ${page} / ${pages} 页 · 共 ${fmtNum(total)} 项</span>
      <button type="button" class="lib-tool-btn" data-pg="next" aria-label="下一页" ${page >= pages ? 'disabled' : ''}>下一页</button>`;
  }

  /* ---------- 批量选择 ---------- */
  function updateBatchBar() {
    const n = state.selected.size;
    const count = $('#lib-sel-count');
    if (count) count.textContent = String(n);
    if (batchbar) batchbar.hidden = n === 0;
    const box = $('#lib-batch-actions');
    if (!box) return;
    if (!n) { box.innerHTML = ''; return; }
    box.innerHTML = state.view === 'trash'
      ? `<button type="button" class="lib-tool-btn" data-batch="restore">恢复选中</button>
         <button type="button" class="lib-tool-btn danger" data-batch="destroy">彻底删除</button>`
      : `<button type="button" class="lib-tool-btn" data-batch="download">下载选中</button>
         <button type="button" class="lib-tool-btn danger" data-batch="trash">移入回收站</button>`;
  }

  async function runBatch(action) {
    const ids = [...state.selected];
    if (!ids.length) return;
    if (action === 'download') {
      const list = ids.map((id) => state.items.find((x) => Number(x.id) === id)).filter(Boolean);
      list.forEach((it, i) => {
        setTimeout(() => triggerDownload(it), i * 180);
      });
      toast(`已开始下载 ${list.length} 个文件（浏览器可能询问是否允许多文件下载）`, 'info', 3600);
      return;
    }
    const label = action === 'trash' ? '移入回收站' : (action === 'restore' ? '恢复' : '彻底删除');
    const ok = await confirmDialog({
      title: `批量${label}`,
      message: `确定${label}选中的 ${ids.length} 个文件？${action === 'destroy' ? '此操作不可恢复。' : ''}`,
      confirmText: label,
      danger: action !== 'restore',
    });
    if (!ok) return;
    try {
      const d = await post('/api/library/batch', { action, ids });
      const skipped = d.skipped || [];
      const done = d.done || [];
      if (skipped.length) {
        toast(`成功 ${done.length} 项，${skipped.length} 项跳过：${skipped[0].reason || ''}`, 'error', 5200);
      } else {
        toast(`已${label} ${done.length} 项`, 'success');
      }
      await Promise.all([loadQuota(), loadItems()]);
    } catch (e) {
      toast(e.message || '批量操作失败', 'error');
    }
  }

  /* ---------- 单条操作 ---------- */
  function triggerDownload(it) {
    if (!it || !it.downloadUrl) return;
    const a = document.createElement('a');
    a.href = it.downloadUrl;
    a.download = it.name || 'download';
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function openPreview(id) {
    const imgs = state.items.filter((x) => x.isImage && x.previewUrl);
    const idx = imgs.findIndex((x) => Number(x.id) === id);
    if (idx >= 0) openImageViewer(imgs.map((x) => ({ src: x.previewUrl, alt: x.name })), idx);
  }

  function openVideo(it) {
    if (!it || !it.streamUrl) return toast('该视频暂不可播放', 'error');
    openVideoModal({ src: it.streamUrl, title: it.name || '视频播放' });
  }

  async function handleAction(act, id) {
    const it = state.items.find((x) => Number(x.id) === id);
    if (!it) return;
    try {
      if (act === 'preview') {
        openPreview(id);
      } else if (act === 'play') {
        openVideo(it);
      } else if (act === 'download') {
        triggerDownload(it);
      } else if (act === 'rename') {
        let changed = false;
        const r = await formModal({
          title: '重命名文件',
          subtitle: '只改显示名称，不影响文件内容与下载链接',
          submitText: '保存',
          fields: [{ name: 'name', label: '显示名称', value: it.name, placeholder: '输入新的文件名' }],
          onSubmit: async (v) => {
            const name = String(v.name || '').trim();
            if (!name) throw new Error('名称不能为空');
            if (name.length > 200) throw new Error('名称不能超过 200 个字');
            if (name === it.name) return true;
            await patch(`/api/library/items/${id}`, { name });
            changed = true;
            return true;
          },
        });
        if (r && changed) {
          toast('已重命名', 'success');
          await loadItems();
        }
      } else if (act === 'trash') {
        const ok = await confirmDialog({
          title: '移入回收站',
          message: `将「${it.name}」移入回收站？${state.cfg?.trashDays || 7} 天后自动清理。`,
          confirmText: '移入回收站',
          danger: true,
        });
        if (!ok) return;
        await del(`/api/library/items/${id}`);
        toast('已移入回收站', 'success');
        await Promise.all([loadQuota(), loadItems()]);
      } else if (act === 'restore') {
        await post(`/api/library/trash/${id}/restore`, {});
        toast('已恢复文件', 'success');
        await Promise.all([loadQuota(), loadItems()]);
      } else if (act === 'destroy') {
        const ok = await confirmDialog({
          title: '彻底删除',
          message: `彻底删除「${it.name}」？此操作不可恢复。`,
          confirmText: '彻底删除',
          danger: true,
        });
        if (!ok) return;
        await del(`/api/library/trash/${id}`);
        toast('已彻底删除', 'success');
        await Promise.all([loadQuota(), loadItems()]);
      }
    } catch (e) {
      toast(e.message || '操作失败', 'error', 4200);
    }
  }

  /* ---------- 上传 ---------- */
  function ensureUploadInput() {
    if (uploadInput) return uploadInput;
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.className = 'sr-only';
    input.setAttribute('aria-hidden', 'true');
    input.tabIndex = -1;
    document.body.appendChild(input);
    input.addEventListener('change', async () => {
      const files = Array.from(input.files || []);
      input.value = '';
      if (files.length) await handleUploads(files);
    });
    uploadInput = input;
    return input;
  }

  function triggerUpload() {
    if (uploading) return;
    const input = ensureUploadInput();
    const cfg = state.cfg || {};
    const exts = [...(cfg.imageExt || []), ...(cfg.archiveExt || []), ...(cfg.videoExt || ['mp4', 'webm'])].map((x) => '.' + String(x).toLowerCase());
    if (exts.length) input.accept = exts.join(',');
    input.click();
  }

  async function handleUploads(files) {
    uploading = true;
    const btn = $('#lib-upload-btn');
    const oldHtml = btn ? btn.innerHTML : '';
    const setBtn = (text) => { if (btn) { btn.disabled = true; btn.textContent = text; } };
    setBtn('上传中…');
    let ok = 0;
    let fail = 0;
    try {
      for (let i = 0; i < files.length; i++) {
        setBtn(`上传中 ${i + 1}/${files.length}…`);
        try {
          await uploadOne(files[i]);
          ok++;
        } catch (e) {
          fail++;
          toast(`${files[i].name}：${e.message || '上传失败'}`, 'error', 5200);
        }
      }
    } finally {
      uploading = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = oldHtml;
      }
    }
    if (ok) {
      toast(`已上传 ${ok} 个文件${fail ? `，${fail} 个失败` : ''}`, fail ? 'info' : 'success', 3800);
      await Promise.all([loadQuota(), loadItems()]);
    }
  }

  async function uploadOne(file) {
    const cfg = state.cfg || {};
    const ext = (String(file.name).split('.').pop() || '').toLowerCase();
    const imgExt = (cfg.imageExt || []).map((x) => String(x).toLowerCase());
    const arcExt = (cfg.archiveExt || []).map((x) => String(x).toLowerCase());
    const vidExt = (cfg.videoExt || ['mp4', 'webm']).map((x) => String(x).toLowerCase());
    const isArchive = arcExt.includes(ext);
    const isImage = imgExt.includes(ext);
    const isVideo = vidExt.includes(ext);
    if (!isArchive && !isImage && !isVideo) throw new Error('不支持的文件类型');
    const maxMb = Number(cfg.maxMb) || 4096;
    if (file.size > maxMb * 1024 * 1024) throw new Error(`超过大小上限 ${maxMb}MB`);
    const kind = isArchive ? 'archive' : (isVideo ? 'video' : 'image');
    const dims = kind === 'image' ? await readDims(file) : { width: 0, height: 0 };
    const base = { filename: file.name, size: file.size, kind, source: 'upload', sourceId: '', ...dims };
    if (!cfg.remote) {
      const form = new FormData();
      form.append('file', file);
      Object.entries(base).forEach(([k, v]) => form.append(k, String(v)));
      await api('/api/library/upload', { method: 'POST', form, timeout: MAX_UPLOAD_TIMEOUT });
      return;
    }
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
      xhr.onerror = () => reject(new Error('网络错误，请检查存储 CORS 设置'));
      xhr.ontimeout = () => reject(new Error('上传超时，请重试'));
      xhr.send(file);
    });
  }

  function readDims(file) {
    return new Promise((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => { resolve({ width: img.naturalWidth || 0, height: img.naturalHeight || 0 }); URL.revokeObjectURL(url); };
      img.onerror = () => { resolve({ width: 0, height: 0 }); URL.revokeObjectURL(url); };
      img.src = url;
    });
  }

  /* ---------- 事件 ---------- */
  function bind() {
    $$('.lib-tab', root).forEach((tab) => {
      tab.addEventListener('click', () => {
        if (state.kind === tab.dataset.kind) return;
        state.kind = tab.dataset.kind || '';
        state.page = 1;
        applyToolbarUI();
        loadItems();
      });
    });
    const qInput = $('#lib-q');
    qInput?.addEventListener('input', (e) => {
      clearTimeout(qTimer);
      const v = e.target.value.trim();
      qTimer = setTimeout(() => {
        if (v === state.q) return;
        state.q = v;
        state.page = 1;
        loadItems();
      }, 280);
    });
    $('#lib-sort')?.addEventListener('change', (e) => {
      state.sort = e.target.value || 'newest';
      state.page = 1;
      loadItems();
    });
    $('#lib-view-toggle')?.addEventListener('click', () => {
      state.mode = state.mode === 'grid' ? 'list' : 'grid';
      try { localStorage.setItem(MODE_KEY, state.mode); } catch (_) {}
      applyToolbarUI();
      if (state.items.length) render();
    });
    $('#lib-trash-toggle')?.addEventListener('click', () => {
      state.view = state.view === 'active' ? 'trash' : 'active';
      state.page = 1;
      applyToolbarUI();
      loadItems();
    });
    $('#lib-upload-btn')?.addEventListener('click', triggerUpload);
    $('#lib-sel-clear')?.addEventListener('click', () => {
      state.selected.clear();
      if (state.items.length) render();
      updateBatchBar();
    });
    $('#lib-batch-actions')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-batch]');
      if (b) runBatch(b.dataset.batch);
    });
    pager?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pg]');
      if (!b || b.disabled) return;
      if (b.dataset.pg === 'prev' && state.page > 1) state.page -= 1;
      else if (b.dataset.pg === 'next' && state.page < lastPages) state.page += 1;
      else return;
      loadItems();
      try { $('#pane-library')?.scrollIntoView({ block: 'start', behavior: reduceMotion() ? 'auto' : 'smooth' }); } catch (_) {}
    });
    host?.addEventListener('change', (e) => {
      const cb = e.target.closest('[data-sel]');
      if (!cb) return;
      const id = Number(cb.dataset.sel);
      if (cb.checked) state.selected.add(id); else state.selected.delete(id);
      const card = cb.closest('.lib-card');
      if (card) card.classList.toggle('is-selected', cb.checked);
      updateBatchBar();
    });
    host?.addEventListener('click', (e) => {
      if (e.target.closest('[data-lib-retry]')) { refresh(); return; }
      if (e.target.closest('[data-lib-upload]')) { triggerUpload(); return; }
      if (e.target.closest('[data-lib-clear-q]')) {
        state.q = '';
        state.page = 1;
        if (qInput) qInput.value = '';
        loadItems();
        return;
      }
      if (e.target.closest('[data-lib-clear-kind]')) {
        state.kind = '';
        state.page = 1;
        applyToolbarUI();
        loadItems();
        return;
      }
      if (e.target.closest('[data-lib-back-active]')) {
        state.view = 'active';
        state.page = 1;
        applyToolbarUI();
        loadItems();
        return;
      }
      const actBtn = e.target.closest('[data-act]');
      if (actBtn) {
        handleAction(actBtn.dataset.act, Number(actBtn.dataset.id));
        return;
      }
      const playBtn = e.target.closest('[data-lib-play]');
      if (playBtn) {
        const it = state.items.find((x) => Number(x.id) === Number(playBtn.dataset.libPlay));
        if (it) openVideo(it);
        return;
      }
      const thumb = e.target.closest('.lib-thumb[data-iv-id]');
      if (thumb) openPreview(Number(thumb.dataset.ivId));
    });
  }

  let refreshing = null;
  async function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      await loadConfig();
      applyToolbarUI();
      await Promise.all([loadQuota(), loadItems()]);
    })();
    try { await refreshing; } finally { refreshing = null; }
  }

  bind();
  applyToolbarUI();
  updateBatchBar();

  const apiObj = { refresh };
  root.__libApi = apiObj;
  root.dataset.libReady = '1';
  return apiObj;
}

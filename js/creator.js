import { get, patch, del, escapeHtml, fmtNum, fmtDate, timeAgo, toast, qs, debounce } from './api.js?v=63ade74d';
import { initLayout, pagination, icon, avatarHtml, confirmDialog } from './ui.js?v=63ade74d';

const $ = (s) => document.querySelector(s);
const me = await initLayout('creator');
const DEFAULT_CATS = ['教程', '经验', '评测', '杂谈', '故事', '其他'];

const state = {
  tab: ['mine', 'all'].includes(qs('tab')) ? qs('tab') : (me ? 'mine' : 'all'),
  status: 'all',
  sort: 'latest',
  category: '',
  q: (qs('q') || '').trim(),
  page: 1,
  stats: null,
  categories: DEFAULT_CATS,
  seq: 0,
};

/* ---------- 初始化 ---------- */
const newBtn = $('#new-work-btn');
if (!me && newBtn) newBtn.href = 'login.html?next=' + encodeURIComponent('/creator-edit.html');
if (newBtn) newBtn.classList.toggle('hidden', false);
if (state.q) $('#creator-search').value = state.q;

try {
  const meta = await get('/api/creator/meta');
  if (Array.isArray(meta?.categories) && meta.categories.length) state.categories = meta.categories;
} catch (_) { /* 用默认分类兜底 */ }

const catSel = $('#creator-category');
catSel.innerHTML = '<option value="">全部分类</option>' + state.categories.map((c) =>
  `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
const initCat = qs('category') || '';
if (initCat && state.categories.includes(initCat)) {
  state.category = initCat;
  catSel.value = initCat;
}

syncControls();
if (me) renderStats();
load();

/* ---------- 控件与筛选 ---------- */
function syncControls() {
  const mine = state.tab === 'mine';
  document.querySelectorAll('#creator-tabs .tab').forEach((b) => {
    const on = b.dataset.tab === state.tab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  // 未登录时「我的创作」只显示登录引导，不需要筛选控件
  document.querySelector('.creator-search').classList.toggle('hidden', mine && !me);
  $('#creator-status-chips').classList.toggle('hidden', !mine || !me);
  catSel.classList.toggle('hidden', mine);
  $('#creator-sort').classList.toggle('hidden', mine);
  $('#creator-search').placeholder = mine ? '搜索我的作品…' : '搜索作品标题、摘要或标签…';
  document.querySelectorAll('#creator-status-chips .cw-chip').forEach((b) => {
    b.classList.toggle('active', b.dataset.status === state.status);
  });
  document.querySelectorAll('#creator-sort .cw-chip').forEach((b) => {
    b.classList.toggle('active', b.dataset.sort === state.sort);
  });
}

document.querySelectorAll('#creator-tabs .tab').forEach((b) => b.addEventListener('click', () => {
  if (state.tab === b.dataset.tab) return;
  state.tab = b.dataset.tab;
  state.page = 1;
  syncControls();
  load();
}));

document.querySelectorAll('#creator-status-chips .cw-chip').forEach((b) => b.addEventListener('click', () => {
  if (state.status === b.dataset.status) return;
  state.status = b.dataset.status;
  state.page = 1;
  syncControls();
  load();
}));

document.querySelectorAll('#creator-sort .cw-chip').forEach((b) => b.addEventListener('click', () => {
  if (state.sort === b.dataset.sort) return;
  state.sort = b.dataset.sort;
  state.page = 1;
  syncControls();
  load();
}));

catSel.addEventListener('change', () => {
  state.category = catSel.value;
  state.page = 1;
  load();
});

const onSearch = debounce(() => {
  state.q = $('#creator-search').value.trim();
  state.page = 1;
  load();
}, 260);
$('#creator-search').addEventListener('input', onSearch);

/* ---------- 加载列表 ---------- */
async function load() {
  const seq = ++state.seq;
  const list = $('#creator-list');
  const pager = $('#creator-pager');

  if (state.tab === 'mine' && !me) {
    renderMineGuest();
    return;
  }
  $('#creator-count').textContent = '加载中…';
  pager.innerHTML = '';
  list.innerHTML = state.tab === 'mine'
    ? '<div class="skeleton" style="height:92px;border-radius:14px"></div><div class="skeleton" style="height:92px;border-radius:14px"></div>'
    : '<div class="cw-grid"><div class="skeleton" style="height:168px;border-radius:14px"></div><div class="skeleton" style="height:168px;border-radius:14px"></div></div>';

  try {
    if (state.tab === 'mine') {
      const p = new URLSearchParams({ page: String(state.page), pageSize: '10' });
      if (state.status !== 'all') p.set('status', state.status);
      if (state.q) p.set('q', state.q);
      const d = await get('/api/creator/mine?' + p.toString());
      if (seq !== state.seq) return;
      state.stats = d.stats || null;
      state.items = d.items || [];
      renderStats();
      renderMine(d);
    } else {
      const p = new URLSearchParams({ page: String(state.page), pageSize: '12', sort: state.sort });
      if (state.q) p.set('q', state.q);
      if (state.category) p.set('category', state.category);
      const d = await get('/api/creator/works?' + p.toString());
      if (seq !== state.seq) return;
      state.items = d.items || [];
      renderAll(d);
    }
  } catch (e) {
    if (seq !== state.seq) return;
    $('#creator-count').textContent = '加载失败';
    list.innerHTML = `<div class="empty">
      <div class="empty-ico">${icon('alert', 22)}</div>
      <div class="empty-title">${escapeHtml(e.message || '加载失败')}</div>
      <div style="margin-top:12px"><button type="button" class="btn btn-soft btn-sm" id="creator-retry">重新加载</button></div>
    </div>`;
    $('#creator-retry')?.addEventListener('click', () => load());
  }
}

/* ---------- 统计 ---------- */
function renderStats() {
  const host = $('#creator-stats');
  if (!me) { host.classList.add('hidden'); return; }
  const s = state.stats || { total: 0, published: 0, draft: 0, views: 0 };
  const defs = [
    { label: '作品总数', value: s.total, ico: 'write' },
    { label: '已发布', value: s.published, ico: 'check' },
    { label: '草稿箱', value: s.draft, ico: 'file' },
    { label: '累计浏览', value: s.views, ico: 'eye' },
  ];
  host.innerHTML = defs.map((d) => `
    <div class="cw-stat">
      <span class="cw-stat-ico">${icon(d.ico, 17)}</span>
      <span>
        <b class="cw-stat-num">${fmtNum(d.value)}</b>
        <span class="cw-stat-label">${d.label}</span>
      </span>
    </div>`).join('');
  host.classList.remove('hidden');
}

/* ---------- 我的创作 ---------- */
function renderMineGuest() {
  $('#creator-count').textContent = '登录后查看我的创作';
  $('#creator-pager').innerHTML = '';
  const next = encodeURIComponent('/creator.html');
  $('#creator-list').innerHTML = `<div class="empty">
    <div class="empty-ico">${icon('write', 22)}</div>
    <div class="empty-title">登录后开始创作</div>
    <div class="cw-empty-desc">登录账号即可新建作品、保存草稿、编辑并发布到作品广场。</div>
    <div class="row gap-8 wrap" style="justify-content:center;margin-top:16px">
      <a class="btn btn-primary" href="login.html?next=${next}">立即登录</a>
      <a class="btn btn-ghost" href="creator.html?tab=all">先逛逛作品广场</a>
    </div>
  </div>`;
}

function renderMine(d) {
  const list = $('#creator-list');
  const items = d.items || [];
  $('#creator-count').textContent = `共 ${d.total} 篇${state.status === 'published' ? '已发布作品' : state.status === 'draft' ? '草稿' : '作品'}`;
  if (!items.length) {
    const filtered = state.q || state.status !== 'all';
    list.innerHTML = `<div class="empty">
      <div class="empty-ico">${icon(filtered ? 'search' : 'write', 22)}</div>
      <div class="empty-title">${filtered ? '没有符合条件的作品' : '还没有作品'}</div>
      <div class="cw-empty-desc">${filtered ? '换个关键词或状态筛选试试。' : '写下第一篇教程、经验或想法吧，随时可以保存草稿。'}</div>
      ${filtered ? '' : `<div style="margin-top:14px"><a class="btn btn-primary btn-sm" href="creator-edit.html">${icon('plus', 14)} 新建作品</a></div>`}
    </div>`;
    $('#creator-pager').innerHTML = '';
    return;
  }
  list.innerHTML = `<div class="cw-list">${items.map(itemRowHtml).join('')}</div>`;
  pagination($('#creator-pager'), d, (p) => { state.page = p; load(); });
}

function itemRowHtml(w) {
  const pub = w.status === 'published';
  const titleHref = pub ? `work.html?id=${w.id}` : `creator-edit.html?id=${w.id}`;
  const tags = (w.tags || []).slice(0, 3).map((t) =>
    `<span class="cw-tag">${icon('hash', 11)}${escapeHtml(t)}</span>`).join('');
  return `<article class="cw-item" data-id="${w.id}">
    <div class="cw-item-main">
      <div class="cw-item-top">
        <span class="tag tag-brand">${escapeHtml(w.category)}</span>
        <span class="cw-status ${pub ? 'published' : 'draft'}">${pub ? '已发布' : '草稿'}</span>
        <span class="cw-item-date">更新于 ${escapeHtml(fmtDate(w.updatedAt, true))}</span>
      </div>
      <h3 class="cw-item-title"><a href="${titleHref}">${escapeHtml(w.title || '未命名草稿')}</a></h3>
      <p class="cw-item-summary">${escapeHtml(w.summary || '暂无摘要，点击编辑补充内容。')}</p>
      <div class="cw-item-meta">
        <span>${icon('write', 12)} ${fmtNum(w.wordCount)} 字</span>
        <span>${icon('eye', 12)} ${fmtNum(w.viewCount)} 浏览</span>
        <span>${icon('clock', 12)} ${escapeHtml(timeAgo(w.updatedAt))}</span>
        ${tags}
      </div>
    </div>
    <div class="cw-item-actions">
      <a class="btn btn-soft btn-sm" href="creator-edit.html?id=${w.id}">${icon('edit', 13)} 编辑</a>
      ${pub ? `<a class="btn btn-ghost btn-sm" href="work.html?id=${w.id}">${icon('eye', 13)} 查看</a>` : ''}
      <button type="button" class="btn btn-ghost btn-sm" data-act="toggle" data-id="${w.id}" data-status="${w.status}">
        ${icon(pub ? 'eyeOff' : 'check', 13)} ${pub ? '转为草稿' : '发布'}
      </button>
      <button type="button" class="btn btn-danger btn-sm" data-act="delete" data-id="${w.id}" data-title="${escapeHtml(w.title || '未命名草稿')}">
        ${icon('trash', 13)} 删除
      </button>
    </div>
  </article>`;
}

/* ---------- 作品广场 ---------- */
function renderAll(d) {
  const list = $('#creator-list');
  const items = d.items || [];
  $('#creator-count').textContent = `共 ${d.total} 篇已发布作品`;
  if (!items.length) {
    const filtered = state.q || state.category;
    list.innerHTML = `<div class="empty">
      <div class="empty-ico">${icon(filtered ? 'search' : 'compass', 22)}</div>
      <div class="empty-title">${filtered ? '没有找到匹配的作品' : '作品广场还没有内容'}</div>
      <div class="cw-empty-desc">${filtered ? '试试换个关键词或分类。' : (me ? '来写下第一篇作品吧。' : '登录后即可创建并发布你的第一篇作品。')}</div>
      ${filtered ? '' : `<div style="margin-top:14px"><a class="btn btn-primary btn-sm" href="${me ? 'creator-edit.html' : 'login.html?next=' + encodeURIComponent('/creator-edit.html')}">${icon('write', 14)} 开始创作</a></div>`}
    </div>`;
    $('#creator-pager').innerHTML = '';
    return;
  }
  list.innerHTML = `<div class="cw-grid">${items.map(cardHtml).join('')}</div>`;
  pagination($('#creator-pager'), d, (p) => { state.page = p; load(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
}

function cardHtml(w) {
  const a = w.author || {};
  const tags = (w.tags || []).slice(0, 4).map((t) =>
    `<span class="cw-tag">${icon('hash', 11)}${escapeHtml(t)}</span>`).join('');
  return `<article class="cw-card">
    <div class="cw-card-top">
      <span class="tag tag-brand">${escapeHtml(w.category)}</span>
      <span>${escapeHtml(fmtDate(w.publishedAt || w.createdAt))}</span>
    </div>
    <h3 class="cw-card-title"><a href="work.html?id=${w.id}">${escapeHtml(w.title || '未命名作品')}</a></h3>
    <p class="cw-card-summary">${escapeHtml(w.summary || '作者还没有填写摘要。')}</p>
    ${tags ? `<div class="cw-card-tags">${tags}</div>` : ''}
    <div class="cw-card-foot">
      <a class="cw-author" href="user.html?u=${encodeURIComponent(a.username || '')}">
        ${avatarHtml(a, 'sm')}<span>${escapeHtml(a.username || '已注销')}</span>
      </a>
      <span class="cw-card-stats">
        <span>${icon('write', 12)} ${fmtNum(w.wordCount)} 字</span>
        <span>${icon('eye', 12)} ${fmtNum(w.viewCount)}</span>
      </span>
    </div>
  </article>`;
}

/* ---------- 列表操作（发布 / 撤回 / 删除） ---------- */
$('#creator-list').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = Number(btn.dataset.id);
  if (!id) return;

  if (btn.dataset.act === 'toggle') {
    const next = btn.dataset.status === 'published' ? 'draft' : 'published';
    btn.disabled = true;
    try {
      await patch('/api/creator/works/' + id, { status: next });
      toast(next === 'published' ? '作品已发布' : '已转为草稿', 'success');
      await load();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
    return;
  }

  if (btn.dataset.act === 'delete') {
    const title = btn.dataset.title || '这篇作品';
    const ok = await confirmDialog({
      title: '删除作品',
      message: `确定删除《${title}》吗？删除后无法恢复。`,
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;
    btn.disabled = true;
    try {
      await del('/api/creator/works/' + id);
      toast('作品已删除', 'success');
      if (state.page > 1 && state.items && state.items.length === 1) state.page -= 1;
      await load();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  }
});

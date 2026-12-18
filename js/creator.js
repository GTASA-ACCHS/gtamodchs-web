import { api, escapeHtml, fmtNum, fmtDate, toast } from './api.js?v=e0e70cb9';
import { initLayout, pagination, avatarUrl, icon, confirmDialog } from './ui.js?v=e0e70cb9';
import { initPublishResource, initPublishTopic } from './creator-publish.js?v=e0e70cb9';
import { initCreatorLibrary } from './creator-library.js?v=e0e70cb9';

// 模块顶层不允许 return；用 async IIFE 包裹，未登录时才能提前结束
(async () => {

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const LEVEL_THRESHOLDS = [0, 100, 500, 2000, 5000, 15000];
const PANES = ['overview', 'publish-resource', 'publish-topic', 'content', 'library', 'level'];
const PANE_LABELS = {
  overview: '数据概览',
  'publish-resource': '发布资源',
  'publish-topic': '发布主题',
  content: '内容管理',
  library: '我的资源库',
  level: '创作等级',
  guest: '登录',
};
const prefersReduced = () => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; }
};

/* ========== 初始化 ========== */
const me = await initLayout('creator');
const wrap = $('#cd-wrap');
if (!wrap) return;

const params = new URLSearchParams(location.search);
const editId = Math.max(0, parseInt(params.get('edit') || '0', 10) || 0);
const orgPreset = params.get('org') || '';
const boardPreset = params.get('board') || '';
const rawPane = params.get('pane') || '';
let startPane = PANES.includes(rawPane) ? rawPane : 'overview';
if (editId > 0) startPane = rawPane === 'publish-topic' ? 'publish-topic' : 'publish-resource';

/* ========== 未登录：只显示登录引导 ========== */
if (!me) {
  wrap.classList.add('is-guest');
  const guestCopy = {
    'publish-resource': ['登录后发布资源', '登录后即可上传资源、保存草稿并查看审核进度。'],
    'publish-topic': ['登录后发布主题', '登录后即可在社区论坛发起新主题。'],
    content: ['登录后管理内容', '登录后即可管理你发布的资源与帖子。'],
    level: ['登录后查看创作等级', '登录后即可查看积分与等级进度。'],
    overview: ['登录后查看创作数据', '登录后即可查看数据概览、趋势与热门内容。'],
  };
  const [gt, gd] = guestCopy[startPane] || guestCopy.overview;
  const h = $('#h-guest');
  if (h) h.textContent = gt;
  const desc = $('#guest-desc');
  if (desc) desc.textContent = gd;
  let nextUrl = '/creator.html?pane=' + encodeURIComponent(startPane);
  if (editId > 0) nextUrl += '&edit=' + editId;
  const login = $('#guest-login');
  if (login) login.href = 'login.html?next=' + encodeURIComponent(nextUrl);
  const guestPane = $('#pane-guest');
  if (guestPane) guestPane.hidden = false;
  document.title = gt + ' · 创作中心 — GTAmod中文组';
  return;
}

/* ========== 侧栏用户信息 ========== */
function calcLevel(points) {
  const pts = Math.max(0, Number(points) || 0);
  let level = 1;
  for (let i = 1; i < LEVEL_THRESHOLDS.length; i++) {
    if (pts >= LEVEL_THRESHOLDS[i]) level = i + 1; else break;
  }
  const cur = LEVEL_THRESHOLDS[level - 1] || 0;
  const next = level < LEVEL_THRESHOLDS.length ? LEVEL_THRESHOLDS[level] : cur;
  const span = Math.max(1, next - cur);
  return { level, points: pts, next, progress: level >= LEVEL_THRESHOLDS.length ? 100 : Math.floor(Math.min(100, ((pts - cur) * 100) / span)) };
}

const avatarEl = $('#cd-avatar');
const avSrc = avatarUrl(me);
if (avSrc) {
  avatarEl.src = avSrc;
  avatarEl.onerror = () => { avatarEl.style.visibility = 'hidden'; };
} else {
  avatarEl.style.visibility = 'hidden';
}
$('#cd-username').textContent = me.username || '用户';
const initLv = calcLevel(me.points);
$('#cd-level').textContent = `Lv${initLv.level} · ${fmtNum(initLv.points)} 积分`;

/* ========== 状态（必须在首次 showPane 前初始化） ========== */
let currentPane = startPane;
let editingResource = editId > 0 && startPane === 'publish-resource';
let editingTopic = editId > 0 && startPane === 'publish-topic';
let publishResourceApi = null;
let publishTopicApi = null;
let creatorLibraryApi = null;

let overviewData = null;
let trendDays = 7;
let lastTrendSeries = [];
let _chartPts = [];

let contentState = { ctype: 'resource', page: 1, size: 20, status: '' };
let batchMode = false;
const selectedIds = new Set();
let lastList = [];
let lastTotal = 0;
let lastStats = null;
let contentLoadSeq = 0;

/* ========== 移动端快捷导航（由侧栏生成，避免重复维护） ========== */
const mobileNav = $('#cd-mobile-nav');
const navSource = $$('#cd-nav [data-key], #cd-nav .cd-nav-link');
navSource.forEach((el) => {
  const clone = el.cloneNode(true);
  clone.classList.remove('active');
  if (clone.tagName === 'BUTTON') {
    clone.setAttribute('type', 'button');
    clone.addEventListener('click', (e) => handleNavClick(clone.dataset.key, { focusHeading: e.detail === 0 }));
  }
  mobileNav.appendChild(clone);
});

$$('#cd-nav .cd-nav-item[data-key]').forEach((btn) => {
  btn.addEventListener('click', (e) => handleNavClick(btn.dataset.key, { focusHeading: e.detail === 0 }));
});

/* 通用 data-goto：空状态 / 成功反馈 / 概览快捷入口 */
document.addEventListener('click', (e) => {
  const trigger = e.target.closest('[data-goto]');
  if (!trigger) return;
  const key = trigger.dataset.goto;
  if (!PANES.includes(key)) return;
  e.preventDefault();
  if (key === 'content' && trigger.dataset.contentType) prepareContentTab(trigger.dataset.contentType);
  handleNavClick(key, { focusHeading: e.detail === 0 });
});

function syncNavActive(key) {
  $$('#cd-nav .cd-nav-item[data-key], #cd-mobile-nav .cd-nav-item[data-key]').forEach((btn) => {
    const on = btn.dataset.key === key;
    btn.classList.toggle('active', on);
    if (on) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
}

function applyTitle(key) {
  const base = '创作中心 — GTAmod中文组';
  if (key === 'overview') { document.title = base; return; }
  const pane = $('#pane-' + key);
  const heading = pane?.querySelector('h2')?.textContent?.trim() || PANE_LABELS[key] || '';
  document.title = `${heading} · 创作中心 — GTAmod中文组`;
}

function announce(msg) {
  const el = $('#cd-announcer');
  if (!el) return;
  el.textContent = '';
  setTimeout(() => { el.textContent = msg; }, 80);
}

function focusPaneHeading(key) {
  const pane = $('#pane-' + key);
  if (!pane) return;
  const heading = pane.querySelector('h2');
  try {
    pane.scrollIntoView({ block: 'start', behavior: prefersReduced() ? 'auto' : 'smooth' });
  } catch (_) { pane.scrollIntoView(); }
  if (heading) {
    try { heading.focus({ preventScroll: true }); } catch (_) {}
  }
}

async function handleNavClick(key, opts = {}) {
  if (!key || !PANES.includes(key)) return;
  if (key === currentPane) {
    if (opts.focusHeading) focusPaneHeading(key);
    return;
  }
  // 离开当前面板前的守卫：发布页编辑未保存 / 刷新草稿
  const guard = $('#pane-' + currentPane)?.__cdLeaveGuard;
  if (typeof guard === 'function') {
    let ok = true;
    try { ok = await guard(); } catch (_) { ok = false; }
    if (ok === false) return;
  }
  currentPane = key;
  try {
    const u = new URL(location.href);
    u.searchParams.set('pane', key);
    u.searchParams.delete('edit');
    u.searchParams.delete('org');
    u.searchParams.delete('board');
    history.pushState({ pane: key }, '', u);
  } catch (_) {}
  showPane(key, { focusHeading: !!opts.focusHeading });
}

window.addEventListener('popstate', () => {
  const p = new URLSearchParams(location.search).get('pane') || 'overview';
  const key = PANES.includes(p) ? p : 'overview';
  if (key === currentPane) return;
  currentPane = key;
  showPane(key);
});

function showPane(key, { focusHeading = false } = {}) {
  syncNavActive(key);
  const all = ['overview', 'publish-resource', 'publish-topic', 'content', 'library', 'level', 'guest'];
  all.forEach((p) => {
    const el = document.getElementById('pane-' + p);
    if (!el) return;
    el.hidden = p !== key;
  });
  applyTitle(key);

  if (key === 'overview') loadOverview();
  else if (key === 'level') loadLevel();
  else if (key === 'content') loadContent();
  else if (key === 'library') ensureCreatorLibrary();
  else if (key === 'publish-resource') ensurePublishResource();
  else if (key === 'publish-topic') ensurePublishTopic();

  if (focusHeading) {
    focusPaneHeading(key);
    const label = $('#pane-' + key + ' h2')?.textContent?.trim() || PANE_LABELS[key] || '';
    announce(`${label} 面板已打开`);
  }
}

function ensurePublishResource() {
  if (publishResourceApi) return;
  publishResourceApi = initPublishResource({
    root: $('#pane-publish-resource'),
    me,
    editId: editingResource ? editId : 0,
    orgPreset,
    onHeadingChange: () => { if (currentPane === 'publish-resource') applyTitle(currentPane); },
    onCancel: (wasEditing) => {
      if (wasEditing) {
        editingResource = false;
        publishResourceApi?.resetToNew?.();
        handleNavClick('content', { focusHeading: true });
      } else {
        handleNavClick('overview', { focusHeading: true });
      }
    },
    onEditSaved: () => {
      editingResource = false;
      publishResourceApi?.resetToNew?.();
      prepareContentTab('resource');
      handleNavClick('content', { focusHeading: true });
    },
    onPublished: () => { editingResource = false; },
  });
}

function ensureCreatorLibrary() {
  if (!creatorLibraryApi) creatorLibraryApi = initCreatorLibrary({ root: $('#pane-library'), me });
  creatorLibraryApi.refresh();
}

function ensurePublishTopic() {
  if (publishTopicApi) return;
  publishTopicApi = initPublishTopic({
    root: $('#pane-publish-topic'),
    me,
    editId: editingTopic ? editId : 0,
    orgPreset,
    boardPreset,
    onHeadingChange: () => { if (currentPane === 'publish-topic') applyTitle(currentPane); },
    onCancel: (wasEditing) => {
      if (wasEditing) {
        editingTopic = false;
        publishTopicApi?.resetToNew?.();
        prepareContentTab('topic');
        handleNavClick('content', { focusHeading: true });
      } else {
        handleNavClick('overview', { focusHeading: true });
      }
    },
    onEditSaved: () => {
      editingTopic = false;
      publishTopicApi?.resetToNew?.();
      prepareContentTab('topic');
      handleNavClick('content', { focusHeading: true });
    },
    onPublished: () => { editingTopic = false; },
  });
}

/* ========== 概览 ========== */
async function loadOverview() {
  try {
    overviewData = await api('/api/creator/dashboard/overview');
  } catch (e) {
    toast('概览加载失败：' + (e.message || e), 'error');
    return;
  }

  $('#cd-level').textContent = `Lv${overviewData.level.level} · ${fmtNum(overviewData.points)} 积分`;
  $('#ov-followers').textContent = fmtNum(overviewData.followers);
  $('#ov-views').textContent = fmtNum(overviewData.views.total);
  $('#ov-likes').textContent = fmtNum(overviewData.likes.total);
  $('#ov-downloads').textContent = fmtNum(overviewData.downloads);
  $('#ov-favorites').textContent = fmtNum(overviewData.favorites);
  $('#ov-comments').textContent = fmtNum(overviewData.comments);

  const { resources, topics, total } = overviewData.publish_count;
  $('#pb-resource').textContent = resources;
  $('#pb-topic').textContent = topics;
  const denom = Math.max(1, total);
  $('#pb-resource-fill').style.width = ((resources / denom) * 100).toFixed(1) + '%';
  $('#pb-topic-fill').style.width = ((topics / denom) * 100).toFixed(1) + '%';

  renderLevel(overviewData.level);
  renderTop(overviewData.top);
  await loadTrend(trendDays);
}

function renderTop(top) {
  const section = $('#cd-top-section');
  const grid = $('#cd-top-grid');
  if (!top) { section.classList.add('hidden'); return; }
  const lists = [
    { key: 'resources', title: '资源浏览 TOP 5', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>' },
    { key: 'topics', title: '帖子浏览 TOP 5', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>' },
  ];
  grid.innerHTML = lists.map(({ key, title, svg }) => {
    const items = top[key] || [];
    const rows = items.length
      ? items.map((r, i) => `
          <div class="cd-top-item">
            <span class="cd-top-rank" aria-hidden="true">${i + 1}</span>
            <a class="cd-top-title" href="${key === 'resources' ? 'resource.html?id=' + Number(r.id) : 'post.html?id=' + Number(r.id)}" target="_blank" rel="noopener">${escapeHtml(r.title)}</a>
            <span class="cd-top-count" title="浏览次数">${fmtNum(r.views)} 次浏览</span>
          </div>`).join('')
      : '<div class="cd-top-empty">暂无数据～</div>';
    return `<div class="cd-top-col">
      <h4 class="cd-top-col-title">${svg}${title}</h4>
      <div class="cd-top-list">${rows}</div>
    </div>`;
  }).join('');
  const hasAny = lists.some(({ key }) => (top[key] || []).length > 0);
  section.classList.toggle('hidden', !hasAny);
}

/* ========== 趋势图 ========== */
$$('.cd-trend-tab').forEach((tab) => {
  tab.addEventListener('click', async () => {
    if (tab.classList.contains('active')) return;
    $$('.cd-trend-tab').forEach((x) => {
      const on = x === tab;
      x.classList.toggle('active', on);
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    trendDays = parseInt(tab.dataset.days, 10) || 7;
    await loadTrend(trendDays);
  });
});

async function loadTrend(days) {
  try {
    const data = await api(`/api/creator/dashboard/trend?days=${days}`);
    lastTrendSeries = data.series || [];
    $('#cd-chart').setAttribute('aria-label', `近 ${days} 天浏览趋势折线图`);
    drawChart(lastTrendSeries);
    renderTrendFoot(lastTrendSeries, days);
  } catch (e) {
    lastTrendSeries = [];
    drawChart([]);
    $('#cd-trend-foot').classList.add('hidden');
  }
}

function renderTrendFoot(series, days) {
  const foot = $('#cd-trend-foot');
  if (!series.length || series.every((d) => d.value === 0)) { foot.classList.add('hidden'); return; }
  const mid = Math.floor(series.length / 2);
  const sum = (arr) => arr.reduce((a, d) => a + d.value, 0);
  const s1 = sum(series.slice(0, mid));
  const s2 = sum(series.slice(mid));
  if (s1 === 0 && s2 === 0) { foot.classList.add('hidden'); return; }
  let label; let cls;
  if (s1 === 0) { label = '后半期有数据'; cls = 'cd-change-up'; }
  else {
    const diff = ((s2 - s1) / s1) * 100;
    const absDiff = Math.abs(diff);
    const pct = absDiff >= 1000 ? Math.round(diff).toFixed(0) + '%' : diff.toFixed(1) + '%';
    if (s2 > s1) { label = `后半期 ↑ ${pct}`; cls = 'cd-change-up'; }
    else if (s2 < s1) { label = `后半期 ↓ ${pct}`; cls = 'cd-change-down'; }
    else { label = '后半期持平'; cls = 'cd-change-zero'; }
  }
  const total = sum(series);
  foot.innerHTML = `<span>近 ${days} 天共 <b>${fmtNum(total)}</b> 次浏览</span><span class="${cls}">${label}</span>`;
  foot.classList.remove('hidden');
}

function drawChart(series) {
  const svg = $('#cd-chart');
  const empty = $('#cd-chart-empty');
  const tooltip = $('#cd-chart-tooltip');
  if (!series.length || series.every((d) => d.value === 0)) {
    svg.innerHTML = '';
    empty.classList.remove('hidden');
    tooltip.classList.remove('show');
    _chartPts = [];
    return;
  }
  empty.classList.add('hidden');

  const W = 600, H = 200, PAD_L = 34, PAD_R = 10, PAD_T = 14, PAD_B = 26;
  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;
  const maxV = Math.max(1, ...series.map((d) => d.value));
  const stepX = series.length > 1 ? innerW / (series.length - 1) : innerW / 2;

  let yTicks = '';
  for (let i = 0; i <= 3; i++) {
    const val = Math.round((maxV * (3 - i)) / 3);
    const y = PAD_T + (innerH * i) / 3;
    yTicks += `<line class="cd-chart-axis" x1="${PAD_L}" y1="${y}" x2="${W - PAD_R}" y2="${y}" stroke-dasharray="2,3"/>`;
    yTicks += `<text class="cd-chart-label" x="${PAD_L - 6}" y="${y + 3}" text-anchor="end">${fmtNum(val)}</text>`;
  }
  let xLabels = '';
  const labelEvery = Math.max(1, Math.floor(series.length / 6));
  series.forEach((d, i) => {
    if (i % labelEvery !== 0 && i !== series.length - 1) return;
    const x = PAD_L + i * stepX;
    xLabels += `<text class="cd-chart-label" x="${x}" y="${H - PAD_B + 14}" text-anchor="middle">${escapeHtml(d.day)}</text>`;
  });

  _chartPts = series.map((d, i) => {
    const x = PAD_L + i * stepX;
    const y = H - PAD_B - (d.value / maxV) * innerH;
    return { x, y, value: d.value, day: d.day, idx: i };
  });
  const pathLine = _chartPts.map((p, i) => (i === 0 ? 'M' : 'L') + p.x + ',' + p.y).join(' ');
  const pathArea = pathLine + ` L${_chartPts[_chartPts.length - 1].x},${H - PAD_B} L${_chartPts[0].x},${H - PAD_B} Z`;
  const dots = _chartPts.map((p) =>
    `<circle class="cd-chart-dot" cx="${p.x}" cy="${p.y}" r="2.5" data-idx="${p.idx}"/>`
  ).join('');

  svg.innerHTML = `<line class="cd-chart-axis" x1="${PAD_L}" y1="${PAD_T}" x2="${PAD_L}" y2="${H - PAD_B}"/>`
    + `<line class="cd-chart-axis" x1="${PAD_L}" y1="${H - PAD_B}" x2="${W - PAD_R}" y2="${H - PAD_B}"/>`
    + yTicks + xLabels
    + `<path class="cd-chart-area" d="${pathArea}"/>`
    + `<path class="cd-chart-line" d="${pathLine}"/>`
    + dots;

  svg.querySelectorAll('.cd-chart-dot').forEach((dot) => {
    const idx = Number(dot.dataset.idx);
    dot.style.cursor = 'pointer';
    dot.addEventListener('mouseenter', () => showTooltip(_chartPts[idx]));
    dot.addEventListener('mouseleave', hideTooltip);
  });
  svg.addEventListener('mouseleave', hideTooltip);
}

function showTooltip(pt) {
  if (!pt) return;
  const tt = $('#cd-chart-tooltip');
  const chartWrap = $('.cd-chart-wrap');
  if (!chartWrap) return;
  const rect = chartWrap.getBoundingClientRect();
  const sx = rect.width / 600;
  const sy = rect.height / 200;
  tt.textContent = `${pt.day} · ${fmtNum(pt.value)} 次浏览`;
  tt.style.left = (pt.x * sx) + 'px';
  tt.style.top = (pt.y * sy) + 'px';
  tt.classList.add('show');
}
function hideTooltip() {
  $('#cd-chart-tooltip')?.classList.remove('show');
}

/* ========== 等级 ========== */
function renderLevel(level) {
  if (!level) return;
  const big = $('#cd-level-big');
  if (big) big.textContent = 'Lv' + level.level;
  const cur = $('#cd-level-cur');
  const nx = $('#cd-level-next');
  if (cur) cur.textContent = fmtNum(level.points);
  if (nx) nx.textContent = fmtNum(level.next);
  const fill = $('#cd-level-fill');
  if (fill) fill.style.width = Math.max(0, Math.min(100, Number(level.progress) || 0)) + '%';
  const bar = $('#cd-level-progress');
  if (bar) bar.setAttribute('aria-valuenow', String(Math.max(0, Math.min(100, Number(level.progress) || 0))));
  $$('.cd-th').forEach((th) => {
    const lv = parseInt(th.dataset.lv, 10);
    th.classList.toggle('active', lv === level.level);
  });
}

async function loadLevel() {
  try {
    const data = await api('/api/creator/dashboard/level');
    renderLevel(data);
    $('#cd-level').textContent = `Lv${data.level} · ${fmtNum(data.points)} 积分`;
  } catch (e) {
    toast('等级加载失败：' + (e.message || e), 'error');
  }
}

/* ========== 内容管理 ========== */
$$('#pane-content .cd-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    if (contentState.ctype === tab.dataset.ctype) return;
    setContentType(tab.dataset.ctype, true);
  });
});

function prepareContentTab(type) {
  contentState.ctype = type === 'topic' ? 'topic' : 'resource';
  contentState.page = 1;
  contentState.status = '';
  batchMode = false;
  selectedIds.clear();
  $$('#pane-content .cd-tab').forEach((x) => {
    const on = x.dataset.ctype === contentState.ctype;
    x.classList.toggle('active', on);
    x.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const isTopic = contentState.ctype === 'topic';
  $('#cd-batch-publish').hidden = !isTopic;
  $('#cd-batch-draft').hidden = !isTopic;
  setBatchUI();
}

function setContentType(type, reload) {
  prepareContentTab(type);
  if (reload) loadContent();
}

$('#cd-batch-mode-toggle').addEventListener('click', () => {
  if (!lastList.length) return;
  batchMode = !batchMode;
  selectedIds.clear();
  setBatchUI();
  renderContentList({ list: lastList, total: lastTotal });
});
$('#cd-batch-cancel').addEventListener('click', () => {
  batchMode = false;
  selectedIds.clear();
  setBatchUI();
  if (lastList.length) renderContentList({ list: lastList, total: lastTotal });
});
$('#cd-batch-hide').addEventListener('click', () => runBatch('hide'));
$('#cd-batch-publish').addEventListener('click', () => runBatch('publish'));
$('#cd-batch-draft').addEventListener('click', () => runBatch('draft'));
$('#cd-batch-delete').addEventListener('click', () => runBatch('delete'));
$('#cd-select-all').addEventListener('change', (e) => {
  const on = e.target.checked;
  $$('#cd-content-list .cd-batch-check[data-id]').forEach((cb) => {
    cb.checked = on;
    const id = Number(cb.dataset.id);
    if (on) selectedIds.add(id); else selectedIds.delete(id);
  });
  updateBatchActions();
});

$('#cd-status-caps').addEventListener('click', (e) => {
  const cap = e.target.closest('.cd-cap');
  if (!cap || cap.dataset.status === contentState.status) return;
  contentState.status = cap.dataset.status || '';
  contentState.page = 1;
  if (batchMode) { batchMode = false; selectedIds.clear(); setBatchUI(); }
  loadContent();
});

$('#cd-content-list').addEventListener('change', (e) => {
  const cb = e.target.closest('.cd-batch-check');
  if (!cb || !cb.dataset.id) return;
  const id = Number(cb.dataset.id);
  if (cb.checked) selectedIds.add(id); else selectedIds.delete(id);
  updateBatchActions();
});
$('#cd-content-list').addEventListener('click', (e) => {
  if (e.target.closest('[data-retry-content]')) loadContent();
});

function setBatchUI() {
  const bar = $('#cd-batch-bar');
  const allBar = $('#cd-select-all-bar');
  if (bar) bar.hidden = !batchMode;
  if (allBar) allBar.hidden = !batchMode;
  const toggle = $('#cd-batch-mode-toggle');
  if (toggle) {
    toggle.textContent = batchMode ? '退出批量管理' : '进入批量管理';
    toggle.setAttribute('aria-pressed', batchMode ? 'true' : 'false');
    toggle.disabled = !lastList.length;
  }
  $('#cd-content-list').classList.toggle('is-batch', batchMode);
  $$('.cd-list-tools').forEach((x) => x.classList.toggle('is-batch', batchMode));
  updateBatchActions();
}

function updateBatchActions() {
  const n = selectedIds.size;
  const count = $('#cd-batch-count');
  if (count) count.textContent = n;
  ['#cd-batch-hide', '#cd-batch-delete'].forEach((sel) => {
    const b = $(sel);
    if (b) b.disabled = n === 0;
  });
  const isTopic = contentState.ctype === 'topic';
  ['#cd-batch-publish', '#cd-batch-draft'].forEach((sel) => {
    const b = $(sel);
    if (!b) return;
    b.hidden = !isTopic;
    b.disabled = n === 0 || !isTopic;
  });
  const checks = $$('#cd-content-list .cd-batch-check[data-id]');
  const all = checks.length > 0 && checks.every((cb) => cb.checked);
  const some = checks.some((cb) => cb.checked);
  const selAll = $('#cd-select-all');
  if (selAll) {
    selAll.checked = all;
    selAll.indeterminate = some && !all;
    selAll.disabled = checks.length === 0;
  }
}

function statusMeta(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'approved' || s === 'published') return { label: '已发布', cls: 'published' };
  if (s === 'pending') return { label: '审核中', cls: 'pending' };
  if (s === 'rejected') return { label: '已驳回', cls: 'rejected' };
  if (s === 'hidden') return { label: '已隐藏', cls: 'hidden' };
  if (s === 'draft') return { label: '草稿', cls: 'draft' };
  if (s === 'deleted') return { label: '已删除', cls: 'hidden' };
  return { label: s || '未知', cls: 'hidden' };
}

function emptyStateHtml(msg = '', hint = '') {
  if (msg) {
    return `<div class="cd-empty-state">
      <div class="cd-empty-ico">${icon('alert', 26)}</div>
      <p class="cd-empty-title">加载出错了</p>
      <p class="cd-empty-desc">${escapeHtml(msg)}</p>
      <div class="cd-empty-actions">
        <button type="button" class="btn btn-primary" data-retry-content>重新加载</button>
      </div>
    </div>`;
  }
  return `<div class="cd-empty-state">
    <div class="cd-empty-ico">${icon('layers', 26)}</div>
    <p class="cd-empty-title">还没有内容</p>
    <p class="cd-empty-desc">${escapeHtml(hint || '发布你的第一篇资源或帖子开始创作吧～')}</p>
    <div class="cd-empty-actions">
      <button type="button" class="btn btn-primary" data-goto="publish-resource">发布资源</button>
      <button type="button" class="btn btn-ghost" data-goto="publish-topic">发布主题</button>
    </div>
  </div>`;
}

function renderStatusCaps(stats) {
  const el = $('#cd-status-caps');
  if (!el) return;
  if (!stats) { el.innerHTML = ''; el.hidden = true; return; }
  const defs = contentState.ctype === 'resource'
    ? [['', '全部', stats.total], ['published', '已发布', stats.published], ['pending', '审核中', stats.pending], ['rejected', '已驳回', stats.rejected], ['hidden', '已隐藏', stats.hidden]]
    : [['', '全部', stats.total], ['published', '已发布', stats.published], ['draft', '草稿', stats.draft], ['hidden', '已隐藏', stats.hidden]];
  const chips = defs.filter(([k, , n]) => k === '' || k === 'published' || Number(n) > 0);
  el.innerHTML = chips.map(([k, label, n]) => {
    const on = contentState.status === k;
    return `<button type="button" class="cd-cap${on ? ' active' : ''}" data-status="${escapeHtml(k)}" aria-pressed="${on ? 'true' : 'false'}">${escapeHtml(label)} <span class="cd-cap-num">${fmtNum(Number(n) || 0)}</span></button>`;
  }).join('');
  el.hidden = false;
}

async function loadContent() {
  const seq = ++contentLoadSeq;
  const listEl = $('#cd-content-list');
  const pager = $('#cd-content-pager');
  listEl.classList.toggle('is-batch', batchMode);
  listEl.innerHTML = '<div class="skeleton" style="height:64px;border-radius:10px"></div>'.repeat(3);
  pager.innerHTML = '';
  const base = contentState.ctype === 'topic' ? '/api/creator/mine/topics' : '/api/creator/mine/resources';
  let url = `${base}?page=${contentState.page}&size=${contentState.size}`;
  if (contentState.status) url += `&status=${encodeURIComponent(contentState.status)}`;

  try {
    const data = await api(url);
    if (seq !== contentLoadSeq) return;
    lastList = Array.isArray(data.list) ? data.list : [];
    lastTotal = Number(data.total) || 0;
    lastStats = data.stats || null;
    renderStatusCaps(lastStats);
    renderContentList({ list: lastList, total: lastTotal });
    if (currentPane === 'content') announce(`内容列表已更新，共 ${fmtNum(lastTotal)} 条`);
  } catch (e) {
    if (seq !== contentLoadSeq) return;
    lastList = [];
    lastTotal = 0;
    lastStats = null;
    renderStatusCaps(null);
    batchMode = false;
    selectedIds.clear();
    setBatchUI();
    listEl.innerHTML = emptyStateHtml('内容列表加载失败：' + (e.message || e));
    pager.innerHTML = '';
  }
}

function renderContentList(data) {
  const listEl = $('#cd-content-list');
  const pager = $('#cd-content-pager');
  const items = data.list || [];
  listEl.classList.toggle('is-batch', batchMode);
  if (!items.length) {
    const hint = contentState.status ? '当前筛选条件下没有内容，试试切换状态筛选。' : '';
    listEl.innerHTML = emptyStateHtml('', hint);
    pager.innerHTML = '';
    setBatchUI();
    return;
  }
  const type = contentState.ctype;
  const linkOf = (id) => (type === 'topic' ? `post.html?id=${Number(id)}` : `resource.html?id=${Number(id)}`);
  const editOf = (id) => `creator.html?pane=publish-${type === 'topic' ? 'topic' : 'resource'}&edit=${Number(id)}`;
  listEl.innerHTML = items.map((it) => {
    const id = Number(it.id);
    const title = String(it.title || '未命名');
    const st = statusMeta(it.status);
    const checked = selectedIds.has(id) ? ' checked' : '';
    const stats = type === 'resource'
      ? `<span>下载 ${fmtNum(it.download_count)}</span><span>浏览 ${fmtNum(it.view_count)}</span><span>点赞 ${fmtNum(it.like_count)}</span>`
      : `<span>浏览 ${fmtNum(it.views)}</span><span>点赞 ${fmtNum(it.like_count)}</span><span>回复 ${fmtNum(it.reply_count)}</span>`;
    const updated = it.updated_at ? fmtDate(it.updated_at, true) : '—';
    return `
      <article class="cd-cl-item">
        <input type="checkbox" class="cd-batch-check" data-id="${id}" aria-label="选择《${escapeHtml(title)}》"${checked}>
        <div class="cd-cl-main">
          <a class="cd-cl-title" href="${linkOf(id)}" target="_blank" rel="noopener">${escapeHtml(title)}</a>
          <div class="cd-cl-meta">
            <span class="cd-cl-status ${st.cls}">${escapeHtml(st.label)}</span>
            <span class="cd-cl-time">更新于 ${escapeHtml(updated)}</span>
          </div>
        </div>
        <div class="cd-cl-stats">${stats}</div>
        <div class="cd-cl-actions">
          <a class="btn btn-sm btn-ghost" href="${editOf(id)}" aria-label="编辑《${escapeHtml(title)}》">编辑</a>
          <a class="btn btn-sm btn-ghost" href="${linkOf(id)}" target="_blank" rel="noopener" aria-label="查看《${escapeHtml(title)}》（新窗口）">查看</a>
        </div>
      </article>`;
  }).join('');
  pagination(pager, { page: contentState.page, pages: Math.ceil(lastTotal / contentState.size) }, (p) => {
    if (p === contentState.page) return;
    contentState.page = p;
    if (batchMode) { batchMode = false; selectedIds.clear(); setBatchUI(); }
    loadContent();
    try { $('#pane-content')?.scrollIntoView({ block: 'start', behavior: prefersReduced() ? 'auto' : 'smooth' }); } catch (_) {}
  });
  setBatchUI();
}

async function runBatch(action) {
  if (!selectedIds.size) { toast('请先选择内容', 'error'); return; }
  const labels = { delete: '删除', hide: '隐藏', publish: '发布', draft: '转回草稿' };
  const isDelete = action === 'delete';
  const ok = await confirmDialog({
    title: `批量${labels[action] || '操作'}`,
    message: `确定要${labels[action] || '操作'}选中的 ${selectedIds.size} 条内容吗？${isDelete ? '删除后不可恢复。' : ''}`,
    confirmText: labels[action] || '确认',
    danger: isDelete,
  });
  if (!ok) return;
  try {
    const data = await api('/api/creator/batch', {
      method: 'POST',
      body: { ctype: contentState.ctype, ids: Array.from(selectedIds), action },
    });
    toast(`已${labels[action] || '处理'} ${Number(data.affected) || 0} 条`, 'success');
    batchMode = false;
    selectedIds.clear();
    setBatchUI();
    loadContent();
  } catch (e) {
    toast('操作失败：' + (e.message || e), 'error');
  }
}

/* ========== 启动 ========== */
prepareContentTab('resource');
showPane(currentPane);

})();

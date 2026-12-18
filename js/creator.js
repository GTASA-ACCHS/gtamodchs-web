import { api, escapeHtml, fmtNum, fmtDate, timeAgo, toast, qs } from './api.js?v=b772bfdb';
import { initLayout, pagination, avatarUrl, confirmDialog } from './ui.js?v=b772bfdb';

// 模块顶层不允许 return；用 async IIFE 包裹，未登录时才能提前 return
(async () => {

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const LEVEL_THRESHOLDS = [0, 100, 500, 2000, 5000, 15000];

/* ========== 初始化 ========== */
const me = await initLayout('creator');

/* ========== 移动端侧栏抽屉（P1#6） ========== */
const sidebar = $('#cd-sidebar');
const drawerToggle = $('#cd-drawer-toggle');
const drawerMask = $('#cd-drawer-mask');
const mobileNav = $('#cd-mobile-nav');

// 把侧栏 nav items 克隆到移动端 Tab 栏
$$('.cd-nav-item', sidebar).forEach((btn) => {
  const clone = btn.cloneNode(true);
  clone.classList.remove('active');
  mobileNav.appendChild(clone);
});

function openDrawer() {
  sidebar.classList.add('show');
  drawerMask.classList.add('show');
  drawerToggle.setAttribute('aria-expanded', 'true');
}
function closeDrawer() {
  sidebar.classList.remove('show');
  drawerMask.classList.remove('show');
  drawerToggle.setAttribute('aria-expanded', 'false');
}
drawerToggle.addEventListener('click', (e) => { e.stopPropagation(); openDrawer(); });
drawerMask.addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });

/* ========== 侧栏 / 移动端 Tab 导航切换 ========== */
let currentPane = qs('pane') || 'overview';
if (!['overview', 'content', 'level'].includes(currentPane)) currentPane = 'overview';

function syncNavActive(key) {
  // 侧栏（只切换带 data-key 的 pane 项；「我的资源库」是跳转链接，不参与高亮）
  $$('.cd-nav-item[data-key]', sidebar).forEach((b) => b.classList.toggle('active', b.dataset.key === key));
  // 移动端 Tab
  $$('.cd-mobile-nav .cd-nav-item[data-key]').forEach((b) => b.classList.toggle('active', b.dataset.key === key));
}

$$('.cd-nav-item[data-key]', sidebar).forEach((btn) => {
  btn.addEventListener('click', () => handleNavClick(btn.dataset.key));
});
$$('.cd-mobile-nav .cd-nav-item[data-key]').forEach((btn) => {
  btn.addEventListener('click', () => { handleNavClick(btn.dataset.key); closeDrawer(); });
});
// 「我的资源库」是跳转链接：移动端点击后收起抽屉，走原生 href
$$('.cd-mobile-nav .cd-nav-link').forEach((link) => {
  link.addEventListener('click', closeDrawer);
});

function handleNavClick(key) {
  if (currentPane === key) return;
  currentPane = key;
  try {
    const u = new URL(location.href);
    u.searchParams.set('pane', currentPane);
    history.replaceState(null, '', u);
  } catch (_) {}
  showPane(currentPane);
}

function showPane(key) {
  syncNavActive(key);
  const panes = ['overview', 'content', 'level', 'guest'];
  panes.forEach((p) => {
    const el = document.getElementById('pane-' + p);
    if (!el) return;
    el.classList.toggle('hidden', p !== key);
  });

  // 懒加载
  if (key === 'overview') loadOverview();
  if (key === 'level') loadLevel();
  if (key === 'content') loadContent();
  if (key === 'guest') document.getElementById('pane-guest').classList.remove('hidden');
}

// 页面状态必须在首次 showPane 前初始化（showPane 会同步触发 loadContent/loadLevel）
let overviewData = null;
let contentState = { ctype: 'resource', page: 1, size: 20, status: '' };
// P1#7 批量模式
let batchMode = false;
const selectedIds = new Set();
let lastList = []; // 缓存最近一次 list，便于重新渲染 checkbox 状态
let lastTotal = 0; // 缓存最近一次接口返回的总数，批量模式重绘时分页以它为准

// 未登录：显示登录引导
if (!me) {
  showPane('guest');
  return;
}

// 侧栏：头像 / 用户名
const avatarEl = $('#cd-avatar');
const avSrc = avatarUrl(me);
if (avSrc) {
  avatarEl.src = avSrc;
  avatarEl.onerror = () => avatarEl.style.visibility = 'hidden';
} else {
  avatarEl.style.visibility = 'hidden';
}
$('#cd-username').textContent = me.username || '用户';

showPane(currentPane);

/* ========== 概览 ========== */
async function loadOverview() {
  try {
    overviewData = await api('/api/creator/dashboard/overview');
  } catch (e) {
    console.error(e);
    toast('概览加载失败：' + (e.message || e), 'error');
    return;
  }

  // 顶部用户等级
  $('#cd-level').textContent = `Lv${overviewData.level.level} · ${fmtNum(overviewData.points)} 积分`;

  // 卡片
  $('#ov-followers').textContent = fmtNum(overviewData.followers);
  $('#ov-views').textContent = fmtNum(overviewData.views.total);
  $('#ov-likes').textContent = fmtNum(overviewData.likes.total);
  $('#ov-downloads').textContent = fmtNum(overviewData.downloads);
  $('#ov-favorites').textContent = fmtNum(overviewData.favorites);
  $('#ov-comments').textContent = fmtNum(overviewData.comments);

  // 发布分布
  const { resources, topics, total } = overviewData.publish_count;
  $('#pb-resource').textContent = resources;
  $('#pb-topic').textContent = topics;
  const denom = Math.max(1, total);
  $('#pb-resource-fill').style.width = (resources / denom * 100).toFixed(1) + '%';
  $('#pb-topic-fill').style.width   = (topics   / denom * 100).toFixed(1) + '%';

  // 等级（概览里也更新）
  renderLevel(overviewData.level, overviewData.points);

  // P1#11 Top 排行
  renderTop(overviewData.top);

  // 趋势图默认拉 7 天
  await loadTrend(7);
}

/* ========== P1#11 Top 排行渲染 ========== */
function renderTop(top) {
  const section = $('#cd-top-section');
  const grid = $('#cd-top-grid');
  if (!top) { section.classList.add('hidden'); return; }

  const lists = [
    { key: 'resources', title: '资源浏览 TOP 5', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>' },
    { key: 'topics',    title: '帖子浏览 TOP 5', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>' },
  ];

  grid.innerHTML = lists.map(({ key, title, svg }) => {
    const items = top[key] || [];
    let rows;
    if (!items.length) {
      rows = '<div class="cd-top-empty">暂无数据～</div>';
    } else {
      const linkMap = { resource: (id) => `resource.html?id=${id}`, topic: (id) => `post.html?id=${id}` };
      rows = items.map((r, i) => `
        <div class="cd-top-item">
          <span class="cd-top-rank">${i + 1}</span>
          <a class="cd-top-title" href="${linkMap[r.kind]?.(r.id) || '#'}" target="_blank" title="${escapeHtml(r.title)}">${escapeHtml(r.title)}</a>
          <span class="cd-top-count">👁 ${fmtNum(r.views)}</span>
        </div>
      `).join('');
    }
    return `<div class="cd-top-col">
      <h4 class="cd-top-col-title">${svg}${title}</h4>
      <div class="cd-top-list">${rows}</div>
    </div>`;
  }).join('');

  // 只要至少一列有数据就显示
  const hasAny = lists.some(({ key }) => (top[key] || []).length > 0);
  section.classList.toggle('hidden', !hasAny);
}

/* ========== 趋势图 ========== */
$$('.cd-trend-tab').forEach((t) => {
  t.addEventListener('click', async () => {
    $$('.cd-trend-tab').forEach((x) => x.classList.toggle('active', x === t));
    await loadTrend(parseInt(t.dataset.days, 10));
  });
});

async function loadTrend(days) {
  try {
    const data = await api(`/api/creator/dashboard/trend?days=${days}`);
    drawChart(data.series || []);
    // P1#10 月环比文字（前后各一半）
    renderTrendFoot(data.series || [], days);
  } catch (e) {
    console.error(e);
    drawChart([]);
    $('#cd-trend-foot').classList.add('hidden');
  }
}

function renderTrendFoot(series, days) {
  const foot = $('#cd-trend-foot');
  if (!series.length || series.every((d) => d.value === 0)) { foot.classList.add('hidden'); return; }

  const mid = Math.floor(series.length / 2);
  const firstHalf = series.slice(0, mid);
  const secondHalf = series.slice(mid);
  const sum = (arr) => arr.reduce((a, d) => a + d.value, 0);
  const s1 = sum(firstHalf);
  const s2 = sum(secondHalf);
  if (s1 === 0 && s2 === 0) { foot.classList.add('hidden'); return; }
  let label, cls, pct = '';
  if (s1 === 0) { label = '后半期有数据'; cls = 'cd-change-up'; }
  else {
    const diff = ((s2 - s1) / s1) * 100;
    const absDiff = Math.abs(diff);
    pct = absDiff >= 1000 ? Math.round(diff).toFixed(0) + '%' : diff.toFixed(1) + '%';
    if (s2 > s1) { label = `后半期 ↑ ${pct}`; cls = 'cd-change-up'; }
    else if (s2 < s1) { label = `后半期 ↓ ${pct}`; cls = 'cd-change-down'; }
    else { label = '后半期持平'; cls = 'cd-change-zero'; }
  }
  const total = series.reduce((a, d) => a + d.value, 0);
  foot.innerHTML = `<span>近 ${days} 天共 <b>${fmtNum(total)}</b> 次浏览</span><span class="${cls}">${label}</span>`;
  foot.classList.remove('hidden');
}

/* 当前 SVG 圆点坐标，用于 tooltip 定位 */
let _chartPts = [];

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

  // 画坐标
  let yAxis = `<line class="cd-chart-axis" x1="${PAD_L}" y1="${PAD_T}" x2="${PAD_L}" y2="${H - PAD_B}"/>`;
  let xAxis = `<line class="cd-chart-axis" x1="${PAD_L}" y1="${H - PAD_B}" x2="${W - PAD_R}" y2="${H - PAD_B}"/>`;
  // Y 轴刻度（3 档）
  let yTicks = '';
  for (let i = 0; i <= 3; i++) {
    const val = Math.round((maxV * (3 - i)) / 3);
    const y = PAD_T + (innerH * i) / 3;
    yTicks += `<line class="cd-chart-axis" x1="${PAD_L}" y1="${y}" x2="${W - PAD_R}" y2="${y}" stroke-dasharray="2,3"/>`;
    yTicks += `<text class="cd-chart-label" x="${PAD_L - 6}" y="${y + 3}" text-anchor="end">${fmtNum(val)}</text>`;
  }
  // X 轴标签（隔几个画一个）
  let xLabels = '';
  const labelEvery = Math.max(1, Math.floor(series.length / 6));
  series.forEach((d, i) => {
    if (i % labelEvery !== 0 && i !== series.length - 1) return;
    const x = PAD_L + i * stepX;
    xLabels += `<text class="cd-chart-label" x="${x}" y="${H - PAD_B + 14}" text-anchor="middle">${d.day}</text>`;
  });

  // 折线
  _chartPts = series.map((d, i) => {
    const x = PAD_L + i * stepX;
    const y = H - PAD_B - (d.value / maxV) * innerH;
    return { x, y, value: d.value, day: d.day };
  });
  const pathLine = _chartPts.map((p, i) => (i === 0 ? 'M' : 'L') + p.x + ',' + p.y).join(' ');
  const pathArea = pathLine + ` L${_chartPts[_chartPts.length - 1].x},${H - PAD_B} L${_chartPts[0].x},${H - PAD_B} Z`;

  let dots = _chartPts.map((p) =>
    `<circle class="cd-chart-dot" cx="${p.x}" cy="${p.y}" r="2.5" data-idx="${p.x}" title="${p.day} · ${p.value} 次浏览"/>`
  ).join('');

  svg.innerHTML = yAxis + xAxis + yTicks + xLabels
    + `<path class="cd-chart-area" d="${pathArea}"/>`
    + `<path class="cd-chart-line" d="${pathLine}"/>`
    + dots;

  // P1#10 圆点 hover tooltip（SVG 事件 → HTML 绝对定位）
  svg.querySelectorAll('.cd-chart-dot').forEach((dot, i) => {
    dot.style.cursor = 'pointer';
    dot.addEventListener('mouseenter', () => showTooltip(_chartPts[i]));
    dot.addEventListener('mousemove', (e) => moveTooltip(e));
    dot.addEventListener('mouseleave', hideTooltip);
  });
  // 整段折线 area 也 hover 可以
  svg.addEventListener('mouseleave', hideTooltip);
}

function showTooltip(pt) {
  const tt = $('#cd-chart-tooltip');
  const chartWrap = $('.cd-chart-wrap');
  if (!chartWrap) return;
  const rect = chartWrap.getBoundingClientRect();
  // SVG viewBox 600x200 映射到实际宽高
  const sx = rect.width / 600;
  const sy = rect.height / 200;
  tt.textContent = `${pt.day} · ${fmtNum(pt.value)} 次浏览`;
  tt.style.left = (pt.x * sx) + 'px';
  tt.style.top = (pt.y * sy) + 'px';
  tt.classList.add('show');
}
function moveTooltip(e) {
  // 可选：跟随鼠标微调
}
function hideTooltip() {
  $('#cd-chart-tooltip')?.classList.remove('show');
}

/* ========== 等级 ========== */
function renderLevel(level, points) {
  const big = $('#cd-level-big');
  if (big) big.textContent = 'Lv' + level.level;
  const cur = $('#cd-level-cur');
  const nx = $('#cd-level-next');
  if (cur) cur.textContent = fmtNum(level.points);
  if (nx)  nx.textContent  = fmtNum(level.next);
  const fill = $('#cd-level-fill');
  if (fill) fill.style.width = level.progress + '%';

  $$('.cd-th').forEach((th) => {
    const lv = parseInt(th.dataset.lv, 10);
    th.classList.toggle('active', lv === level.level);
  });
}

async function loadLevel() {
  if (overviewData) {
    renderLevel(overviewData.level, overviewData.points);
    return;
  }
  try {
    const data = await api('/api/creator/dashboard/overview');
    renderLevel(data.level, data.points);
  } catch (e) {
    toast('等级加载失败', 'error');
  }
}

/* ========== P1#9 丰富空状态 ========== */
function emptyStateHtml(msg) {
  const icos = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 3v18"/><line x1="9" y1="14" x2="15" y2="14"/><line x1="9" y1="18" x2="13" y2="18"/></svg>`;
  const title = msg ? '加载出错了' : '还没有内容';
  const desc = msg || '去发布你的第一篇资源或帖子吧～';
  return `<div class="cd-empty-state">
    <div class="cd-empty-ico">${icos}</div>
    <p class="cd-empty-title">${escapeHtml(title)}</p>
    <p class="cd-empty-desc">${escapeHtml(desc)}</p>
    <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
      <a class="btn btn-primary" href="publish.html">发资源</a>
      <a class="btn btn-ghost" href="new-topic.html">发帖子</a>
    </div>
  </div>`;
}

/* ========== 内容管理：资源 / 帖子 ========== */
$$('#cd-content-tabs .cd-tab').forEach((t) => {
  t.addEventListener('click', () => {
    $$('#cd-content-tabs .cd-tab').forEach((x) => x.classList.toggle('active', x === t));
    contentState.ctype = t.dataset.ctype;
    contentState.page = 1;
    contentState.status = '';
    $('#cd-content-status').value = '';
    // 批量切换 tab 时退出批量
    exitBatchMode();
    loadContent();
  });
});

$('#cd-content-status').addEventListener('change', (e) => {
  contentState.status = e.target.value;
  contentState.page = 1;
  loadContent();
});

async function loadContent() {
  const listEl = $('#cd-content-list');
  listEl.innerHTML = '<div class="skeleton" style="height:56px;border-radius:10px"></div>'.repeat(3);
  const statusCaps = $('#cd-status-caps');

  let url;
  if (contentState.ctype === 'topic') {
    url = `/api/creator/mine/topics?page=${contentState.page}&size=${contentState.size}`;
  } else {
    url = `/api/creator/mine/resources?page=${contentState.page}&size=${contentState.size}`;
  }
  if (contentState.status) url += `&status=${encodeURIComponent(contentState.status)}`;

  try {
    const data = await api(url);
    lastList = data.list || [];
    lastTotal = data.total || 0;
    renderContentList(data);
    // P1#8 状态胶囊
    renderStatusCaps(data.stats || data.stats || null);
  } catch (e) {
    listEl.innerHTML = emptyStateHtml('加载失败：' + (e.message || e));
    $('#cd-content-pager').innerHTML = '';
    statusCaps.classList.add('hidden');
  }
}

/* P1#8 状态胶囊 */
function renderStatusCaps(stats) {
  const el = $('#cd-status-caps');
  if (!stats) { el.classList.add('hidden'); return; }
  const hidden = stats.hidden || 0;
  const moderating = stats.moderating || 0;
  const chips = [
    { key: '', label: '全部', num: stats.total },
    { key: 'published', label: '已发布', num: stats.published },
    { key: 'draft', label: '草稿', num: stats.draft },
  ];
  if (hidden) chips.push({ key: 'hidden', label: '已隐藏', num: hidden });
  if (moderating) chips.push({ key: 'pending', label: '审核中', num: moderating });

  el.innerHTML = chips.map((c) =>
    `<button type="button" class="cd-cap ${contentState.status === c.key ? 'active' : ''}" data-status="${c.key}">${c.label} <span class="cd-cap-num">${c.num}</span></button>`
  ).join('');
  el.classList.remove('hidden');

  el.querySelectorAll('.cd-cap').forEach((btn) => {
    btn.addEventListener('click', () => {
      contentState.status = btn.dataset.status;
      $('#cd-content-status').value = contentState.status;
      contentState.page = 1;
      exitBatchMode();
      loadContent();
    });
  });
}

function renderContentList(data) {
  const listEl = $('#cd-content-list');
  const items = data.list || [];
  if (!items.length) {
    // P1#9 丰富空状态
    listEl.innerHTML = emptyStateHtml();
    $('#cd-content-pager').innerHTML = '';
    return;
  }

  const linkMap = {
    resource: (id) => `resource.html?id=${id}`,
    topic:    (id) => `post.html?id=${id}`,
  };
  const editMap = {
    resource: (id) => `publish.html?edit=${id}`,
    topic:    (id) => `new-topic.html?edit=${id}`,
  };

  let html = '';
  items.forEach((it) => {
    const title = escapeHtml(it.title);
    const stats = contentState.ctype === 'resource'
      ? `📥 ${fmtNum(it.download_count)} · 👁 ${fmtNum(it.view_count)} · ❤ ${fmtNum(it.like_count)}`
      : `👁 ${fmtNum(it.views)} · ❤ ${fmtNum(it.like_count)} · 💬 ${fmtNum(it.reply_count)}`;
    const statusLabel = escapeHtml(it.status || '');
    const id = it.id;
    const checked = selectedIds.has(id) ? 'checked' : '';
    html += `
      <div class="cd-cl-item ${batchMode ? 'batch-mode' : ''}">
        <input type="checkbox" class="cd-batch-check" data-id="${id}" ${checked}>
        <div class="cd-cl-title"><a href="${linkMap[contentState.ctype](id)}" target="_blank">${title}</a></div>
        <span class="cd-cl-stat" title="更新时间">${escapeHtml(it.updated_at || '')}</span>
        <span class="cd-cl-stat">${stats}</span>
        <span class="cd-cl-status ${statusLabel}">${statusLabel}</span>
        <div class="cd-cl-actions">
          <a class="btn btn-sm btn-ghost" href="${editMap[contentState.ctype](id)}">编辑</a>
          <a class="btn btn-sm btn-ghost" href="${linkMap[contentState.ctype](id)}" target="_blank">查看</a>
        </div>
      </div>
    `;
  });
  listEl.innerHTML = html;

  // checkbox 事件
  listEl.querySelectorAll('.cd-batch-check').forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = parseInt(cb.dataset.id, 10);
      if (cb.checked) selectedIds.add(id); else selectedIds.delete(id);
      updateBatchCount();
    });
  });

  pagination(
    $('#cd-content-pager'),
    { page: contentState.page, pages: Math.ceil((data.total || 0) / contentState.size) },
    (p) => {
      contentState.page = p;
      loadContent();
    }
  );
}

/* P1#7 批量模式控制 */
const batchBar = $('#cd-batch-bar');
const batchCountEl = $('#cd-batch-count');
const batchModeToggle = $('#cd-batch-mode-toggle');
const selectAllBar = $('.cd-select-all-bar');
const selectAllCb = $('#cd-select-all');

batchModeToggle.addEventListener('click', () => {
  if (batchMode) exitBatchMode(); else enterBatchMode();
});
$('#cd-batch-cancel').addEventListener('click', exitBatchMode);
$('#cd-batch-delete').addEventListener('click', () => runBatch('delete'));
$('#cd-batch-hide').addEventListener('click', () => runBatch('hide'));
$('#cd-batch-publish').addEventListener('click', () => runBatch('publish'));
$('#cd-batch-draft').addEventListener('click', () => runBatch('draft'));
selectAllCb.addEventListener('change', (e) => {
  const checks = $$('#cd-content-list .cd-batch-check');
  checks.forEach((cb) => {
    cb.checked = e.target.checked;
    const id = parseInt(cb.dataset.id, 10);
    if (e.target.checked) selectedIds.add(id); else selectedIds.delete(id);
  });
  updateBatchCount();
});

function enterBatchMode() {
  batchMode = true;
  selectedIds.clear();
  batchBar.classList.add('show');
  selectAllBar.classList.add('show');
  batchModeToggle.textContent = '退出批量';
  $('#cd-content-list').classList.add('batch-mode');
  // 重新渲染当前页列表以显示 checkbox（分页总数使用接口返回的真实 total）
  renderContentList({ list: lastList, total: lastTotal });
  updateBatchCount();
}
function exitBatchMode() {
  batchMode = false;
  selectedIds.clear();
  batchBar.classList.remove('show');
  selectAllBar.classList.remove('show');
  batchModeToggle.textContent = '进入批量';
  selectAllCb.checked = false;
  $('#cd-content-list').classList.remove('batch-mode');
  // 重渲染移除 batch-mode 类
  lastList = [];
  lastTotal = 0;
  loadContent();
}
function updateBatchCount() {
  batchCountEl.textContent = selectedIds.size;
}
async function runBatch(action) {
  if (!selectedIds.size) { toast('请先选择内容', 'error'); return; }
  const labels = { delete: '删除', hide: '隐藏', publish: '发布', draft: '转回草稿' };
  const ok = await confirmDialog({
    title: `批量${labels[action]}`,
    message: `确定要${labels[action]}选中的 ${selectedIds.size} 条内容吗？此操作不可撤销。`,
    confirmText: labels[action],
    danger: action === 'delete',
  });
  if (!ok) return;
  try {
    const data = await api('/api/creator/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ctype: contentState.ctype, ids: Array.from(selectedIds), action }),
    });
    toast(`已${labels[action]} ${data.affected} 条`);
    exitBatchMode();
  } catch (e) {
    toast('操作失败：' + (e.message || e), 'error');
  }
}

})();

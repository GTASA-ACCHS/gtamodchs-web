import { api, escapeHtml, fmtNum, fmtDate, timeAgo, toast, qs } from './api.js?v=de3c6343';
import { initLayout, pagination, avatarUrl, confirmDialog } from './ui.js?v=de3c6343';

// 模块顶层不允许 return；用 async IIFE 包裹，未登录时才能提前 return
(async () => {

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const LEVEL_THRESHOLDS = [0, 100, 500, 2000, 5000, 15000];

/* ========== 初始化 ========== */
const me = await initLayout('creator');

// 未登录：只显示广场 + 登录引导
if (!me) {
  showPane('guest');
  initPlaza();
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

/* ========== 移动端侧栏抽屉（P1#6） ========== */
const sidebar = $('#cd-sidebar');
const drawerToggle = $('#cd-drawer-toggle');
const drawerMask = $('#cd-drawer-mask');
const mobileNav = $('#cd-mobile-nav');

// 把侧栏 nav items 克隆到移动端 Tab 栏
$$('.cd-nav-item', sidebar).forEach((btn) => {
  const clone = btn.cloneNode(true);
  clone.classList.remove('active');
  // 清掉评论角标（JS 会同步）
  const badge = clone.querySelector('.cd-badge');
  if (badge) badge.classList.add('hidden');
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
if (!['overview', 'content', 'comments', 'level', 'plaza'].includes(currentPane)) currentPane = 'overview';

function syncNavActive(key) {
  // 侧栏
  $$('.cd-nav-item', sidebar).forEach((b) => b.classList.toggle('active', b.dataset.key === key));
  // 移动端 Tab
  $$('.cd-mobile-nav .cd-nav-item').forEach((b) => b.classList.toggle('active', b.dataset.key === key));
  // 评论角标同步
  const mainBadge = $('#cd-comments-badge');
  const mobileBadges = $$('.cd-mobile-nav .cd-badge');
  const n = parseInt(mainBadge?.textContent || '0', 10);
  mobileBadges.forEach((b) => {
    if (n > 0 && mainBadge && !mainBadge.classList.contains('hidden')) {
      b.textContent = mainBadge.textContent;
      b.classList.remove('hidden');
    } else {
      b.classList.add('hidden');
    }
  });
}

$$('.cd-nav-item', sidebar).forEach((btn) => {
  btn.addEventListener('click', () => handleNavClick(btn.dataset.key));
});
$$('.cd-mobile-nav .cd-nav-item').forEach((btn) => {
  btn.addEventListener('click', () => { handleNavClick(btn.dataset.key); closeDrawer(); });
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
  const panes = ['overview', 'content', 'comments', 'level', 'plaza', 'guest'];
  panes.forEach((p) => {
    const el = document.getElementById('pane-' + p);
    if (!el) return;
    el.classList.toggle('hidden', p !== key);
  });

  // 懒加载
  if (key === 'overview') loadOverview();
  if (key === 'comments') loadComments();
  if (key === 'level') loadLevel();
  if (key === 'content') loadContent();
  if (key === 'plaza') initPlaza();
  if (key === 'guest') document.getElementById('pane-guest').classList.remove('hidden');
}

showPane(currentPane);
refreshCommentsBadge();

/* 侧栏「评论/回复」未读角标 */
async function refreshCommentsBadge() {
  const badge = $('#cd-comments-badge');
  if (!badge) return;
  try {
    const data = await api('/api/creator/dashboard/recent-comments?limit=50');
    const n = (data.list || []).length;
    if (n > 0) {
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  } catch (_) { /* 角标失败不影响页面 */ }
}

/* ========== 概览 ========== */
let overviewData = null;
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
  const { resources, topics, works, total } = overviewData.publish_count;
  $('#pb-resource').textContent = resources;
  $('#pb-topic').textContent = topics;
  $('#pb-work').textContent = works;
  const denom = Math.max(1, total);
  $('#pb-resource-fill').style.width = (resources / denom * 100).toFixed(1) + '%';
  $('#pb-topic-fill').style.width   = (topics   / denom * 100).toFixed(1) + '%';
  $('#pb-work-fill').style.width    = (works    / denom * 100).toFixed(1) + '%';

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
    { key: 'works',     title: '作品浏览 TOP 5', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>' },
  ];

  grid.innerHTML = lists.map(({ key, title, svg }) => {
    const items = top[key] || [];
    let rows;
    if (!items.length) {
      rows = '<div class="cd-top-empty">暂无数据～</div>';
    } else {
      const linkMap = { resource: (id) => `resource.html?id=${id}`, topic: (id) => `post.html?id=${id}`, work: (id) => `work.html?id=${id}` };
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

/* ========== 评论/回复 ========== */
async function loadComments() {
  const listEl = $('#cd-comments');
  const emptyEl = $('#cd-comments-empty');
  listEl.innerHTML = '<div class="skeleton" style="height:80px;border-radius:12px"></div>'.repeat(2);
  emptyEl.classList.add('hidden');
  try {
    const data = await api('/api/creator/dashboard/recent-comments?limit=20');
    const list = data.list || [];
    if (!list.length) {
      // P1#9 空状态
      listEl.innerHTML = emptyStateHtml('comments');
      emptyEl.classList.add('hidden');
      return;
    }
    listEl.innerHTML = list.map((c) => renderCommentCard(c)).join('');
    // P1#12 评论操作按钮事件
    listEl.querySelectorAll('[data-comment-action]').forEach((btn) => {
      btn.addEventListener('click', () => handleCommentAction(btn, list));
    });
  } catch (e) {
    listEl.innerHTML = emptyStateHtml('comments', '加载失败：' + (e.message || e));
    emptyEl.classList.add('hidden');
  }
}

function renderCommentCard(c) {
  // P1#12 hash 定位
  const kind = c.kind === 'reply' ? 'reply' : 'rc';
  const hashPart = kind === 'reply' ? `#floor-${c.id}` : `#comment-${c.id}`;
  const url = c.kind === 'reply'
    ? `post.html?id=${c.target.id}${hashPart}`
    : `resource.html?id=${c.target.id}${hashPart}`;
  const kindLabel = c.kind === 'reply' ? '帖子回复' : '资源评论';
  const myReply = me && c.user.id === me.id; // 我自己发的，可以删
  const canDelete = !myReply; // 作者可以删别人的评论/回复（后端校验）

  return `
    <div class="cd-comment" data-kind="${c.kind}" data-id="${c.id}">
      <img class="cd-comment-avatar" src="${escapeHtml(avatarUrl(c.user))}" alt="" onerror="this.style.display='none'">
      <div class="cd-comment-body">
        <div class="cd-comment-head">
          <span class="cd-comment-user">${escapeHtml(c.user.username)}</span>
          <span class="cd-comment-kind">${kindLabel}</span>
          <a class="cd-comment-target" href="${url}">《${escapeHtml(c.target.title)}》</a>
          <span class="cd-comment-time" title="${escapeHtml(c.created_at)}">${timeAgo(c.created_at)}</span>
        </div>
        <p class="cd-comment-content">${escapeHtml(c.content)}</p>
        <div class="cd-comment-actions">
          <a href="${url}" class="cd-comment-link" style="padding:2px 6px">跳转到楼层</a>
          ${canDelete ? `<button type="button" data-comment-action="delete" class="danger">删除此评论</button>` : ''}
        </div>
      </div>
    </div>
  `;
}

async function handleCommentAction(btn, listRef) {
  const action = btn.dataset.commentAction;
  const card = btn.closest('.cd-comment');
  const id = parseInt(card.dataset.id, 10);
  const kind = card.dataset.kind;
  if (action === 'delete') {
    if (!await confirmDialog('确定删除这条评论/回复吗？此操作不可撤销。')) return;
    try {
      let url, method = 'DELETE';
      if (kind === 'reply') {
        url = `/api/forum/replies/${id}`;
      } else {
        // rc → resource_comments，需要 resource id
        const item = (listRef || []).find((x) => x.id === id && x.kind === 'rc');
        const resId = item?.target?.id;
        if (!resId) { toast('无法定位资源', 'error'); return; }
        url = `/api/resources/${resId}/comments/${id}`;
      }
      await api(url, { method });
      card.remove();
      toast('已删除');
      refreshCommentsBadge();
    } catch (e) {
      toast('删除失败：' + (e.message || e), 'error');
    }
  }
}

/* ========== P1#9 丰富空状态 ========== */
function emptyStateHtml(type, msg) {
  const svgs = {
    content: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 3v18"/><line x1="9" y1="14" x2="15" y2="14"/><line x1="9" y1="18" x2="13" y2="18"/></svg>`,
    comments: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="12" y2="14"/></svg>`,
    works: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M8 7h8M8 11h8M8 15h5"/></svg>`,
    plaza: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>`,
  };
  const titles = {
    content: '还没有内容', comments: '还没有新评论', works: '还没有作品', plaza: '广场暂无作品',
  };
  const descs = {
    content: '去发布你的第一篇资源、帖子或作品吧～',
    comments: '有人互动后会在这里显示，多发优质内容吸引大家！',
    works: '写点教程、评测或杂谈，记录你在 GTA 里的体验。',
    plaza: '广场还空空的，快去发布第一篇作品吧！',
  };
  const icos = svgs[type] || svgs.content;
  const title = msg ? '加载出错了' : (titles[type] || '暂无数据');
  const desc = msg || descs[type] || '';
  const action = type === 'content' ? '' : '';
  return `<div class="cd-empty-state">
    <div class="cd-empty-ico">${icos}</div>
    <p class="cd-empty-title">${escapeHtml(title)}</p>
    <p class="cd-empty-desc">${escapeHtml(desc)}</p>
    ${type === 'comments' ? '' : `
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
        <a class="btn btn-primary" href="creator-edit.html">写作品</a>
        <a class="btn btn-ghost" href="publish.html">发资源</a>
        <a class="btn btn-ghost" href="new-topic.html">发帖子</a>
      </div>
    `}
  </div>`;
}

/* ========== 内容管理：作品 / 资源 / 帖子 ========== */
let contentState = { ctype: 'work', page: 1, size: 20, status: '' };
// P1#7 批量模式
let batchMode = false;
const selectedIds = new Set();
let lastList = []; // 缓存最近一次 list，便于重新渲染 checkbox 状态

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
  switch (contentState.ctype) {
    case 'resource':
      url = `/api/creator/mine/resources?page=${contentState.page}&size=${contentState.size}`;
      if (contentState.status) url += `&status=${encodeURIComponent(contentState.status)}`;
      break;
    case 'topic':
      url = `/api/creator/mine/topics?page=${contentState.page}&size=${contentState.size}`;
      if (contentState.status) url += `&status=${encodeURIComponent(contentState.status)}`;
      break;
    default: // work
      url = `/api/creator/mine?page=${contentState.page}&size=${contentState.size}`;
      if (contentState.status) url += `&status=${encodeURIComponent(contentState.status)}`;
  }

  try {
    const data = await api(url);
    lastList = data.list || [];
    renderContentList(data);
    // P1#8 状态胶囊
    renderStatusCaps(data.stats || data.stats || null);
  } catch (e) {
    listEl.innerHTML = emptyStateHtml('content', '加载失败：' + (e.message || e));
    $('#cd-content-pager').innerHTML = '';
    statusCaps.classList.add('hidden');
  }
}

/* P1#8 状态胶囊 */
function renderStatusCaps(stats) {
  const el = $('#cd-status-caps');
  if (!stats) { el.classList.add('hidden'); return; }
  // 作品接口 stats 键名也是 total/published/draft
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
    const typeKey = contentState.ctype === 'work' ? 'works' : 'content';
    listEl.innerHTML = emptyStateHtml(typeKey);
    $('#cd-content-pager').innerHTML = '';
    return;
  }

  const linkMap = {
    resource: (id) => `resource.html?id=${id}`,
    topic:    (id) => `post.html?id=${id}`,
    work:     (id) => `work.html?id=${id}`,
  };
  const editMap = {
    resource: (id) => `publish.html?edit=${id}`,
    topic:    (id) => `new-topic.html?edit=${id}`,
    work:     (id) => `creator-edit.html?id=${id}`,
  };

  let html = '';
  items.forEach((it) => {
    const title = escapeHtml(it.title);
    let stats = '';
    switch (contentState.ctype) {
      case 'resource': stats = `📥 ${fmtNum(it.download_count)} · 👁 ${fmtNum(it.view_count)} · ❤ ${fmtNum(it.like_count)}`; break;
      case 'topic':    stats = `👁 ${fmtNum(it.views)} · ❤ ${fmtNum(it.like_count)} · 💬 ${fmtNum(it.reply_count)}`; break;
      default:         stats = `👁 ${fmtNum(it.view_count)}`;
    }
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
  // 重新渲染当前页列表以显示 checkbox
  renderContentList({ list: lastList, total: (lastList.length || 0) + (contentState.page - 1) * contentState.size });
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
  loadContent();
}
function updateBatchCount() {
  batchCountEl.textContent = selectedIds.size;
}
async function runBatch(action) {
  if (!selectedIds.size) { toast('请先选择内容', 'error'); return; }
  const labels = { delete: '删除', hide: '隐藏', publish: '发布', draft: '转回草稿' };
  if (!await confirmDialog(`确定要${labels[action]}选中的 ${selectedIds.size} 条内容吗？此操作不可撤销。`)) return;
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

/* ========== 作品广场（保留旧功能） ========== */
let plazaState = { tab: 'all', sort: 'latest', q: '', page: 1 };
const plazaSearch = $('#cd-plaza-search');
const plazaSortChips = $$('#pane-plaza .cw-chips .cw-chip');

plazaSearch?.addEventListener('input', (e) => {
  plazaState.q = e.target.value.trim();
  plazaState.page = 1;
  loadPlaza();
});
plazaSortChips.forEach((b) => b.addEventListener('click', () => {
  plazaSortChips.forEach((x) => x.classList.toggle('active', x === b));
  plazaState.sort = b.dataset.sort;
  plazaState.page = 1;
  loadPlaza();
}));

function initPlaza() {
  if (!$('#pane-plaza')) return;
  loadPlaza();
}

async function loadPlaza() {
  const listEl = $('#cd-plaza-list');
  if (!listEl) return;
  listEl.innerHTML = '<div class="skeleton" style="height:92px;border-radius:14px"></div>'.repeat(3);
  try {
    let url = `/api/creator/works?tab=all&sort=${plazaState.sort}&page=${plazaState.page}&size=20`;
    if (plazaState.q) url += `&q=${encodeURIComponent(plazaState.q)}`;
    const data = await api(url);
    renderPlaza(data);
  } catch (e) {
    listEl.innerHTML = emptyStateHtml('plaza', '加载失败：' + (e.message || e));
  }
}

function renderPlaza(data) {
  const listEl = $('#cd-plaza-list');
  const items = data.items || data.list || [];
  if (!items.length) {
    listEl.innerHTML = emptyStateHtml('plaza');
    $('#cd-plaza-pager').innerHTML = '';
    return;
  }
  listEl.innerHTML = items.map((w) => `
    <a class="cw-card" href="work.html?id=${w.id}">
      <div class="cw-card-title">${escapeHtml(w.title)}</div>
      <div class="cw-card-meta">
        <span class="cw-card-cat">${escapeHtml(w.category || '其他')}</span>
        <span class="cw-card-stats">👁 ${fmtNum(w.view_count)}</span>
        <span class="cw-card-time">${w.published_at ? timeAgo(w.published_at) : timeAgo(w.created_at)}</span>
      </div>
      ${w.summary ? `<div class="cw-card-summary">${escapeHtml(w.summary)}</div>` : ''}
    </a>
  `).join('');
  const total = data.total || 0;
  pagination(
    $('#cd-plaza-pager'),
    { page: plazaState.page, pages: Math.ceil(total / 20) },
    (p) => {
      plazaState.page = p;
      loadPlaza();
    }
  );
}

})();

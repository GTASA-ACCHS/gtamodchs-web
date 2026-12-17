import { api, escapeHtml, fmtNum, fmtDate, timeAgo, toast, qs } from './api.js?v=eaa94e04';
import { initLayout, pagination, avatarUrl } from './ui.js?v=eaa94e04';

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

/* ========== 侧栏导航切换 ========== */
let currentPane = qs('pane') || 'overview';
if (!['overview', 'content', 'comments', 'level', 'plaza'].includes(currentPane)) currentPane = 'overview';

$$('.cd-nav-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (currentPane === btn.dataset.key) return;
    currentPane = btn.dataset.key;
    try {
      const u = new URL(location.href);
      u.searchParams.set('pane', currentPane);
      history.replaceState(null, '', u);
    } catch (_) {}
    showPane(currentPane);
  });
});

function showPane(key) {
  $$('.cd-nav-item').forEach((b) => b.classList.toggle('active', b.dataset.key === key));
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

/* 侧栏「评论/回复」未读角标：展示最近收到的评论/回复数量 */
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

  // 趋势图默认拉 7 天
  await loadTrend(7);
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
  } catch (e) {
    console.error(e);
    drawChart([]);
  }
}

function drawChart(series) {
  const svg = $('#cd-chart');
  const empty = $('#cd-chart-empty');
  if (!series.length || series.every((d) => d.value === 0)) {
    svg.innerHTML = '';
    empty.classList.remove('hidden');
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
  const pts = series.map((d, i) => {
    const x = PAD_L + i * stepX;
    const y = H - PAD_B - (d.value / maxV) * innerH;
    return [x, y, d.value, d.day];
  });
  const pathLine = pts.map((p, i) => (i === 0 ? 'M' : 'L') + p[0] + ',' + p[1]).join(' ');
  const pathArea = pathLine + ` L${pts[pts.length - 1][0]},${H - PAD_B} L${pts[0][0]},${H - PAD_B} Z`;

  let dots = pts.map((p) =>
    `<circle class="cd-chart-dot" cx="${p[0]}" cy="${p[1]}" r="2.5" title="${p[3]} · ${p[2]} 次浏览"/>`
  ).join('');

  svg.innerHTML = yAxis + xAxis + yTicks + xLabels
    + `<path class="cd-chart-area" d="${pathArea}"/>`
    + `<path class="cd-chart-line" d="${pathLine}"/>`
    + dots;
}

/* ========== 等级（两种入口都用） ========== */
function renderLevel(level, points) {
  // 侧栏小等级：在 loadOverview 里已更新
  const big = $('#cd-level-big');
  if (big) big.textContent = 'Lv' + level.level;
  const cur = $('#cd-level-cur');
  const nx = $('#cd-level-next');
  if (cur) cur.textContent = fmtNum(level.points);
  if (nx)  nx.textContent  = fmtNum(level.next);
  const fill = $('#cd-level-fill');
  if (fill) fill.style.width = level.progress + '%';

  // 阈值高亮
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
      listEl.innerHTML = '';
      emptyEl.classList.remove('hidden');
      return;
    }
    listEl.innerHTML = list.map((c) => {
      const url = c.kind === 'reply'
        ? `post.html?id=${c.target.id}`
        : `resource.html?id=${c.target.id}`;
      const kindLabel = c.kind === 'reply' ? '帖子回复' : '资源评论';
      return `
        <div class="cd-comment">
          <img class="cd-comment-avatar" src="${escapeHtml(avatarUrl(c.user))}" alt="" onerror="this.style.display='none'">
          <div class="cd-comment-body">
            <div class="cd-comment-head">
              <span class="cd-comment-user">${escapeHtml(c.user.username)}</span>
              <span class="cd-comment-kind">${kindLabel}</span>
              <a class="cd-comment-target" href="${url}">《${escapeHtml(c.target.title)}》</a>
              <span class="cd-comment-time" title="${escapeHtml(c.created_at)}">${timeAgo(c.created_at)}</span>
            </div>
            <p class="cd-comment-content">${escapeHtml(c.content)}</p>
            <a class="cd-comment-link" href="${url}#bottom">去查看 →</a>
          </div>
        </div>
      `;
    }).join('');
  } catch (e) {
    listEl.innerHTML = '';
    emptyEl.classList.remove('hidden');
    emptyEl.textContent = '评论加载失败：' + (e.message || e);
  }
}

/* ========== 内容管理：作品 / 资源 / 帖子 ========== */
let contentState = { ctype: 'work', page: 1, size: 20, status: '' };

$$('#cd-content-tabs .cd-tab').forEach((t) => {
  t.addEventListener('click', () => {
    $$('#cd-content-tabs .cd-tab').forEach((x) => x.classList.toggle('active', x === t));
    contentState.ctype = t.dataset.ctype;
    contentState.page = 1;
    // 资源和帖子才有草稿状态筛选；作品是 draft/published
    $('#cd-content-filters').classList.remove('hidden');
    // 重置 status select
    $('#cd-content-status').value = '';
    contentState.status = '';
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
    renderContentList(data);
  } catch (e) {
    listEl.innerHTML = '<div class="cd-empty">加载失败：' + escapeHtml(e.message || e) + '</div>';
  }
}

function renderContentList(data) {
  const listEl = $('#cd-content-list');
  const items = data.list || [];
  if (!items.length) {
    listEl.innerHTML = '<div class="cd-empty">暂无内容～</div>';
    $('#cd-content-pager').innerHTML = '';
    return;
  }

  let html = '';
  items.forEach((it) => {
    const title = escapeHtml(it.title);
    let stats = '', statusLabel = '', editUrl = '', viewUrl = '';
    switch (contentState.ctype) {
      case 'resource':
        stats = `📥 ${fmtNum(it.download_count)}  ·  👁 ${fmtNum(it.view_count)}  ·  ❤ ${fmtNum(it.like_count)}`;
        editUrl = `publish.html?edit=${it.id}`;
        viewUrl = `resource.html?id=${it.id}`;
        break;
      case 'topic':
        stats = `👁 ${fmtNum(it.views)}  ·  ❤ ${fmtNum(it.like_count)}  ·  💬 ${fmtNum(it.reply_count)}`;
        editUrl = `new-topic.html?edit=${it.id}`;
        viewUrl = `post.html?id=${it.id}`;
        break;
      default:
        stats = `👁 ${fmtNum(it.view_count)}`;
        editUrl = `creator-edit.html?id=${it.id}`;
        viewUrl = `work.html?id=${it.id}`;
    }
    statusLabel = escapeHtml(it.status || '');

    html += `
      <div class="cd-cl-item">
        <div class="cd-cl-title"><a href="${viewUrl}" target="_blank">${title}</a></div>
        <span class="cd-cl-stat" title="更新时间">${escapeHtml(it.updated_at || '')}</span>
        <span class="cd-cl-stat">${stats}</span>
        <span class="cd-cl-status ${statusLabel}">${statusLabel}</span>
        <div class="cd-cl-actions">
          <a class="btn btn-sm btn-ghost" href="${editUrl}">编辑</a>
          <a class="btn btn-sm btn-ghost" href="${viewUrl}" target="_blank">查看</a>
        </div>
      </div>
    `;
  });
  listEl.innerHTML = html;

  pagination(
    $('#cd-content-pager'),
    { page: contentState.page, pages: Math.ceil((data.total || 0) / contentState.size) },
    (p) => {
      contentState.page = p;
      loadContent();
    }
  );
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
    listEl.innerHTML = '<div class="cd-empty">加载失败：' + escapeHtml(e.message || e) + '</div>';
  }
}

function renderPlaza(data) {
  const listEl = $('#cd-plaza-list');
  const items = data.list || [];
  if (!items.length) {
    listEl.innerHTML = '<div class="cd-empty">没有作品～</div>';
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
  pagination(
    $('#cd-plaza-pager'),
    { page: plazaState.page, pages: Math.ceil((data.total || 0) / 20) },
    (p) => {
      plazaState.page = p;
      loadPlaza();
    }
  );
}

})();

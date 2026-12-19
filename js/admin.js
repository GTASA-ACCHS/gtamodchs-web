import { get, post, patch, del, api, apiUrl, escapeHtml, fmtNum, fmtDate, fmtSize, timeAgo, toast, levelOf, LEVELS, DEFAULT_LEVELS, refreshLevelConfig, md, sanitizeHtml, linkifyMentionsHtml } from './api.js?v=41832bb5';
import { getMe, avatarHtml, orgAvatarHtml, orgCoverUrl, isStaff, confirmDialog, formModal, icon, catIcon, boardIcon, bootTheme, richTextField, mountRichText, readRichText, iconPickerField, mountIconPicker, colorPickerField, mountColorPicker, builtinIcons, refreshIcons, bgPickerField, mountBgPicker, refreshBackgrounds } from './ui.js?v=41832bb5';
import { loadStickers, renderStickersInHtml } from './stickers.js?v=41832bb5';
import { admImageField, mountAdmImageFields, setAdmImageField, bindModalKeys, loadDraft, saveDraft, clearDraft } from './admin-edit.js?v=41832bb5';
import { initVideoUploader } from './video-field.js?v=41832bb5';
import { mdEditorHtml, mdToolbarHtml, mountMdEditor } from './md-editor.js?v=41832bb5';

const $ = (s) => document.querySelector(s);

// 后台导航图标统一由 ui.js 的线性 SVG 图标集渲染
document.querySelectorAll('.nav-ico[data-icon]').forEach((el) => {
  el.innerHTML = icon(el.dataset.icon, 16);
});
const main = $('#admin-main');
// 各视图会用 innerHTML 重绘 main，重绘后自动恢复页面 h1，保证标题层级始终从 h1 开始
if (main) {
  const ensureAdminHeading = () => {
    if (!main.querySelector('h1')) {
      const h = document.createElement('h1');
      h.className = 'sr-only';
      h.textContent = '管理后台';
      main.prepend(h);
    }
  };
  new MutationObserver((muts) => {
    ensureAdminHeading();
    muts.forEach((m) => m.addedNodes.forEach(queueTableDecorate));
  }).observe(main, { childList: true, subtree: true });
  ensureAdminHeading();
}

/* ---------------- 手机端表格卡片化 ----------------
   窄屏下表格只能横向滚动看到前两列。这里给每个单元格补上表头名称并包一层 .m-val，
   再由 css/mobile.css（≤720px）把每行排成带标签的卡片；桌面端仅多一层包装，不影响表格外观。 */
function decorateTable(table) {
  if (!table || table.dataset.mCards === '1') return;
  table.dataset.mCards = '1';
  const heads = [...table.querySelectorAll('thead tr:last-child th')]
    .map((th) => (th.textContent || '').replace(/\s+/g, ' ').trim());
  table.querySelectorAll('tbody tr').forEach((tr) => {
    const cells = [...tr.children].filter((c) => c.tagName === 'TD');
    if (!cells.length) return;
    tr.classList.add('m-row');
    let hasCheck = false;
    cells.forEach((td, i) => {
      if (td.hasAttribute('colspan')) { td.classList.add('m-span'); return; }
      if (td.classList.contains('tbl-check')) { td.classList.add('m-check'); hasCheck = true; return; }
      const label = heads[i] || '';
      if (label) td.dataset.label = label;
      if (!td.querySelector(':scope > .m-val')) {
        const val = document.createElement('div');
        val.className = 'm-val';
        while (td.firstChild) val.appendChild(td.firstChild);
        td.appendChild(val);
      }
      // 空单元格（例如没有标记的帖子）在卡片里不显示孤立标签
      if (!td.textContent.trim() && !td.querySelector('input, select, textarea, button, img, svg')) td.classList.add('m-empty');
    });
    if (hasCheck) tr.classList.add('m-has-check');
    const title = cells.find((td) => !td.classList.contains('m-check') && !td.classList.contains('m-span'));
    if (title) title.classList.add('m-title');
    const last = cells[cells.length - 1];
    if (last && last.dataset.label === '操作') last.classList.add('m-actions');
  });
  table.closest('.table-wrap')?.classList.add('m-cards');
}
function decorateAdminTables(root = document) {
  const scope = root && root.querySelectorAll ? root : document;
  const tables = [];
  if (scope.matches?.('.table-wrap > table.table')) tables.push(scope);
  scope.querySelectorAll?.('.table-wrap > table.table').forEach((t) => tables.push(t));
  tables.forEach(decorateTable);
}
const pendingTableNodes = new Set();
let tableDecorateQueued = false;
function queueTableDecorate(node) {
  if (!node || node.nodeType !== 1) return;
  pendingTableNodes.add(node);
  if (tableDecorateQueued) return;
  tableDecorateQueued = true;
  requestAnimationFrame(() => {
    tableDecorateQueued = false;
    const nodes = [...pendingTableNodes];
    pendingTableNodes.clear();
    nodes.forEach((n) => decorateAdminTables(n));
  });
}
// 后台弹窗直接挂在 body 上：弹窗里的表格也要卡片化
new MutationObserver((muts) => {
  muts.forEach((m) => m.addedNodes.forEach((n) => {
    if (n.nodeType === 1 && n.classList?.contains('modal-mask')) queueTableDecorate(n);
  }));
}).observe(document.body, { childList: true });
await bootTheme();
// 后台侧栏的日间 / 夜间切换按钮（放在侧栏头部，不再嵌入 Logo 链接内）
import('./mode-toggle.js?v=41832bb5')
  .then((m) => m.initModeToggle([document.querySelector('.admin-side-head')]))
  .catch(() => {});
const me = await getMe(true);

if (!me) location.replace('login.html?next=' + encodeURIComponent('admin.html'));
if (me && !isStaff(me)) {
  main.innerHTML = `<div class="empty" style="margin-top:60px"><div class="empty-ico">${icon('lock', 22)}</div><div class="empty-title">需要管理权限</div><div>当前账号（${escapeHtml(me.username)}）没有访问后台的权限</div><a class="btn btn-ghost btn-sm mt-16" href="index.html">返回首页</a></div>`;
  throw new Error('forbidden');
}

$('#admin-user').innerHTML = `
  <a class="admin-user-card" href="user.html">
    ${avatarHtml(me, 'sm')}
    <span class="admin-user-meta">
      <b>${escapeHtml(me.username)}</b>
      <em>${me.role === 'admin' ? '超级管理员' : '版主'}</em>
    </span>
  </a>`;

const isAdmin = me.role === 'admin';
const canRole = isAdmin;

/* ---------------- 路由 ---------------- */
const VIEWS = {
  overview: renderOverview,
  analytics: renderAnalytics,
  content: renderContent,
  replies: renderReplies,
  dm: renderDm,
  uploads: renderUploads,
  reports: renderReports,
  // 旧链接兼容：统一落到内容管理的对应标签
  resources: () => renderContent('resources'),
  topics: () => renderContent('topics'),
  users: renderUsers,
  levels: renderLevels,
  categories: renderCategories,
  boards: renderBoards,
  assets: renderAssets,
  // 旧链接兼容：以前的「图标库」现在并进了素材库
  icons: () => renderAssets('icons'),
  stickers: () => renderAssets('stickers'),
  announcements: renderAnnouncements,
  pages: renderPages,
  orgs: renderOrgs,
  logs: renderLogs,
  themes: renderThemes,
  settings: renderSettings,
  deploy: renderDeploy,
  files: renderFiles,
  appearance: renderAppearance,
  authpages: renderAuthPages,
  vcs: renderVcs,
  downloads: renderDownloadStats,
};

function currentView() {
  const h = (location.hash || '#overview').replace('#', '');
  return VIEWS[h] ? h : 'overview';
}

function syncNav() {
  const v = currentView();
  // 旧地址别名统一高亮到对应入口：资源/帖子 → 内容管理，图标/表情 → 素材库
  const activeNav = ({ resources: 'content', topics: 'content', icons: 'assets', stickers: 'assets' })[v] || v;
  let activeLabel = '';
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const on = a.dataset.nav === activeNav;
    a.classList.toggle('active', on);
    if (on) {
      a.setAttribute('aria-current', 'page');
      activeLabel = a.querySelector('.nav-label')?.textContent?.trim() || '';
    } else a.removeAttribute('aria-current');
  });
  // 手机端顶部栏显示当前版块名
  const barTitle = $('#admin-mbar-title');
  if (barTitle && activeLabel) barTitle.textContent = activeLabel;
}

/* ---------------- 手机端后台导航抽屉 ---------------- */
function initAdminMobileNav() {
  const side = $('#admin-side');
  const menuBtn = $('#admin-menu-btn');
  const scrim = $('#admin-scrim');
  const mbar = $('.admin-mbar');
  if (!side || !menuBtn || !scrim) return;
  const mq = window.matchMedia('(max-width: 900px)');
  const isOpen = () => side.classList.contains('open');
  const setOpen = (open, restoreFocus = false) => {
    side.classList.toggle('open', open);
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    menuBtn.setAttribute('aria-label', open ? '关闭后台导航' : '打开后台导航');
    scrim.hidden = !open;
    document.body.classList.toggle('admin-nav-open', open);
    if (main) main.inert = open;
    if (mbar) mbar.inert = open;
    if (open) {
      const target = side.querySelector('.admin-nav-item.active') || side.querySelector('.admin-nav-item');
      setTimeout(() => {
        if (!target) return;
        target.focus({ preventScroll: true });
        // 导航区独立滚动：把当前项滚进可视范围，避免抽屉打开时停在列表中间
        const nav = side.querySelector('.admin-nav');
        if (!nav) return;
        const tr = target.getBoundingClientRect();
        const nr = nav.getBoundingClientRect();
        if (tr.top < nr.top) nav.scrollTop -= (nr.top - tr.top) + 8;
        else if (tr.bottom > nr.bottom) nav.scrollTop += (tr.bottom - nr.bottom) + 8;
      }, 60);
    } else if (restoreFocus) {
      menuBtn.focus();
    }
  };
  menuBtn.addEventListener('click', () => setOpen(!isOpen()));
  $('#admin-drawer-close')?.addEventListener('click', () => setOpen(false, true));
  scrim.addEventListener('click', () => setOpen(false, true));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isOpen()) return;
    e.preventDefault();
    setOpen(false, true);
  });
  // 点击任一导航项后收起抽屉并回到新页面顶部
  side.addEventListener('click', (e) => {
    if (!e.target.closest('.admin-nav-item')) return;
    setOpen(false);
    window.scrollTo(0, 0);
  });
  mq.addEventListener?.('change', () => { if (!mq.matches && isOpen()) setOpen(false); });
}
initAdminMobileNav();

async function route() {
  syncNav();
  const v = currentView();
  main.innerHTML = `<div class="skeleton" style="height:26px;width:220px;margin-bottom:18px"></div><div class="skeleton" style="height:140px"></div>`;
  try {
    await VIEWS[v]();
    if (v !== 'logs') refreshPendingBadge();
  } catch (e) {
    if (e.message !== 'forbidden') {
      main.innerHTML = `<div class="empty"><div class="empty-ico">${icon('alert', 22)}</div><div class="empty-title">加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
      toast(e.message, 'error');
    }
  }
}

window.addEventListener('hashchange', route);

async function refreshPendingBadge() {
  try {
    const d = await get('/api/admin/stats');
    const n = d.totals.pendingResources;
    const b = $('#pending-badge');
    if (b) {
      if (n > 0) { b.textContent = n; b.classList.remove('hidden'); }
      else b.classList.add('hidden');
    }
    const rn = Number(d.totals.pendingReports || 0);
    const rb = $('#report-badge');
    if (rb) {
      if (rn > 0) { rb.textContent = rn; rb.classList.remove('hidden'); }
      else rb.classList.add('hidden');
    }
  } catch (_) {}
}


/* ---------------- 批量操作（通用） ---------------- */
/**
 * 给列表接上多选与批量按钮
 * @param {Element} scope   视图容器
 * @param {string}  type    resources | topics | users
 * @param {Array}   actions [{ action, label, cls, reason, confirm }]
 * @param {Function} reload 处理完后的刷新
 */
function initBatch(scope, type, actions, reload) {
  const bar = scope.querySelector('.batch-bar');
  const all = scope.querySelector('[data-check-all]');
  if (!bar) return;

  const boxes = () => Array.from(scope.querySelectorAll('[data-check-row]'));
  // 表格行复选框补可访问名（取自该行标题/名称）
  boxes().forEach((b, i) => {
    if (b.getAttribute('aria-label')) return;
    const row = b.closest('tr');
    const title = row?.querySelector('a, .link-btn, strong')?.textContent.trim() || '';
    b.setAttribute('aria-label', title ? `选择：${title}` : `选择第 ${i + 1} 项`);
  });
  if (all && !all.getAttribute('aria-label')) all.setAttribute('aria-label', '全选本页');
  const selected = () => boxes().filter((b) => b.checked).map((b) => Number(b.dataset.checkRow));

  function sync() {
    const n = selected().length;
    bar.classList.toggle('show', n > 0);
    const cnt = bar.querySelector('.batch-count b');
    if (cnt) cnt.textContent = n;
    if (all) {
      const total = boxes().length;
      all.checked = n > 0 && n === total;
      all.indeterminate = n > 0 && n < total;
    }
  }

  boxes().forEach((b) => b.addEventListener('change', sync));
  all?.addEventListener('change', () => {
    boxes().forEach((b) => { b.checked = all.checked; });
    sync();
  });

  bar.querySelectorAll('[data-batch]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ids = selected();
      if (!ids.length) return;
      const cfg = actions.find((a) => a.action === btn.dataset.batch) || {};

      let reason = '';
      let value = null;
      if (cfg.reason) {
        reason = await promptModal({
          title: cfg.label + '所选 ' + ids.length + ' 条',
          label: '请填写原因（会通知作者，可留空使用默认原因）',
          placeholder: '例如：文件无法下载，请重新上传',
        });
        if (reason === null) return;
        reason = reason.trim();
      }
      if (cfg.prompt) {
        value = await promptModal({
          title: cfg.prompt.title + '（' + ids.length + ' 人）',
          label: cfg.prompt.label,
          value: cfg.prompt.value || '',
          type: cfg.prompt.type || 'text',
        });
        if (value === null) return;
        value = value.trim();
        if (!value) return toast('请输入有效的值', 'error');
      }

      if (cfg.confirm) {
        const ok = await confirmDialog({
          title: cfg.label + '所选 ' + ids.length + ' 条',
          message: cfg.confirm,
          confirmText: cfg.label,
          danger: cfg.cls === 'danger',
        });
        if (!ok) return;
      }

      bar.querySelectorAll('[data-batch]').forEach((b) => { b.disabled = true; });
      try {
        const r = await post('/api/admin/batch', { type, action: cfg.action, ids, reason, value });
        if (r.failed && r.failed.length) {
          toast(`完成 ${r.affected} 条，${r.failed.length} 条失败：${r.failed[0].error}`, 'error');
        } else {
          toast(`已处理 ${r.affected} 条`, 'success');
        }
        reload();
      } catch (e) {
        toast(e.message, 'error');
        bar.querySelectorAll('[data-batch]').forEach((b) => { b.disabled = false; });
      }
    });
  });

  sync();
}

/** 批量条 HTML */
function batchBarHTML(actions) {
  return `<div class="batch-bar">
    <span class="batch-count">已选 <b>0</b> 项</span>
    <div class="row gap-8">
      ${actions.map((a) => `<button class="mini-btn ${a.cls || ''}" data-batch="${a.action}">${a.label}</button>`).join('')}
    </div>
  </div>`;
}

/* ---------------- 概览 ---------------- */
async function renderOverview() {
  const d = await get('/api/admin/stats');
  const t = d.totals;
  const maxV = Math.max(1, ...d.days.map((x) => Math.max(x.users, x.downloads, x.topics)));
  const catMax = Math.max(1, ...d.categories.map((c) => c.c));
  const totalCat = d.categories.reduce((s, c) => s + c.c, 0) || 1;

  main.innerHTML = `
    <div class="admin-head">
      <div>
        <h2 class="admin-title">数据概览</h2>
        <div class="admin-sub">${fmtDate(new Date().toISOString())} · 全站运行正常</div>
      </div>
      <div class="row gap-8">
        <a class="btn btn-ghost btn-sm" href="index.html" target="_blank">查看站点 ↗</a>
        <a class="btn btn-primary btn-sm" href="#resources">处理审核 ${t.pendingResources ? `(${t.pendingResources})` : ''}</a>
      </div>
    </div>

    <div class="kpi-grid">
      ${kpi('注册用户', fmtNum(t.users), `今日 +${t.usersToday}`, '#7c5cff', icon('user', 14))}
      ${kpi('在线资源', fmtNum(t.resources), `${t.pendingResources} 个待审核`, '#22d3ee', icon('layers', 14))}
      ${kpi('社区主题', fmtNum(t.topics), `${fmtNum(t.replies)} 条回复`, '#34d399', icon('chat', 14))}
      ${kpi('累计下载', fmtNum(t.downloadTotal), `${fmtNum(t.downloads)} 次有效下载`, '#fbbf24', icon('download', 14))}
      ${kpi('已发放积分', fmtNum(t.pointsIssued), `${t.bannedUsers} 个封禁账号`, '#f472b6', icon('sparkle', 14))}
    </div>

    <div style="display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:16px;margin-top:16px" class="ov-grid">
      <div class="admin-section">
        <div class="row between" style="margin-bottom:6px">
          <h3 class="admin-card-title" style="margin:0"><span class="bar"></span>最近 7 天趋势</h3>
          <div class="chart-legend">
            <span><b style="background:#a78bfa"></b>注册</span>
            <span><b style="background:#67e8f9"></b>下载</span>
            <span><b style="background:#fcd34d"></b>发帖</span>
          </div>
        </div>
        <div class="chart-bars">
          ${d.days.map((x) => `
            <div class="chart-col">
              <div class="chart-stack">
                <i class="b1" style="height:${Math.max(3, (x.users / maxV) * 100)}%" title="注册 ${x.users}"></i>
                <i class="b2" style="height:${Math.max(3, (x.downloads / maxV) * 100)}%" title="下载 ${x.downloads}"></i>
                <i class="b3" style="height:${Math.max(3, (x.topics / maxV) * 100)}%" title="发帖 ${x.topics}"></i>
              </div>
              <span class="chart-day">${x.day}</span>
            </div>`).join('')}
        </div>
      </div>

      <div class="admin-section">
        <h3 class="admin-card-title"><span class="bar"></span>分类分布</h3>
        <div class="stack gap-12">
          ${d.categories.map((c) => `
            <div>
              <div class="row between" style="font-size:12px;margin-bottom:5px">
                <span>${catIcon(c.icon, c)} ${escapeHtml(c.name)}</span>
                <span class="mono text-3">${c.c}</span>
              </div>
              <div class="progress" style="height:5px"><i style="width:${(c.c / catMax) * 100}%;background:${c.color}"></i></div>
            </div>`).join('')}
        </div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;margin-top:16px" class="ov-grid">
      <div class="admin-section">
        <div class="row between" style="margin-bottom:14px">
          <h3 class="admin-card-title" style="margin:0"><span class="bar"></span>待审核资源</h3>
          <a class="more-link" href="#resources">全部 →</a>
        </div>
        ${d.pendingList.length ? d.pendingList.map((r) => `
          <div class="row between gap-8" style="padding:9px 0;border-bottom:1px solid var(--border)">
            <div style="min-width:0">
              <div style="font-size:12.8px;font-weight:560;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(r.title)}</div>
              <div class="text-3" style="font-size:11px">@${escapeHtml(r.username)} · ${timeAgo(r.created_at)}</div>
            </div>
            <button class="mini-btn ok" data-quick="${r.id}">通过</button>
          </div>`).join('') : '<div class="text-3" style="font-size:12.5px">没有待审核资源</div>'}
      </div>

      <div class="admin-section">
        <div class="row between" style="margin-bottom:14px">
          <h3 class="admin-card-title" style="margin:0"><span class="bar"></span>最近注册</h3>
          <a class="more-link" href="#users">全部 →</a>
        </div>
        ${d.recentUsers.map((u) => `
          <div class="row gap-8" style="padding:7px 0;border-bottom:1px solid var(--border)">
            ${avatarHtml(u, 'sm')}
            <span class="grow" style="min-width:0;font-size:12.5px">${escapeHtml(u.username)}</span>
            <span class="tag" style="font-size:10px">${u.role === 'admin' ? '管理员' : u.role === 'moderator' ? '版主' : '用户'}</span>
            <span class="text-3 mono" style="font-size:10.5px">${fmtNum(u.points)}</span>
          </div>`).join('')}
      </div>
    </div>

    <style>@media(max-width:980px){.ov-grid{grid-template-columns:1fr !important}}</style>`;

  document.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await post(`/api/admin/resources/${b.dataset.quick}/review`, { action: 'approve' });
      toast('已通过审核', 'success');
      route();
    } catch (e) { toast(e.message, 'error'); }
  }));
}

function kpi(label, num, sub, color, ico, extra = '') {
  return `<div class="kpi" style="--kc:${color}">
    <div class="kpi-label"><span style="color:${color}">${ico}</span>${label}</div>
    <div class="kpi-num">${num}</div>
    <div class="kpi-sub">${sub}${extra}</div>
  </div>`;
}

/* ---------------- 运营看板 ---------------- */
let analyticsDays = 7;
let analyticsMetric = 'views';
let analyticsData = null;
let analyticsPts = [];

const AN_METRICS = [
  { key: 'views',     label: '浏览量',   color: '#a78bfa', ico: icon('eye', 14) },
  { key: 'visitors',  label: '独立访客', color: '#f472b6', ico: icon('users', 14) },
  { key: 'downloads', label: '有效下载', color: '#22d3ee', ico: icon('download', 14) },
  { key: 'users',     label: '新增用户', color: '#34d399', ico: icon('user', 14) },
  { key: 'topics',    label: '新增帖子', color: '#fbbf24', ico: icon('chat', 14) },
  { key: 'replies',   label: '新增回复', color: '#60a5fa', ico: icon('chat', 14) },
  { key: 'resources', label: '新增资源', color: '#fb923c', ico: icon('layers', 14) },
];

function anDelta(cur, old) {
  cur = Number(cur) || 0;
  old = Number(old) || 0;
  if (!old) return cur > 0 ? '<span class="an-delta up">新增</span>' : '<span class="an-delta zero">—</span>';
  const pct = ((cur - old) / old) * 100;
  if (Math.abs(pct) < 0.05) return '<span class="an-delta zero">持平</span>';
  const abs = Math.abs(pct);
  const txt = (pct > 0 ? '↑ ' : '↓ ') + (abs >= 100 ? abs.toFixed(0) : abs.toFixed(1)) + '%';
  return `<span class="an-delta ${pct > 0 ? 'up' : 'down'}">${txt}</span>`;
}

async function renderAnalytics() {
  analyticsData = await get(`/api/admin/analytics?days=${analyticsDays}`);
  const d = analyticsData;
  const t = d.totals;
  const p = d.prev || {};
  if (!AN_METRICS.some((m) => m.key === analyticsMetric)) analyticsMetric = 'views';

  main.innerHTML = `
    <div class="admin-head">
      <div>
        <h2 class="admin-title">运营看板</h2>
        <div class="admin-sub">${escapeHtml(d.range.start)} ~ ${escapeHtml(d.range.end)} · 近 ${d.days} 天（对比上一周期）</div>
      </div>
      <div class="row gap-6 an-range">
        ${[7, 30, 90].map((n) => `<button type="button" class="mini-btn ${analyticsDays === n ? 'active' : ''}" data-an-days="${n}">近 ${n} 天</button>`).join('')}
      </div>
    </div>

    <div class="kpi-grid an-kpis">
      ${AN_METRICS.map((m) => kpi(
        m.label,
        fmtNum(t[m.key] ?? 0),
        `<span class="text-3">上期 ${fmtNum(p[m.key] ?? 0)}</span>`,
        m.color,
        m.ico,
        anDelta(t[m.key] ?? 0, p[m.key] ?? 0)
      )).join('')}
    </div>

    <div class="admin-section" style="margin-top:16px">
      <div class="row between" style="margin-bottom:10px;flex-wrap:wrap;gap:10px">
        <h3 class="admin-card-title" style="margin:0"><span class="bar"></span>每日趋势</h3>
        <div class="row gap-6 an-metrics">
          ${AN_METRICS.map((m) => `<button type="button" class="mini-btn ${analyticsMetric === m.key ? 'active' : ''}" data-an-metric="${m.key}">${m.label}</button>`).join('')}
        </div>
      </div>
      <div class="an-chart-wrap" id="an-chart-wrap">
        <svg id="an-chart" class="an-chart" viewBox="0 0 900 240" role="img" aria-label="每日趋势图"></svg>
        <div class="an-tip" id="an-tip"></div>
      </div>
      <div class="an-foot" id="an-foot"></div>
    </div>

    <div class="an-grid" style="margin-top:16px">
      <div class="admin-section">
        <h3 class="admin-card-title"><span class="bar"></span>热门资源 TOP 10 <span class="text-3" style="font-size:11.5px;font-weight:400">· 期间浏览</span></h3>
        ${(d.topResources || []).length ? d.topResources.map((r, i) => `
          <a class="an-rank" href="resource.html?id=${r.id}" target="_blank">
            <span class="an-rank-no ${i < 3 ? 'top' : ''}">${i + 1}</span>
            <span class="an-rank-main">
              <span class="an-rank-title">${escapeHtml(r.title)}</span>
              <span class="an-rank-sub">@${escapeHtml(r.author)} · 累计下载 ${fmtNum(r.downloads)}</span>
            </span>
            <span class="an-rank-val">${fmtNum(r.views)}<i>浏览</i></span>
          </a>`).join('') : '<div class="text-3" style="font-size:12.5px">该时间段暂无浏览数据</div>'}
      </div>

      <div class="admin-section">
        <h3 class="admin-card-title"><span class="bar"></span>热门帖子 TOP 10 <span class="text-3" style="font-size:11.5px;font-weight:400">· 期间浏览</span></h3>
        ${(d.topTopics || []).length ? d.topTopics.map((x, i) => `
          <a class="an-rank" href="post.html?id=${x.id}" target="_blank">
            <span class="an-rank-no ${i < 3 ? 'top' : ''}">${i + 1}</span>
            <span class="an-rank-main">
              <span class="an-rank-title">${escapeHtml(x.title)}</span>
              <span class="an-rank-sub">${escapeHtml(x.board || '')} · @${escapeHtml(x.author)} · ${fmtNum(x.replies)} 回复</span>
            </span>
            <span class="an-rank-val">${fmtNum(x.views)}<i>浏览</i></span>
          </a>`).join('') : '<div class="text-3" style="font-size:12.5px">该时间段暂无浏览数据</div>'}
      </div>

      <div class="admin-section">
        <h3 class="admin-card-title"><span class="bar"></span>板块活跃排行 <span class="text-3" style="font-size:11.5px;font-weight:400">· 新帖 + 新回复</span></h3>
        ${(d.topBoards || []).length ? d.topBoards.map((b, i) => `
          <div class="an-rank" style="cursor:var(--cursor-default,default)">
            <span class="an-rank-no ${i < 3 ? 'top' : ''}">${i + 1}</span>
            <span class="an-rank-main">
              <span class="an-rank-title">${boardIcon(b, 14)} ${escapeHtml(b.name)}</span>
              <span class="an-rank-sub">新帖 ${fmtNum(b.topics)} · 新回复 ${fmtNum(b.replies)}</span>
            </span>
            <span class="an-rank-val">${fmtNum(b.activity)}<i>活跃</i></span>
          </div>`).join('') : '<div class="text-3" style="font-size:12.5px">该时间段暂无板块动态</div>'}
      </div>
    </div>

    <style>@media(max-width:1100px){.an-grid{grid-template-columns:1fr !important}}</style>`;

  bindAnalyticsEvents();
  drawAnalyticsChart();
}

function bindAnalyticsEvents() {
  main.querySelectorAll('[data-an-days]').forEach((b) => b.addEventListener('click', async () => {
    const n = Number(b.dataset.anDays) || 7;
    if (n === analyticsDays) return;
    analyticsDays = n;
    try {
      await renderAnalytics();
    } catch (e) { toast(e.message, 'error'); }
  }));
  main.querySelectorAll('[data-an-metric]').forEach((b) => b.addEventListener('click', () => {
    analyticsMetric = b.dataset.anMetric || 'views';
    main.querySelectorAll('[data-an-metric]').forEach((x) => x.classList.toggle('active', x === b));
    drawAnalyticsChart();
  }));
}

function drawAnalyticsChart() {
  const svg = $('#an-chart');
  const tip = $('#an-tip');
  const foot = $('#an-foot');
  if (!svg || !analyticsData) return;
  const metric = AN_METRICS.find((m) => m.key === analyticsMetric) || AN_METRICS[0];
  const rows = analyticsData.series || [];
  const pts = rows.map((r) => ({ day: r.day, label: r.date || r.day, value: Number(r[metric.key]) || 0 }));
  analyticsPts = pts;

  const total = pts.reduce((a, x) => a + x.value, 0);
  const avg = pts.length ? total / pts.length : 0;
  // 环比：上一周期
  const prev = Number((analyticsData.prev || {})[metric.key]) || 0;
  let cmp = '';
  if (prev > 0) {
    const pct = ((total - prev) / prev) * 100;
    const abs = Math.abs(pct);
    const txt = (pct >= 0 ? '↑ ' : '↓ ') + (abs >= 100 ? abs.toFixed(0) : abs.toFixed(1)) + '%';
    cmp = `<span class="an-delta ${pct >= 0 ? 'up' : 'down'}">较上期 ${txt}</span>`;
  } else if (total > 0) {
    cmp = '<span class="an-delta up">上期无数据</span>';
  }
  if (foot) {
    foot.innerHTML = `<span>${metric.label}合计 <b>${fmtNum(total)}</b></span><span>日均 <b>${fmtNum(Math.round(avg * 10) / 10)}</b></span>${cmp}`;
  }

  if (!pts.length || total === 0) {
    svg.innerHTML = '';
    tip.classList.remove('show');
    if (foot) foot.innerHTML = `<span class="text-3">该时间段暂无${metric.label}数据</span>`;
    return;
  }

  const W = 900, H = 240, PAD_L = 46, PAD_R = 16, PAD_T = 16, PAD_B = 30;
  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;
  const maxV = Math.max(1, ...pts.map((x) => x.value));
  const stepX = pts.length > 1 ? innerW / (pts.length - 1) : innerW / 2;

  const xy = pts.map((x, i) => ({
    ...x,
    x: PAD_L + (pts.length > 1 ? i * stepX : innerW / 2),
    y: H - PAD_B - (x.value / maxV) * innerH,
  }));

  // Y 轴网格 + 刻度
  let grid = '';
  for (let i = 0; i <= 3; i++) {
    const y = PAD_T + (innerH * i) / 3;
    const val = Math.round((maxV * (3 - i)) / 3);
    grid += `<line class="an-grid-line" x1="${PAD_L}" y1="${y}" x2="${W - PAD_R}" y2="${y}"/>`;
    grid += `<text class="an-label" x="${PAD_L - 8}" y="${y + 4}" text-anchor="end">${fmtNum(val)}</text>`;
  }
  // X 轴标签（最多约 7 个）
  let xLabels = '';
  const every = Math.max(1, Math.ceil(pts.length / 7));
  xy.forEach((p, i) => {
    if (i % every !== 0 && i !== xy.length - 1) return;
    xLabels += `<text class="an-label" x="${p.x}" y="${H - PAD_B + 16}" text-anchor="middle">${escapeHtml(p.day)}</text>`;
  });

  const line = xy.map((p, i) => (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ');
  const area = line + ` L${xy[xy.length - 1].x.toFixed(1)},${H - PAD_B} L${xy[0].x.toFixed(1)},${H - PAD_B} Z`;
  const dots = xy.map((p, i) => `<circle class="an-dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${pts.length > 31 ? 1.6 : 2.4}" fill="${metric.color}" data-idx="${i}"/>`).join('');

  svg.innerHTML = `
    <defs>
      <linearGradient id="an-grad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${metric.color}" stop-opacity=".26"/>
        <stop offset="100%" stop-color="${metric.color}" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <line class="an-axis" x1="${PAD_L}" y1="${PAD_T}" x2="${PAD_L}" y2="${H - PAD_B}"/>
    <line class="an-axis" x1="${PAD_L}" y1="${H - PAD_B}" x2="${W - PAD_R}" y2="${H - PAD_B}"/>
    ${grid}${xLabels}
    <path d="${area}" fill="url(#an-grad)"/>
    <path class="an-line" d="${line}" stroke="${metric.color}"/>
    ${dots}
    <line id="an-guide" x1="0" y1="${PAD_T}" x2="0" y2="${H - PAD_B}" stroke="rgb(255 255 255 / .22)" stroke-dasharray="3 3" visibility="hidden"/>
    <circle id="an-focus" r="4.5" fill="${metric.color}" stroke="var(--surface)" stroke-width="2" visibility="hidden"/>`;

  const guide = svg.querySelector('#an-guide');
  const focus = svg.querySelector('#an-focus');

  svg.addEventListener('mousemove', (ev) => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const relX = ((ev.clientX - rect.left) / rect.width) * W;
    // 找最近的点
    let best = xy[0], bi = 0, bd = Infinity;
    for (let i = 0; i < xy.length; i++) {
      const dist = Math.abs(xy[i].x - relX);
      if (dist < bd) { bd = dist; best = xy[i]; bi = i; }
    }
    guide.setAttribute('x1', best.x); guide.setAttribute('x2', best.x); guide.setAttribute('visibility', 'visible');
    focus.setAttribute('cx', best.x); focus.setAttribute('cy', best.y); focus.setAttribute('visibility', 'visible');

    tip.textContent = `${best.label} · ${metric.label} ${fmtNum(best.value)}`;
    tip.classList.add('show');
    const px = (best.x / W) * rect.width;
    const py = (best.y / H) * rect.height;
    const wrap = svg.parentElement.getBoundingClientRect();
    tip.style.left = Math.min(Math.max(px, 60), wrap.width - 60) + 'px';
    tip.style.top = Math.max(py - 38, 0) + 'px';
  });
  svg.addEventListener('mouseleave', () => {
    guide.setAttribute('visibility', 'hidden');
    focus.setAttribute('visibility', 'hidden');
    tip.classList.remove('show');
  });
}

/* ---------------- 资源审核 ---------------- */
/** 内容管理：帖子 / 资源统一入口（左侧栏一个入口，主区域标签切换） */
let contentTab = sessionStorage.getItem('adminContentTab') || 'topics';
async function renderContent(forceTab) {
  if (forceTab) contentTab = forceTab;
  // 兼容从总览等处跳转过来的旧地址
  if (location.hash === '#resources') contentTab = 'resources';
  if (location.hash === '#topics') contentTab = 'topics';

  main.innerHTML = `
    <div class="admin-head">
      <div><h2 class="admin-title">内容管理</h2><div class="admin-sub">帖子与资源的创建、编辑、筛选与清理</div></div>
    </div>
    <div class="admin-tabs" id="content-tabs" role="tablist" aria-label="内容类型">
      <button type="button" role="tab" id="content-tab-topics" data-tab="topics" aria-controls="content-panel" aria-selected="false" tabindex="-1">${icon('chat', 15)} 帖子</button>
      <button type="button" role="tab" id="content-tab-resources" data-tab="resources" aria-controls="content-panel" aria-selected="false" tabindex="-1">${icon('layers', 15)} 资源 <span class="tab-count hidden" id="content-pending">0</span></button>
    </div>
    <div id="content-panel" role="tabpanel" tabindex="0" aria-labelledby="content-tab-topics"></div>`;

  const sync = () => {
    document.querySelectorAll('#content-tabs button').forEach((b) => {
      const on = b.dataset.tab === contentTab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    document.getElementById('content-panel')?.setAttribute('aria-labelledby', 'content-tab-' + contentTab);
  };
  sync();
  const contentTabs = [...document.querySelectorAll('#content-tabs button')];
  contentTabs.forEach((b) => b.addEventListener('click', () => {
    contentTab = b.dataset.tab;
    sessionStorage.setItem('adminContentTab', contentTab);
    sync();
    loadPanel();
  }));
  contentTabs.forEach((b, i) => b.addEventListener('keydown', (e) => {
    let j = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % contentTabs.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + contentTabs.length) % contentTabs.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = contentTabs.length - 1;
    if (j < 0) return;
    e.preventDefault();
    contentTabs[j].focus();
    contentTabs[j].click();
  }));
  const panel = $('#content-panel');
  const loadPanel = () => contentTab === 'resources' ? renderResources(panel) : renderTopics(panel);
  await loadPanel();
}

async function renderResources(host = main) {
  let status = sessionStorage.getItem('adminResStatus') || 'pending';
  let page = 1;
  let q = '';
  let categoryId = 0, featured = '', hasFile = '', sort = 'newest';

  const cats = await get('/api/admin/categories').catch(() => ({ categories: [] }));
  const catOpts = (cats.categories || []).map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');

  host.innerHTML = `
    <div class="admin-toolbar">
      <div class="row gap-8 wrap">
        <div class="pill-select" id="status-tabs" role="group" aria-label="按审核状态筛选">
          <button data-s="pending">待审核</button>
          <button data-s="approved">已通过</button>
          <button data-s="rejected">未通过</button>
          <button data-s="hidden">已隐藏</button>
          <button data-s="all">全部</button>
        </div>
        <input class="input" id="res-q" placeholder="搜索标题 / 作者" aria-label="搜索资源标题或作者" style="height:34px;width:170px;font-size:12.5px">
        <select class="input" id="res-cat" aria-label="按分类筛选" style="height:34px;width:120px;font-size:12.5px"><option value="0">全部分类</option>${catOpts}</select>
        <select class="input" id="res-featured" aria-label="按精选状态筛选" style="height:34px;width:104px;font-size:12.5px">
          <option value="">精选状态</option><option value="1">仅精选</option><option value="0">非精选</option>
        </select>
        <select class="input" id="res-sort" aria-label="资源排序方式" style="height:34px;width:120px;font-size:12.5px">
          <option value="newest">最新优先</option><option value="oldest">最早优先</option><option value="downloads">下载最多</option><option value="views">浏览最多</option>
        </select>
      </div>
      ${isAdmin ? '<button class="btn btn-primary btn-sm" id="res-create">＋ 新建资源</button>' : ''}
    </div>
    ${batchBarHTML([
      { action: 'approve', label: '批量通过', cls: 'ok' },
      { action: 'reject', label: '批量驳回', cls: 'danger', reason: true },
      { action: 'feature', label: '设精选' },
      { action: 'pin', label: '批量置顶', cls: 'ok' },
      { action: 'unpin', label: '取消置顶' },
      { action: 'hide', label: '批量隐藏' },
      { action: 'delete', label: '批量删除', cls: 'danger', confirm: '删除后不可恢复，文件与评论一并清除。' },
    ])}
    <div id="res-table"></div>
    <div class="pagination" id="res-pager"></div>`;

  const syncTabs = () => host.querySelectorAll('#status-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.s === status));
  syncTabs();

  host.querySelectorAll('#status-tabs button').forEach((b) => b.addEventListener('click', () => {
    status = b.dataset.s;
    sessionStorage.setItem('adminResStatus', status);
    page = 1;
    syncTabs();
    load();
  }));

  const debounced = (el, fn) => el.addEventListener('input', () => { page = 1; clearTimeout(window.__resT); window.__resT = setTimeout(fn, 300); });
  debounced(host.querySelector('#res-q'), () => { q = host.querySelector('#res-q').value.trim(); load(); });
  host.querySelector('#res-cat').addEventListener('change', (e) => { categoryId = Number(e.target.value); page = 1; load(); });
  host.querySelector('#res-featured').addEventListener('change', (e) => { featured = e.target.value; page = 1; load(); });
  host.querySelector('#res-sort').addEventListener('change', (e) => { sort = e.target.value; page = 1; load(); });
  host.querySelector('#res-create')?.addEventListener('click', () => openResourceEditor(null, load, cats.categories || []));

  async function load() {
    const p = new URLSearchParams({ status, page, pageSize: 15, sort });
    if (q) p.set('q', q);
    if (categoryId) p.set('categoryId', String(categoryId));
    if (featured) p.set('featured', featured);
    const d = await get('/api/admin/resources?' + p.toString());
    const table = host.querySelector('#res-table');

    if (!d.items.length) {
      table.innerHTML = `<div class="empty"><div class="empty-ico">${icon('layers', 22)}</div><div class="empty-title">没有符合条件的资源</div></div>`;
      host.querySelector('#res-pager').innerHTML = '';
      return;
    }

    table.innerHTML = `<div class="table-wrap"><table class="table">
      <thead><tr>
        <th class="tbl-check"><input type="checkbox" data-check-all title="全选"></th>
        <th>资源</th><th>作者</th><th>分类</th><th>积分</th><th>状态</th><th>提交时间</th><th style="text-align:right">操作</th>
      </tr></thead>
      <tbody>${d.items.map((r) => `
        <tr>
          <td class="tbl-check"><input type="checkbox" data-check-row="${r.id}"></td>
          <td style="max-width:300px">
            <a href="resource.html?id=${r.id}" target="_blank" style="font-weight:560;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(r.title)}</a>
            <div class="text-3" style="font-size:11px">${r.hasFile ? escapeHtml(r.fileName || '文件') : r.externalUrl ? '外链' : '无文件'} · ${fmtNum(r.downloads)} 下载${r.featured ? ' · 精选' : ''}${r.pinned ? ' · 置顶' : ''}${r.commentsLocked ? ' · 已关闭评论' : ''}</div>
          </td>
          <td class="text-2">${escapeHtml(r.author.username)}${r.org ? `<div class="text-3" style="font-size:10.5px">组织：${escapeHtml(r.org.name)}</div>` : ''}</td>
          <td class="text-3">${catIcon(r.category.icon, r.category)} ${escapeHtml(r.category.name)}</td>
          <td>${r.points ? `<span class="tag tag-amber">${r.points}</span>` : '<span class="tag tag-green">免费</span>'}</td>
          <td>${statusTag(r.status)}</td>
          <td class="text-3" style="font-size:11.5px">${timeAgo(r.createdAt)}</td>
          <td>
            <div class="row gap-4" style="justify-content:flex-end">
              ${r.status !== 'approved' ? `<button class="mini-btn ok" data-approve="${r.id}">通过</button>` : ''}
              ${r.status === 'pending' ? `<button class="mini-btn danger" data-reject="${r.id}">驳回</button>` : ''}
              ${isAdmin ? `<button class="mini-btn" data-edit-res="${r.id}">编辑</button>` : ''}
              <button class="mini-btn" data-pin="${r.id}" data-cur="${r.pinned ? 1 : 0}">${r.pinned ? '取消置顶' : '置顶'}</button>
              <button class="mini-btn" data-feature="${r.id}" data-cur="${r.featured ? 1 : 0}">${r.featured ? '取消精选' : '设精选'}</button>
              ${isAdmin ? `<button class="mini-btn danger" data-del="${r.id}">删除</button>` : ''}
            </div>
          </td>
        </tr>`).join('')}</tbody></table></div>`;

    bind(d);
    initBatch(host, 'resources', [
      { action: 'approve', label: '批量通过', cls: 'ok' },
      { action: 'reject', label: '批量驳回', cls: 'danger', reason: true },
      { action: 'feature', label: '设精选' },
      { action: 'pin', label: '批量置顶', cls: 'ok' },
      { action: 'unpin', label: '取消置顶' },
      { action: 'hide', label: '批量隐藏' },
      { action: 'delete', label: '批量删除', cls: 'danger', confirm: '删除后不可恢复，文件与评论一并清除。' },
    ], load);
    renderPager(d, host.querySelector('#res-pager'), (pg) => { page = pg; load(); });
  }

  function bind(d) {
    host.querySelectorAll('[data-approve]').forEach((b) => b.addEventListener('click', async () => {
      try { await post(`/api/admin/resources/${b.dataset.approve}/review`, { action: 'approve' }); toast('已通过，作者获得 50 积分', 'success'); load(); }
      catch (e) { toast(e.message, 'error'); }
    }));
    host.querySelectorAll('[data-reject]').forEach((b) => b.addEventListener('click', async () => {
      const reason = await promptModal({ title: '驳回资源', label: '请填写驳回原因（会通知作者）', placeholder: '例如：缺少详细说明，或文件无法下载' });
      if (reason === null) return;
      if (!reason.trim()) return toast('请填写原因', 'error');
      try { await post(`/api/admin/resources/${b.dataset.reject}/review`, { action: 'reject', reason: reason.trim() }); toast('已驳回并通知作者', 'success'); load(); }
      catch (e) { toast(e.message, 'error'); }
    }));
    host.querySelectorAll('[data-feature]').forEach((b) => b.addEventListener('click', async () => {
      try {
        await patch(`/api/admin/resources/${b.dataset.feature}`, { featured: b.dataset.cur !== '1' });
        toast('已更新精选状态', 'success'); load();
      } catch (e) { toast(e.message, 'error'); }
    }));
    host.querySelectorAll('[data-pin]').forEach((b) => b.addEventListener('click', async () => {
      try {
        const pin = b.dataset.cur !== '1';
        await patch(`/api/admin/resources/${b.dataset.pin}`, { pinned: pin });
        toast(pin ? '已置顶，资源列表各排序下都会排在最前' : '已取消置顶', 'success'); load();
      } catch (e) { toast(e.message, 'error'); }
    }));
    host.querySelectorAll('[data-edit-res]').forEach((b) => b.addEventListener('click', () => {
      const item = d.items.find((x) => x.id === Number(b.dataset.editRes));
      openResourceEditor(item, load, cats.categories || []);
    }));
    host.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: '删除资源', message: '删除后不可恢复，作者与评论数据将一并清除。', confirmText: '删除', danger: true });
      if (!ok) return;
      try { await del(`/api/admin/resources/${b.dataset.del}`); toast('已删除', 'success'); load(); }
      catch (e) { toast(e.message, 'error'); }
    }));
  }

  await load();
}

const ADMIN_IMG_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp'];

function resourceFileExt(item) {
  const t = String(item?.fileType || '').toLowerCase();
  if (t) return t;
  const name = String(item?.fileName || '');
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
}

/** 资源编辑弹窗：用户上传的文件预览/下载、外链、封面/横幅配图 */
function resourceSourceHTML(item) {
  if (!item) return '';
  const parts = [];
  if (item.hasFile) {
    parts.push('<div class="res-probe-host" data-res-probe><div class="res-probe"><div class="res-probe-title">正在扫描文件结构并比对真实类型…</div></div></div>');
  }
  if (item.hasFile) {
    const ext = resourceFileExt(item);
    const inlineUrl = apiUrl(`/api/admin/resources/${item.id}/file?inline=1`);
    const dlUrl = apiUrl(`/api/admin/resources/${item.id}/file`);
    const inl = escapeHtml(inlineUrl);
    const meta = [item.fileName || '资源文件', item.fileSize ? fmtSize(item.fileSize) : '', ext ? ext.toUpperCase() : '']
      .filter(Boolean).map(escapeHtml).join(' · ');
    let preview = '';
    if (ADMIN_IMG_EXT.includes(ext)) {
      preview = `<a class="res-file-thumb" href="${inl}" target="_blank" rel="noopener"><img src="${inl}" alt="${escapeHtml(item.fileName || '资源文件')}" loading="lazy"></a>`;
    } else if (ext === 'mp4' || ext === 'webm') {
      preview = `<video class="res-file-video" src="${inl}" controls preload="metadata"></video>`;
    }
    parts.push(`<div class="res-file-card">
      ${preview}
      <div class="res-file-info">
        <div class="res-file-name">${escapeHtml(item.fileName || '资源文件')}</div>
        <div class="text-3" style="font-size:11px">${meta}</div>
        ${item.sha256 ? `<div class="res-sha">SHA-256：<code>${escapeHtml(item.sha256)}</code></div>` : ''}
        ${(ext === 'mp3' || ext === 'wav') ? `<audio src="${inl}" controls preload="metadata" style="width:100%;margin-top:8px"></audio>` : ''}
        <div class="row gap-8" style="margin-top:8px">
          <a class="btn btn-ghost btn-sm" href="${inl}" target="_blank" rel="noopener">${icon('eye', 13)} 查看</a>
          <a class="btn btn-primary btn-sm" href="${escapeHtml(dlUrl)}">${icon('download', 13)} 下载</a>
        </div>
      </div>
    </div>`);
  }
  if (item.externalUrl) {
    const u = String(item.externalUrl);
    const safe = /^https?:\/\//i.test(u);
    parts.push(`<div class="res-ext-link"><span class="text-3">外链：</span>${safe
      ? `<a href="${escapeHtml(u)}" target="_blank" rel="noopener">${escapeHtml(u)}</a>`
      : escapeHtml(u)}</div>`);
  }
  if (!item.hasFile && !item.externalUrl) {
    parts.push('<div class="text-3" style="font-size:12px">该资源没有上传文件，也没有填写外链</div>');
  }
  if (item.coverImage || item.bannerImage) {
    const img = (label, url) => url
      ? `<div class="res-cover-thumb"><span class="text-3">${label}</span><a href="${escapeHtml(url)}" target="_blank" rel="noopener"><img src="${escapeHtml(url)}" alt="${label}" loading="lazy"></a></div>`
      : '';
    parts.push(`<div class="res-cover-row">${img('封面图', item.coverImage)}${img('横幅图', item.bannerImage)}</div>`);
  }
  return `<div class="res-source-box">${parts.join('')}</div>`;
}

/** 渲染文件嗅探结果（真实类型 / 扩展名一致性 / 风险与证据） */
function probeHTML(res) {
  if (!res || !res.ok) {
    return `<div class="res-probe risk-warn"><div class="res-probe-title">文件嗅探失败：${escapeHtml(res?.error || '未知错误')}</div></div>`;
  }
  const p = res.probe || {};
  const risk = ['ok', 'warn', 'danger'].includes(p.risk) ? p.risk : 'warn';
  const riskText = { ok: '正常', warn: '注意', danger: '高风险' }[risk];
  const matchText = p.match === true ? '扩展名一致' : (p.match === false ? '扩展名与真实类型不符' : '扩展名一致性无法判断');
  const flags = Array.isArray(p.flags) ? p.flags : [];
  const scanNote = p.scan?.note || '';
  const declared = p.declaredExt ? '.' + p.declaredExt : '无扩展名';
  return `<div class="res-probe risk-${risk}">
    <div class="res-probe-head">
      <span class="res-risk-badge ${risk}">${riskText}</span>
      <span class="res-probe-title">真实类型：${escapeHtml(p.detectedLabel || '未知 / 未识别类型')}</span>
    </div>
    <div class="res-probe-meta">
      <span>声明：${escapeHtml(declared)}</span>
      <span>真实：${escapeHtml(p.detectedLabel || '未知')}${p.mime ? ' · ' + escapeHtml(p.mime) : ''}</span>
      <span>${escapeHtml(matchText)}</span>
      ${p.categoryLabel ? `<span>分类：${escapeHtml(p.categoryLabel)}</span>` : ''}
    </div>
    ${scanNote ? `<div class="res-probe-scan">${escapeHtml(scanNote)}${(!p.scan?.full && p.scan?.hasTail === false) ? '；对象存储未返回尾部样本' : ''}</div>` : ''}
    ${flags.length
      ? `<ul class="res-probe-flags">${flags.map((f) => `<li class="lv-${escapeHtml(f.level || 'info')}">${escapeHtml(String(f.message || '') + (f.evidence && !String(f.message || '').includes(String(f.evidence)) ? '（' + f.evidence + '）' : ''))}</li>`).join('')}</ul>`
      : '<div class="res-probe-clean">未发现扩展名伪装、尾部附加数据或内嵌可执行文件特征</div>'}
  </div>`;
}

/** 异步拉取资源文件嗅探结果并填入弹窗 */
function loadResourceProbe(id) {
  const host = document.querySelector('[data-res-probe]');
  if (!host) return;
  get(`/api/admin/resources/${id}/probe`).then((res) => {
    if (!host.isConnected) return;
    host.innerHTML = probeHTML(res);
  }).catch((e) => {
    if (!host.isConnected) return;
    host.innerHTML = `<div class="res-probe risk-warn"><div class="res-probe-title">文件嗅探失败：${escapeHtml(e.message)}</div></div>`;
  });
}

/** 资源编辑弹窗：详细说明 Markdown 渲染预览（含正文图片） */
function resourceContentPreviewHTML(item) {
  if (!item || !String(item.content || '').trim()) {
    return '<div class="text-3" style="font-size:12px">暂无详细说明</div>';
  }
  return `<div class="res-content-preview md-body">${linkifyMentionsHtml(sanitizeHtml(md(String(item.content))))}</div>`;
}

/** 资源新建 / 完整编辑弹窗（管理员 · 编辑台：分栏、图片上传、草稿、快捷键） */
function openResourceEditor(item, afterSave, cats = []) {
  const editing = !!item;
  const draftKey = 'gtamod.admin.resourceDraft.v1.' + (editing ? item.id : 'new');
  const catOpts = (cats || []).map((c) => {
    const sel = Number(item?.categoryId || cats[0]?.id) === Number(c.id) ? 'selected' : '';
    return `<option value="${c.id}" ${sel}>${escapeHtml(c.name)}</option>`;
  }).join('');
  const statusOpts = [
    ['approved', '已上架（前台可见）'],
    ['pending', '待审核'],
    ['hidden', '已隐藏'],
  ].map(([v, label]) => `<option value="${v}" ${(item?.status || 'approved') === v ? 'selected' : ''}>${label}</option>`).join('');
  const tagVal = Array.isArray(item?.tags) ? item.tags.join(',') : (item?.tags || '');
  const coverKey = item?.coverImageKey || '';
  const bannerKey = item?.bannerImageKey || '';
  const selectedAuthor = {
    id: item?.userId || me.id,
    username: item?.author?.username || me.username,
    orgId: item?.orgId || 0,
    orgName: item?.org?.name || '',
  };

  const mask = document.createElement('div');
  mask.className = 'modal-mask adm-editor-mask';
  mask.innerHTML = `
    <div class="modal adm-editor" role="dialog" aria-modal="true" aria-labelledby="admr-title" tabindex="-1">
      <header class="adm-editor-head">
        <div>
          <div class="modal-title" id="admr-title">${editing ? `编辑资源 #${item.id}` : '新建资源'}</div>
          <div class="adm-editor-sub" data-res-sub>
            ${editing
              ? `${statusTag(item.status)}<span>创建于 ${escapeHtml(item.createdAt ? fmtDate(item.createdAt) : '—')}</span>`
              : '<span>填好基础信息即可创建；封面、横幅与标签都可稍后完善</span>'}
          </div>
        </div>
        <div class="adm-editor-head-actions">
          ${editing ? `<a class="btn btn-ghost btn-sm" href="resource.html?id=${item.id}" target="_blank" rel="noopener">${icon('link', 13)} 查看前台</a>` : ''}
          <button type="button" class="adm-editor-close" data-x aria-label="关闭编辑弹窗">${icon('close', 18)}</button>
        </div>
      </header>

      <div class="adm-editor-body">
        <div class="adm-draft-banner" data-draft-banner hidden>
          <span data-draft-text></span>
          <span class="adm-draft-actions">
            <button type="button" class="btn btn-soft btn-sm" data-draft-restore>恢复草稿</button>
            <button type="button" class="btn btn-ghost btn-sm" data-draft-discard>丢弃草稿</button>
          </span>
        </div>

        <div class="adm-editor-grid">
          <div class="adm-col">
            <section class="adm-panel">
              <h3 class="adm-panel-title"><span class="bar"></span>基础信息</h3>
              <div class="adm-fields">
                <div class="adm-field" data-field-wrap="title">
                  <div class="adm-field-head">
                    <label class="adm-field-label" for="admr-title-input">标题<span class="req">*</span></label>
                    <span class="adm-count" data-count-for="title"></span>
                  </div>
                  <input class="input" id="admr-title-input" data-f="title" maxlength="100" placeholder="至少 4 个字，清晰说明资源内容" value="${escapeHtml(item?.title || '')}">
                </div>
                <div class="adm-field" data-field-wrap="summary">
                  <div class="adm-field-head">
                    <label class="adm-field-label" for="admr-summary">简介<span class="req">*</span></label>
                    <span class="adm-count" data-count-for="summary"></span>
                  </div>
                  <textarea class="textarea" id="admr-summary" data-f="summary" rows="3" maxlength="300" placeholder="至少 10 个字，显示在资源卡片和详情页顶部">${escapeHtml(item?.summary || '')}</textarea>
                </div>
                <div class="adm-field" data-field-wrap="content">
                  <div class="adm-field-head">
                    <label class="adm-field-label" for="admr-content">详细说明</label>
                    <span class="row gap-8" style="align-items:center">
                      <span class="adm-count" data-count-for="content"></span>
                      <button type="button" class="adm-inline-btn" data-preview-toggle aria-pressed="false">${icon('eye', 13)} 预览</button>
                    </span>
                  </div>
                  <div class="md-editor" data-md-editor>
                    <div class="editor-bar" role="group" aria-label="Markdown 编辑工具">${mdToolbarHtml({ idPrefix: 'admr', withPreview: false })}</div>
                    <textarea class="textarea" id="admr-content" data-f="content" rows="11" maxlength="30000" placeholder="支持 Markdown：标题、列表、代码块、图片、视频等">${escapeHtml(item?.content || '')}</textarea>
                    <div class="adm-preview-pane md-body" data-content-preview data-md-preview hidden></div>
                  </div>
                </div>
              </div>
            </section>

            <section class="adm-panel">
              <h3 class="adm-panel-title"><span class="bar"></span>更新与下载补充</h3>
              <div class="adm-fields">
                <div class="adm-field">
                  <div class="adm-field-head">
                    <label class="adm-field-label" for="admr-changelog">更新日志</label>
                    <span class="adm-count" data-count-for="changelog"></span>
                  </div>
                  <textarea class="textarea" id="admr-changelog" data-f="changelog" rows="4" maxlength="10000" placeholder="每次更新改动说明，会显示在资源详情页（Markdown）">${escapeHtml(item?.changelog || '')}</textarea>
                </div>
                <div class="adm-field">
                  <label class="adm-field-label" for="admr-mirrors">备用下载链接</label>
                  <textarea class="textarea" id="admr-mirrors" data-f="mirrorUrls" rows="3" placeholder="每行一个 http(s) 链接，最多 5 条">${escapeHtml(item?.mirrorUrlsRaw || '')}</textarea>
                  <div class="adm-field-hint">每行一条备用链接；主下载仍走资源文件或外链地址</div>
                </div>
              </div>
            </section>

            <section class="adm-panel" aria-labelledby="admr-video-panel-title">
              <h3 class="adm-panel-title" id="admr-video-panel-title"><span class="bar"></span>演示 / 教程视频列表</h3>
              <div class="adm-fields">
                <div class="adm-field" data-field-wrap="demoVideo">
                  <div class="adm-field-head">
                    <label class="adm-field-label" for="admr-demo-video">已添加的视频</label>
                    <span class="adm-count" data-video-count></span>
                  </div>
                  <textarea class="textarea video-list-input" id="admr-demo-video" data-f="demoVideo" rows="6" maxlength="12000" spellcheck="false" placeholder="每行一条，格式：标题$视频地址（也可只填视频地址）">${escapeHtml(item?.demoVideo || '')}</textarea>
                  <div class="video-list-preview" data-video-preview hidden></div>
                  <div class="adm-field-hint">每行一个：标题$视频地址；可直接粘贴视频直链或 videos/ 对象路径，标题可自行修改，最多 20 个。右侧「上传视频」会按文件名自动追加到这里。</div>
                </div>
              </div>
            </section>
          </div>

          <aside class="adm-col adm-col-side">
            <section class="adm-panel">
              <h3 class="adm-panel-title"><span class="bar"></span>发布设置</h3>
              <div class="adm-fields">
                <div class="adm-grid-2">
                  <div class="adm-field" data-field-wrap="categoryId">
                    <label class="adm-field-label" for="admr-cat">分类<span class="req">*</span></label>
                    <select class="select" id="admr-cat" data-f="categoryId">${catOpts || '<option value="">暂无分类</option>'}</select>
                  </div>
                  <div class="adm-field">
                    <label class="adm-field-label" for="admr-status">状态</label>
                    <select class="select" id="admr-status" data-f="status">${statusOpts}</select>
                  </div>
                </div>
                <div class="adm-grid-2">
                  <div class="adm-field">
                    <label class="adm-field-label" for="admr-version">版本号</label>
                    <input class="input" id="admr-version" data-f="version" maxlength="40" placeholder="例如 v1.2.0" value="${escapeHtml(item?.version || '')}">
                  </div>
                  <div class="adm-field">
                    <label class="adm-field-label" for="admr-license">授权协议</label>
                    <input class="input" id="admr-license" data-f="license" maxlength="60" placeholder="例如 MIT / 作者授权转载" value="${escapeHtml(item?.license || '')}">
                  </div>
                </div>
                <div class="adm-grid-2">
                  <div class="adm-field" data-field-wrap="points">
                    <label class="adm-field-label" for="admr-points">下载积分</label>
                    <input class="input" id="admr-points" data-f="points" type="number" min="0" max="999" placeholder="0 = 免费" value="${escapeHtml(String(item?.points ?? 0))}">
                  </div>
                  <div class="adm-field" data-field-wrap="externalUrl">
                    <label class="adm-field-label" for="admr-ext">外链地址</label>
                    <input class="input" id="admr-ext" data-f="externalUrl" maxlength="500" placeholder="https://…" value="${escapeHtml(item?.externalUrl || '')}">
                  </div>
                </div>

                <div class="adm-field" data-field-wrap="tags">
                  <div class="adm-field-head">
                    <label class="adm-field-label" for="admr-tags">标签</label>
                    <span class="adm-count" data-count-for="tags"></span>
                  </div>
                  <input class="input" id="admr-tags" data-f="tags" maxlength="200" placeholder="用逗号分隔，例如：载具, 画质, 教程" value="${escapeHtml(tagVal)}">
                  <div class="adm-tag-suggest" data-tag-suggest hidden></div>
                </div>

                <div class="adm-field">
                  <label class="adm-field-label">发布人</label>
                  ${userPickerField('authorId', selectedAuthor)}
                  <div class="adm-field-hint">可搜索用户名或已认证组织；选组织后再选该组织成员作为实际发布人</div>
                </div>

                <label class="adm-check-row">
                  <span class="adm-check-text"><b>设为精选</b><small>首页与列表中优先展示</small></span>
                  <input type="checkbox" data-f="featured" ${item?.featured ? 'checked' : ''}>
                </label>
              </div>
            </section>

            <section class="adm-panel">
              <h3 class="adm-panel-title"><span class="bar"></span>封面与横幅</h3>
              <div class="adm-fields">
                <div class="adm-field">
                  <span class="adm-field-label">封面图</span>
                  ${admImageField({ name: 'coverImage', label: '封面图', value: coverKey, url: item?.coverImage || '', shape: 'wide' })}
                  <div class="adm-field-hint">资源卡片与列表缩略图；建议 16:9 横图</div>
                </div>
                <div class="adm-field">
                  <span class="adm-field-label">横幅图</span>
                  ${admImageField({ name: 'bannerImage', label: '横幅图', value: bannerKey, url: item?.bannerImage || '', shape: 'banner' })}
                  <div class="adm-field-hint">资源详情页顶部大图；建议 21:9 横图</div>
                </div>
                <div class="adm-field" data-video-upload-field>
                  <span class="adm-field-label">演示 / 教程视频</span>
                  <div class="video-field-top">
                    <button type="button" class="btn btn-soft btn-sm" data-res-video-upload>上传视频</button>
                    <span class="adm-field-hint video-field-status" data-res-video-status>支持 MP4 / WebM，可多选，自动追加到左侧列表</span>
                  </div>
                  <div class="adm-field-hint">上传后自动按「标题$视频地址」追加到左侧「演示 / 教程视频列表」，可改标题或移除。</div>
                </div>
              </div>
            </section>

            ${editing ? `
            <details class="adm-details">
              <summary>${icon('image', 14)} 来源文件与嗅探结果</summary>
              <div class="adm-details-body">${resourceSourceHTML(item)}</div>
            </details>` : ''}
          </aside>
        </div>
      </div>

      <footer class="adm-editor-foot">
        <div class="adm-editor-status" data-editor-status>
          <span class="adm-dirty-dot" aria-hidden="true"></span>
          <span data-status-text>${editing ? '已加载，未修改' : '新建资源'}</span>
        </div>
        <div class="adm-editor-actions">
          <button type="button" class="btn btn-ghost" data-x>取消</button>
          ${editing ? '<button type="button" class="btn btn-soft" data-save-continue>保存并继续编辑</button>' : ''}
          <button type="button" class="btn btn-primary" data-save>${icon('check', 14)} ${editing ? '保存修改' : '创建资源'}<kbd class="adm-kbd">Ctrl S</kbd></button>
        </div>
      </footer>
    </div>`;

  document.body.appendChild(mask);
  mountUserPicker(mask);
  mountAdmImageFields(mask);
  if (editing) loadResourceProbe(item.id);

  const q = (sel) => mask.querySelector(sel);
  const qa = (sel) => [...mask.querySelectorAll(sel)];
  const getEl = (n) => mask.querySelector(`[data-f="${n}"]`);
  const readVal = (n) => {
    const el = getEl(n);
    if (!el) return '';
    return el.type === 'checkbox' ? (el.checked ? '1' : '0') : String(el.value).trim();
  };
  const imgUrlOf = (n) => {
    const el = getEl(n);
    const box = el && el.closest('[data-adm-img-field]');
    const img = box && box.querySelector('[data-adm-img-preview] img');
    return img && !img.hidden ? img.getAttribute('src') || '' : '';
  };
  const collect = () => ({
    title: readVal('title'), summary: readVal('summary'), content: readVal('content'),
    changelog: readVal('changelog'), mirrorUrls: readVal('mirrorUrls'),
    version: readVal('version'), license: readVal('license'), tags: readVal('tags'),
    categoryId: readVal('categoryId'), points: readVal('points'), externalUrl: readVal('externalUrl'),
    status: readVal('status'), featured: readVal('featured'),
    authorId: readVal('authorId'), orgId: readVal('orgId'),
    authorLabel: q('.user-picker-name')?.textContent || '',
    coverImage: readVal('coverImage'), coverImageUrl: imgUrlOf('coverImage'),
    bannerImage: readVal('bannerImage'), bannerImageUrl: imgUrlOf('bannerImage'),
    demoVideo: readVal('demoVideo'),
  });

  let initialSnap = JSON.stringify(collect());
  const statusEl = q('[data-editor-status]');
  const statusText = q('[data-status-text]');
  const saveBtn = q('[data-save]');
  const saveContBtn = q('[data-save-continue]');
  let saving = false;
  let applying = false;
  let draftTimer = 0;
  let lastDraftAt = 0;
  let previewOpen = false;

  const fmtClock = (ts) => {
    const d = new Date(ts || Date.now());
    return isNaN(d.getTime()) ? '--:--' : d.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' });
  };
  const dirtyNow = () => JSON.stringify(collect()) !== initialSnap;

  function paintStatus(mode, text) {
    if (!statusEl) return;
    statusEl.classList.toggle('is-dirty', mode === 'dirty');
    statusEl.classList.toggle('is-saving', mode === 'saving');
    if (text) statusText.textContent = text;
  }
  function updateStatus() {
    if (saving) return;
    if (dirtyNow()) {
      paintStatus('dirty', '有未保存修改' + (lastDraftAt ? ` · 草稿已保存 ${fmtClock(lastDraftAt)}` : ''));
    } else {
      paintStatus('', editing ? '已加载，未修改' : '新建资源');
    }
  }
  function scheduleDraft() {
    clearTimeout(draftTimer);
    if (saving || applying) return;
    draftTimer = setTimeout(() => {
      if (!mask.isConnected || !dirtyNow()) return;
      if (saveDraft(draftKey, collect())) {
        lastDraftAt = Date.now();
        updateStatus();
      }
    }, 700);
  }

  /* 字数计数 */
  const MIN_LEN = { title: 4, summary: 10, content: 20 };
  const MAX_LEN = { title: 100, summary: 300, content: 30000 };
  function updateCounters() {
    ['title', 'summary', 'content', 'changelog', 'tags'].forEach((name) => {
      const el = getEl(name);
      const out = q(`[data-count-for="${name}"]`);
      if (!el || !out) return;
      const raw = String(el.value || '');
      const len = raw.length;
      if (name === 'tags') {
        const n = raw.split(/[,，]/).map((x) => x.trim()).filter(Boolean).length;
        out.textContent = `${n} 个 · ${len}/200 字`;
        out.classList.toggle('is-bad', len > 200);
      } else if (name === 'changelog') {
        out.textContent = `${len}/10000 字`;
      } else {
        const min = MIN_LEN[name] || 0;
        const max = MAX_LEN[name] || 0;
        out.textContent = `${len}/${max} 字`;
        out.classList.toggle('is-ok', len >= min && (!max || len <= max));
        out.classList.toggle('is-bad', len > 0 && (len < min || (max && len > max)));
      }
    });
  }

  /* 标签建议（常用标签点击切换） */
  const tagsInput = getEl('tags');
  const tagSuggestBox = q('[data-tag-suggest]');
  const parsedTags = () => String(tagsInput?.value || '').split(/[,，]/).map((x) => x.trim()).filter(Boolean);
  function refreshTagChips() {
    if (!tagSuggestBox) return;
    const cur = new Set(parsedTags());
    tagSuggestBox.querySelectorAll('[data-tag-pick]').forEach((btn) => {
      const on = cur.has(btn.dataset.tagPick);
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.textContent = (on ? '✓ ' : '') + btn.dataset.tagPick;
    });
  }
  function toggleTag(name) {
    const list = parsedTags();
    const i = list.findIndex((x) => x.toLowerCase() === name.toLowerCase());
    if (i >= 0) list.splice(i, 1); else list.push(name);
    if (tagsInput) tagsInput.value = list.join(',');
    refreshTagChips();
    updateCounters();
    markEdited();
  }
  let popularLoaded = false;
  function loadPopularTags() {
    if (popularLoaded || !tagsInput || !tagSuggestBox) return;
    popularLoaded = true;
    get('/api/resources/tags').then((d) => {
      const names = (d.items || []).map((x) => String(x.name || '').trim()).filter(Boolean).slice(0, 12);
      if (!names.length) return;
      tagSuggestBox.hidden = false;
      const label = document.createElement('span');
      label.className = 'adm-tag-suggest-label';
      label.textContent = '常用标签';
      tagSuggestBox.appendChild(label);
      names.forEach((name) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'adm-tag-chip';
        b.dataset.tagPick = name;
        b.textContent = name;
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', () => toggleTag(name));
        tagSuggestBox.appendChild(b);
      });
      refreshTagChips();
    }).catch(() => { popularLoaded = false; });
  }
  tagsInput?.addEventListener('input', () => { updateCounters(); refreshTagChips(); });
  loadPopularTags();

  /* 详细说明预览 */
  const previewPane = q('[data-content-preview]');
  const previewBtn = q('[data-preview-toggle]');
  const contentInput = getEl('content');
  function renderPreview() {
    if (!previewPane || !contentInput) return;
    const raw = contentInput.value.trim();
    previewPane.innerHTML = raw
      ? linkifyMentionsHtml(sanitizeHtml(md(raw)))
      : '<span class="text-3">暂无内容可预览</span>';
  }
  function setPreview(open) {
    previewOpen = !!open;
    if (previewPane) previewPane.hidden = !previewOpen;
    if (previewBtn) previewBtn.setAttribute('aria-pressed', previewOpen ? 'true' : 'false');
    if (previewOpen) renderPreview();
  }
  previewBtn?.addEventListener('click', () => setPreview(!previewOpen));
  contentInput?.addEventListener('input', () => { if (previewOpen) renderPreview(); });

  // 统一 Markdown 工具栏：只接管按钮插入 / 图片上传 / @ 提及；
  // 预览沿用本页 data-preview-toggle，草稿沿用本弹窗的整表单草稿，避免双草稿冲突
  mountMdEditor({
    root: mask,
    toolbar: q('[data-md-editor] .editor-bar'),
    textarea: contentInput,
    preview: previewPane,
    draftKey: '',
    onChange: () => { if (previewOpen) renderPreview(); },
  });

  function clearInvalid(name) {
    const w = q(`[data-field-wrap="${name}"]`);
    if (w) w.classList.remove('is-invalid');
  }
  function clearInvalidAll() { qa('.adm-field.is-invalid').forEach((w) => w.classList.remove('is-invalid')); }
  function markInvalid(name, msg) {
    const el = getEl(name);
    const w = q(`[data-field-wrap="${name}"]`) || (el && el.closest('.adm-field'));
    if (w) w.classList.add('is-invalid');
    if (el) {
      if (el.focus) el.focus();
      if (el.scrollIntoView) { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) { el.scrollIntoView(); } }
    }
    toast(msg, 'error');
    return false;
  }
  function markEdited() {
    if (applying) return;
    updateStatus();
    scheduleDraft();
  }

  /* 演示视频上传：可多选，自动按「标题$地址」追加到下方列表 */
  const admVideoInput = getEl('demoVideo');
  const admVideoBtn = q('[data-res-video-upload]');
  const admVideoStatus = q('[data-res-video-status]');
  const admVideoUploader = (admVideoBtn && admVideoInput)
    ? initVideoUploader({
        textarea: admVideoInput,
        button: admVideoBtn,
        status: admVideoStatus,
        preview: q('[data-video-preview]'),
        count: q('[data-video-count]'),
        mount: mask,
      })
    : null;

  function applyData(d) {
    if (!d || typeof d !== 'object') return;
    mask.querySelectorAll('[data-f]').forEach((el) => {
      const n = el.dataset.f;
      if (!n || el.closest('[data-adm-img-field]')) return;
      if (!(n in d)) return;
      if (el.type === 'checkbox') el.checked = d[n] === '1' || d[n] === true;
      else el.value = d[n] == null ? '' : String(d[n]);
    });
    [['coverImage', d.coverImage, d.coverImageUrl], ['bannerImage', d.bannerImage, d.bannerImageUrl]].forEach(([n, val, url]) => {
      const el = getEl(n);
      const box = el && el.closest('[data-adm-img-field]');
      if (!box) return;
      setAdmImageField(box, val || '', url || '');
      const st = box.querySelector('[data-adm-img-status]');
      if (st) st.textContent = url ? '已恢复草稿图片' : '未设置';
    });
    if (d.authorLabel) {
      const lbl = q('.user-picker-name');
      if (lbl) lbl.textContent = d.authorLabel;
    }
    updateCounters();
    refreshTagChips();
    if (previewOpen) renderPreview();
    clearInvalidAll();
    admVideoUploader?.refresh?.();
  }

  mask.addEventListener('input', (e) => {
    updateCounters();
    const wrap = e.target.closest?.('[data-field-wrap]');
    if (wrap) wrap.classList.remove('is-invalid');
    markEdited();
  });
  mask.addEventListener('change', markEdited);
  mask.addEventListener('click', (e) => {
    if (e.target.closest('.user-picker-opt')) setTimeout(markEdited, 0);
  });

  /* 本地草稿：检测到可恢复草稿时提示，不自动覆盖当前值 */
  const draftBanner = q('[data-draft-banner]');
  const existingDraft = loadDraft(draftKey);
  if (existingDraft && draftBanner) {
    const savedSnap = JSON.stringify(existingDraft.data);
    if (savedSnap !== initialSnap) {
      const dt = new Date(existingDraft.savedAt || Date.now());
      const stamp = isNaN(dt.getTime()) ? '' : `${dt.getMonth() + 1}/${dt.getDate()} ${fmtClock(existingDraft.savedAt)}`;
      q('[data-draft-text]').innerHTML = `${icon('clock', 14)} 发现 <b>${escapeHtml(stamp)}</b> 的本地草稿，可恢复继续编辑`;
      draftBanner.hidden = false;
      q('[data-draft-restore]')?.addEventListener('click', () => {
        applying = true;
        try { applyData(existingDraft.data); } finally { applying = false; }
        draftBanner.hidden = true;
        lastDraftAt = existingDraft.savedAt || Date.now();
        updateStatus();
        toast('已恢复草稿', 'success', 1600);
        q('#admr-title-input')?.focus();
      });
      q('[data-draft-discard]')?.addEventListener('click', () => {
        clearDraft(draftKey);
        draftBanner.hidden = true;
        lastDraftAt = 0;
        updateStatus();
        toast('已丢弃本地草稿', 'info', 1500);
      });
    }
  }

  let unbindKeys = () => {};
  const cleanup = () => { unbindKeys(); clearTimeout(draftTimer); };

  async function save(continueEdit) {
    if (saving || !mask.isConnected) return;
    const d = collect();
    if (d.title.length < 4) return markInvalid('title', '标题至少 4 个字');
    if (d.summary.length < 10) return markInvalid('summary', '简介至少 10 个字');
    if (!d.categoryId) return markInvalid('categoryId', '请选择分类');
    if (d.externalUrl && !/^https?:\/\//i.test(d.externalUrl)) return markInvalid('externalUrl', '外链地址需以 http(s):// 开头');
    const pts = Number(d.points);
    if (d.points !== '' && (!Number.isFinite(pts) || pts < 0 || pts > 999)) return markInvalid('points', '下载积分需为 0–999 的数字');
    const payload = {
      title: d.title, summary: d.summary, content: d.content,
      changelog: d.changelog, mirrorUrls: d.mirrorUrls,
      version: d.version, license: d.license, tags: d.tags,
      categoryId: Number(d.categoryId), points: Number.isFinite(pts) ? pts : 0,
      externalUrl: d.externalUrl, status: d.status, featured: d.featured === '1',
      orgId: Number(d.orgId) || 0,
      coverImage: d.coverImage || '', bannerImage: d.bannerImage || '',
      demoVideo: d.demoVideo || '',
    };
    const authorId = Number(d.authorId);
    if (authorId > 0) payload.authorId = authorId;

    saving = true;
    clearTimeout(draftTimer);
    paintStatus('saving', '保存中…');
    [saveBtn, saveContBtn].forEach((b) => { if (b) b.disabled = true; });
    try {
      if (editing) await patch(`/api/admin/resources/${item.id}`, payload);
      else await post('/api/admin/resources', payload);
      clearDraft(draftKey);
      lastDraftAt = 0;
      initialSnap = JSON.stringify(collect());
      const keep = editing && continueEdit;
      if (keep) {
        const sub = q('[data-res-sub]');
        if (sub) sub.innerHTML = `${statusTag(d.status)}<span>刚刚已保存</span>`;
        toast('已保存，可继续编辑', 'success', 1800);
        if (afterSave) afterSave();
      } else {
        toast(editing ? '资源已更新' : '资源已创建', 'success');
        cleanup();
        mask.remove();
        if (afterSave) afterSave();
      }
    } catch (e) {
      toast(e.message || '保存失败', 'error');
    } finally {
      saving = false;
      [saveBtn, saveContBtn].forEach((b) => { if (b && mask.isConnected) b.disabled = false; });
      if (mask.isConnected) updateStatus();
    }
  }

  const tryClose = async () => {
    if (saving) return;
    if (dirtyNow()) {
      const cur = collect();
      const prev = loadDraft(draftKey);
      if (!prev || JSON.stringify(prev.data) !== JSON.stringify(cur)) {
        if (saveDraft(draftKey, cur)) lastDraftAt = Date.now();
      }
      const ok = await confirmDialog({
        title: '关闭编辑窗口？',
        message: '当前有未保存的修改，已自动保存为本地草稿；下次打开同一资源时可恢复。',
        confirmText: '关闭',
      });
      if (!ok) return;
    }
    cleanup();
    mask.remove();
  };

  unbindKeys = bindModalKeys(mask, { onSave: () => save(false), onClose: tryClose });
  qa('[data-x]').forEach((b) => b.addEventListener('click', tryClose));
  mask.addEventListener('click', (e) => { if (e.target === mask) tryClose(); });
  saveBtn?.addEventListener('click', () => save(false));
  saveContBtn?.addEventListener('click', () => save(true));

  updateCounters();
  updateStatus();
  setTimeout(() => { if (mask.isConnected) q('#admr-title-input')?.focus(); }, 40);
}

function statusTag(s) {
  const map = {
    approved: ['tag-green', '已上架'],
    pending: ['tag-amber', '待审核'],
    rejected: ['tag-red', '未通过'],
    hidden: ['tag-gray', '已隐藏'],
  }[s] || ['tag-gray', s];
  return `<span class="tag ${map[0]}">${map[1]}</span>`;
}

/* ---------------- 用户等级 ---------------- */

/** 等级选择弹窗：null = 取消，0 = 按积分自动，其余为等级编号 */
function levelPickerModal(current = null, title = '指定用户等级', name = '') {
  return new Promise((resolve) => {
    const opts = ['<option value="0">按积分自动</option>']
      .concat(LEVELS.map((l) => `<option value="${l.lv}" ${Number(current) === l.lv ? 'selected' : ''}>Lv${l.lv} ${escapeHtml(l.name)}（${fmtNum(l.min)} 积分）</option>`))
      .join('');
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal" style="max-width:420px">
        <div class="modal-title">${escapeHtml(title)}</div>
        <div class="modal-sub">${name ? escapeHtml(name) + ' · ' : ''}手动指定后前台徽章以这里为准，升级进度条仍按真实积分显示。</div>
        <select class="input input-lg" id="lv-pick" aria-label="选择用户等级">${opts}</select>
        <div class="modal-actions">
          <button class="btn btn-ghost" data-x>取消</button>
          <button class="btn btn-primary" data-ok>确认</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    const sel = mask.querySelector('#lv-pick');
    sel.focus();
    const done = (v) => {
      mask.remove();
      resolve(v === null ? null : Number(v) || 0);
    };
    mask.querySelector('[data-x]').onclick = () => done(null);
    mask.querySelector('[data-ok]').onclick = () => done(sel.value);
    mask.addEventListener('click', (e) => { if (e.target === mask) done(null); });
  });
}

async function renderLevels() {
  if (!isAdmin) {
    main.innerHTML = `<div class="empty" style="margin-top:60px"><div class="empty-ico">${icon('lock', 22)}</div><div class="empty-title">需要管理员权限</div><div>只有超级管理员可以修改用户等级规则</div></div>`;
    return;
  }

  let d;
  try {
    d = await get('/api/admin/levels');
  } catch (e) {
    main.innerHTML = `<div class="empty" style="margin-top:60px"><div class="empty-ico">${icon('alert', 22)}</div><div class="empty-title">${escapeHtml(e.message)}</div></div>`;
    return;
  }

  let levels = (d.levels || []).map((l) => ({ ...l }));
  let overrides = d.overrides || [];
  let searchTimer = null;

  main.innerHTML = `
    <div class="admin-head">
      <div>
        <h2 class="admin-title">用户等级</h2>
        <div class="admin-sub">等级名称、积分门槛、徽章颜色与说明全站生效；也可为单个用户手动指定等级</div>
      </div>
      <div class="row gap-8">
        <button class="btn btn-ghost btn-sm" id="lv-reset">恢复默认</button>
        <button class="btn btn-primary btn-sm" id="lv-save">保存修改</button>
      </div>
    </div>

    <div class="adm-panel" style="padding:16px">
      <div class="row gap-8 wrap" style="justify-content:space-between">
        <div class="text-3" style="font-size:12px">按积分从低到高排列；重复或倒序的门槛保存时会自动校正。</div>
        <button class="mini-btn" id="lv-add">+ 添加等级</button>
      </div>
      <div class="table-wrap mt-12">
        <table class="table">
          <thead><tr>
            <th style="width:56px">等级</th><th style="width:130px">名称</th><th style="width:130px">最低积分</th>
            <th style="width:170px">徽章颜色</th><th>说明 / 权益</th><th style="width:110px;text-align:right">操作</th>
          </tr></thead>
          <tbody id="lv-rows"></tbody>
        </table>
      </div>
    </div>

    <div class="adm-panel" style="padding:16px;margin-top:16px">
      <div class="row gap-8 wrap" style="justify-content:space-between">
        <div><div style="font-weight:600">手动指定等级</div><div class="text-3" style="font-size:11.5px">指定后徽章不再随积分变化；清空即恢复自动计算。</div></div>
        <input class="input" id="lv-u-q" placeholder="搜索用户名 / 邮箱 / ID" aria-label="搜索用户" style="height:34px;width:220px;font-size:12.5px">
      </div>
      <div id="lv-u-results" class="mt-12"></div>
      <div class="text-3 mt-16" style="font-size:11.5px">已手动指定：<b id="lv-count">0</b> 人</div>
      <div id="lv-override-list" class="mt-8"></div>
    </div>`;

  function renderRows() {
    main.querySelector('#lv-rows').innerHTML = levels.map((l, i) => `
      <tr data-lv-row="${i}">
        <td class="mono" style="font-weight:600">Lv${i + 1}</td>
        <td><input class="input lv-name" data-f="name" maxlength="12" value="${escapeHtml(l.name)}" aria-label="等级名称" style="height:30px;width:110px;font-size:12px"></td>
        <td><input class="input lv-min" data-f="min" type="number" min="0" max="100000000" value="${Number(l.min) || 0}" aria-label="最低积分" style="height:30px;width:110px;font-size:12px"></td>
        <td>
          <div class="row gap-6">
            <input type="color" class="lv-color" data-f="color" value="${escapeHtml(l.color)}" aria-label="徽章颜色" style="width:32px;height:30px;padding:0;border:0;background:none">
            <input class="input lv-color-txt" maxlength="7" value="${escapeHtml(l.color)}" aria-label="徽章颜色值" style="height:30px;width:92px;font-size:12px">
          </div>
        </td>
        <td><input class="input lv-desc" data-f="desc" maxlength="100" value="${escapeHtml(l.desc || '')}" placeholder="例如：解锁专属标识" aria-label="等级说明" style="height:30px;width:100%;font-size:12px"></td>
        <td style="white-space:nowrap;text-align:right">
          <button class="mini-btn" data-lv-up="${i}" ${i === 0 ? 'disabled' : ''} title="上移">↑</button>
          <button class="mini-btn" data-lv-down="${i}" ${i === levels.length - 1 ? 'disabled' : ''} title="下移">↓</button>
          <button class="mini-btn danger" data-lv-del="${i}" ${levels.length <= 1 ? 'disabled' : ''} title="删除">×</button>
        </td>
      </tr>`).join('');
  }

  function syncFromRow(tr) {
    const i = Number(tr.dataset.lvRow);
    tr.querySelectorAll('[data-f]').forEach((el) => {
      const f = el.dataset.f;
      if (f === 'min') levels[i].min = Math.max(0, Number(el.value) || 0);
      else levels[i][f] = el.value;
    });
  }

  main.querySelector('#lv-rows').addEventListener('input', (e) => {
    const tr = e.target.closest('[data-lv-row]');
    if (!tr) return;
    syncFromRow(tr);
    if (e.target.classList.contains('lv-color')) {
      tr.querySelector('.lv-color-txt').value = e.target.value;
    } else if (e.target.classList.contains('lv-color-txt')) {
      const v = e.target.value.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(v)) tr.querySelector('.lv-color').value = v;
    }
  });

  main.querySelector('#lv-rows').addEventListener('click', (e) => {
    const up = e.target.closest('[data-lv-up]');
    const down = e.target.closest('[data-lv-down]');
    const del = e.target.closest('[data-lv-del]');
    if (up) {
      const i = Number(up.dataset.lvUp);
      [levels[i - 1], levels[i]] = [levels[i], levels[i - 1]];
      renderRows();
    } else if (down) {
      const i = Number(down.dataset.lvDown);
      [levels[i + 1], levels[i]] = [levels[i], levels[i + 1]];
      renderRows();
    } else if (del) {
      const i = Number(del.dataset.lvDel);
      if (levels.length <= 1) return;
      levels.splice(i, 1);
      renderRows();
    }
  });

  main.querySelector('#lv-add').addEventListener('click', () => {
    if (levels.length >= 30) return toast('最多 30 个等级', 'error');
    const last = levels[levels.length - 1];
    levels.push({
      lv: levels.length + 1,
      name: '新等级',
      min: (Number(last?.min) || 0) + 1000,
      color: '#94a3b8',
      desc: '',
    });
    renderRows();
    main.querySelector('#lv-rows').lastElementChild?.scrollIntoView({ block: 'nearest' });
  });

  main.querySelector('#lv-save').addEventListener('click', async () => {
    try {
      const payload = levels.map((l, i) => ({
        lv: i + 1, name: l.name, min: Number(l.min) || 0,
        color: /^#[0-9a-fA-F]{6}$/.test(l.color || '') ? l.color : '#94a3b8',
        desc: l.desc || '',
      }));
      const d2 = await post('/api/admin/levels', { levels: payload });
      levels = (d2.levels || payload).map((l) => ({ ...l }));
      refreshLevelConfig();
      renderRows();
      toast('等级规则已保存，全站立即生效', 'success');
    } catch (e) { toast(e.message, 'error'); }
  });

  main.querySelector('#lv-reset').addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '恢复默认等级', message: '等级名称、门槛、颜色和说明会恢复为 5 级默认配置；已手动指定的用户等级不受影响。', confirmText: '恢复默认', danger: true });
    if (!ok) return;
    try {
      const d2 = await post('/api/admin/levels', { levels: DEFAULT_LEVELS });
      levels = (d2.levels || DEFAULT_LEVELS).map((l) => ({ ...l }));
      refreshLevelConfig();
      renderRows();
      toast('已恢复默认等级', 'success');
    } catch (e) { toast(e.message, 'error'); }
  });

  async function loadUsers(q) {
    const box = main.querySelector('#lv-u-results');
    if (!q) { box.innerHTML = ''; return; }
    try {
      const p = new URLSearchParams({ q, page: '1', pageSize: '8' });
      const d2 = await get('/api/admin/users?' + p.toString());
      if (!d2.items.length) { box.innerHTML = `<div class="text-3" style="font-size:12px">没有匹配的用户</div>`; return; }
      box.innerHTML = `<div class="table-wrap"><table class="table"><tbody>${d2.items.map((u) => `
        <tr>
          <td style="max-width:220px"><b>${escapeHtml(u.username)}</b><div class="text-3" style="font-size:10.5px">#${u.id} · ${fmtNum(u.points)} 积分</div></td>
          <td>${escapeHtml(u.level?.name || '')}${u.levelOverride ? '（手动）' : ''}</td>
          <td style="text-align:right"><button class="mini-btn" data-lv-set="${u.id}" data-name="${escapeHtml(u.username)}" data-cur="${u.levelOverride || 0}">指定</button></td>
        </tr>`).join('')}</tbody></table></div>`;
    } catch (e) { box.innerHTML = `<div class="text-3" style="font-size:12px">${escapeHtml(e.message)}</div>`; }
  }

  async function loadOverrides() {
    const d2 = await get('/api/admin/levels');
    overrides = d2.overrides || [];
    main.querySelector('#lv-count').textContent = String(overrides.length);
    main.querySelector('#lv-override-list').innerHTML = overrides.length
      ? `<div class="table-wrap"><table class="table"><tbody>${overrides.map((o) => `
          <tr>
            <td><b>${escapeHtml(o.username)}</b> <span class="text-3" style="font-size:10.5px">#${o.id} · ${fmtNum(o.points)} 积分</span></td>
            <td><span class="tag tag-amber">Lv${o.level} ${escapeHtml(o.levelName || '')}</span></td>
            <td style="text-align:right"><button class="mini-btn" data-lv-clear="${o.id}" data-name="${escapeHtml(o.username)}">取消指定</button></td>
          </tr>`).join('')}</tbody></table></div>`
      : '<div class="text-3" style="font-size:12px">暂无手动指定的用户</div>';
  }

  async function applyLevel(ids, current, label) {
    const lv = await levelPickerModal(current, '指定用户等级', label);
    if (lv === null) return;
    try {
      await post('/api/admin/users/level', { ids, level: lv });
      refreshLevelConfig();
      toast(lv ? '等级已指定' : '已恢复按积分自动', 'success');
      await loadOverrides();
      await loadUsers(main.querySelector('#lv-u-q').value.trim());
    } catch (e) { toast(e.message, 'error'); }
  }

  main.querySelector('#lv-u-q').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    const q = e.target.value.trim();
    searchTimer = setTimeout(() => loadUsers(q), 300);
  });

  main.querySelector('#lv-u-results').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lv-set]');
    if (b) applyLevel([Number(b.dataset.lvSet)], Number(b.dataset.cur) || null, b.dataset.name);
  });

  main.querySelector('#lv-override-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-lv-clear]');
    if (!b) return;
    const ok = await confirmDialog({ title: '取消手动等级', message: `取消后「${b.dataset.name}」的等级将重新按积分自动计算。`, confirmText: '取消指定' });
    if (!ok) return;
    try {
      await post('/api/admin/users/level', { ids: [Number(b.dataset.lvClear)], level: 0 });
      refreshLevelConfig();
      toast('已恢复按积分自动', 'success');
      await loadOverrides();
      await loadUsers(main.querySelector('#lv-u-q').value.trim());
    } catch (err) { toast(err.message, 'error'); }
  });

  renderRows();
  await loadOverrides();
}

/* ---------------- 用户管理 ---------------- */
async function renderUsers() {
  let page = 1, q = '', role = '', status = '';
  let active = '', registered = '', minPoints = -1, hasContent = '', sort = 'newest';

  main.innerHTML = `
    <div class="admin-head">
      <div><h2 class="admin-title">用户管理</h2><div class="admin-sub">基础资料、账号状态、角色权限、发布记录与活跃信息</div></div>
      ${isAdmin ? `<button class="btn btn-primary btn-sm" id="u-add">添加账号</button>` : ''}
    </div>
    <div class="admin-toolbar admin-toolbar-multi ilc-toolbar">
      <div class="row gap-8 wrap">
        <input class="input" id="u-q" placeholder="用户名 / 邮箱 / ID" aria-label="搜索用户名、邮箱或 ID" style="height:34px;width:170px;font-size:12.5px">
        <select class="input" id="u-role" aria-label="按角色筛选" style="height:34px;width:104px;font-size:12.5px">
          <option value="">全部角色</option><option value="user">用户</option><option value="moderator">版主</option><option value="admin">管理员</option>
        </select>
        <select class="input" id="u-status" aria-label="按账号状态筛选" style="height:34px;width:104px;font-size:12.5px">
          <option value="">全部状态</option><option value="active">正常</option><option value="banned">封禁</option>
        </select>
        <select class="input" id="u-active" aria-label="按活跃度筛选" style="height:34px;width:118px;font-size:12.5px">
          <option value="">活跃度</option><option value="7d">近 7 天登录</option><option value="30d">近 30 天登录</option><option value="never">从未登录</option>
        </select>
        <select class="input" id="u-registered" aria-label="按注册时间筛选" style="height:34px;width:118px;font-size:12.5px">
          <option value="">注册时间</option><option value="7d">近 7 天</option><option value="30d">近 30 天</option><option value="90d">近 90 天</option>
        </select>
        <select class="input" id="u-content" aria-label="按发布情况筛选" style="height:34px;width:112px;font-size:12.5px">
          <option value="">发布情况</option><option value="resource">有资源</option><option value="topic">有帖子</option><option value="none">无发布</option>
        </select>
        <input class="input" id="u-minpoints" type="number" placeholder="最低积分" aria-label="最低积分" style="height:34px;width:96px;font-size:12.5px">
        <select class="input" id="u-sort" aria-label="用户排序方式" style="height:34px;width:120px;font-size:12.5px">
          <option value="newest">最新注册</option><option value="oldest">最早注册</option><option value="points">积分最高</option><option value="resources">资源最多</option><option value="topics">帖子最多</option><option value="active">最近活跃</option>
        </select>
        <button class="mini-btn" id="u-reset">重置筛选</button>
      </div>
    </div>
    ${batchBarHTML([
      { action: 'setRole', label: '批量设角色', cls: 'batch-prompt', prompt: { title: '批量设置角色', label: '输入角色：user / moderator / admin', value: 'user' } },
      { action: 'addPoints', label: '批量加减积分', cls: 'batch-prompt', prompt: { title: '批量调整积分', label: '输入增量（可为负数）', value: '10', type: 'number' } },
      { action: 'setLevel', label: '批量指定等级', cls: 'batch-prompt', prompt: { title: '批量指定等级', label: '输入等级 Lv（0 = 按积分自动）', value: '5', type: 'number' } },
      { action: 'ban', label: '批量封禁', cls: 'danger', confirm: '所选账号将被禁止登录，已发布内容保留。' },
      { action: 'unban', label: '批量解封', cls: 'ok' },
      { action: 'delete', label: '批量删除', cls: 'danger', confirm: '账号及其全部内容会被删除，不可恢复。' },
    ])}
    <div id="u-table"></div>
    <div class="pagination" id="u-pager"></div>`;

  const debounced = (el, fn) => el.addEventListener('input', () => { page = 1; clearTimeout(window.__ut); window.__ut = setTimeout(fn, 300); });
  debounced(main.querySelector('#u-q'), () => { q = main.querySelector('#u-q').value.trim(); load(); });
  debounced(main.querySelector('#u-minpoints'), () => { minPoints = Number(main.querySelector('#u-minpoints').value); if (!Number.isFinite(minPoints)) minPoints = -1; load(); });
  const bindSel = (id, fn) => main.querySelector(id).addEventListener('change', (e) => { fn(e.target.value); page = 1; load(); });
  bindSel('#u-role', (v) => { role = v; });
  bindSel('#u-status', (v) => { status = v; });
  bindSel('#u-active', (v) => { active = v; });
  bindSel('#u-registered', (v) => { registered = v; });
  bindSel('#u-content', (v) => { hasContent = v; });
  bindSel('#u-sort', (v) => { sort = v; });
  main.querySelector('#u-reset').addEventListener('click', () => {
    main.querySelectorAll('.admin-toolbar input, .admin-toolbar select').forEach((el) => { el.value = ''; });
    q = role = status = active = registered = hasContent = ''; minPoints = -1; sort = 'newest'; page = 1; load();
  });
  main.querySelector('#u-add')?.addEventListener('click', () => openUserCreate(load));

  async function load() {
    const p = new URLSearchParams({ page, pageSize: 15, sort });
    if (q) p.set('q', q);
    if (role) p.set('role', role);
    if (status) p.set('status', status);
    if (active) p.set('active', active);
    if (registered) p.set('registered', registered);
    if (hasContent) p.set('hasContent', hasContent);
    if (minPoints >= 0) p.set('minPoints', String(minPoints));
    const d = await get('/api/admin/users?' + p.toString());

    if (!d.items.length) {
      main.querySelector('#u-table').innerHTML = `<div class="empty"><div class="empty-ico">${icon('users', 22)}</div><div class="empty-title">没有匹配的用户</div></div>`;
      main.querySelector('#u-pager').innerHTML = '';
      return;
    }

    main.querySelector('#u-table').innerHTML = `<div class="table-wrap"><table class="table">
      <thead><tr>
        <th class="tbl-check"><input type="checkbox" data-check-all title="全选"></th>
        <th>用户 / 资料</th><th>角色权限</th><th>积分</th><th>发布记录</th><th>账号状态</th><th>注册 / 活跃</th><th style="text-align:right">操作</th>
      </tr></thead>
      <tbody>${d.items.map((u) => `
        <tr>
          <td class="tbl-check"><input type="checkbox" data-check-row="${u.id}"></td>
          <td style="max-width:230px">
            <div class="row gap-8">
              ${avatarHtml(u, 'sm')}
              <div style="min-width:0">
                <button class="link-btn" data-detail="${u.id}" style="font-weight:560;font-size:12.8px">${escapeHtml(u.username)}</button>
                <div class="text-3" style="font-size:10.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">#${u.id} · ${escapeHtml(u.email)}</div>
                ${u.bio ? `<div class="text-3" style="font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(u.bio)}">${escapeHtml(u.bio)}</div>` : ''}
              </div>
            </div>
          </td>
          <td>${roleSelect(u)}</td>
          <td class="mono">${fmtNum(u.points)}<div class="text-3" style="font-size:10px">${escapeHtml(u.level?.name || '')}</div></td>
          <td class="text-3" style="font-size:11.5px">${u.resourceCount ?? 0} 资源 · ${u.topicCount ?? 0} 帖<div>${u.replyCount ?? 0} 回复</div></td>
          <td>${u.status === 'banned' ? `<span class="tag tag-red" title="${escapeHtml(u.banReason || '')}">已封禁</span>` : '<span class="tag tag-green">正常</span>'}</td>
          <td class="text-3" style="font-size:11px">注册 ${fmtDate(u.createdAt)}<div>活跃 ${u.lastLoginAt ? timeAgo(u.lastLoginAt) : '从未登录'}</div></td>
          <td>
            <div class="row gap-4" style="justify-content:flex-end">
              <button class="mini-btn" data-detail="${u.id}">详情</button>
              ${u.status === 'active'
                ? `<button class="mini-btn danger" data-ban="${u.id}">封禁</button>`
                : `<button class="mini-btn ok" data-unban="${u.id}">解封</button>`}
              ${isAdmin ? `<button class="mini-btn" data-lvset="${u.id}" data-cur="${u.levelOverride || 0}" data-name="${escapeHtml(u.username)}">指定等级</button>
              <button class="mini-btn" data-points="${u.id}" data-cur="${u.points}">调积分</button>
              <button class="mini-btn" data-pwd="${u.id}" data-name="${escapeHtml(u.username)}">重置密码</button>
              <button class="mini-btn danger" data-udel="${u.id}" data-name="${escapeHtml(u.username)}">删除</button>` : ''}
            </div>
          </td>
        </tr>`).join('')}</tbody></table></div>`;

    bind();
    initBatch(main, 'users', [
      { action: 'setRole', label: '批量设角色', cls: 'batch-prompt', prompt: { title: '批量设置角色', label: '输入角色：user / moderator / admin', value: 'user' } },
      { action: 'addPoints', label: '批量加减积分', cls: 'batch-prompt', prompt: { title: '批量调整积分', label: '输入增量（可为负数）', value: '10', type: 'number' } },
      { action: 'setLevel', label: '批量指定等级', cls: 'batch-prompt', prompt: { title: '批量指定等级', label: '输入等级 Lv（0 = 按积分自动）', value: '5', type: 'number' } },
      { action: 'ban', label: '批量封禁', cls: 'danger', confirm: '所选账号将被禁止登录，已发布内容保留。' },
      { action: 'unban', label: '批量解封', cls: 'ok' },
      { action: 'delete', label: '批量删除', cls: 'danger', confirm: '账号及其全部内容会被删除，不可恢复。' },
    ], load);
    renderPager(d, main.querySelector('#u-pager'), (pg) => { page = pg; load(); });
  }

  function roleSelect(u) {
    if (!canRole) return `<span class="tag">${u.role === 'admin' ? '管理员' : u.role === 'moderator' ? '版主' : '用户'}</span>`;
    return `<select class="input" data-role="${u.id}" aria-label="角色权限：${escapeHtml(u.username)}" style="height:28px;padding:2px 24px 2px 8px;font-size:11.5px;width:88px">
      <option value="user" ${u.role === 'user' ? 'selected' : ''}>用户</option>
      <option value="moderator" ${u.role === 'moderator' ? 'selected' : ''}>版主</option>
      <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>管理员</option>
    </select>`;
  }

  function bind() {
    main.querySelectorAll('[data-detail]').forEach((b) => b.addEventListener('click', () => openUserDetail(Number(b.dataset.detail), load)));

    main.querySelectorAll('[data-role]').forEach((s) => s.addEventListener('change', async () => {
      try { await patch(`/api/admin/users/${s.dataset.role}`, { role: s.value }); toast('角色已更新', 'success'); }
      catch (e) { toast(e.message, 'error'); load(); }
    }));

    main.querySelectorAll('[data-ban]').forEach((b) => b.addEventListener('click', async () => {
      const reason = await promptModal({ title: '封禁账号', label: '封禁原因（用户会看到）', placeholder: '例如：发布侵权资源' });
      if (reason === null) return;
      try { await patch(`/api/admin/users/${b.dataset.ban}`, { status: 'banned', banReason: reason.trim() || '违反社区规则' }); toast('已封禁', 'success'); load(); }
      catch (e) { toast(e.message, 'error'); }
    }));

    main.querySelectorAll('[data-unban]').forEach((b) => b.addEventListener('click', async () => {
      try { await patch(`/api/admin/users/${b.dataset.unban}`, { status: 'active' }); toast('已解封', 'success'); load(); }
      catch (e) { toast(e.message, 'error'); }
    }));

    main.querySelectorAll('[data-lvset]').forEach((b) => b.addEventListener('click', async () => {
      const lv = await levelPickerModal(Number(b.dataset.cur) || null, '指定用户等级', b.dataset.name);
      if (lv === null) return;
      try {
        await post('/api/admin/users/level', { ids: [Number(b.dataset.lvset)], level: lv });
        refreshLevelConfig();
        toast(lv ? '等级已指定' : '已恢复按积分自动', 'success');
        load();
      } catch (e) { toast(e.message, 'error'); }
    }));

    main.querySelectorAll('[data-points]').forEach((b) => b.addEventListener('click', async () => {
      const v = await promptModal({ title: '调整积分', label: `当前 ${b.dataset.cur} 积分，输入新的积分值`, value: b.dataset.cur, type: 'number' });
      if (v === null) return;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) return toast('请输入有效积分', 'error');
      try { await patch(`/api/admin/users/${b.dataset.points}`, { points: Math.round(n) }); toast('积分已更新', 'success'); load(); }
      catch (e) { toast(e.message, 'error'); }
    }));

    main.querySelectorAll('[data-udel]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: `删除账号 ${b.dataset.name}`, message: '该用户发布的所有资源、帖子、评论与积分记录都会被删除，且不可恢复。', confirmText: '确认删除', danger: true });
      if (!ok) return;
      try {
        await del(`/api/admin/users/${b.dataset.udel}`);
        // 明确说删了谁：删完列表会由下一页补位，只看行数会以为没生效
        toast(`已删除账号「${b.dataset.name}」`, 'success', 4000);
        load();
      }
      catch (e) { toast(e.message, 'error'); }
    }));

    main.querySelectorAll('[data-pwd]').forEach((b) => b.addEventListener('click', async () => {
      const v = await promptModal({ title: `重置 ${b.dataset.name} 的密码`, label: '输入新密码（至少 8 位）', placeholder: '不少于 8 位' });
      if (v === null) return;
      if (v.length < 8) return toast('密码至少 8 位', 'error');
      try { await patch(`/api/admin/users/${b.dataset.pwd}`, { password: v }); toast('密码已重置，请通知用户', 'success'); }
      catch (e) { toast(e.message, 'error'); }
    }));
  }

  await load();
}

/* ---------------- 组织管理 ---------------- */
const ORG_STATUS = {
  pending: ['待审核', 'tag-amber'],
  active: ['已认证', 'tag-green'],
  rejected: ['已驳回', 'tag-red'],
  suspended: ['已停用', 'tag-gray'],
  dissolved: ['已解散', 'tag-gray'],
};

const ORG_KINDS = [
  ['studio', '工作室'],
  ['team', '团队'],
  ['community', '社区'],
  ['media', '媒体'],
  ['other', '其他'],
];

/** 后台编辑组织资料：字段与前台负责人编辑一致，另保留状态 / 头图操作在列表里 */
function openOrgEditor(o, afterSave) {
  const kindOpts = ORG_KINDS.map(([v, label]) => `<option value="${v}" ${o.kind === v ? 'selected' : ''}>${label}</option>`).join('');
  const posOpts = [
    ['top', '顶部对齐（重点看上方）'],
    ['center', '居中（默认）'],
    ['bottom', '底部对齐（重点看下方）'],
  ].map(([v, label]) => `<option value="${v}" ${(o.coverPos || 'center') === v ? 'selected' : ''}>${label}</option>`).join('');
  const avatarPath = o.avatar ? (/^https?:\/\//i.test(o.avatar) ? o.avatar : 'uploads/' + o.avatar) : '';
  openFormModal({
    title: `编辑组织「${o.name}」`,
    wide: true,
    maxWidth: 760,
    subtitle: '头像与头图支持点击 / 拖拽 / 粘贴上传；修改后保存立即生效',
    fields: [
      { name: 'avatar', label: '组织头像', type: 'image', shape: 'square', default: o.avatar || '', url: avatarPath, uploadUrl: '/api/admin/upload', kind: 'org-avatar', half: true, hint: '建议正方形，用于组织卡片与主页' },
      { name: 'cover', label: '组织头图', type: 'image', shape: 'wide', default: o.cover || '', url: o.cover ? orgCoverUrl(o.cover) : '', uploadUrl: '/api/admin/upload', kind: 'org-cover', half: true, hint: '建议 16:9 横图；留空则用主题底色' },
      { name: 'coverPos', label: '头图显示位置', type: 'select', options: posOpts, default: o.coverPos || 'center', half: true, hint: '头图比例与容器不一致时保留哪一部分' },
      { name: 'color', label: '主色', type: 'color', default: o.color || '#7c5cff', half: true },
      { name: 'name', label: '组织名称', default: o.name || '', half: true },
      { name: 'kind', label: '类型', type: 'select', options: kindOpts, half: true },
      { name: 'intro', label: '一句话简介', default: o.intro || '', placeholder: '至少 10 个字，显示在目录卡片与组织主页顶部' },
      { name: 'about', label: '详细介绍', type: 'textarea', default: o.about || '', placeholder: '你们做什么、擅长什么、希望和谁合作' },
      { name: 'notice', label: '组织公告', default: o.notice || '', placeholder: '可选，显示在组织主页介绍下方' },
      { name: 'website', label: '官网', default: o.website || '', placeholder: 'example.com', half: true },
      { name: 'location', label: '所在地', default: o.location || '', half: true },
      { name: 'contact', label: '联系方式', default: o.contact || '', placeholder: '邮箱 / 群号', half: true },
      { name: 'founded', label: '成立年份', default: o.founded || '', placeholder: '2021', half: true },
      { name: 'tags', label: '领域标签', default: (o.tags || []).join(','), placeholder: '用逗号分隔，最多 6 个' },
    ],
    onSubmit: async (v) => {
      await patch(`/api/admin/orgs/${o.id}`, {
        name: v.name,
        kind: v.kind,
        intro: v.intro,
        about: v.about,
        notice: v.notice,
        website: v.website,
        location: v.location,
        contact: v.contact,
        founded: v.founded,
        tags: v.tags,
        color: v.color,
        avatar: v.avatar || '',
        cover: v.cover || '',
        coverPos: v.coverPos || 'center',
      });
      toast('组织资料已更新', 'success');
      afterSave && afterSave();
    },
  });
}

async function renderOrgs() {
  let page = 1;
  let status = 'pending';
  let q = '';
  const TABS = [['pending', '待审核'], ['active', '已认证'], ['rejected', '已驳回'], ['suspended', '已停用'], ['all', '全部']];

  main.innerHTML = `
    <div class="admin-head">
      <div><h2 class="admin-title">组织管理</h2>
        <div class="admin-sub">组织账号的审核与状态；通过后成员即可用组织名义发布内容</div></div>
      <a class="btn btn-ghost btn-sm" href="orgs.html" target="_blank">查看组织目录 ↗</a>
    </div>
    <div class="admin-tabs" id="org-tabs" role="tablist" aria-label="组织状态">
      ${TABS.map(([k, label]) => `<button type="button" role="tab" id="org-tab-${k}" data-tab="${k}" aria-controls="org-panel" aria-selected="false" tabindex="-1">${label} <span class="tab-count hidden" data-count="${k}">0</span></button>`).join('')}
    </div>
    <div id="org-panel" role="tabpanel" tabindex="0" aria-labelledby="org-tab-${status}">
      <div class="admin-toolbar ilc-toolbar">
        <div class="row gap-8 wrap">
          <input class="input" id="org-q" placeholder="组织名 / 标识 / 负责人" aria-label="搜索组织名称、标识或负责人" style="height:34px;width:220px;font-size:12.5px">
          <button class="mini-btn" id="org-reload">刷新</button>
        </div>
      </div>
      <div id="org-table"></div>
      <div class="pagination" id="org-pager"></div>
    </div>`;

  const tabEls = [...main.querySelectorAll('#org-tabs [data-tab]')];
  const syncTabs = () => {
    tabEls.forEach((b) => {
      const on = b.dataset.tab === status;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    main.querySelector('#org-panel')?.setAttribute('aria-labelledby', 'org-tab-' + status);
  };
  tabEls.forEach((b) => b.addEventListener('click', () => { status = b.dataset.tab; page = 1; syncTabs(); load(); }));
  tabEls.forEach((b, i) => b.addEventListener('keydown', (e) => {
    let j = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % tabEls.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + tabEls.length) % tabEls.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = tabEls.length - 1;
    if (j < 0) return;
    e.preventDefault();
    tabEls[j].focus();
    tabEls[j].click();
  }));

  let timer;
  main.querySelector('#org-q').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => { q = e.target.value.trim(); page = 1; load(); }, 300);
  });
  main.querySelector('#org-reload').addEventListener('click', () => load());
  syncTabs();

  async function load() {
    const p = new URLSearchParams({ status, page, pageSize: 20 });
    if (q) p.set('q', q);
    let d;
    try { d = await get('/api/admin/orgs?' + p.toString()); }
    catch (e) {
      main.querySelector('#org-table').innerHTML = `<div class="empty"><div class="empty-title">${escapeHtml(e.message)}</div></div>`;
      return;
    }

    // 标签上的数量
    const counts = d.counts || {};
    main.querySelectorAll('[data-count]').forEach((el) => {
      const n = counts[el.dataset.count] || 0;
      el.textContent = n;
      el.classList.toggle('hidden', !n);
    });
    const badge = document.querySelector('#org-badge');
    if (badge) {
      badge.textContent = counts.pending || 0;
      badge.classList.toggle('hidden', !(counts.pending > 0));
    }

    if (!d.items.length) {
      main.querySelector('#org-table').innerHTML = `<div class="empty"><div class="empty-ico">${icon('users', 22)}</div>
        <div class="empty-title">${status === 'pending' ? '没有待审核的组织' : '没有匹配的组织'}</div>
        <div>${status === 'pending' ? '新提交的申请会出现在这里' : '换个筛选条件试试'}</div></div>`;
      main.querySelector('#org-pager').innerHTML = '';
      return;
    }

    main.querySelector('#org-table').innerHTML = `<div class="table-wrap"><table class="table">
      <thead><tr><th>组织</th><th>类型</th><th>负责人</th><th>规模</th><th>状态</th><th>申请时间</th><th style="text-align:right">操作</th></tr></thead>
      <tbody>${d.items.map((o) => {
        const [label, cls] = ORG_STATUS[o.status] || [o.status, 'tag-gray'];
        return `<tr>
          <td style="max-width:280px">
            <div class="row gap-8">
              ${o.cover ? `<img src="${escapeHtml(orgCoverUrl(o.cover))}" alt="" loading="lazy" style="width:58px;height:36px;object-fit:cover;border-radius:4px;flex:none;box-shadow:inset 0 0 0 1px var(--ink-line)">` : ''}
              ${orgAvatarHtml(o, 'sm')}
              <div style="min-width:0">
                <a class="link-btn" href="org.html?o=${encodeURIComponent(o.slug)}" target="_blank" style="font-weight:560;font-size:12.8px">${escapeHtml(o.name)}</a>
                <div class="text-3" style="font-size:10.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(o.slug)} · ${escapeHtml(o.intro || '')}</div>
              </div>
            </div>
          </td>
          <td class="text-3" style="font-size:12px">${escapeHtml(o.kindLabel)}</td>
          <td class="text-3" style="font-size:12px">${escapeHtml(o.owner?.username || '—')}</td>
          <td class="text-3" style="font-size:11.5px">${o.stats?.members ?? 0} 成员 · ${o.stats?.resources ?? 0} 资源<div>${o.stats?.topics ?? 0} 主题</div></td>
          <td><span class="tag ${cls}" ${o.rejectReason ? `title="${escapeHtml(o.rejectReason)}"` : ''}>${escapeHtml(label)}</span></td>
          <td class="text-3" style="font-size:11px">${fmtDate(o.createdAt)}${o.approvedAt ? `<div>通过 ${fmtDate(o.approvedAt)}</div>` : ''}</td>
          <td>
            <div class="row gap-4" style="justify-content:flex-end;flex-wrap:wrap">
              <a class="mini-btn" href="org.html?o=${encodeURIComponent(o.slug)}" target="_blank">查看</a>
              <button class="mini-btn" data-org-edit="${o.id}">编辑</button>
              ${o.status === 'pending' || o.status === 'rejected' ? `<button class="mini-btn ok" data-approve="${o.id}" data-name="${escapeHtml(o.name)}">通过</button>` : ''}
              ${o.status === 'pending' ? `<button class="mini-btn danger" data-reject="${o.id}" data-name="${escapeHtml(o.name)}">驳回</button>` : ''}
              ${o.status === 'active' ? `<button class="mini-btn danger" data-suspend="${o.id}" data-name="${escapeHtml(o.name)}">停用</button>` : ''}
              ${o.status === 'suspended' ? `<button class="mini-btn ok" data-restore="${o.id}" data-name="${escapeHtml(o.name)}">恢复</button>` : ''}
              ${o.cover ? `<button class="mini-btn danger" data-cover-rm="${o.id}" data-name="${escapeHtml(o.name)}">移除头图</button>` : ''}
            </div>
          </td>
        </tr>`;
      }).join('')}</tbody></table></div>`;

    bind(d);
    renderPager(d, main.querySelector('#org-pager'), (pg) => { page = pg; load(); });
  }

  function bind(d) {
    const after = (msg) => { toast(msg, 'success'); load(); };

    main.querySelectorAll('[data-org-edit]').forEach((b) => b.addEventListener('click', () => {
      if (!isAdmin) return toast('仅管理员可编辑组织', 'error');
      const org = d.items.find((x) => String(x.id) === b.dataset.orgEdit);
      if (org) openOrgEditor(org, load);
    }));

    main.querySelectorAll('[data-approve]').forEach((b) => b.addEventListener('click', async () => {
      if (!isAdmin) return toast('仅管理员可审核组织', 'error');
      try {
        await post(`/api/admin/orgs/${b.dataset.approve}/review`, { status: 'active' });
        after(`「${b.dataset.name}」已通过认证`);
      } catch (e) { toast(e.message, 'error'); }
    }));

    main.querySelectorAll('[data-reject]').forEach((b) => b.addEventListener('click', async () => {
      if (!isAdmin) return toast('仅管理员可审核组织', 'error');
      const reason = await promptModal({
        title: `驳回「${b.dataset.name}」`,
        label: '驳回原因（负责人会收到通知）',
        placeholder: '例如：简介过于简单，请补充团队构成与成果',
      });
      if (reason === null) return;
      try {
        await post(`/api/admin/orgs/${b.dataset.reject}/review`, { status: 'rejected', reason: reason.trim() });
        after('已驳回该组织申请');
      } catch (e) { toast(e.message, 'error'); }
    }));

    main.querySelectorAll('[data-suspend]').forEach((b) => b.addEventListener('click', async () => {
      if (!isAdmin) return toast('仅管理员可停用组织', 'error');
      const ok = await confirmDialog({
        title: `停用「${b.dataset.name}」`,
        message: '停用后组织主页不再公开，成员也不能再以组织名义发布；已有内容会回落为个人署名。',
        confirmText: '停用组织',
        danger: true,
      });
      if (!ok) return;
      try {
        await patch(`/api/admin/orgs/${b.dataset.suspend}`, { status: 'suspended' });
        after('组织已停用');
      } catch (e) { toast(e.message, 'error'); }
    }));

    main.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', async () => {
      if (!isAdmin) return toast('仅管理员可恢复组织', 'error');
      try {
        await patch(`/api/admin/orgs/${b.dataset.restore}`, { status: 'active' });
        after('组织已恢复');
      } catch (e) { toast(e.message, 'error'); }
    }));

    main.querySelectorAll('[data-cover-rm]').forEach((b) => b.addEventListener('click', async () => {
      if (!isAdmin) return toast('仅管理员可移除组织头图', 'error');
      const ok = await confirmDialog({
        title: `移除「${b.dataset.name}」的头图`,
        message: '移除后组织主页与目录卡片会恢复为主色渐变底，此操作不可撤销。',
        confirmText: '移除头图',
        danger: true,
      });
      if (!ok) return;
      try {
        await patch(`/api/admin/orgs/${b.dataset.coverRm}`, { cover: '' });
        after('头图已移除');
      } catch (e) { toast(e.message, 'error'); }
    }));
  }

  await load();
}

/* ---------------- 手动添加账号 ---------------- */

/** 随机初始密码：字母 + 数字 + 少量符号，避开 0/o、1/l 等易混字符 */
function genPassword(len = 12) {
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digit = '23456789';
  const sym = '!@#%^*';
  const all = lower + upper + digit + sym;
  const pick = (s) => s[Math.floor(Math.random() * s.length)];
  const chars = [pick(lower), pick(upper), pick(digit), pick(sym)];
  while (chars.length < len) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/** 建号成功后把登录信息摊给管理员，方便直接转发给对方 */
function showCreatedAccount(username, email, password) {
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML = `
    <div class="modal" style="max-width:460px">
      <div class="modal-title">账号已创建</div>
      <div class="modal-sub">密码只在这里显示一次，请把登录信息转告对方</div>
      <div class="stack gap-12">
        <div class="field"><label class="label">用户名</label><input class="input" readonly value="${escapeHtml(username)}"></div>
        <div class="field"><label class="label">邮箱</label><input class="input" readonly value="${escapeHtml(email)}"></div>
        <div class="field"><label class="label">初始密码</label><input class="input" readonly value="${escapeHtml(password)}"></div>
      </div>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-x>关闭</button>
        <button class="btn btn-primary" data-copy>复制全部</button>
      </div>
    </div>`;
  document.body.appendChild(mask);
  const close = () => mask.remove();
  mask.querySelector('[data-x]').onclick = close;
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
  mask.querySelector('[data-copy]').onclick = async () => {
    const text = `用户名：${username}\n邮箱：${email}\n密码：${password}`;
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch (_) {
      // 非安全上下文 / 无焦点时退回到 execCommand
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      try { copied = document.execCommand('copy'); } catch (_) {}
      ta.remove();
    }
    toast(copied ? '登录信息已复制' : '浏览器不允许自动复制，请手动选中密码复制', copied ? 'success' : 'error', 4000);
  };
}

/** 管理员直接建号：不走注册开关与注册限流，校验规则与前台注册一致 */
function openUserCreate(afterSave) {
  openFormModal({
    title: '添加账号',
    fields: [
      { name: 'username', label: '用户名', placeholder: '3-20 位，中英文 / 数字 / 下划线' },
      { name: 'email', label: '邮箱', placeholder: 'name@example.com', hint: '登录与找回密码都用它，不能和已有账号重复' },
      { name: 'password', label: '初始密码', default: genPassword(), hint: '至少 8 位且含字母与数字；已随机生成，可直接用，也能改成好记的' },
      { name: 'role', label: '角色', type: 'select', half: true, options: '<option value="user" selected>用户</option><option value="moderator">版主</option><option value="admin">管理员</option>' },
      { name: 'points', label: '初始积分', type: 'number', half: true, default: 0, hint: '会记入积分明细' },
    ],
    onSubmit: async (v) => {
      if (v.role === 'admin') {
        const ok = await confirmDialog({
          title: '创建管理员账号',
          message: `${v.username.trim() || '该账号'} 将获得后台全部权限（删号、改站点设置等）。确认创建？`,
          confirmText: '确认创建',
        });
        if (!ok) return false;
      }
      const r = await post('/api/admin/users', {
        username: v.username,
        email: v.email,
        password: v.password,
        role: v.role,
        status: v.status,
        points: Number(v.points) || 0,
        bio: v.bio,
      });
      toast(`已创建账号「${r.user.username}」`, 'success', 4000);
      setTimeout(() => showCreatedAccount(r.user.username, r.user.email, v.password), 0);
      afterSave();
    },
  });
}

/** 用户详情：基础资料 / 账号状态 / 发布记录 / 资源关联 / 注册与活跃 / 积分流水 */
async function openUserDetail(id, afterChange) {
  let d;
  try { d = await get(`/api/admin/users/${id}/detail`); }
  catch (e) { return toast(e.message, 'error'); }
  const u = d.user;
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  const row = (k, v) => `<div class="ud-row"><span>${k}</span><b>${v}</b></div>`;

  mask.innerHTML = `
    <div class="modal modal-wide" style="max-width:720px">
      <div class="modal-title row gap-8">${avatarHtml(u, 'sm')} ${escapeHtml(u.username)} <span class="tag">#${u.id}</span></div>
      <div class="modal-sub">基础资料、账号状态、发布记录与活跃信息</div>

      <div class="ud-grid">
        <section class="ud-card">
          <h3>基础资料与账号状态</h3>
          ${row('邮箱', escapeHtml(u.email))}
          ${row('角色', u.role === 'admin' ? '管理员' : u.role === 'moderator' ? '版主' : '用户')}
          ${row('等级', escapeHtml(u.level?.name || '') + '（' + fmtNum(u.points) + ' 积分）')}
          ${row('账号状态', u.status === 'banned' ? `<span class="tag tag-red">已封禁</span>${u.banReason ? ' · ' + escapeHtml(u.banReason) : ''}` : '<span class="tag tag-green">正常</span>')}
          ${row('简介', escapeHtml(u.bio || '—'))}
          ${row('签名', escapeHtml(u.signature || '—'))}
          ${isAdmin ? '<button class="mini-btn mt-8" data-edit-profile>编辑基础资料</button>' : ''}
        </section>
        <section class="ud-card">
          <h3>注册与活跃</h3>
          ${row('注册时间', fmtDate(u.createdAt))}
          ${row('最近登录', u.lastLoginAt ? timeAgo(u.lastLoginAt) : '从未登录')}
          ${row('累计签到', (d.checkinDays || 0) + ' 天')}
          ${row('发布资源', (u.resourceCount || 0) + ' 个')}
          ${row('发布主题', (u.topicCount || 0) + ' 篇')}
          ${row('回复数', (u.replyCount || 0) + ' 条')}
        </section>
      </div>

      <section class="ud-card mt-12">
        <h3>发布记录 · 资源（近 20 条）</h3>
        ${d.resources.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>资源</th><th>分类</th><th>状态</th><th>下载</th><th>时间</th></tr></thead><tbody>
          ${d.resources.map((r) => `<tr><td><a href="resource.html?id=${r.id}" target="_blank">${escapeHtml(r.title)}</a></td><td>${escapeHtml(r.category || '—')}</td><td>${statusTag(r.status)}</td><td>${fmtNum(r.download_count)}</td><td class="text-3">${fmtDate(r.created_at)}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="text-3" style="font-size:12.5px">暂无资源发布记录</div>'}
      </section>

      <section class="ud-card mt-12">
        <h3>发布记录 · 帖子（近 20 条）</h3>
        ${d.topics.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>帖子</th><th>板块</th><th>状态</th><th>浏览/回复</th><th>时间</th></tr></thead><tbody>
          ${d.topics.map((t) => `<tr><td><a href="post.html?id=${t.id}" target="_blank">${escapeHtml(t.title)}</a></td><td>${escapeHtml(t.board || '—')}</td><td>${t.status === 'hidden' ? '隐藏' : '正常'}</td><td>${fmtNum(t.views)} / ${t.reply_count}</td><td class="text-3">${fmtDate(t.created_at)}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="text-3" style="font-size:12.5px">暂无帖子发布记录</div>'}
      </section>

      <section class="ud-card mt-12">
        <h3>积分流水（近 10 条）</h3>
        ${d.pointLogs.length ? d.pointLogs.map((p) => `<div class="ud-row"><span>${escapeHtml(p.reason)} · ${fmtDate(p.created_at)}</span><b>${p.amount > 0 ? '+' : ''}${p.amount} → ${p.balance}</b></div>`).join('') : '<div class="text-3" style="font-size:12.5px">暂无积分记录</div>'}
      </section>

      <div class="modal-actions">
        <button class="btn btn-ghost" data-x>关闭</button>
      </div>
    </div>`;
  document.body.appendChild(mask);
  const close = () => mask.remove();
  mask.querySelector('[data-x]').onclick = close;
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });

  mask.querySelector('[data-edit-profile]')?.addEventListener('click', () => {
    const avatarUrl = u.avatar ? (/^https?:\/\//i.test(u.avatar) ? u.avatar : 'uploads/' + u.avatar) : '';
    openFormModal({
      title: `编辑 ${u.username} 的基础资料`,
      wide: true,
      maxWidth: 640,
      subtitle: '头像支持点击 / 拖拽 / 粘贴上传；保存后立即生效',
      fields: [
        { name: 'avatar', label: '头像', type: 'image', shape: 'square', default: u.avatar || '', url: avatarUrl, uploadUrl: '/api/admin/upload', kind: 'user-avatar', hint: '建议正方形图片；点击「移除」并保存可恢复默认头像' },
        { name: 'username', label: '用户名', default: u.username, half: true },
        { name: 'email', label: '邮箱', default: u.email, half: true },
        { name: 'bio', label: '简介', type: 'textarea', default: u.bio || '', placeholder: '最多 200 字' },
        { name: 'signature', label: '签名', default: u.signature || '', placeholder: '最多 200 字' },
      ],
      onSubmit: async (v) => {
        await patch(`/api/admin/users/${id}`, {
          username: v.username, email: v.email, bio: v.bio, signature: v.signature,
          avatar: v.avatar || '',
        });
        toast('资料已更新', 'success');
        close();
        afterChange && afterChange();
      },
    });
  });
}

/* ---------------- 帖子管理 ---------------- */
async function renderTopics(host = main) {
  let page = 1, q = '';
  let boardId = 0, tStatus = '', marker = '', sort = 'newest';
  const cats = await get('/api/admin/categories').catch(() => ({ boards: [] }));
  const boardOpts = (cats.boards || []).map((b) => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('');

  host.innerHTML = `
    <div class="admin-toolbar">
      <div class="row gap-8 wrap">
        <input class="input" id="t-q" placeholder="搜索标题 / 作者" aria-label="搜索帖子标题或作者" style="height:34px;width:160px;font-size:12.5px">
        <select class="input" id="t-board" aria-label="按板块筛选" style="height:34px;width:120px;font-size:12.5px"><option value="0">全部板块</option>${boardOpts}</select>
        <select class="input" id="t-status" aria-label="按帖子状态筛选" style="height:34px;width:110px;font-size:12.5px">
          <option value="">全部状态</option><option value="published">已发布</option><option value="hidden">已隐藏</option>
        </select>
        <select class="input" id="t-marker" aria-label="按标记筛选" style="height:34px;width:110px;font-size:12.5px">
          <option value="">全部标记</option><option value="pinned">置顶</option><option value="digest">精华</option><option value="locked">锁定</option>
        </select>
        <select class="input" id="t-sort" aria-label="帖子排序方式" style="height:34px;width:120px;font-size:12.5px">
          <option value="newest">最新优先</option><option value="oldest">最早优先</option><option value="replies">回复最多</option><option value="views">浏览最多</option>
        </select>
      </div>
      ${isAdmin ? '<button class="btn btn-primary btn-sm" id="t-create">＋ 新建帖子</button>' : ''}
    </div>
    ${batchBarHTML([
      { action: 'delete', label: '批量删除', cls: 'danger', confirm: '帖子及其回复将被删除，不可恢复。' },
      { action: 'pin', label: '置顶', cls: 'ok' },
      { action: 'unpin', label: '取消置顶' },
      { action: 'digest', label: '加精', cls: 'ok' },
      { action: 'lock', label: '锁定' },
    ])}
    <div id="t-table"></div>
    <div class="pagination" id="t-pager"></div>`;

  const debounced = (el, fn) => el.addEventListener('input', () => { page = 1; clearTimeout(window.__tt); window.__tt = setTimeout(fn, 300); });
  debounced(host.querySelector('#t-q'), () => { q = host.querySelector('#t-q').value.trim(); load(); });
  host.querySelector('#t-board').addEventListener('change', (e) => { boardId = Number(e.target.value); page = 1; load(); });
  host.querySelector('#t-status').addEventListener('change', (e) => { tStatus = e.target.value; page = 1; load(); });
  host.querySelector('#t-marker').addEventListener('change', (e) => { marker = e.target.value; page = 1; load(); });
  host.querySelector('#t-sort').addEventListener('change', (e) => { sort = e.target.value; page = 1; load(); });
  host.querySelector('#t-create')?.addEventListener('click', () => openTopicCreator(load, cats.boards || []));

  async function load() {
    const p = new URLSearchParams({ page, pageSize: 15, sort });
    if (q) p.set('q', q);
    if (boardId) p.set('boardId', String(boardId));
    if (tStatus) p.set('status', tStatus);
    if (marker) p.set('marker', marker);
    const d = await get('/api/admin/topics?' + p.toString());
    if (!d.items.length) {
      host.querySelector('#t-table').innerHTML = `<div class="empty"><div class="empty-ico">${icon('chat', 22)}</div><div class="empty-title">没有匹配的帖子</div></div>`;
      host.querySelector('#t-pager').innerHTML = '';
      return;
    }
    host.querySelector('#t-table').innerHTML = `<div class="table-wrap"><table class="table">
      <thead><tr>
        <th class="tbl-check"><input type="checkbox" data-check-all title="全选"></th>
        <th>标题</th><th>作者</th><th>板块</th><th>数据</th><th>标记</th><th style="text-align:right">操作</th>
      </tr></thead>
      <tbody>${d.items.map((t) => `
        <tr>
          <td class="tbl-check"><input type="checkbox" data-check-row="${t.id}"></td>
          <td style="max-width:340px">
            <a href="post.html?id=${t.id}" target="_blank" style="font-weight:560;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(t.title)}</a>
            <div class="text-3" style="font-size:10.5px">#${t.id} · ${timeAgo(t.createdAt)}</div>
            ${(t.tags && t.tags.length) ? `<div class="row gap-4 wrap mt-8">${t.tags.slice(0, 3).map((tag) => `<span class="tag" style="font-size:10px;padding:1px 6px">${escapeHtml(tag)}</span>`).join('')}</div>` : ''}
          </td>
          <td class="text-2">${escapeHtml(t.author)}${t.org ? `<div class="text-3" style="font-size:10.5px">组织：${escapeHtml(t.org.name)}</div>` : ''}</td>
          <td class="text-3">${boardIcon(t.board)} ${escapeHtml(t.board.name)}</td>
          <td class="text-3" style="font-size:11.5px">${fmtNum(t.views)} 浏览 · ${t.replies} 回复</td>
          <td>
            <div class="row gap-4 wrap">
              ${t.pinned ? '<span class="tag badge-pin" style="font-size:10px">置顶</span>' : ''}
              ${t.digest ? '<span class="tag badge-digest" style="font-size:10px">精华</span>' : ''}
              ${t.locked ? '<span class="tag tag-gray" style="font-size:10px">锁定</span>' : ''}
              ${t.status === 'hidden' ? '<span class="tag tag-red" style="font-size:10px">隐藏</span>' : ''}
            </div>
          </td>
          <td>
            <div class="row gap-4" style="justify-content:flex-end">
              ${me && me.role === 'admin' ? `<button class="mini-btn" data-edit-topic="${t.id}">编辑</button>` : ''}
              <button class="mini-btn" data-t="${t.id}" data-f="pinned" data-v="${t.pinned ? 0 : 1}">${t.pinned ? '取消置顶' : '置顶'}</button>
              <button class="mini-btn" data-t="${t.id}" data-f="digest" data-v="${t.digest ? 0 : 1}">${t.digest ? '取消精华' : '加精'}</button>
              <button class="mini-btn" data-t="${t.id}" data-f="locked" data-v="${t.locked ? 0 : 1}">${t.locked ? '解锁' : '锁定'}</button>
              <button class="mini-btn danger" data-tdel="${t.id}">删除</button>
            </div>
          </td>
        </tr>`).join('')}</tbody></table></div>`;

    host.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', async () => {
      try { await patch(`/api/admin/topics/${b.dataset.t}`, { [b.dataset.f]: b.dataset.v === '1' }); toast('已更新', 'success'); load(); }
      catch (e) { toast(e.message, 'error'); }
    }));
    host.querySelectorAll('[data-tdel]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: '删除帖子', message: '帖子将被隐藏，不再出现在列表中。', confirmText: '删除', danger: true });
      if (!ok) return;
      try { await del(`/api/admin/topics/${b.dataset.tdel}`); toast('已删除', 'success'); load(); }
      catch (e) { toast(e.message, 'error'); }
    }));
    host.querySelectorAll('[data-edit-topic]').forEach((b) => b.addEventListener('click', () => openTopicEditor(Number(b.dataset.editTopic), load)));

    initBatch(host, 'topics', [
      { action: 'delete', label: '批量删除', cls: 'danger', confirm: '帖子及其回复将被删除，不可恢复。' },
      { action: 'pin', label: '置顶', cls: 'ok' },
      { action: 'unpin', label: '取消置顶' },
      { action: 'digest', label: '加精', cls: 'ok' },
      { action: 'lock', label: '锁定' },
    ], load);
    renderPager(d, host.querySelector('#t-pager'), (pg) => { page = pg; load(); });
  }

  await load();
}

/** 后台新建帖子 */
function openTopicCreator(afterSave, boards) {
  const boardOpts = boards.map((b) => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('');
  openFormModal({
    title: '新建帖子',
    fields: [
      { name: 'title', label: '标题', placeholder: '至少 6 个字' },
      { name: 'content', label: '正文', type: 'html', html: mdEditorHtml({ attr: 'data-f="content"', rows: 11, idPrefix: 'adm-newtopic', placeholder: '支持 Markdown：标题、列表、代码块、图片、视频等', draftTip: false }) },
      { name: 'boardId', label: '板块', type: 'select', options: boardOpts },
      { name: 'authorId', label: '发布人', type: 'user', selected: { id: me.id, username: me.username, orgId: 0, orgName: '' }, hint: '可搜索用户名或已认证组织；选组织后再选该组织成员作为实际发布人' },
      { name: 'tags', label: '标签', placeholder: '多个标签用逗号分隔' },
      { name: 'status', label: '状态', type: 'select', options: '<option value="published">发布</option><option value="hidden">隐藏</option>' },
      { name: 'pinned', label: '置顶', type: 'checkbox', hint: '设为置顶' },
      { name: 'digest', label: '精华', type: 'checkbox', hint: '设为精华' },
    ],
    onMount: (mask) => {
      mountMdEditor({
        root: mask,
        draftKey: 'nebula.draft.admnewtopic.' + (me?.username || 'guest'),
        onSave: () => mask.querySelector('[data-ok]')?.click(),
      });
    },
    onSubmit: async (v) => {
      await post('/api/admin/topics', {
        title: v.title, content: v.content, boardId: Number(v.boardId),
        authorId: Number(v.authorId) || me.id, orgId: Number(v.orgId) || 0, tags: v.tags,
        status: v.status || 'published', pinned: v.pinned === '1', digest: v.digest === '1',
      });
      toast('帖子已创建', 'success');
      afterSave();
    },
  });
}

/** 数据库日期 → datetime-local 输入值 */
function localDateTime(v) {
  if (!v) return '';
  return String(v).replace(' ', 'T').slice(0, 16);
}

/** 管理员：打开帖子完整编辑弹窗 */
async function openTopicEditor(id, afterSave) {
  try {
    const [t, boards] = await Promise.all([
      get(`/api/admin/topics/${id}`),
      get('/api/forum/boards').catch(() => ({ items: [] })),
    ]);

    const boardOpts = (boards.items || []).map((b) => `<option value="${b.id}" ${b.id === t.boardId ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('');

    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal topic-editor" style="max-width:720px">
        <div class="row between" style="margin-bottom:6px">
          <div class="modal-title" style="margin:0">编辑主题 #${t.id}</div>
          <a href="post.html?id=${t.id}" target="_blank" class="btn btn-ghost btn-sm">${icon('link', 13)} 查看前台</a>
        </div>
        <div class="modal-sub">管理员可修改全部字段；保存后前台立即生效</div>

        <div class="topic-editor-grid">
          <section class="topic-editor-sec">
            <div class="topic-editor-title">${icon('pen', 14)} 内容</div>
            <div class="field">
              <label class="label">标题 *</label>
              <input class="input" data-edit="title" maxlength="100" value="${escapeHtml(t.title)}">
              <span class="hint">6-100 字，当前 <b data-count="title">${t.title.length}</b> 字</span>
            </div>
            <div class="field">
              <label class="label">标签 <span class="text-3" style="font-weight:400">用逗号分隔，最多 8 个</span></label>
              <input class="input" data-edit="tags" value="${escapeHtml((t.tags || []).join(','))}" placeholder="例如：SQLite,性能优化">
            </div>
            <div class="field">
              <label class="label">正文 * <span class="text-3" style="font-weight:400">支持 Markdown</span></label>
              ${mdEditorHtml({ attr: 'data-edit="content"', value: t.content || '', rows: 11, idPrefix: 'adm-topic', placeholder: '支持 Markdown：标题、列表、代码块、图片、视频等；输入 @ 可提及用户', counter: false })}
              <span class="hint">至少 10 字，当前 <b data-count="content">${t.content.length}</b> 字</span>
            </div>
          </section>

          <section class="topic-editor-sec">
            <div class="topic-editor-title">${icon('grid', 14)} 归属与状态</div>
            <div class="field">
              <label class="label">板块</label>
              <select class="select" data-edit="boardId">${boardOpts || `<option value="${t.boardId}">${escapeHtml(t.boardName)}</option>`}</select>
            </div>
            <div class="field">
              <label class="label">发布人</label>
              ${userPickerField('authorId', { id: t.authorId, username: t.authorName, orgId: t.orgId || 0, orgName: t.orgName || '' }, 'data-edit')}
              <span class="hint">可搜索用户名或已认证组织；选组织后再选该组织成员作为实际发布人；更换作者会同步更新双方的主题计数</span>
            </div>
            <div class="field">
              <label class="label">状态</label>
              <select class="select" data-edit="status">
                <option value="published" ${t.status === 'published' ? 'selected' : ''}>发布（前台可见）</option>
                <option value="hidden" ${t.status === 'hidden' ? 'selected' : ''}>隐藏（仅管理者可见）</option>
              </select>
            </div>
            <div class="row gap-16 wrap" style="margin-top:4px">
              <label class="checkbox"><input type="checkbox" data-edit="pinned" ${t.pinned ? 'checked' : ''}> 置顶</label>
              <label class="checkbox"><input type="checkbox" data-edit="digest" ${t.digest ? 'checked' : ''}> 精华</label>
              <label class="checkbox"><input type="checkbox" data-edit="locked" ${t.locked ? 'checked' : ''}> 锁定回复</label>
            </div>
          </section>

          <section class="topic-editor-sec">
            <div class="topic-editor-title">${icon('clock', 14)} 时间与统计</div>
            <div class="field">
              <label class="label">发布时间 *</label>
              <input class="input" type="datetime-local" data-edit="createdAt" value="${localDateTime(t.createdAt)}">
            </div>
            <div class="field">
              <label class="label">最后回复时间 <span class="text-3" style="font-weight:400">留空则清除</span></label>
              <input class="input" type="datetime-local" data-edit="lastReplyAt" value="${localDateTime(t.lastReplyAt)}">
            </div>
            <div class="row gap-8" style="margin-top:2px">
              <div class="field grow"><label class="label">浏览量</label><input class="input" type="number" min="0" data-edit="views" value="${t.views}"></div>
              <div class="field grow"><label class="label">点赞数</label><input class="input" type="number" min="0" data-edit="likes" value="${t.likes}"></div>
              <div class="field grow"><label class="label">回复数</label><input class="input" type="number" min="0" data-edit="replies" value="${t.replies}"></div>
            </div>
            <div class="text-3" style="font-size:11px">最后更新：${escapeHtml(t.updatedAt || '—')} · 修改后自动记录审计日志</div>
          </section>
        </div>

        <div class="modal-actions">
          <button class="btn btn-ghost" data-x>取消</button>
          <button class="btn btn-primary" data-ok>${icon('check', 14)} 保存修改</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    mountUserPicker(mask);

    const getVal = (name) => mask.querySelector(`[data-edit="${name}"]`).value.trim();
    const titleInput = mask.querySelector('[data-edit="title"]');
    const contentInput = mask.querySelector('[data-edit="content"]');
    titleInput.addEventListener('input', () => { mask.querySelector('[data-count="title"]').textContent = titleInput.value.length; });
    contentInput.addEventListener('input', () => { mask.querySelector('[data-count="content"]').textContent = contentInput.value.length; });

    mountMdEditor({
      root: mask,
      textarea: contentInput,
      draftKey: '',
      onChange: () => { mask.querySelector('[data-count="content"]').textContent = contentInput.value.length; },
      onSave: () => mask.querySelector('[data-ok]')?.click(),
    });

    const close = () => mask.remove();
    mask.querySelector('[data-x]').onclick = close;
    mask.querySelector('[data-ok]').onclick = async () => {
      const title = getVal('title');
      const content = getVal('content');
      if (title.length < 6 || title.length > 100) return toast('标题需为 6-100 字', 'error');
      if (content.length < 10) return toast('正文至少 10 个字', 'error');
      if (!getVal('createdAt')) return toast('请填写发布时间', 'error');
      const tags = getVal('tags').split(/[,，]/).map((x) => x.trim()).filter(Boolean);
      if (tags.length > 8 || tags.some((x) => x.length > 20)) return toast('最多 8 个标签，每个不超过 20 字', 'error');
      const nums = ['views', 'likes', 'replies'].map((k) => Number(getVal(k)));
      if (nums.some((n) => !Number.isFinite(n) || n < 0)) return toast('统计数据不能为负数', 'error');

      const payload = {
        title, content, tags,
        boardId: Number(getVal('boardId')),
        authorId: Number(getVal('authorId')),
        orgId: Number(getVal('orgId')) || 0,
        status: getVal('status'),
        pinned: mask.querySelector('[data-edit="pinned"]').checked,
        digest: mask.querySelector('[data-edit="digest"]').checked,
        locked: mask.querySelector('[data-edit="locked"]').checked,
        createdAt: getVal('createdAt'),
        lastReplyAt: getVal('lastReplyAt'),
        views: nums[0], likes: nums[1], replies: nums[2],
      };
      const btn = mask.querySelector('[data-ok]');
      btn.disabled = true;
      try {
        await patch(`/api/admin/topics/${id}`, payload);
        toast('主题已更新', 'success');
        close();
        if (afterSave) await afterSave();
      } catch (e) {
        toast(e.message, 'error');
        btn.disabled = false;
      }
    };
  } catch (e) {
    toast(e.message || '加载主题失败', 'error');
  }
}

/* ---------------- 资源分类 / 论坛板块 ---------------- */
/** 分类与板块共用同一套表单控件：名称 / 英文标识 / 图标选择器 / 主题色 / 描述 / 排序 */
function openCatForm(kind, item = null) {
  const board = kind === 'board';
  const editing = !!item;
  const noun = board ? '板块' : '分类';
  const fields = [
    { name: 'name', label: `${noun}名称`, placeholder: board ? '例如：素材交流' : '例如：摄影素材', default: item?.name || '' },
    {
      name: 'slug', label: '英文标识', placeholder: '小写字母、数字与连字符，如 share', default: item?.slug || '',
      hint: board ? '用于论坛链接（forum.html?board=share），修改后旧链接会失效' : '用于资源库筛选（resources.html?category=share），修改后旧链接会失效',
    },
    { name: 'sort', label: '排序', type: 'number', default: String(item?.sort ?? 0), hint: '数字越小越靠前，默认 0' },
    { name: 'icon', label: `${noun}图标`, type: 'icon', default: item?.icon || '' },
    {
      name: 'background', label: '卡片背景', type: 'bgpack', default: item?.background || '',
      hint: '在「素材库 → 背景包」里准备；选了之后整张卡片换成图，hover 时人物会放大',
    },
    { name: 'color', label: '主题色', type: 'color', default: item?.color || (board ? '#22d3ee' : '#7c5cff') },
    board
      ? { name: 'description', label: '板块介绍', type: 'rich', placeholder: '一句话说明这个板块，可用工具栏加粗、斜体或插入链接', default: item?.description || '' }
      : { name: 'description', label: '分类说明', type: 'textarea', placeholder: '一句话说明这个分类，显示在资源库标题下方', default: item?.description || '', hint: '纯文本，最多 200 字' },
  ];
  openFormModal({
    title: board
      ? (editing ? '编辑论坛板块' : '新增论坛板块')
      : (editing ? '编辑资源分类' : '新增资源分类'),
    fields,
    wide: true,
    onSubmit: async (v) => {
      const slug = String(v.slug || '').trim().toLowerCase();
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('英文标识只能用小写字母、数字与连字符');
      if (board && (v.description || '').length > 1000) throw new Error('板块介绍过长，最多 1000 个字符');
      if (!board && (v.description || '').length > 200) throw new Error('分类说明最多 200 字');
      const payload = { ...v, slug, sort: v.sort === '' ? 0 : Number(v.sort) || 0 };
      if (editing) {
        await patch(`/api/admin/${board ? 'boards' : 'categories'}/${item.id}`, payload);
        toast(board ? '板块已更新' : '分类已更新', 'success');
      } else {
        await post(board ? '/api/admin/boards' : '/api/admin/categories', payload);
        toast(board ? '板块已创建' : '分类已创建', 'success');
      }
      board ? renderBoards() : renderCategories();
    },
  });
}

/** 资源分类：只管资源库分类 */
async function renderCategories() {
  const d = await get('/api/admin/categories');
  main.innerHTML = `
    <div class="admin-head">
      <div><h2 class="admin-title">资源分类</h2><div class="admin-sub">资源库分类结构管理，访客投稿时选择</div></div>
      ${isAdmin ? `<button class="btn btn-primary btn-sm" id="add-cat">新增资源分类</button>` : ''}
    </div>
    <div class="admin-section">
      <h3 class="admin-card-title"><span class="bar"></span>全部分类 (${d.categories.length})</h3>
      <div class="table-wrap" style="border:none">
        <table class="table">
          <thead><tr><th>分类</th><th>标识</th><th>说明</th><th>资源</th><th>排序</th><th style="text-align:right">操作</th></tr></thead>
          <tbody>${d.categories.map((c) => `<tr>
            <td><span style="display:inline-grid;place-items:center;width:26px;height:26px;border-radius:7px;background:${c.color}18;border:1px solid ${c.color}35;margin-right:8px">${catIcon(c.icon, c)}</span>${escapeHtml(c.name)}</td>
            <td class="mono text-3" style="font-size:11.5px">${escapeHtml(c.slug)}</td>
            <td class="text-3" style="font-size:11.5px;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(c.description || '')}">${escapeHtml(c.description || '—')}</td>
            <td class="mono">${c.resource_count}</td>
            <td class="mono text-3">${c.sort}</td>
            <td style="text-align:right">${isAdmin ? `<button class="mini-btn" data-cedit="${c.id}">编辑</button><button class="mini-btn danger" data-cdel="${c.id}" data-n="${c.resource_count}">删除</button>` : '—'}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>
    </div>`;

  document.querySelectorAll('[data-cedit]').forEach((b) => b.addEventListener('click', () => {
    const cat = d.categories.find((x) => String(x.id) === b.dataset.cedit);
    if (cat) openCatForm('category', cat);
  }));

  document.querySelectorAll('[data-cdel]').forEach((b) => b.addEventListener('click', async () => {
    if (Number(b.dataset.n) > 0) return toast('该分类下仍有资源，无法删除', 'error');
    const ok = await confirmDialog({ title: '删除分类', message: '确定删除这个空分类吗？', confirmText: '删除', danger: true });
    if (!ok) return;
    try { await del(`/api/admin/categories/${b.dataset.cdel}`); toast('已删除', 'success'); renderCategories(); }
    catch (e) { toast(e.message, 'error'); }
  }));

  $('#add-cat')?.addEventListener('click', () => openCatForm('category'));
}

/** 论坛板块：只管论坛发帖分区 */
async function renderBoards() {
  const d = await get('/api/admin/categories');
  main.innerHTML = `
    <div class="admin-head">
      <div><h2 class="admin-title">论坛板块</h2><div class="admin-sub">论坛发帖分区；版规文案在「站点设置 → 论坛」里改</div></div>
      ${isAdmin ? `<button class="btn btn-primary btn-sm" id="add-board">新增论坛板块</button>` : ''}
    </div>
    <div class="admin-section">
      <h3 class="admin-card-title"><span class="bar"></span>全部板块 (${d.boards.length})</h3>
      <div class="table-wrap" style="border:none">
        <table class="table">
          <thead><tr><th>板块</th><th>标识</th><th>介绍</th><th>主题 / 发言</th><th>排序</th><th style="text-align:right">操作</th></tr></thead>
          <tbody>${d.boards.map((b) => `<tr>
            <td><span style="display:inline-grid;place-items:center;width:26px;height:26px;border-radius:7px;background:${b.color}18;border:1px solid ${b.color}35;margin-right:8px">${boardIcon(b)}</span>${escapeHtml(b.name)}</td>
            <td class="mono text-3" style="font-size:11.5px">${escapeHtml(b.slug)}</td>
            <td class="text-3" style="font-size:11.5px;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(String(b.description || '').replace(/<[^>]*>/g, '') || '—')}</td>
            <td class="mono text-3" style="font-size:11.5px">${b.topic_count} / ${b.post_count}</td>
            <td class="mono text-3">${b.sort}</td>
            <td style="text-align:right">${isAdmin ? `<button class="mini-btn" data-bedit="${b.id}">编辑</button><button class="mini-btn danger" data-bdel="${b.id}" data-n="${b.topic_count}">删除</button>` : '—'}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>
    </div>`;

  document.querySelectorAll('[data-bedit]').forEach((b) => b.addEventListener('click', () => {
    const board = d.boards.find((x) => String(x.id) === b.dataset.bedit);
    if (board) openCatForm('board', board);
  }));

  document.querySelectorAll('[data-bdel]').forEach((b) => b.addEventListener('click', async () => {
    if (Number(b.dataset.n) > 0) return toast('该板块下仍有主题，无法删除', 'error');
    const ok = await confirmDialog({ title: '删除板块', message: '确定删除这个空板块吗？', confirmText: '删除', danger: true });
    if (!ok) return;
    try { await del(`/api/admin/boards/${b.dataset.bdel}`); toast('已删除', 'success'); renderBoards(); }
    catch (e) { toast(e.message, 'error'); }
  }));

  $('#add-board')?.addEventListener('click', () => openCatForm('board'));
}

/* ---------------- 图标库 ----------------
   内置的线性图标与 GTA 位图标识直接来自 js/ui.js，只读展示；
   站长自己加的图标存 icon_library 表，由 ui.js 通过 site/icons 清单加载，
   所以分类、板块等所有图标选择器都会自动带上它们。 */
const ICON_SOURCES = [['all', '全部来源'], ['builtin', '内置图标'], ['custom', '自定义']];
const ICON_KINDS = [['all', '全部类型'], ['svg', '线性 SVG'], ['bitmap', '位图标识'], ['image', '图片'], ['emoji', 'Emoji']];
const ICON_KIND_TEXT = { svg: '线性', bitmap: '位图', image: '图片', emoji: 'Emoji' };

let iconLib = { items: [], custom: [] };
const iconFilters = { q: '', source: 'all', kind: 'all' };

function iconCard(it) {
  const off = it.source === 'custom' && !it.enabled;
  return `<div class="ilc-card${off ? ' is-off' : ''}">
    <div class="ilc-top">
      <span class="ilc-prev">${icon(it.name, 22)}</span>
      <span class="ilc-tag${it.source === 'custom' ? ' is-custom' : ''}">${it.source === 'custom' ? '自定义' : '内置'}</span>
    </div>
    <div class="ilc-label" title="${escapeHtml(it.label)}">${escapeHtml(it.label)}</div>
    <code class="ilc-code" title="${escapeHtml(it.name)}">${escapeHtml(it.name)}</code>
    <div class="ilc-meta"><span>${ICON_KIND_TEXT[it.kind] || it.kind}</span>${off ? '<span class="ilc-off">已停用</span>' : ''}</div>
    ${it.source === 'custom'
      ? `<div class="ilc-ops">
          <button class="mini-btn" data-icon-act="edit" data-id="${it.id}">编辑</button>
          <button class="mini-btn" data-icon-act="toggle" data-id="${it.id}">${it.enabled ? '停用' : '启用'}</button>
          <button class="mini-btn danger" data-icon-act="del" data-id="${it.id}">删除</button>
        </div>`
      : '<div class="ilc-ops ilc-ops-ro">代码内置，不可修改</div>'}
  </div>`;
}

function paintIconGrid() {
  const grid = $('#icon-lib-grid');
  if (!grid) return;
  const q = iconFilters.q.trim().toLowerCase();
  const shown = iconLib.items.filter((it) => {
    if (iconFilters.source !== 'all' && it.source !== iconFilters.source) return false;
    if (iconFilters.kind !== 'all' && it.kind !== iconFilters.kind) return false;
    if (!q) return true;
    return [it.name, it.label, it.keywords].join(' ').toLowerCase().includes(q);
  });
  const count = $('#icon-count');
  if (count) count.textContent = `${shown.length} / ${iconLib.items.length}`;
  grid.innerHTML = shown.length
    ? shown.map(iconCard).join('')
    : `<div class="empty" style="grid-column:1/-1;padding:34px 12px"><div class="empty-title">没有匹配的图标</div><div class="text-3" style="font-size:12px">换个关键词，或把来源 / 类型筛选放宽</div></div>`;
}

async function renderIcons(host = main) {
  const data = await get('/api/admin/icons');
  const builtin = builtinIcons();
  const custom = (data.icons || []).map((it) => ({
    id: it.id,
    name: it.name,
    label: it.label,
    keywords: it.keywords || '',
    kind: it.kind,
    payload: it.payload,
    sort: it.sort,
    enabled: it.enabled,
    source: 'custom',
  }));

  iconLib = {
    custom,
    items: [
      ...builtin.map((b) => ({ name: b.name, label: b.label, kind: b.kind, source: 'builtin', enabled: 1, keywords: b.label })),
      ...custom,
    ],
  };

  const lineCount = builtin.filter((b) => b.kind === 'svg').length;
  const bitmapCount = builtin.length - lineCount;
  const offCount = custom.filter((it) => !it.enabled).length;

  host.innerHTML = `
    ${host === main ? `<div class="admin-head">
      <div>
        <h2 class="admin-title">素材库</h2>
        <div class="admin-sub">背景包与图标统一在这里管；资源分类、论坛板块从这里取素材</div>
      </div>
      ${isAdmin ? `<button class="btn btn-primary btn-sm" id="add-icon">新增图标</button>` : ''}
    </div>` : ''}
    <div class="ilc-stats">
      <div><span>内置线性</span><b>${lineCount}</b></div>
      <div><span>内置位图</span><b>${bitmapCount}</b></div>
      <div><span>自定义</span><b>${custom.length}</b></div>
      <div><span>已停用</span><b>${offCount}</b></div>
    </div>
    <div class="admin-section">
      <h3 class="admin-card-title"><span class="bar"></span>图标一览 <em class="ilc-count" id="icon-count"></em></h3>
      <div class="admin-toolbar admin-toolbar-multi ilc-toolbar">
        <input class="input" id="icon-q" type="search" placeholder="搜索名称、标识或关键词" aria-label="搜索图标名称、标识或关键词" value="${escapeHtml(iconFilters.q)}" style="min-width:220px;flex:1">
        <select class="input" id="icon-source" aria-label="按来源筛选图标">${ICON_SOURCES.map(([v, t]) => `<option value="${v}"${iconFilters.source === v ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <select class="input" id="icon-kind" aria-label="按类型筛选图标">${ICON_KINDS.map(([v, t]) => `<option value="${v}"${iconFilters.kind === v ? ' selected' : ''}>${t}</option>`).join('')}</select>
      </div>
      <div class="icon-lib-grid" id="icon-lib-grid"></div>
      <div class="field-hint" style="margin-top:12px">图标标识会存进分类 / 板块的 icon 字段；改标识等于换图标，已经用了旧标识的地方要重新选一次。</div>
    </div>`;

  paintIconGrid();

  $('#icon-q')?.addEventListener('input', (e) => { iconFilters.q = e.target.value; paintIconGrid(); });
  $('#icon-source')?.addEventListener('change', (e) => { iconFilters.source = e.target.value; paintIconGrid(); });
  $('#icon-kind')?.addEventListener('change', (e) => { iconFilters.kind = e.target.value; paintIconGrid(); });
  $('#add-icon')?.addEventListener('click', () => openIconForm());

  $('#icon-lib-grid')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-icon-act]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const item = iconLib.custom.find((x) => Number(x.id) === id);
    if (!item) return;

    if (btn.dataset.iconAct === 'edit') return openIconForm(item);

    if (btn.dataset.iconAct === 'toggle') {
      try {
        await post(`/api/admin/icons/${id}/toggle`, { enabled: item.enabled ? 0 : 1 });
        toast(item.enabled ? '已停用，选择器里不再显示' : '已启用', 'success');
        await refreshIcons();
        renderIcons(host);
      } catch (err) { toast(err.message, 'error'); }
      return;
    }

    const ok = await confirmDialog({
      title: '删除图标',
      message: `确定删除「${item.label}」吗？已选了这个图标的分类 / 板块会回退到默认图标。`,
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await del(`/api/admin/icons/${id}`);
      toast('已删除', 'success');
      await refreshIcons();
      renderIcons(host);
    } catch (err) { toast(err.message, 'error'); }
  });
}

/** 预览用的粗略清洗：与后端白名单同向，只为把输入回显成图形 */
function previewSvg(raw) {
  let s = String(raw || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\s*(script|style|foreignObject|iframe|image|use)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|foreignObject|iframe|image|use)\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/^\s*<svg\b[^>]*>([\s\S]*)<\/svg>\s*$/i, '$1').trim();
  if (!/<(path|circle|rect|line|polyline|polygon|ellipse)\b/i.test(s)) return '';
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${s}</svg>`;
}

function openIconForm(item = null) {
  const editing = !!item;
  const startKind = item && ICON_KIND_TEXT[item.kind] ? item.kind : 'svg';
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML = `
    <div class="modal" style="max-width:600px">
      <div class="modal-title">${editing ? '编辑图标' : '新增图标'}</div>
      <div class="modal-sub">自定义图标会出现在分类、板块等所有图标选择器里</div>
      <div class="stack gap-12">
        <div class="ilc-form-row">
          <div class="field">
            <label class="label">显示名称</label>
            <input class="input" data-f="label" maxlength="20" value="${escapeHtml(item?.label || '')}" placeholder="例如：显卡">
          </div>
          <div class="field">
            <label class="label">图标标识</label>
            <input class="input mono" data-f="name" maxlength="30" value="${escapeHtml(item?.name || '')}" placeholder="gpu" spellcheck="false" autocomplete="off">
            <div class="field-hint">小写字母、数字与连字符；分类 / 板块存的就是它</div>
          </div>
        </div>
        <div class="field">
          <label class="label">图形</label>
          <div class="ilc-kind" role="tablist" aria-label="图标类型">
            <button type="button" role="tab" id="ilc-kind-svg" data-kind="svg" aria-controls="ilc-pane-svg" aria-selected="false" tabindex="-1">SVG 线条</button>
            <button type="button" role="tab" id="ilc-kind-image" data-kind="image" aria-controls="ilc-pane-image" aria-selected="false" tabindex="-1">上传图片</button>
            <button type="button" role="tab" id="ilc-kind-emoji" data-kind="emoji" aria-controls="ilc-pane-emoji" aria-selected="false" tabindex="-1">Emoji</button>
          </div>
          <div data-pane="svg" id="ilc-pane-svg" role="tabpanel" aria-labelledby="ilc-kind-svg">
            <textarea class="textarea mono" data-f="svg" aria-label="SVG 图形代码" rows="5" spellcheck="false" placeholder='&lt;path d="M4 7h16M4 12h10M4 17h13"/&gt;'>${escapeHtml(item?.kind === 'svg' ? (item.payload || '') : '')}</textarea>
            <div class="field-hint">24×24 视口内的 path / circle / rect 等图形；颜色跟随主题描边</div>
          </div>
          <div data-pane="image" id="ilc-pane-image" role="tabpanel" aria-labelledby="ilc-kind-image" hidden>
            <input type="hidden" data-f="image" value="${escapeHtml(item?.kind === 'image' ? (item.payload || '') : '')}">
            <div class="ilc-upload">
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" data-icon-file hidden>
              <button type="button" class="btn btn-ghost btn-sm" data-icon-pick>选择图片</button>
              <span data-icon-filename>${item?.kind === 'image' ? '已上传，可重新选择' : 'PNG / JPG / WEBP / GIF / SVG，512KB 以内'}</span>
            </div>
          </div>
          <div data-pane="emoji" id="ilc-pane-emoji" role="tabpanel" aria-labelledby="ilc-kind-emoji" hidden>
            <input class="input" data-f="emoji" aria-label="Emoji 字符" maxlength="4" value="${escapeHtml(item?.kind === 'emoji' ? (item.payload || '') : '')}" placeholder="🖥️">
            <div class="field-hint">单个 Emoji，最多 4 个字符</div>
          </div>
        </div>
        <div class="ilc-preview-box">
          <span class="ilc-preview" data-icon-live></span>
          <span class="ilc-preview-tip">实时预览 · 按实际大小渲染</span>
        </div>
        <div class="ilc-form-row">
          <div class="field">
            <label class="label">搜索关键词</label>
            <input class="input" data-f="keywords" maxlength="100" value="${escapeHtml(item?.keywords || '')}" placeholder="显卡 gpu hardware">
            <div class="field-hint">在图标选择器里搜这些词也能找到</div>
          </div>
          <div class="field">
            <label class="label">排序</label>
            <input class="input" type="number" data-f="sort" value="${Number(item?.sort ?? 0) || 0}">
            <div class="field-hint">数字越小，在选择器里越靠前</div>
          </div>
        </div>
        <label class="checkbox"><input type="checkbox" data-f="enabled" ${item && !item.enabled ? '' : 'checked'}> 在图标选择器里显示</label>
      </div>
      <div class="modal-actions modal-actions-form">
        <button class="btn btn-ghost" data-x>取消</button>
        <button class="btn btn-primary" data-ok>保存</button>
      </div>
    </div>`;
  document.body.appendChild(mask);

  const pick = (s) => mask.querySelector(s);
  const vals = () => {
    const v = {};
    mask.querySelectorAll('[data-f]').forEach((el) => { v[el.dataset.f] = String(el.value).trim(); });
    return v;
  };
  let activeKind = startKind;

  const paintPreview = () => {
    const box = pick('[data-icon-live]');
    const v = vals();
    if (activeKind === 'image') {
      box.innerHTML = v.image
        ? `<img src="${escapeHtml(v.image)}" alt="" width="22" height="22" style="width:22px;height:22px;object-fit:contain">`
        : '<span class="ilc-preview-none">未上传</span>';
    } else if (activeKind === 'emoji') {
      box.innerHTML = v.emoji ? `<span style="font-size:20px;line-height:1">${escapeHtml(v.emoji)}</span>` : '<span class="ilc-preview-none">空</span>';
    } else {
      const svg = previewSvg(v.svg);
      box.innerHTML = svg || '<span class="ilc-preview-none">无图形</span>';
    }
  };

  const setKind = (k) => {
    activeKind = k;
    mask.querySelectorAll('[data-kind]').forEach((b) => {
      const on = b.dataset.kind === k;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    mask.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== k; });
    paintPreview();
  };

  const kindTabs = [...mask.querySelectorAll('[data-kind]')];
  kindTabs.forEach((b) => b.addEventListener('click', () => setKind(b.dataset.kind)));
  kindTabs.forEach((b, i) => b.addEventListener('keydown', (e) => {
    let j = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % kindTabs.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + kindTabs.length) % kindTabs.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = kindTabs.length - 1;
    if (j < 0) return;
    e.preventDefault();
    kindTabs[j].focus();
    setKind(kindTabs[j].dataset.kind);
  }));
  mask.querySelectorAll('[data-f]').forEach((el) => el.addEventListener('input', paintPreview));
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });

  const close = () => mask.remove();
  pick('[data-x]').onclick = close;

  const fileInput = pick('[data-icon-file]');
  pick('[data-icon-pick]').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files && fileInput.files[0];
    if (!f) return;
    const fd = new FormData();
    fd.append('file', f);
    try {
      const d = await postForm('/api/admin/icons/upload', fd);
      pick('[data-f="image"]').value = d.url;
      pick('[data-icon-filename]').textContent = f.name;
      paintPreview();
      toast('图片已上传', 'success');
    } catch (err) { toast(err.message, 'error'); }
  });

  pick('[data-ok]').onclick = async () => {
    const v = vals();
    const body = {
      name: v.name,
      label: v.label,
      keywords: v.keywords,
      kind: activeKind,
      payload: activeKind === 'svg' ? v.svg : activeKind === 'image' ? v.image : v.emoji,
      sort: v.sort === '' ? 0 : Number(v.sort) || 0,
      enabled: pick('[data-f="enabled"]').checked ? 1 : 0,
    };
    if (!body.name) return toast('请填写图标标识', 'error');
    if (!body.label) return toast('请填写显示名称', 'error');
    if (activeKind === 'image' && !body.payload) return toast('请先上传图标图片', 'error');
    if (activeKind === 'emoji' && !body.payload) return toast('请填写一个 Emoji', 'error');
    try {
      if (editing) await patch(`/api/admin/icons/${item.id}`, body);
      else await post('/api/admin/icons', body);
      toast(editing ? '图标已更新' : '图标已创建', 'success');
      close();
      await refreshIcons();
      if (assetsPane) renderIcons(assetsPane); else renderIcons();
    } catch (err) { toast(err.message, 'error'); }
  };

  setKind(startKind);
  setTimeout(() => pick('[data-f="label"]')?.focus(), 30);
}

/* ---------------- 素材库：背景包 + 图标库 + 表情包 ----------------
   三块内容共用一个侧栏入口，页内用二级标签切换：
   背景包给资源分类 / 论坛板块当卡片底图，图标库管分类与板块的小图标，
   表情包供论坛、资源评论与私信插入 [sticker:标识] 使用。 */
let assetsTab = 'packs';
let assetsPane = null;
let packLib = [];
const stickerFilters = { q: '', group: 'all' };

function repaintAssets() {
  if (!assetsPane) return Promise.resolve();
  if (assetsTab === 'icons') return renderIcons(assetsPane);
  if (assetsTab === 'stickers') return renderStickers(assetsPane);
  return renderPacks(assetsPane);
}

async function renderAssets(forceTab) {
  if (forceTab === 'icons' || forceTab === 'packs' || forceTab === 'stickers') assetsTab = forceTab;
  else if ((location.hash || '') === '#icons') assetsTab = 'icons';
  else if ((location.hash || '') === '#stickers') assetsTab = 'stickers';
  else {
    try { assetsTab = sessionStorage.getItem('adminAssetsTab') || 'packs'; } catch (_) { assetsTab = 'packs'; }
  }

  main.innerHTML = `
    <div class="admin-head">
      <div>
        <h2 class="admin-title">素材库</h2>
        <div class="admin-sub">卡片背景包、图标与表情包放在一起管；表情包可在论坛发帖 / 回复、资源评论与私信里插入</div>
      </div>
      ${isAdmin ? `<button class="btn btn-primary btn-sm" id="assets-add"></button>` : ''}
    </div>
    <div class="as-tabs" role="tablist" aria-label="素材类型">
      <button type="button" role="tab" id="assets-tab-packs" class="as-tab" data-atab="packs" aria-controls="assets-pane" aria-selected="true" tabindex="0">背景包</button>
      <button type="button" role="tab" id="assets-tab-icons" class="as-tab" data-atab="icons" aria-controls="assets-pane" aria-selected="false" tabindex="-1">图标库</button>
      <button type="button" role="tab" id="assets-tab-stickers" class="as-tab" data-atab="stickers" aria-controls="assets-pane" aria-selected="false" tabindex="-1">表情包</button>
    </div>
    <div id="assets-pane" role="tabpanel" tabindex="0" aria-labelledby="assets-tab-${assetsTab}"></div>`;

  assetsPane = $('#assets-pane');
  const add = $('#assets-add');

  const sync = () => {
    document.querySelectorAll('[data-atab]').forEach((b) => {
      const on = b.dataset.atab === assetsTab;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    const pane = document.getElementById('assets-pane');
    if (pane) pane.setAttribute('aria-labelledby', 'assets-tab-' + assetsTab);
    if (add) {
      if (assetsTab === 'icons') { add.textContent = '新增图标'; add.onclick = () => openIconForm(); }
      else if (assetsTab === 'stickers') { add.textContent = '导入表情包'; add.onclick = () => openStickerImport(); }
      else { add.textContent = '新增背景包'; add.onclick = () => openPackForm(); }
    }
    try { sessionStorage.setItem('adminAssetsTab', assetsTab); } catch (_) {}
  };

  const atabs = [...document.querySelectorAll('[data-atab]')];
  atabs.forEach((b) => b.addEventListener('click', async () => {
    if (assetsTab === b.dataset.atab) return;
    assetsTab = b.dataset.atab;
    sync();
    try { await repaintAssets(); } catch (e) { toast(e.message, 'error'); }
  }));
  atabs.forEach((b, i) => b.addEventListener('keydown', (e) => {
    let j = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % atabs.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + atabs.length) % atabs.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = atabs.length - 1;
    if (j < 0) return;
    e.preventDefault();
    atabs[j].focus();
    atabs[j].click();
  }));

  sync();
  await repaintAssets();
}

/* ---------------- 素材库：表情包 ---------------- */
let stickerLib = [];
let stickerHost = null;

async function renderStickers(host = main) {
  stickerHost = host;
  // 后台增删改/启停表情后，同步刷新前台公用表情缓存，保证其它后台页面立即按最新清单渲染
  await loadStickers(true);
  const d = await get('/api/admin/stickers');
  stickerLib = d.items || [];
  const st = d.stats || {};
  const groups = [];
  stickerLib.forEach((it) => { const g = it.group || '默认'; if (!groups.includes(g)) groups.push(g); });
  if (stickerFilters.group !== 'all' && !groups.includes(stickerFilters.group)) stickerFilters.group = 'all';

  host.innerHTML = `
    <div class="ilc-stats">
      <div><span>全部表情</span><b>${Number(st.total ?? stickerLib.length)}</b></div>
      <div><span>启用中</span><b>${Number(st.enabled ?? 0)}</b></div>
      <div><span>已停用</span><b>${Number(st.disabled ?? 0)}</b></div>
      <div><span>分组</span><b>${Number(st.groups ?? groups.length)}</b></div>
    </div>
    <div class="admin-section">
      <h3 class="admin-card-title"><span class="bar"></span>表情包一览<em class="ilc-count" id="stk-count"></em></h3>
      <div class="stk-toolbar">
        <input class="input" type="search" id="stk-q" placeholder="搜索显示名称、标识或关键词…" aria-label="搜索表情包显示名称、标识或关键词" value="${escapeHtml(stickerFilters.q)}" autocomplete="off">
        <select class="input" id="stk-group" aria-label="按分组筛选表情包">
          <option value="all">全部分组</option>
          ${groups.map((g) => `<option value="${escapeHtml(g)}"${g === stickerFilters.group ? ' selected' : ''}>${escapeHtml(g)}</option>`).join('')}
        </select>
      </div>
      <div class="stk-grid" id="stk-grid"></div>
      <div class="field-hint" style="margin-top:12px">
        前台内容里用 <code>[sticker:标识]</code> 引用；修改标识会让已发布内容里的旧表情失效。支持 PNG / JPG / WEBP / GIF / SVG，单张 ≤5MB；批量导入可多选图片或上传 ZIP 压缩包。
      </div>
    </div>`;

  const qInput = host.querySelector('#stk-q');
  const gSelect = host.querySelector('#stk-group');
  qInput?.addEventListener('input', () => { stickerFilters.q = qInput.value; paintStickerGrid(); });
  gSelect?.addEventListener('change', () => { stickerFilters.group = gSelect.value; paintStickerGrid(); });
  paintStickerGrid();
}

function paintStickerGrid() {
  const grid = stickerHost?.querySelector('#stk-grid');
  if (!grid) return;
  const q = stickerFilters.q.trim().toLowerCase();
  const list = stickerLib.filter((it) => {
    const g = it.group || '默认';
    if (stickerFilters.group !== 'all' && g !== stickerFilters.group) return false;
    if (!q) return true;
    return [it.label, it.name, g, it.keywords || ''].join(' ').toLowerCase().includes(q);
  });
  const countEl = stickerHost?.querySelector('#stk-count');
  if (countEl) countEl.textContent = String(list.length);

  if (!list.length) {
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1;padding:34px 12px">
      <div class="empty-title">${stickerLib.length ? '没有匹配的表情包' : '还没有表情包'}</div>
      <div class="text-3" style="font-size:12px">${stickerLib.length ? '换个关键词或分组试试' : '点右上角「导入表情包」批量上传图片，或导入 ZIP 压缩包'}</div>
    </div>`;
    return;
  }

  grid.innerHTML = list.map((it) => {
    const off = !it.enabled;
    return `<div class="stk-card${off ? ' is-off' : ''}">
      <div class="stk-prev"><img src="${escapeHtml(it.url)}" alt="${escapeHtml(it.label)}" loading="lazy" decoding="async"></div>
      <div class="stk-label" title="${escapeHtml(it.label)}">${escapeHtml(it.label)}</div>
      <div class="stk-meta"><code>${escapeHtml(it.name)}</code><span class="tag">${escapeHtml(it.group || '默认')}</span></div>
      ${off ? '<span class="stk-off">已停用</span>' : ''}
      <div class="stk-ops">
        <button class="mini-btn" data-stk-act="edit" data-id="${it.id}">编辑</button>
        <button class="mini-btn" data-stk-act="toggle" data-id="${it.id}">${it.enabled ? '停用' : '启用'}</button>
        <button class="mini-btn danger" data-stk-act="del" data-id="${it.id}">删除</button>
      </div>
    </div>`;
  }).join('');

  grid.querySelectorAll('[data-stk-act]').forEach((btn) => btn.addEventListener('click', async () => {
    const item = stickerLib.find((x) => Number(x.id) === Number(btn.dataset.id));
    if (!item) return;
    const act = btn.dataset.stkAct;
    if (act === 'edit') return openStickerForm(item);
    if (act === 'toggle') {
      try {
        await post(`/api/admin/stickers/${item.id}/toggle`, { enabled: item.enabled ? 0 : 1 });
        toast(item.enabled ? '已停用，前台选择器里不再显示' : '已启用', 'success');
        await renderStickers(stickerHost || main);
      } catch (e) { toast(e.message, 'error'); }
      return;
    }
    const ok = await confirmDialog({
      title: '删除表情包',
      message: `确定删除「${item.label}」（${item.name}）吗？已发布内容里的 [sticker:${item.name}] 将无法再显示为图片。`,
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await del(`/api/admin/stickers/${item.id}`);
      toast('已删除', 'success');
      await renderStickers(stickerHost || main);
    } catch (e) { toast(e.message, 'error'); }
  }));
}

function openStickerForm(item) {
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML = `
    <div class="modal" style="max-width:620px">
      <div class="modal-title">编辑表情包</div>
      <div class="modal-sub">标识用于前台 [sticker:标识] 引用，修改后已发布内容里的旧引用会失效</div>
      <div class="stack gap-12">
        <div class="field">
          <label class="label">表情图片 <span class="text-3" style="font-weight:400">（上传新图后立即生效，无需再点保存）</span></label>
          ${admImageField({ name: 'stickerUrl', label: '表情图片', value: item.url || '', url: item.url || '', uploadUrl: `/api/admin/stickers/${item.id}/image`, pathKey: 'url', urlKey: 'url', shape: 'wide' })}
          <div class="field-hint">支持 PNG / JPG / WEBP / GIF / SVG；会替换旧图并清理旧文件</div>
        </div>
        <div class="ilc-form-row">
          <div class="field">
            <label class="label">显示名称</label>
            <input class="input" data-f="label" maxlength="20" value="${escapeHtml(item.label || '')}" placeholder="例如：大笑">
          </div>
          <div class="field">
            <label class="label">表情标识</label>
            <input class="input mono" data-f="name" maxlength="40" value="${escapeHtml(item.name || '')}" placeholder="laugh" spellcheck="false" autocomplete="off">
            <div class="field-hint">小写字母、数字、下划线、连字符；以字母或数字开头</div>
          </div>
        </div>
        <div class="ilc-form-row">
          <div class="field">
            <label class="label">分组</label>
            <input class="input" data-f="group" maxlength="20" value="${escapeHtml(item.group || '默认')}" placeholder="默认">
          </div>
          <div class="field">
            <label class="label">排序</label>
            <input class="input" type="number" data-f="sort" value="${Number(item.sort) || 0}">
            <div class="field-hint">数字越小，在前台表情面板里越靠前</div>
          </div>
        </div>
        <div class="field">
          <label class="label">搜索关键词</label>
          <input class="input" data-f="keywords" maxlength="100" value="${escapeHtml(item.keywords || '')}" placeholder="搞笑 大笑 表情">
          <div class="field-hint">前台表情面板里搜这些词也能找到</div>
        </div>
        <label class="checkbox"><input type="checkbox" data-f="enabled" ${item.enabled ? 'checked' : ''}> 在前台表情选择器里显示</label>
      </div>
      <div class="modal-actions modal-actions-form">
        <button class="btn btn-ghost" data-x>取消</button>
        <button class="btn btn-primary" data-ok>保存</button>
      </div>
    </div>`;
  document.body.appendChild(mask);
  mountAdmImageFields(mask);

  const pick = (s) => mask.querySelector(s);
  const close = () => mask.remove();
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
  pick('[data-x]')?.addEventListener('click', close);
  pick('[data-ok]')?.addEventListener('click', async () => {
    const v = {};
    mask.querySelectorAll('[data-f]').forEach((el) => {
      v[el.dataset.f] = el.type === 'checkbox' ? el.checked : String(el.value).trim();
    });
    const ok = pick('[data-ok]');
    ok.disabled = true;
    try {
      await patch(`/api/admin/stickers/${item.id}`, {
        name: v.name,
        label: v.label,
        group: v.group,
        keywords: v.keywords,
        sort: Number(v.sort) || 0,
        enabled: v.enabled ? 1 : 0,
      });
      toast('已保存', 'success');
      close();
      await renderStickers(stickerHost || main);
    } catch (e) {
      toast(e.message, 'error');
      ok.disabled = false;
    }
  });
  setTimeout(() => pick('[data-f="label"]')?.focus(), 30);
}

function openStickerImport() {
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML = `
    <div class="modal" style="max-width:600px">
      <div class="modal-title">导入表情包</div>
      <div class="modal-sub">可以一次多选图片，或上传 ZIP 压缩包批量导入</div>
      <div class="stack gap-12">
        <div class="field">
          <label class="label">分组名称（可选）</label>
          <input class="input" id="stk-import-group" maxlength="20" placeholder="留空归到「默认」；ZIP 会按压缩包或文件夹名分组">
          <div class="field-hint">想并入已有分组，直接填相同的分组名</div>
        </div>
        <div class="field">
          <label class="label">选择文件</label>
          <input type="file" id="stk-import-files" multiple accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.zip">
          <div class="field-hint">PNG / JPG / WEBP / GIF / SVG，单张 ≤5MB；ZIP ≤38MB，单次最多处理 300 个文件</div>
        </div>
        <div class="stk-import-progress" id="stk-import-progress" hidden></div>
      </div>
      <div class="modal-actions modal-actions-form">
        <button class="btn btn-ghost" data-x>取消</button>
        <button class="btn btn-primary" data-ok>开始导入</button>
      </div>
    </div>`;
  document.body.appendChild(mask);

  const pick = (s) => mask.querySelector(s);
  const close = () => mask.remove();
  const okBtn = pick('[data-ok]');
  const cancelBtn = pick('[data-x]');
  const prog = pick('#stk-import-progress');
  let busy = false;
  mask.addEventListener('click', (e) => { if (e.target === mask && !busy) close(); });
  cancelBtn?.addEventListener('click', () => { if (!busy) close(); });

  okBtn?.addEventListener('click', async () => {
    const files = [...(pick('#stk-import-files')?.files || [])];
    if (!files.length) return toast('请先选择要导入的图片或 ZIP', 'error');
    const group = (pick('#stk-import-group')?.value || '').trim();
    busy = true;
    okBtn.disabled = true;
    cancelBtn.disabled = true;
    prog.hidden = false;

    let imported = 0;
    const skipped = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      prog.textContent = `正在导入 ${i + 1} / ${files.length}：${f.name}`;
      const fd = new FormData();
      fd.append('file', f);
      if (group) fd.append('group', group);
      try {
        if (/\.zip$/i.test(f.name)) {
          const r = await postForm('/api/admin/stickers/import-zip', fd);
          imported += Number(r.imported || 0);
          if (Array.isArray(r.skipped)) skipped.push(...r.skipped);
        } else {
          await postForm('/api/admin/stickers/upload', fd);
          imported += 1;
        }
      } catch (e) {
        skipped.push({ name: f.name, reason: e.message || '导入失败' });
      }
    }
    busy = false;
    await renderStickers(stickerHost || main).catch(() => {});

    if (skipped.length) {
      const lines = skipped.slice(0, 12).map((s) => `<li><b>${escapeHtml(s.name)}</b>：${escapeHtml(s.reason)}</li>`).join('');
      prog.innerHTML = `<div>已导入 <b>${imported}</b> 个，跳过 <b>${skipped.length}</b> 个：</div>
        <ul class="stk-import-skip">${lines}${skipped.length > 12 ? '<li>…还有更多跳过项</li>' : ''}</ul>`;
      toast(imported ? `已导入 ${imported} 个，部分文件被跳过` : '没有导入成功，请查看跳过原因', imported ? 'success' : 'error');
      const closeBtn = okBtn.cloneNode(true);
      closeBtn.textContent = '关闭';
      closeBtn.disabled = false;
      closeBtn.addEventListener('click', close);
      okBtn.replaceWith(closeBtn);
      cancelBtn.classList.add('hidden');
      return;
    }
    toast(`已导入 ${imported} 个表情包`, 'success');
    close();
  });
}

/** 后台预览：按背景包真实参数摆图层，能直接看出人物位置对不对 */
function packPreviewHTML(p, cls = '') {
  const cut = p.cut || '';
  // 列表卡优先用压缩版（bg640 / cut560），弹窗里手动上传的没有这两个字段就退回原图
  const bgSrc = p.bg640 || p.bg || '';
  const cutSrc = p.cut560 || cut;
  return `<span class="bpf-prev ${cls}" style="--ar:${Number(p.ratio) || 1.7778}">
    <span class="bpf-stage" style="--top:${Number(p.stageTop) || 0}%">
      ${bgSrc ? `<img class="bpf-bg" src="${escapeHtml(bgSrc)}" alt="" loading="lazy" decoding="async">` : ''}
      ${cut ? `<img class="bpf-cut" src="${escapeHtml(cutSrc)}" alt="" loading="lazy" decoding="async"
        style="left:${Number(p.left) || 0}%;top:${Number(p.top) || 0}%;height:${Number(p.height) || 100}%;transform-origin:${escapeHtml(p.origin || '50% 60%')}">` : ''}
    </span>
  </span>`;
}

function packAdminCard(p) {
  const builtin = p.source === 'builtin';
  const off = !p.enabled;
  return `<div class="bgc-card${off ? ' is-off' : ''}">
    ${packPreviewHTML(p, 'bgc-prev')}
    <div class="bgc-body">
      <div class="bgc-title">
        <b title="${escapeHtml(p.label)}">${escapeHtml(p.label)}</b>
        <span class="bgc-tag${builtin ? '' : ' is-custom'}">${builtin ? '内置' : '自定义'}</span>
      </div>
      <div class="bgc-meta">
        <code>${escapeHtml(p.id)}</code>
        <span>${Number(p.ratio).toFixed(2)}:1</span>
        <span>${p.cut ? '含人物' : '纯背景'}</span>
        ${p.needsAlign ? '<span class="bgc-warn" title="抠像是紧裁的，left / top / height 还是默认值，人物会和整图对不上">人物未对齐</span>' : ''}
        ${off ? '<span class="bgc-off">已停用</span>' : ''}
      </div>
      <div class="bgc-ops">
        ${builtin
          ? '<span class="bgc-ro">随代码提供，可直接选用</span>'
          : `<button class="mini-btn" data-pack-act="edit" data-id="${p.id}">编辑</button>
             <button class="mini-btn" data-pack-act="toggle" data-id="${p.id}">${p.enabled ? '停用' : '启用'}</button>
             <button class="mini-btn danger" data-pack-act="del" data-id="${p.id}">删除</button>`}
      </div>
    </div>
  </div>`;
}

async function renderPacks(host = main) {
  const d = await get('/api/admin/backgrounds');
  packLib = d.items || [];

  const builtin = packLib.filter((p) => p.source === 'builtin').length;
  const custom = packLib.length - builtin;
  const withCut = packLib.filter((p) => p.cut).length;

  host.innerHTML = `
    <div class="ilc-stats">
      <div><span>全部背景包</span><b>${packLib.length}</b></div>
      <div><span>内置</span><b>${builtin}</b></div>
      <div><span>自定义</span><b>${custom}</b></div>
      <div><span>带人物层</span><b>${withCut}</b></div>
    </div>
    <div class="admin-section">
      <h3 class="admin-card-title"><span class="bar"></span>背景包一览<em class="ilc-count">${packLib.length}</em></h3>
      <div class="bgc-grid">
        ${packLib.length ? packLib.map(packAdminCard).join('') : `<div class="empty" style="grid-column:1/-1;padding:34px 12px"><div class="empty-title">还没有背景包</div><div class="text-3" style="font-size:12px">把素材放进 assets/backs/&lt;标识&gt;/，或点右上角上传一套自己的</div></div>`}
      </div>
      <div class="field-hint" style="margin-top:12px">
        内置包由 assets/backs 目录提供，只能选用不能修改；自定义包在「资源分类 / 论坛板块」的编辑弹窗里挂到具体分类或板块上。
      </div>
    </div>`;

  host.querySelectorAll('[data-pack-act]').forEach((btn) => btn.addEventListener('click', async () => {
    const item = packLib.find((x) => x.id === btn.dataset.id);
    if (!item) return;

    if (btn.dataset.packAct === 'edit') return openPackForm(item);

    if (btn.dataset.packAct === 'toggle') {
      try {
        await post(`/api/admin/backgrounds/${item.id}/toggle`, { enabled: item.enabled ? 0 : 1 });
        toast(item.enabled ? '已停用，选择器里不再出现' : '已启用', 'success');
        await refreshBackgrounds();
        renderPacks(host);
      } catch (e) { toast(e.message, 'error'); }
      return;
    }

    const ok = await confirmDialog({
      title: '删除背景包',
      message: `确定删除「${item.label}」吗？已经挂了它的小分类 / 板块会退回默认卡片。`,
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await del(`/api/admin/backgrounds/${item.id}`);
      toast('已删除', 'success');
      await refreshBackgrounds();
      renderPacks(host);
    } catch (e) { toast(e.message, 'error'); }
  }));
}

/** 上传一张背景图，返回 { url, width, height, ratio } */
async function uploadPackImage(file) {
  const fd = new FormData();
  fd.append('file', file);
  return postForm('/api/admin/backgrounds/upload', fd);
}

/* ---------------- 抠像自动配准 ----------------
   不管是「同画布透明 PNG」还是「紧裁人物」，抠像里不透明的那块就是人物。
   在整图里按多个缩放比例 + 位置滑动，用人物内部采样点做归一化互相关（NCC，抗亮度/色彩偏差），
   相关性最高的摆位就是人物在整图里的真实位置，再换算成 left / top / height 百分比。
   粗搜在 160px 宽的工作图上跑（快），命中后逐级细化到 900px（准）。 */

function loadAuthImage(src) {
  return new Promise((resolve, reject) => {
    if (!src) return reject(new Error('缺少图片'));
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('图片加载失败'));
    im.src = src;
  });
}

/**
 * @returns {Promise<null | {left:number, top:number, height:number, corr:number}>}
 *   left / top / height 为 CSS 百分比（相对整图画布）；corr 为匹配置信度 0~1
 */
async function autoRegisterCut(bgSrc, cutSrc) {
  const [bg, cut] = await Promise.all([loadAuthImage(bgSrc), loadAuthImage(cutSrc)]);
  const bw0 = bg.naturalWidth | 0;
  const bh0 = bg.naturalHeight | 0;
  const cw0 = cut.naturalWidth | 0;
  const ch0 = cut.naturalHeight | 0;
  if (bw0 < 16 || bh0 < 16 || cw0 < 16 || ch0 < 16) return null;

  /* ---- 1. 抠像缩到 ≤900：不透明包围盒 + 人物内部采样点 ---- */
  const cs = Math.min(1, 900 / Math.max(cw0, ch0));
  const cw = Math.max(1, Math.round(cw0 * cs));
  const ch = Math.max(1, Math.round(ch0 * cs));
  const cc = document.createElement('canvas');
  cc.width = cw;
  cc.height = ch;
  const cx = cc.getContext('2d', { willReadFrequently: true });
  if (!cx) return null;
  cx.drawImage(cut, 0, 0, cw, ch);
  const cd = cx.getImageData(0, 0, cw, ch).data;

  let x0 = cw, y0 = ch, x1 = -1, y1 = -1, opaque = 0;
  for (let y = 0; y < ch; y++) {
    const row = y * cw * 4;
    for (let x = 0; x < cw; x++) {
      if (cd[row + x * 4 + 3] > 24) {
        opaque++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  if (bw < 8 || bh < 8) return null;                   // 全透明 / 没有人物
  if (opaque > cw * ch * 0.985) return null;           // 没有透明通道，不是抠像

  // 只取「3×3 邻域全不透明」的点：避开羽化描边，颜色才和整图一致
  const stepC = Math.max(1, Math.ceil(Math.max(bw, bh) / 64));
  const pts = [];
  for (let y = y0 + 1; y < y1; y += stepC) {
    for (let x = x0 + 1; x < x1; x += stepC) {
      const i = (y * cw + x) * 4;
      if (cd[i + 3] < 220) continue;
      let solid = true;
      for (let dy = -1; dy <= 1 && solid; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (cd[((y + dy) * cw + x + dx) * 4 + 3] < 200) { solid = false; break; }
        }
      }
      if (!solid) continue;
      pts.push([(x - x0) / bw, (y - y0) / bh, 0.299 * cd[i] + 0.587 * cd[i + 1] + 0.114 * cd[i + 2]]);
    }
  }
  if (pts.length < 24) return null;

  let sample = pts;
  if (pts.length > 260) {                              // 抽稀到约 260 个点，控制运算量
    sample = [];
    for (let k = 0; k < 260; k++) sample.push(pts[Math.floor((k * pts.length) / 260)]);
  }
  const n = sample.length;
  let tSum = 0, tSq = 0;
  for (let i = 0; i < n; i++) { const l = sample[i][2]; tSum += l; tSq += l * l; }
  const tVar = tSq - (tSum * tSum) / n;
  if (tVar < n * 20) return null;                      // 纯色块，没有纹理没法定位

  /* ---- 2. 整图亮度图（按需缩放，等比例） ---- */
  let work = { W: 0, H: 0, lum: null };
  const workAt = (W) => {
    if (work.W === W) return work;
    const H = Math.max(1, Math.round((W * bh0) / bw0));
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bg, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data;
    const lum = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) lum[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    work = { W, H, lum };
    return work;
  };

  const aspect = bw / bh;                              // 人物包围盒宽高比（像素比，各向同性缩放不变）
  // 在工作图上评估一个摆位（x/y/h 为工作图像素）：返回 NCC，-1 表示不可用
  // 人物允许越出画布（比如站在右下角、腿被裁到图外），越界的采样点直接不参与计算，但要保证至少 45% 可见
  const evalAt = (S, x, y, h) => {
    const w = h * aspect;
    let m = 0, st = 0, stSq = 0, sb = 0, sbSq = 0, stb = 0;
    for (let i = 0; i < n; i++) {
      const p = sample[i];
      const px = Math.floor(x + p[0] * w);
      const py = Math.floor(y + p[1] * h);
      if (px < 0 || py < 0 || px >= S.W || py >= S.H) continue;
      const t = p[2];
      const b = S.lum[py * S.W + px];
      m++;
      st += t;
      stSq += t * t;
      sb += b;
      sbSq += b * b;
      stb += t * b;
    }
    if (m < n * 0.45) return -1;
    const v1 = stSq - (st * st) / m;
    const v2 = sbSq - (sb * sb) / m;
    if (v1 < 1e-6 || v2 < 1e-6) return -1;
    return (stb - (st * sb) / m) / Math.sqrt(v1 * v2);
  };

  /* ---- 3. 粗搜：位置步长 2px，人物高度按 4% 递增，允许人物部分越出画布 ---- */
  let S = workAt(160);
  let best = { s: -2, x: 0, y: 0, h: 0 };
  const hStep = Math.max(1, S.H * 0.04);
  for (let h = Math.max(8, S.H * 0.15); h <= S.H * 1.15; h += hStep) {
    const w = h * aspect;
    if (w > S.W * 1.4) continue;
    for (let y = -h * 0.5; y <= S.H - h * 0.5; y += 2) {
      for (let x = -w * 0.5; x <= S.W - w * 0.5; x += 2) {
        const sc = evalAt(S, x, y, h);
        if (sc > best.s) best = { s: sc, x: x / S.W, y: y / S.H, h: h / S.H };
      }
    }
  }
  if (best.s < 0.25) return null;

  /* ---- 4. 逐级细化：400px → 900px → 1400px（位置 1px、高度 0.2% 一级） ---- */
  for (const [W, radPx, kRange, stepFrac] of [[400, 6, 6, 0.02], [900, 3, 6, 0.006], [1400, 2, 8, 0.002]]) {
    S = workAt(W);
    const cx = best.x * S.W;
    const cy = best.y * S.H;
    const chh = best.h * S.H;
    let next = best;
    for (let k = -kRange; k <= kRange; k++) {
      const h = chh * (1 + k * stepFrac);
      if (h <= 4 || h > S.H * 1.3) continue;
      for (let dy = -radPx; dy <= radPx; dy++) {
        for (let dx = -radPx; dx <= radPx; dx++) {
          const sc = evalAt(S, cx + dx, cy + dy, h);
          if (sc > next.s) next = { s: sc, x: (cx + dx) / S.W, y: (cy + dy) / S.H, h: h / S.H };
        }
      }
    }
    best = next;
  }
  if (best.s < 0.55) return null;

  /* ---- 5. 换算成 CSS 百分比：CSS 摆的是整张抠像，不是包围盒 ---- */
  const bgAspect = bw0 / bh0;
  const bboxH = best.h;                                // 包围盒高 / 整图高
  const bboxW = (bboxH * aspect) / bgAspect;           // 包围盒宽 / 整图宽
  const cutH = bboxH * (ch / bh);                      // 整张抠像高 / 整图高
  const cutW = bboxW * (cw / bw);                      // 整张抠像宽 / 整图宽
  const left = best.x - (x0 / cw) * cutW;
  const top = best.y - (y0 / ch) * cutH;
  return { left: left * 100, top: top * 100, height: cutH * 100, corr: best.s };
}

function openPackForm(item = null) {
  const editing = !!item;
  const state = {
    bg: item?.bg || '',
    cut: item?.cut || '',
    ratio: Number(item?.ratio) || 1.7778,
    bgRatio: Number(item?.ratio) || 1.7778,
  };

  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML = `
    <div class="modal" style="max-width:820px">
      <div class="modal-title">${editing ? '编辑背景包' : '新增背景包'}</div>
      <div class="modal-sub">整图里的人物会被人物层盖住，hover 时只放大不位移，所以不会露出两个人</div>
      <div class="bpf-grid">
        <div class="bpf-left">
          <div id="bpf-prev" class="bpf-live"></div>
          <div class="bpf-hint">
            <b>怎么对齐（两种都行）</b>
            <span><b>① 同画布</b>：抠像从整图同一张画布导出（隐藏背景层存透明 PNG），尺寸与整图一致。
              两张都传完会<b>自动识别并归位</b>（left 0 / top 0 / height 100），也可以点下面的按钮手动对齐。<br>
              <b>② 紧裁人物</b>：抠像只裁了人物那一块，两张都传完会自动比对整图把人物摆到真实位置；
              认不准时在预览里<b>直接拖动人物</b>微调，height 用输入框调大小。</span>
          </div>
        </div>
        <div class="bpf-right stack gap-12">
          <div class="row gap-12">
            <div class="field" style="flex:1">
              <label class="label">名称</label>
              <input class="input" data-f="label" maxlength="20" value="${escapeHtml(item?.label || '')}" placeholder="例如：霓虹酒店">
            </div>
            <div class="field" style="flex:1">
              <label class="label">主色</label>
              <input class="input" type="color" data-f="accent" value="${escapeHtml(item?.accent || '#7c5cff')}" style="padding:4px;height:36px">
            </div>
          </div>
          <div class="field">
            <label class="label">一句话说明</label>
            <input class="input" data-f="hint" maxlength="100" value="${escapeHtml(item?.desc || '')}" placeholder="选它的时候给站长一点提示">
          </div>
          <div class="field">
            <label class="label">整图（必填）</label>
            <div class="bpf-upload">
              <input type="file" accept="image/png,image/jpeg,image/webp" data-file="bg" hidden>
              <button type="button" class="btn btn-ghost btn-sm" data-pick="bg">选择整图</button>
              <span class="bpf-file" data-file-name="bg">${item?.bg ? '已上传' : '未上传'}</span>
            </div>
            <div class="field-hint">建议 16:9 横图，1600px 宽以内；人物原本就画在这张图上</div>
          </div>
          <div class="field">
            <label class="label">人物抠像（可选）</label>
            <div class="bpf-upload">
              <input type="file" accept="image/png,image/webp" data-file="cut" hidden>
              <button type="button" class="btn btn-ghost btn-sm" data-pick="cut">选择人物图</button>
              <button type="button" class="btn btn-ghost btn-sm" data-clear="cut">清除</button>
              <span class="bpf-file" data-file-name="cut">${item?.cut ? '已上传' : '无（纯背景卡片）'}</span>
            </div>
            <div class="field-hint">透明底 PNG / WEBP；与整图里的人物姿势一致，才能被完整盖住</div>
          </div>
          <div class="row gap-12">
            <div class="field" style="flex:1"><label class="label">left %</label><input class="input mono" type="number" step="0.1" data-f="left" value="${item?.left ?? 50}" aria-label="人物水平位置 left 百分比"></div>
            <div class="field" style="flex:1"><label class="label">top %</label><input class="input mono" type="number" step="0.1" data-f="top" value="${item?.top ?? 0}" aria-label="人物垂直位置 top 百分比"></div>
            <div class="field" style="flex:1"><label class="label">height %</label><input class="input mono" type="number" step="0.1" data-f="height" value="${item?.height ?? 100}" aria-label="人物缩放高度百分比"></div>
          </div>
          <div class="row gap-8 wrap" style="align-items:center;margin-top:-2px">
            <button type="button" class="btn btn-primary btn-sm" data-align="auto">自动对齐人物</button>
            <button type="button" class="btn btn-ghost btn-sm" data-align="same">按同画布对齐（0 / 0 / 100）</button>
            <span class="field-hint" style="flex:1;margin:0">自动对齐不准时，在左侧预览里直接拖；滚轮不改尺寸，用 height 输入框</span>
          </div>
          <div class="row gap-12">
            <div class="field" style="flex:1"><label class="label">缩放原点</label><input class="input mono" data-f="origin" value="${escapeHtml(item?.origin || '50% 60%')}" placeholder="50% 60%"></div>
            <div class="field" style="flex:1"><label class="label">舞台下移 %</label><input class="input mono" type="number" step="0.1" data-f="stageTop" value="${item?.stageTop ?? 0}"></div>
          </div>
          <div class="row gap-12">
            <div class="field" style="flex:1"><label class="label">排序</label><input class="input mono" type="number" step="1" data-f="sort" value="${item?.sort ?? 0}"></div>
          </div>
        </div>
      </div>
      <div class="modal-actions modal-actions-form">
        <button class="btn btn-ghost" data-x>取消</button>
        <button class="btn btn-primary" data-ok>保存</button>
      </div>
    </div>`;
  document.body.appendChild(mask);

  const read = () => {
    const g = (k, d = '') => String(mask.querySelector(`[data-f="${k}"]`)?.value ?? d).trim();
    return {
      label: g('label'),
      hint: g('hint'),
      accent: g('accent', '#7c5cff'),
      bg: state.bg,
      cut: state.cut,
      ratio: state.ratio,
      left: g('left', '50') || '50',
      top: g('top', '0') || '0',
      height: g('height', '100') || '100',
      origin: g('origin', '50% 60%') || '50% 60%',
      stageTop: g('stageTop', '0') || '0',
      sort: g('sort', '0') || '0',
    };
  };

  const paint = () => {
    const v = read();
    const host = mask.querySelector('#bpf-prev');
    if (!host) return;
    host.innerHTML = packPreviewHTML({
      bg: state.bg,
      cut: state.cut,
      ratio: state.ratio,
      left: v.left,
      top: v.top,
      height: v.height,
      origin: v.origin,
      stageTop: v.stageTop,
    }, 'bpf-prev-live');
    if (!state.bg) {
      host.innerHTML = `<span class="bpf-empty">先选一张整图</span>`;
    }
  };

  mask.querySelectorAll('[data-f]').forEach((el) => {
    el.addEventListener('input', paint);
    el.addEventListener('change', paint);
  });

  /* 预览里拖动人物：紧裁的抠像靠这个对齐，比手填两个百分比快得多 */
  const setF = (k, v) => {
    const el = mask.querySelector(`[data-f="${k}"]`);
    if (el) el.value = Number(v).toFixed(1);
  };
  let drag = null;
  const host = mask.querySelector('#bpf-prev');
  host?.addEventListener('pointerdown', (e) => {
    const stage = host.querySelector('.bpf-stage');
    const img = stage?.querySelector('.bpf-cut');
    if (!stage || !img || !state.cut) return;
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const v = read();
    drag = {
      img, x: e.clientX, y: e.clientY,
      left: Number(v.left) || 0, top: Number(v.top) || 0,
      w: r.width, h: r.height,
    };
    host.style.cursor = 'grabbing';
    try { img.setPointerCapture(e.pointerId); } catch (_) { /* 老浏览器忽略 */ }
    e.preventDefault();
  });
  host?.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const left = drag.left + ((e.clientX - drag.x) / drag.w) * 100;
    const top = drag.top + ((e.clientY - drag.y) / drag.h) * 100;
    setF('left', left);
    setF('top', top);
    // 拖动过程只挪 DOM，不重绘整块预览（重绘会打断 pointer capture）
    drag.img.style.left = left.toFixed(2) + '%';
    drag.img.style.top = top.toFixed(2) + '%';
  });
  const endDrag = () => { drag = null; if (host) host.style.cursor = ''; };
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => host?.addEventListener(t, endDrag));

  /* 自动对齐总入口：
     ① 两张图同画布（宽高比一致）→ 直接 0 / 0 / 100，像素级精确；
     ② 否则跑模板匹配（autoRegisterCut），把紧裁的人物也自动摆到整图里的真实位置。 */
  const probeRatio = (src) => new Promise((resolve) => {
    if (!src) return resolve(0);
    const im = new Image();
    im.onload = () => resolve(im.naturalWidth && im.naturalHeight ? im.naturalWidth / im.naturalHeight : 0);
    im.onerror = () => resolve(0);
    im.src = src;
  });
  const isUntouched = (v) => Math.abs(Number(v.left) - 50) < 0.01
    && Math.abs(Number(v.top)) < 0.01
    && Math.abs(Number(v.height) - 100) < 0.01;

  const autoSame = async (tip = false) => {
    if (!state.bg || !state.cut) return false;
    const [rb, rc] = await Promise.all([probeRatio(state.bg), probeRatio(state.cut)]);
    if (!rb || !rc || Math.abs(rb - rc) / rb > 0.01) return false;
    if (!isUntouched(read())) return false;
    setF('left', 0); setF('top', 0); setF('height', 100);
    paint();
    if (tip) toast('抠像与整图同画布，已自动对齐（left 0 / top 0 / height 100）', 'success', 4500);
    return true;
  };

  let matching = false;
  const runRegister = async ({ force = false, tip = true } = {}) => {
    if (!state.bg || !state.cut || matching) return false;
    if (await autoSame(tip)) return true;
    if (!force && !isUntouched(read())) return false;
    matching = true;
    if (tip) toast('正在比对整图，自动定位人物…', 'info', 1800);
    let r = null;
    try {
      r = await autoRegisterCut(state.bg, state.cut);
    } catch (_) { r = null; }
    matching = false;
    if (!mask.isConnected) return false;   // 比对期间弹窗被关了，别再动表单
    if (!r) {
      if (tip) toast('没能自动认出人物位置，请在预览里手动拖一下', 'error', 4200);
      return false;
    }
    setF('left', r.left);
    setF('top', r.top);
    setF('height', r.height);
    paint();
    if (tip) toast(`已自动对齐人物（吻合度 ${Math.round(r.corr * 100)}%），不满意可拖动微调`, 'success', 4200);
    return true;
  };

  // 同画布抠像：left 0 / top 0 / height 100 就必然与原图人物重合
  mask.querySelector('[data-align="same"]')?.addEventListener('click', () => {
    setF('left', 0); setF('top', 0); setF('height', 100);
    paint();
    toast('已按同画布对齐（0 / 0 / 100）', 'success');
  });

  // 自动对齐人物（同画布直接归位；紧裁人物走模板匹配）
  mask.querySelector('[data-align="auto"]')?.addEventListener('click', () => {
    if (!state.bg || !state.cut) return toast('先上传整图和人物抠像', 'error');
    runRegister({ force: true, tip: true });
  });

  mask.querySelectorAll('[data-pick]').forEach((btn) => btn.addEventListener('click', () => {
    mask.querySelector(`[data-file="${btn.dataset.pick}"]`)?.click();
  }));

  mask.querySelectorAll('[data-file]').forEach((input) => input.addEventListener('change', async () => {
    const kind = input.dataset.file;
    const file = input.files && input.files[0];
    if (!file) return;
    const nameEl = mask.querySelector(`[data-file-name="${kind}"]`);
    if (nameEl) nameEl.textContent = '上传中…';
    try {
      const r = await uploadPackImage(file);
      if (kind === 'bg') {
        state.bg = r.url;
        state.ratio = Number(r.ratio) || state.ratio;
        state.bgRatio = state.ratio;
      } else {
        state.cut = r.url;
      }
      if (nameEl) nameEl.textContent = '已上传';
      paint();
      // 两张图都齐了就自动对齐一次（同画布直接归位，紧裁人物走模板匹配）
      runRegister({ force: false, tip: true });
    } catch (e) {
      if (nameEl) nameEl.textContent = '上传失败';
      toast(e.message, 'error');
    }
    input.value = '';
  }));

  mask.querySelector('[data-clear="cut"]')?.addEventListener('click', () => {
    state.cut = '';
    const nameEl = mask.querySelector('[data-file-name="cut"]');
    if (nameEl) nameEl.textContent = '无（纯背景卡片）';
    paint();
  });

  const close = () => mask.remove();
  mask.querySelector('[data-x]').onclick = close;
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });

  const okBtn = mask.querySelector('[data-ok]');
  okBtn.onclick = async () => {
    const body = read();
    if (!body.label) return toast('请填写名称', 'error');
    if (!body.bg) return toast('请先上传整图', 'error');
    okBtn.disabled = true;
    try {
      if (editing) await patch(`/api/admin/backgrounds/${item.id}`, body);
      else await post('/api/admin/backgrounds', body);
      toast(editing ? '背景包已更新' : '背景包已创建', 'success');
      close();
      await refreshBackgrounds();
      if (assetsPane) renderPacks(assetsPane);
    } catch (e) {
      okBtn.disabled = false;
      toast(e.message, 'error');
    }
  };

  paint();
  runRegister({ force: false, tip: false });   // 打开已有包时校一次：位置还是默认值的会当场自动对齐
  setTimeout(() => mask.querySelector('[data-f="label"]')?.focus(), 30);
}

/* ---------------- 公告 ---------------- */
async function renderAnnouncements() {
  const d = await get('/api/admin/announcements');
  main.innerHTML = `
    <div class="admin-head">
      <div><h2 class="admin-title">公告管理</h2><div class="admin-sub">首页与站内展示的公告</div></div>
      <button class="btn btn-primary btn-sm" id="add-ann">发布公告</button>
    </div>
    ${d.items.length ? `<div class="stack gap-12">${d.items.map((a) => `
      <div class="admin-section">
        <div class="row between gap-12" style="align-items:flex-start">
          <div style="min-width:0">
            <div class="row gap-8 wrap" style="margin-bottom:6px">
              <span class="tag ${a.level === 'success' ? 'tag-green' : a.level === 'warning' ? 'tag-amber' : 'tag-cyan'}">${a.level === 'success' ? '成功' : a.level === 'warning' ? '警告' : '通知'}</span>
              ${a.active ? '<span class="tag tag-green">生效中</span>' : '<span class="tag tag-gray">已停用</span>'}
              <span class="text-3" style="font-size:11px">${fmtDate(a.created_at, true)}</span>
            </div>
            <div style="font-weight:640;font-size:14px">${escapeHtml(a.title)}</div>
            <div class="text-3" style="font-size:12.5px;margin-top:4px;line-height:1.7">${escapeHtml(a.content)}</div>
          </div>
          <div class="row gap-6" style="flex:none">
            <button class="mini-btn" data-aedit="${a.id}">编辑</button>
            <button class="mini-btn" data-toggle="${a.id}" data-v="${a.active ? 0 : 1}">${a.active ? '停用' : '启用'}</button>
            <button class="mini-btn danger" data-adel="${a.id}">删除</button>
          </div>
        </div>
      </div>`).join('')}</div>` : `<div class="empty"><div class="empty-ico">${icon('megaphone', 22)}</div><div class="empty-title">暂无公告</div></div>`}`;

  const openAnnouncementForm = (item = null) => {
    const levelOpts = [
      ['info', '通知（默认，蓝色标签）'],
      ['success', '成功 / 喜讯（绿色标签）'],
      ['warning', '警告 / 重要（橙色标签）'],
    ].map(([v, label]) => `<option value="${v}" ${(item?.level || 'info') === v ? 'selected' : ''}>${label}</option>`).join('');
    openFormModal({
      title: item ? '编辑公告' : '发布公告',
      subtitle: item ? `创建于 ${fmtDate(item.created_at, true)} · 修改保存后立即生效` : '发布后首页与公告栏立即展示，可随时编辑、停用或删除',
      wide: true,
      maxWidth: 660,
      fields: [
        { name: 'title', label: '标题', default: item?.title || '', placeholder: '例如：站点维护通知' },
        { name: 'level', label: '级别', type: 'select', options: levelOpts, default: item?.level || 'info' },
        { name: 'content', label: '内容', type: 'textarea', rows: 5, default: item?.content || '', placeholder: '公告正文，最多 1000 字' },
      ],
      onSubmit: async (v) => {
        if (!String(v.title || '').trim()) throw new Error('请填写公告标题');
        if (!String(v.content || '').trim()) throw new Error('请填写公告内容');
        const body = { title: v.title, level: v.level, content: v.content };
        if (item) await patch(`/api/admin/announcements/${item.id}`, body);
        else await post('/api/admin/announcements', body);
        toast(item ? '公告已更新' : '公告已发布', 'success');
        renderAnnouncements();
      },
    });
  };

  document.querySelectorAll('[data-aedit]').forEach((b) => b.addEventListener('click', () => {
    const item = d.items.find((x) => String(x.id) === b.dataset.aedit);
    if (item) openAnnouncementForm(item);
  }));
  document.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', async () => {
    try { await patch(`/api/admin/announcements/${b.dataset.toggle}`, { active: b.dataset.v === '1' }); toast('已更新', 'success'); renderAnnouncements(); }
    catch (e) { toast(e.message, 'error'); }
  }));
  document.querySelectorAll('[data-adel]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '删除公告', message: '删除后不可恢复。', confirmText: '删除', danger: true });
    if (!ok) return;
    try { await del(`/api/admin/announcements/${b.dataset.adel}`); toast('已删除', 'success'); renderAnnouncements(); }
    catch (e) { toast(e.message, 'error'); }
  }));

  $('#add-ann')?.addEventListener('click', () => openAnnouncementForm());
}

/* ---------------- 独立页面（二级域名） ---------------- */
let pagesState = { page: 1, q: '', status: '' };

async function renderPages() {
  if (!isAdmin) {
    main.innerHTML = `<div class="empty" style="margin-top:40px"><div class="empty-ico">${icon('lock', 22)}</div><div class="empty-title">仅管理员可管理页面</div></div>`;
    return;
  }
  const cfg = await get('/api/admin/pages/config');
  const params = new URLSearchParams({ page: pagesState.page, pageSize: 20 });
  if (pagesState.q) params.set('q', pagesState.q);
  if (pagesState.status) params.set('status', pagesState.status);
  const d = await get('/api/admin/pages?' + params.toString());

  main.innerHTML = `
    <div class="admin-head">
      <div><h2 class="admin-title">页面管理</h2><div class="admin-sub">创建独立页面，绑定二级域名（xxx.${escapeHtml(cfg.rootDomain)}）</div></div>
      <button class="btn btn-primary btn-sm" id="page-new">+ 新建页面</button>
    </div>

    <div class="admin-section" style="margin-bottom:16px">
      <h3 class="admin-card-title"><span class="bar"></span>主域名设置</h3>
      <div class="row gap-8 wrap" style="align-items:flex-end">
        <div class="field" style="flex:1;min-width:220px">
          <label class="label">主域名（不带 https:// 与 www）</label>
          <input class="input" id="root-domain" value="${escapeHtml(cfg.rootDomain)}" placeholder="例如 gtamod.com" aria-label="主域名（不带 https:// 与 www）">
        </div>
        <button class="btn btn-soft btn-sm" id="root-save" style="margin-bottom:2px">保存域名</button>
      </div>
      <div class="text-3" style="font-size:11.5px;margin-top:8px">
        ${cfg.configured
          ? '页面地址格式：<code>' + escapeHtml(cfg.rootDomain) + '</code> 的子域名。需在 DNS 添加泛解析 <code>*.' + escapeHtml(cfg.rootDomain) + '</code> 指向服务器，并把所有子域名的请求交给 <code>page.php</code> 处理（配置见「说明.txt」）。'
          : `${icon('alert', 13)} 请先填写主域名，否则页面地址无法正确生成。`}
      </div>
    </div>

    <div class="admin-section">
      <div class="row between gap-12 wrap" style="margin-bottom:12px">
        <div class="row gap-8 wrap admin-inline-filter">
          <input class="input" id="page-q" placeholder="搜索标题 / 子域名" aria-label="搜索页面标题或子域名" value="${escapeHtml(pagesState.q)}" style="width:200px">
          <select class="input" id="page-status" aria-label="按页面状态筛选" style="width:130px">
            <option value="">全部状态</option>
            <option value="published" ${pagesState.status === 'published' ? 'selected' : ''}>已发布</option>
            <option value="draft" ${pagesState.status === 'draft' ? 'selected' : ''}>草稿/下线</option>
          </select>
          <button class="btn btn-ghost btn-sm" id="page-filter">筛选</button>
        </div>
        <div class="text-3" style="font-size:12px">共 ${d.total} 个页面</div>
      </div>
      ${d.items.length ? `
      <div class="table-wrap" style="border:none">
        <table class="table">
          <thead><tr><th>页面</th><th>访问地址</th><th>状态</th><th>浏览</th><th style="text-align:right">操作</th></tr></thead>
          <tbody>${d.items.map((pg) => `<tr>
            <td>
              <div class="row gap-6">${pg.pinned ? `<span title="置顶">${icon('pin', 12)}</span>` : ''}<strong>${escapeHtml(pg.title)}</strong></div>
              ${pg.summary ? `<div class="text-3" style="font-size:11px">${escapeHtml(pg.summary.slice(0, 50))}</div>` : ''}
            </td>
            <td><a class="mono" href="${escapeHtml(pg.url)}" target="_blank" rel="noopener" style="font-size:11.5px;color:var(--brand)">${escapeHtml(pg.slug)}.${escapeHtml(cfg.rootDomain)} ↗</a></td>
            <td>
              <span class="tag ${pg.status === 'published' ? 'tag-green' : 'tag-gray'}">${pg.status === 'published' ? '已发布' : '草稿'}</span>
              ${pg.has_password ? `<span class="tag tag-amber" style="margin-left:4px">${icon('lock', 12)}</span>` : ''}
            </td>
            <td class="mono text-3">${pg.view_count}</td>
            <td style="text-align:right;white-space:nowrap">
              <button class="mini-btn" data-pedit="${pg.id}">编辑</button>
              <button class="mini-btn" data-ptoggle="${pg.id}">${pg.status === 'published' ? '下线' : '发布'}</button>
              <button class="mini-btn danger" data-pdel="${pg.id}" data-t="${escapeHtml(pg.title)}">删除</button>
            </td>
          </tr>`).join('')}</tbody>
        </table>
      </div>
      <div class="pagination" id="page-pager"></div>
      ` : `<div class="empty" style="padding:40px"><div class="empty-ico">${icon('globe', 22)}</div><div class="empty-title">还没有独立页面</div><div>点右上角「新建页面」创建第一个二级域名页面</div></div>`}
    </div>`;

  if (d.items.length) renderPager(d, $('#page-pager'), (p) => { pagesState.page = p; renderPages(); });

  // 搜索与筛选
  $('#page-filter')?.addEventListener('click', () => {
    pagesState.q = $('#page-q').value.trim();
    pagesState.status = $('#page-status').value;
    pagesState.page = 1;
    renderPages();
  });
  $('#page-q')?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') $('#page-filter').click(); });

  // 主域名保存
  $('#root-save')?.addEventListener('click', async () => {
    const v = $('#root-domain').value.trim();
    try {
      await post('/api/admin/pages/config', { rootDomain: v });
      toast('主域名已保存', 'success');
      renderPages();
    } catch (e) { toast(e.message, 'error'); }
  });

  $('#page-new')?.addEventListener('click', () => openPageEditor(null));
  document.querySelectorAll('[data-pedit]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const d = await get('/api/admin/pages/' + b.dataset.pedit);
      openPageEditor(d.page);
    } catch (e) { toast(e.message, 'error'); }
  }));
  document.querySelectorAll('[data-ptoggle]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const r = await post('/api/admin/pages/' + b.dataset.ptoggle + '/toggle', {});
      toast(r.status === 'published' ? '已发布' : '已下线', 'success');
      renderPages();
    } catch (e) { toast(e.message, 'error'); }
  }));
  document.querySelectorAll('[data-pdel]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '删除页面', message: `确定删除「${b.dataset.t}」吗？此操作不可恢复。`, confirmText: '删除', danger: true });
    if (!ok) return;
    try { await del('/api/admin/pages/' + b.dataset.pdel); toast('已删除', 'success'); renderPages(); }
    catch (e) { toast(e.message, 'error'); }
  }));
}

/** 页面编辑器（新建 / 编辑） */
function openPageEditor(pg) {
  const isNew = !pg;
  const p = pg || { title: '', slug: '', summary: '', content: '', content_format: 'markdown', custom_css: '', seo_title: '', seo_description: '', seo_keywords: '', status: 'draft', pinned: 0, has_password: 0 };
  const authorSel = p.author || (p.author_id ? { id: Number(p.author_id), username: `用户 #${p.author_id}` } : { id: me.id, username: me.username });
  let contentFormat = (p.content_format || 'markdown') === 'html' ? 'html' : 'markdown';
  main.innerHTML = `
    <div class="admin-head">
      <div><h2 class="admin-title">${isNew ? '新建页面' : '编辑页面 · ' + escapeHtml(p.title)}</h2>
        <div class="admin-sub">${isNew ? '创建一个绑定二级域名的独立页面' : escapeHtml(p.url || '')}</div></div>
      <button class="btn btn-ghost btn-sm" id="page-back">← 返回列表</button>
    </div>
    <form id="page-form" class="stack gap-16">
      <div class="admin-section">
        <h3 class="admin-card-title"><span class="bar"></span>基本信息</h3>
        <div class="form-grid-2">
          <div class="field"><label class="label">页面标题 *</label><input class="input" name="title" value="${escapeHtml(p.title)}" placeholder="例如：帮助中心" required></div>
          <div class="field">
            <label class="label">子域名标识 * <span class="text-3" style="font-weight:400">（小写字母/数字/连字符）</span></label>
            <input class="input mono" name="slug" value="${escapeHtml(p.slug)}" placeholder="例如：help" required>
            <div class="text-3" style="font-size:11px;margin-top:4px">访问地址：<span id="slug-preview">${escapeHtml(p.slug || 'xxx')}.${escapeHtml(pagesState.lastRoot || '')}</span></div>
          </div>
        </div>
        <div class="field" style="margin-top:14px"><label class="label">摘要 / 简介</label><input class="input" name="summary" value="${escapeHtml(p.summary || '')}" placeholder="一句话介绍这个页面"></div>
      </div>

      <div class="admin-section">
        <div class="row between gap-12 wrap" style="margin-bottom:10px">
          <h3 class="admin-card-title" style="margin:0"><span class="bar"></span><span id="content-title">正文内容（${contentFormat === 'html' ? 'HTML' : 'Markdown'}）</span></h3>
          <div class="row gap-6 wrap">
            <div class="format-switch" role="group" aria-label="内容格式">
              <button type="button" data-format="markdown" class="${contentFormat === 'markdown' ? 'active' : ''}">Markdown</button>
              <button type="button" data-format="html" class="${contentFormat === 'html' ? 'active' : ''}">HTML</button>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="md-preview-toggle">预览</button>
          </div>
        </div>
        <div class="text-3" id="format-hint" style="font-size:11px;margin:-2px 0 10px">${contentFormat === 'html' ? 'HTML 将原样输出，可粘贴完整 HTML 文档或片段；仅粘贴可信内容。' : '用 Markdown 编写正文，支持标题、列表、代码块、表格等。'}</div>
        <div class="md-editor">
          <div class="editor-bar" id="md-toolbar" style="${contentFormat === 'html' ? 'display:none' : ''}">
            ${mdToolbarHtml({ idPrefix: 'page', withPreview: false })}
            <button type="button" id="md-preview-btn" class="md-preview-btn" title="切换预览"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg><span>预览</span></button>
          </div>
          <textarea name="content" id="page-content-input" class="md-input" rows="14" aria-labelledby="content-title" aria-describedby="format-hint" placeholder="${contentFormat === 'html' ? '粘贴 HTML 代码，支持完整文档（含 head/body）或 HTML 片段…' : '用 Markdown 编写页面正文，支持标题、列表、代码块、表格等…'}">${escapeHtml(p.content || '')}</textarea>
          <div class="md-preview md-body" id="md-preview" style="display:none;padding:16px;min-height:240px"></div>
          <iframe id="html-preview" title="HTML 预览" sandbox="allow-scripts" style="display:none;width:100%;height:420px;border:0;background:#fff"></iframe>
        </div>
      </div>

      <div class="admin-section">
        <h3 class="admin-card-title"><span class="bar"></span>SEO 设置 <span class="text-3" style="font-weight:400;font-size:11px">（留空则使用标题与摘要）</span></h3>
        <div class="field"><label class="label">SEO 标题</label><input class="input" name="seo_title" value="${escapeHtml(p.seo_title || '')}" placeholder="浏览器标签与搜索结果标题"></div>
        <div class="field" style="margin-top:12px"><label class="label">SEO 描述</label><input class="input" name="seo_description" value="${escapeHtml(p.seo_description || '')}" placeholder="搜索结果摘要，建议 60-120 字"></div>
        <div class="field" style="margin-top:12px"><label class="label">SEO 关键词</label><input class="input" name="seo_keywords" value="${escapeHtml(p.seo_keywords || '')}" placeholder="多个关键词用逗号分隔"></div>
      </div>

      <div class="admin-section">
        <h3 class="admin-card-title"><span class="bar"></span>自定义样式 <span class="text-3" style="font-weight:400;font-size:11px">（只作用于本页面的 CSS）</span></h3>
        <textarea name="custom_css" class="textarea mono" rows="5" aria-label="自定义 CSS（只作用于本页面）" placeholder="例如：h1 { color: #fff; }">${escapeHtml(p.custom_css || '')}</textarea>
      </div>

      <div class="admin-section">
        <h3 class="admin-card-title"><span class="bar"></span>发布控制</h3>
        <div class="form-grid-2">
          <div class="field">
            <label class="label">状态</label>
            <select class="input" name="status">
              <option value="draft" ${p.status !== 'published' ? 'selected' : ''}>草稿 / 下线（访客无法访问）</option>
              <option value="published" ${p.status === 'published' ? 'selected' : ''}>已发布（立即可访问）</option>
            </select>
          </div>
          <div class="field">
            <label class="label">访问密码 <span class="text-3" style="font-weight:400">${p.has_password && !isNew ? '（当前已设密码，留空保持不变）' : ''}</span></label>
            <input class="input" name="password" type="text" placeholder="${p.has_password && !isNew ? '留空保持不变' : '留空则不设密码'}">
            ${p.has_password && !isNew ? `<label class="row gap-6" style="font-size:12px;margin-top:6px"><input type="checkbox" name="clear_password" value="1"> 清除密码</label>` : ''}
          </div>
        </div>
        <div class="form-grid-2" style="margin-top:12px">
          <div class="field">
            <label class="label">页面作者</label>
            ${userPickerField('authorId', authorSel)}
            <div class="text-3" style="font-size:11px;margin-top:4px">默认创建者；可搜索更换</div>
          </div>
          <div class="field">
            <label class="label">浏览量 <span class="text-3" style="font-weight:400">（可校准）</span></label>
            <input class="input" name="view_count" type="number" min="0" step="1" value="${Number(p.view_count) || 0}">
          </div>
        </div>
        <label class="row gap-6" style="font-size:13px;margin-top:12px"><input type="checkbox" name="pinned" value="1" ${p.pinned ? 'checked' : ''}> 置顶（列表中优先显示）</label>
      </div>

      <div class="row gap-10" style="justify-content:flex-end">
        <button type="button" class="btn btn-ghost" id="page-cancel">取消</button>
        <button type="submit" class="btn btn-primary" id="page-save">${isNew ? '创建页面' : '保存修改'}</button>
      </div>
    </form>`;

  mountUserPicker(main);

  // 记录主域名供预览
  get('/api/admin/pages/config').then((c) => { pagesState.lastRoot = c.rootDomain; $('#slug-preview').textContent = ($('[name=slug]').value || 'xxx') + '.' + c.rootDomain; }).catch(() => {});
  $('[name=slug]')?.addEventListener('input', (e) => {
    const v = e.target.value.toLowerCase().replace(/[^a-z0-9\-]/g, '');
    e.target.value = v;
    $('#slug-preview').textContent = (v || 'xxx') + '.' + (pagesState.lastRoot || '');
  });

  $('#page-back')?.addEventListener('click', renderPages);
  $('#page-cancel')?.addEventListener('click', renderPages);

  // Markdown 工具栏：统一由 md-editor 模块接管按钮插入 / 图片上传 / @ 提及；
  // 预览切换与 HTML 格式切换保留本页原有逻辑（HTML 分支不走 Markdown 预览）
  const ta = $('[name=content]');
  let pageMdEditor = null;
  const isPreviewing = () => ta.style.display === 'none';
  const renderPreview = () => {
    if (contentFormat === 'html') {
      const frame = $('#html-preview');
      const raw = ta.value;
      const isFull = /<!DOCTYPE\s+html|<html[\s>]/i.test(raw);
      frame.srcdoc = isFull ? raw : '<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;padding:18px;font:14px/1.7 system-ui;background:#fff;color:#111}img{max-width:100%}</style></head><body>' + (raw || '<span style="color:#999">（空内容）</span>') + '</body></html>';
      $('#md-preview').style.display = 'none';
      frame.style.display = 'block';
    } else {
      $('#md-preview').innerHTML = md(ta.value) || '<span class="text-3">（空内容）</span>';
      $('#md-preview').style.display = 'block';
      $('#html-preview').style.display = 'none';
    }
  };
  const togglePreview = () => {
    const showing = isPreviewing();
    ta.style.display = showing ? 'block' : 'none';
    if (showing) {
      $('#md-preview').style.display = 'none';
      $('#html-preview').style.display = 'none';
    } else {
      renderPreview();
    }
    $('#md-preview-toggle').textContent = showing ? '预览' : '编辑';
    const btn = $('#md-preview-btn');
    btn.innerHTML = showing
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg><span>预览</span>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m4 20 4-1L19 8l-3-3L5 16z"/><path d="M14 6l3 3"/></svg><span>编辑</span>';
  };
  $('#md-preview-toggle')?.addEventListener('click', togglePreview);
  $('#md-preview-btn')?.addEventListener('click', togglePreview);

  // Markdown / HTML 格式切换
  main.querySelectorAll('[data-format]').forEach((b) => b.addEventListener('click', () => {
    contentFormat = b.dataset.format === 'html' ? 'html' : 'markdown';
    main.querySelectorAll('[data-format]').forEach((x) => x.classList.toggle('active', x.dataset.format === contentFormat));
    const htmlMode = contentFormat === 'html';
    $('#md-toolbar').style.display = htmlMode ? 'none' : '';
    $('#content-title').textContent = htmlMode ? '正文内容（HTML）' : '正文内容（Markdown）';
    $('#format-hint').textContent = htmlMode
      ? 'HTML 将原样输出，可粘贴完整 HTML 文档或片段；仅粘贴可信内容。'
      : '用 Markdown 编写正文，支持标题、列表、代码块、表格等。';
    ta.placeholder = htmlMode
      ? '粘贴 HTML 代码，支持完整文档（含 head/body）或 HTML 片段…'
      : '用 Markdown 编写页面正文，支持标题、列表、代码块、表格等…';
    if (isPreviewing()) renderPreview();
  }));

  pageMdEditor = mountMdEditor({
    root: main,
    toolbar: $('#md-toolbar'),
    textarea: ta,
    preview: $('#md-preview'),
    draftKey: 'nebula.draft.pagecontent.' + (isNew ? 'new' : p.id),
    onChange: () => { if (isPreviewing()) renderPreview(); },
    onSave: () => $('#page-form')?.requestSubmit(),
  });

  $('#page-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const vals = {};
    ['title','slug','summary','content','custom_css','seo_title','seo_description','seo_keywords','status','password'].forEach((k) => {
      const el = f.elements[k];
      if (el) vals[k] = el.value.trim();
    });
    vals.content_format = contentFormat;
    vals.pinned = f.elements.pinned.checked ? '1' : '0';
    if (f.elements.clear_password) vals.clear_password = f.elements.clear_password.checked ? '1' : '0';
    const authorIdVal = main.querySelector('.user-picker [data-user-id]')?.value;
    if (authorIdVal) vals.authorId = authorIdVal;
    if (f.elements.view_count) vals.viewCount = f.elements.view_count.value;
    const btn = $('#page-save');
    btn.disabled = true; btn.textContent = '保存中…';
    try {
      if (isNew) await post('/api/admin/pages', vals);
      else await patch('/api/admin/pages/' + p.id, vals);
      toast(isNew ? '页面已创建' : '已保存', 'success');
      renderPages();
    } catch (e) {
      toast(e.message, 'error');
      btn.disabled = false; btn.textContent = isNew ? '创建页面' : '保存修改';
    }
  });
}

/* ============================================================
   回复与评论管理 / 私信管理 / 上传文件管理
   ============================================================ */

const AM_STATUS_MAP = {
  visible: ['tag-green', '正常'],
  hidden: ['tag-amber', '已隐藏'],
  deleted: ['tag-red', '已删除'],
};
function amStatusTag(status) {
  const [cls, txt] = AM_STATUS_MAP[status] || ['tag-gray', status || '—'];
  return `<span class="tag ${cls}">${txt}</span>`;
}
function amUserChip(author) {
  if (!author) return '<span class="text-3">—</span>';
  const name = author.username || '已注销';
  return `<span class="am-user">${avatarHtml({ username: name, avatar: author.avatar || null }, 'sm')}<span>${escapeHtml(name)}</span></span>`;
}
function amImgsHtml(images, alt = '图片') {
  if (!Array.isArray(images) || !images.length) return '';
  return `<span class="am-imgs">${images.map((im) => `<a href="${escapeHtml(im.url)}" target="_blank" rel="noopener"><img src="${escapeHtml(im.url)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async"></a>`).join('')}</span>`;
}
function amDmWho(acc, extra = '') {
  if (!acc) return '<span class="text-3">未知账号</span>';
  const name = acc.username || acc.name || '未知账号';
  const avatar = avatarHtml({ username: name, avatar: acc.avatar || null }, 'sm');
  const orgTag = acc.type === 'org' ? '<span class="tag tag-gray" style="font-size:10px;padding:1px 4px">组织</span>' : '';
  return `<span class="am-msg-who">${avatar}<span>${escapeHtml(name)}</span>${orgTag}${extra}</span>`;
}

/* ---------------- 回复与评论 ---------------- */
async function renderReplies() {
  // 列表与详情里的表情标记 [sticker:xx] 需要表情清单才能渲染成图片
  await loadStickers();
  const state = { kind: 'topic', page: 1, q: '', status: '', images: '', boardId: 0 };
  let cache = [];
  let boards = [];
  try {
    const c = await get('/api/admin/categories');
    boards = Array.isArray(c.boards) ? c.boards : [];
  } catch (_) {}

  main.innerHTML = `
    <div class="admin-head">
      <div>
        <h2 class="admin-title">回复与评论</h2>
        <div class="admin-sub">集中管理帖子回复与资源评论：查看含图片的内容，隐藏、恢复或删除违规回复</div>
      </div>
    </div>
    <div class="report-toolbar">
      <div class="report-tabs" id="rv-type-tabs" role="group" aria-label="回复类型">
        <button type="button" data-rv-kind="topic" class="is-on">帖子回复</button>
        <button type="button" data-rv-kind="comment">资源评论</button>
      </div>
    </div>
    <div class="admin-toolbar">
      <div class="row gap-8 wrap">
        <input class="input" id="rv-q" placeholder="搜索内容 / 作者 / 标题" aria-label="搜索回复内容、作者或所属标题" style="height:34px;width:200px;font-size:12.5px">
        <select class="input" id="rv-status" aria-label="按状态筛选" style="height:34px;width:130px;font-size:12.5px">
          <option value="">全部状态</option>
          <option value="visible">正常</option>
          <option value="hidden">已隐藏</option>
          <option value="deleted">已删除</option>
        </select>
        <select class="input" id="rv-images" aria-label="按是否含图片筛选" style="height:34px;width:130px;font-size:12.5px">
          <option value="">含图：全部</option>
          <option value="1">仅看含图片</option>
          <option value="0">仅看无图片</option>
        </select>
        <select class="input" id="rv-board" aria-label="按板块筛选" style="height:34px;width:130px;font-size:12.5px">
          <option value="0">全部板块</option>
          ${boards.map((b) => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('')}
        </select>
      </div>
    </div>
    <div id="rv-list"></div>
    <div class="pagination" id="rv-pager"></div>`;

  const tabs = [...main.querySelectorAll('#rv-type-tabs [data-rv-kind]')];
  const boardSel = main.querySelector('#rv-board');
  const syncKindUI = () => {
    tabs.forEach((b) => {
      b.classList.toggle('is-on', b.dataset.rvKind === state.kind);
    });
    boardSel.classList.toggle('hidden', state.kind !== 'topic');
  };

  tabs.forEach((b) => b.addEventListener('click', () => {
    if (state.kind === b.dataset.rvKind) return;
    state.kind = b.dataset.rvKind;
    state.page = 1;
    state.boardId = 0;
    boardSel.value = '0';
    syncKindUI();
    load();
  }));
  let searchTimer = null;
  main.querySelector('#rv-q').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load(); }, 300);
  });
  main.querySelector('#rv-status').addEventListener('change', (e) => { state.status = e.target.value; state.page = 1; load(); });
  main.querySelector('#rv-images').addEventListener('change', (e) => { state.images = e.target.value; state.page = 1; load(); });
  boardSel.addEventListener('change', (e) => { state.boardId = Number(e.target.value) || 0; state.page = 1; load(); });

  async function load() {
    const listEl = main.querySelector('#rv-list');
    const pagerEl = main.querySelector('#rv-pager');
    const isTopic = state.kind === 'topic';
    const params = new URLSearchParams({ page: String(state.page), pageSize: '15' });
    if (state.q) params.set('q', state.q);
    if (state.status) params.set('status', state.status);
    if (state.images !== '') params.set('hasImages', state.images);
    if (isTopic && state.boardId) params.set('boardId', String(state.boardId));
    listEl.innerHTML = '<div class="empty">加载中…</div>';
    pagerEl.innerHTML = '';
    let d;
    try {
      d = await get((isTopic ? '/api/admin/replies?' : '/api/admin/comments?') + params.toString());
    } catch (e) {
      listEl.innerHTML = `<div class="empty"><div class="empty-ico">${icon('alert', 22)}</div><div class="empty-title">加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
      return;
    }
    cache = d.items || [];

    const counts = d.counts || {};
    const stSel = main.querySelector('#rv-status');
    const labelOf = { '': '全部状态', visible: '正常', hidden: '已隐藏', deleted: '已删除' };
    [...stSel.options].forEach((o) => {
      const n = o.value === '' ? counts.all : counts[o.value];
      o.textContent = labelOf[o.value] + (n ? ` (${n})` : '');
    });
    const imgSel = main.querySelector('#rv-images');
    [...imgSel.options].forEach((o) => {
      if (o.value === '1') o.textContent = '仅看含图片' + (counts.images ? ` (${counts.images})` : '');
    });

    if (!cache.length) {
      const filtered = Boolean(state.q || state.status || state.images !== '' || (isTopic && state.boardId));
      listEl.innerHTML = `<div class="empty"><div class="empty-ico">${icon('chat', 22)}</div><div class="empty-title">${filtered ? '没有符合条件的记录' : (isTopic ? '暂无帖子回复' : '暂无资源评论')}</div><div>${filtered ? '可以调整搜索词或筛选条件' : '前台用户发表回复后会出现在这里'}</div></div>`;
      return;
    }

    listEl.innerHTML = `<div class="table-wrap"><table class="table">
      <thead><tr>
        <th>${isTopic ? '回复内容' : '评论内容'}</th>
        <th>${isTopic ? '所属帖子' : '所属资源'}</th>
        <th>作者</th>
        <th>${isTopic ? '楼层' : '评分'}</th>
        <th>状态</th>
        <th>时间</th>
        <th style="text-align:right">操作</th>
      </tr></thead>
      <tbody>${cache.map((it) => renderRow(it, isTopic)).join('')}</tbody>
    </table></div>`;
    if (d.pages > 1) renderPager(d, pagerEl, (pg) => { state.page = pg; load(); });
    listEl.querySelectorAll('[data-rv-act]').forEach((b) => b.addEventListener('click', () => {
      const it = cache.find((x) => Number(x.id) === Number(b.dataset.rvId));
      if (!it) return;
      const act = b.dataset.rvAct;
      if (act === 'view') openDetail(it, isTopic);
      else if (act === 'toggle') changeStatus(it, isTopic, it.status === 'visible' ? 'hidden' : 'visible');
      else if (act === 'delete') removeItem(it, isTopic);
    }));
  }

  function renderRow(it, isTopic) {
    const content = `<div class="am-excerpt">${it.content ? renderStickersInHtml(escapeHtml(it.content)) : '<span class="text-3">（仅图片）</span>'}</div>${amImgsHtml(it.images, isTopic ? '回复图片' : '评论图片')}`;
    const link = isTopic ? `post.html?id=${it.topicId}` : `resource.html?id=${it.resourceId}`;
    const title = isTopic ? (it.topicTitle || '（帖子已删除）') : (it.resourceTitle || '（资源已删除）');
    const sub = isTopic
      ? `${escapeHtml(it.boardName || '')}${it.replyTo ? ` · 回复 @${escapeHtml(it.replyTo.username)}` : ''}`
      : `资源 #${it.resourceId}`;
    const meta = `<a class="am-row-link" href="${link}" target="_blank" rel="noopener">${escapeHtml(title)}</a><div class="text-3" style="font-size:11px">${sub}</div>`;
    const floorOrRating = isTopic ? `${it.floor} 楼` : (it.rating ? `${it.rating} 星` : '—');
    const actions = [
      `<button type="button" class="mini-btn" data-rv-act="view" data-rv-id="${it.id}">查看</button>`,
      it.status === 'visible'
        ? `<button type="button" class="mini-btn" data-rv-act="toggle" data-rv-id="${it.id}">隐藏</button>`
        : (it.status === 'hidden' ? `<button type="button" class="mini-btn ok" data-rv-act="toggle" data-rv-id="${it.id}">恢复</button>` : ''),
      it.status !== 'deleted' ? `<button type="button" class="mini-btn danger" data-rv-act="delete" data-rv-id="${it.id}">删除</button>` : '',
    ].filter(Boolean).join('');
    return `<tr>
      <td>${content}</td>
      <td>${meta}</td>
      <td>${amUserChip(it.author)}</td>
      <td class="text-3" style="white-space:nowrap">${floorOrRating}</td>
      <td>${amStatusTag(it.status)}</td>
      <td class="text-3" style="white-space:nowrap;font-size:11.5px">${fmtDate(it.createdAt, true)}</td>
      <td style="text-align:right;white-space:nowrap"><div class="row gap-4" style="justify-content:flex-end;flex-wrap:nowrap">${actions}</div></td>
    </tr>`;
  }

  async function changeStatus(it, isTopic, target) {
    try {
      await post(`/api/admin/${isTopic ? 'replies' : 'comments'}/${it.id}/status`, { status: target });
      toast(target === 'visible' ? '已恢复，前台重新展示' : '已隐藏，前台不再展示', 'success');
      await load();
      return true;
    } catch (e) {
      toast(e.message, 'error');
      return false;
    }
  }

  async function removeItem(it, isTopic) {
    const hasImgs = Array.isArray(it.images) && it.images.length > 0;
    const ok = await confirmDialog({
      title: `删除${isTopic ? '回复' : '评论'} #${it.id}？`,
      message: `删除后前台立即不可见且不可恢复${hasImgs ? '；回复附带的图片会失去引用，可在「上传文件」中按未引用文件清理' : ''}。如果只是临时屏蔽，请改用「隐藏」。`,
      confirmText: '确认删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await del(`/api/admin/${isTopic ? 'replies' : 'comments'}/${it.id}`);
      toast('已删除', 'success');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function openDetail(it, isTopic) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    const link = isTopic ? `post.html?id=${it.topicId}` : `resource.html?id=${it.resourceId}`;
    const title = isTopic ? (it.topicTitle || '（帖子已删除）') : (it.resourceTitle || '（资源已删除）');
    mask.innerHTML = `
      <div class="modal" style="max-width:620px">
        <div class="modal-title">${isTopic ? '帖子回复' : '资源评论'} #${it.id}</div>
        <div class="modal-sub">${amStatusTag(it.status)} · ${escapeHtml(it.author?.username || '已注销')} · ${fmtDate(it.createdAt, true)}</div>
        <div class="am-detail">
          <div class="am-detail-row"><span>${isTopic ? '所属帖子' : '所属资源'}</span><b><a href="${link}" target="_blank" rel="noopener">${escapeHtml(title)}</a></b></div>
          ${isTopic
            ? `<div class="am-detail-row"><span>楼层 / 回复对象</span><b>${it.floor} 楼${it.replyTo ? ` · @${escapeHtml(it.replyTo.username)}` : ''}</b></div>`
            : `<div class="am-detail-row"><span>评分</span><b>${it.rating ? it.rating + ' 星' : '未评分'}</b></div>`}
          <div class="am-full">${it.content ? renderStickersInHtml(escapeHtml(it.content)) : '<span class="text-3">（仅图片）</span>'}</div>
          ${it.images && it.images.length ? `<div class="am-detail-imgs">${it.images.map((im) => `<a href="${escapeHtml(im.url)}" target="_blank" rel="noopener"><img src="${escapeHtml(im.url)}" alt="${isTopic ? '回复图片' : '评论图片'}" loading="lazy" decoding="async"></a>`).join('')}</div>` : ''}
        </div>
        <div class="modal-actions">
          ${it.status !== 'deleted' ? `<button type="button" class="btn btn-ghost" data-rv-modal-toggle="${it.status === 'visible' ? 'hidden' : 'visible'}">${it.status === 'visible' ? '隐藏' : '恢复'}</button>` : ''}
          <button type="button" class="btn btn-primary" data-x>关闭</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.querySelector('[data-x]').onclick = close;
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
    const toggleBtn = mask.querySelector('[data-rv-modal-toggle]');
    if (toggleBtn) toggleBtn.addEventListener('click', async () => {
      toggleBtn.disabled = true;
      const ok = await changeStatus(it, isTopic, toggleBtn.dataset.rvModalToggle);
      if (ok) close(); else toggleBtn.disabled = false;
    });
  }

  syncKindUI();
  await load();
}

/* ---------------- 私信管理（仅管理员） ---------------- */
async function renderDm() {
  if (!isAdmin) {
    main.innerHTML = `<div class="empty" style="margin-top:40px"><div class="empty-ico">${icon('lock', 22)}</div><div class="empty-title">仅管理员可查看私信内容</div><div>私信属于用户私密通信，仅超级管理员可检索与处理</div></div>`;
    return;
  }
  await loadStickers(); // 私信正文/会话预览里的表情同样需要清单
  const state = { page: 1, q: '' };
  let cache = [];

  main.innerHTML = `
    <div class="admin-head">
      <div>
        <h2 class="admin-title">私信管理</h2>
        <div class="admin-sub">按账号对查看站内私信会话与消息内容，可隐藏或恢复违规消息（仅管理员可见）</div>
      </div>
    </div>
    <div class="admin-toolbar">
      <div class="row gap-8 wrap">
        <input class="input" id="dm-q" placeholder="搜索消息内容 / 用户名 / 组织名" aria-label="搜索私信内容或参与者" style="height:34px;width:260px;font-size:12.5px">
      </div>
    </div>
    <div id="dm-list"></div>
    <div class="pagination" id="dm-pager"></div>`;

  let searchTimer = null;
  main.querySelector('#dm-q').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load(); }, 320);
  });

  async function load() {
    const listEl = main.querySelector('#dm-list');
    const pagerEl = main.querySelector('#dm-pager');
    const params = new URLSearchParams({ page: String(state.page), pageSize: '15' });
    if (state.q) params.set('q', state.q);
    listEl.innerHTML = '<div class="empty">加载中…</div>';
    pagerEl.innerHTML = '';
    let d;
    try {
      d = await get('/api/admin/dm/conversations?' + params.toString());
    } catch (e) {
      listEl.innerHTML = `<div class="empty"><div class="empty-ico">${icon('alert', 22)}</div><div class="empty-title">加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
      return;
    }
    cache = d.items || [];
    if (!cache.length) {
      listEl.innerHTML = `<div class="empty"><div class="empty-ico">${icon('envelope', 22)}</div><div class="empty-title">${state.q ? '没有匹配的私信会话' : '暂无私信会话'}</div><div>${state.q ? '可以换一个关键词，或按用户名 / 组织名搜索' : '用户之间发送私信后会出现在这里'}</div></div>`;
      return;
    }
    listEl.innerHTML = `<div class="table-wrap"><table class="table">
      <thead><tr>
        <th>对话双方</th>
        <th>最近消息</th>
        <th>消息数</th>
        <th>最近时间</th>
        <th style="text-align:right">操作</th>
      </tr></thead>
      <tbody>${cache.map((c, i) => {
        const lm = c.lastMessage;
        const hiddenTag = c.hiddenCount ? `<span class="tag tag-amber" style="font-size:10px">已处理 ${c.hiddenCount}</span>` : '';
        return `<tr>
          <td>
            <div class="am-users">${amDmWho(c.a)}<span class="arrow">→</span>${amDmWho(c.b)}</div>
            <div class="text-3" style="font-size:10.5px;margin-top:3px">${escapeHtml(c.a.ref)} ↔ ${escapeHtml(c.b.ref)}</div>
          </td>
          <td>
            <div class="am-excerpt">${lm ? renderStickersInHtml(escapeHtml(lm.preview)) : '—'}</div>
            <div class="text-3" style="font-size:11px">${lm ? fmtDate(lm.createdAt, true) : ''}${lm?.status && lm.status !== 'visible' ? ' · ' + amStatusTag(lm.status) : ''}</div>
          </td>
          <td class="text-3" style="white-space:nowrap">${fmtNum(c.total)} 条 <div class="am-badges">${hiddenTag}</div></td>
          <td class="text-3" style="white-space:nowrap;font-size:11.5px">${fmtDate(c.lastAt, true)}</td>
          <td style="text-align:right"><div class="row gap-4" style="justify-content:flex-end"><button type="button" class="mini-btn" data-dm-open="${i}">查看对话</button></div></td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>`;
    if (d.pages > 1) renderPager(d, pagerEl, (pg) => { state.page = pg; load(); });
    listEl.querySelectorAll('[data-dm-open]').forEach((b) => b.addEventListener('click', () => {
      const c = cache[Number(b.dataset.dmOpen)];
      if (c) openDmThread(c.a, c.b);
    }));
  }

  function openDmThread(accA, accB) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal modal-wide" style="max-width:760px">
        <div class="modal-title">私信对话</div>
        <div class="modal-sub" id="dm-thread-sub">${amDmWho(accA)} <span class="arrow" style="color:var(--text-3)">↔</span> ${amDmWho(accB)}</div>
        <div class="am-dm-thread" id="dm-thread"><div class="empty">加载中…</div></div>
        <div class="am-dm-thread-foot">
          <span class="text-3" id="dm-thread-info" style="font-size:12px"></span>
          <div class="row gap-8">
            <button type="button" class="btn btn-ghost btn-sm hidden" id="dm-more">加载更早消息</button>
            <button type="button" class="btn btn-primary btn-sm" data-x>关闭</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.querySelector('[data-x]').onclick = close;
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });

    const threadEl = mask.querySelector('#dm-thread');
    const infoEl = mask.querySelector('#dm-thread-info');
    const moreBtn = mask.querySelector('#dm-more');
    let messages = [];
    let total = 0;
    let hasMore = false;
    let loading = false;

    function paint() {
      if (!messages.length) {
        threadEl.innerHTML = '<div class="empty">该会话暂无消息</div>';
        infoEl.textContent = '';
        moreBtn.classList.add('hidden');
        return;
      }
      threadEl.innerHTML = messages.map((m) => {
        const cls = m.status === 'hidden' || m.status === 'deleted' ? ' is-hidden' : (m.status === 'recalled' ? ' is-recalled' : '');
        let body = '';
        if (m.msgType === 'image' && m.imageUrl) {
          body = `<a href="${escapeHtml(m.imageUrl)}" target="_blank" rel="noopener"><img class="am-msg-img" src="${escapeHtml(m.imageUrl)}" alt="私信图片" loading="lazy" decoding="async"></a>`;
        } else if (m.content) {
          body = `<div class="am-msg-body">${renderStickersInHtml(escapeHtml(m.content))}</div>`;
        } else {
          body = '<div class="am-msg-body text-3">（无正文）</div>';
        }
        const statusTag = m.status === 'visible' ? '' : amStatusTag(m.status);
        const action = m.status === 'visible'
          ? `<button type="button" class="mini-btn" data-dm-msg-id="${m.id}" data-dm-msg-status="hidden">隐藏消息</button>`
          : (m.status === 'hidden' ? `<button type="button" class="mini-btn ok" data-dm-msg-id="${m.id}" data-dm-msg-status="visible">恢复消息</button>` : '');
        return `<article class="am-msg${cls}">
          <div class="am-msg-head">
            ${amDmWho(m.sender)}<span class="arrow">→</span>${amDmWho(m.receiver)}
            ${statusTag}
            <span class="am-msg-time">${fmtDate(m.createdAt, true)}</span>
          </div>
          ${body}
          ${action ? `<div class="am-msg-actions">${action}</div>` : ''}
        </article>`;
      }).join('');
      infoEl.textContent = `共 ${total} 条消息，当前显示 ${messages.length} 条`;
      moreBtn.classList.toggle('hidden', !hasMore);
      threadEl.querySelectorAll('[data-dm-msg-id]').forEach((b) => b.addEventListener('click', async () => {
        const id = Number(b.dataset.dmMsgId);
        const target = b.dataset.dmMsgStatus;
        const msg = messages.find((x) => x.id === id);
        if (!msg) return;
        b.disabled = true;
        try {
          await post(`/api/admin/dm/messages/${id}/status`, { status: target });
          msg.status = target;
          toast(target === 'hidden' ? '消息已隐藏，前台不再展示正文' : '消息已恢复展示', 'success');
          paint();
        } catch (e) {
          toast(e.message, 'error');
          b.disabled = false;
        }
      }));
    }

    async function fetchThread(before = 0) {
      if (loading) return;
      loading = true;
      const params = new URLSearchParams({ a: accA.key, b: accB.key });
      if (before) params.set('before', String(before));
      try {
        const d = await get('/api/admin/dm/thread?' + params.toString());
        total = d.total || 0;
        hasMore = Boolean(d.hasMore);
        const list = Array.isArray(d.messages) ? d.messages : [];
        messages = before ? list.concat(messages) : list;
        paint();
        if (before) threadEl.scrollTop = Math.max(0, 40);
      } catch (e) {
        threadEl.innerHTML = `<div class="empty"><div class="empty-title">加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
      } finally {
        loading = false;
      }
    }

    moreBtn.addEventListener('click', async () => {
      if (!messages.length) return;
      moreBtn.disabled = true;
      await fetchThread(messages[0].id);
      moreBtn.disabled = false;
    });

    fetchThread(0);
  }

  await load();
}

/* ---------------- 上传文件管理 ---------------- */
async function renderUploads() {
  const AM_SOURCES = [
    ['', '全部来源'], ['reply', '帖子回复图片'], ['comment', '资源评论图片'], ['topic', '帖子正文图片'],
    ['resource', '资源图片与文件'], ['dm', '私信图片'], ['avatar', '用户头像'], ['org', '组织头像/封面'],
    ['asset', '站点素材'], ['other', '其他/未归类'],
  ];
  const sourceLabel = (k) => (AM_SOURCES.find((x) => x[0] === k) || ['', '其他/未归类'])[1];
  const state = { page: 1, q: '', source: '', state: '', storage: '', kind: '' };
  let cache = [];

  main.innerHTML = `
    <div class="admin-head">
      <div>
        <h2 class="admin-title">上传文件</h2>
        <div class="admin-sub">本地 uploads/ 与对象存储中的全部上传文件：头像、资源文件、回复/评论图片、私信图片与站点素材</div>
      </div>
      <div class="row gap-8"><button type="button" class="btn btn-ghost btn-sm" id="up-refresh">刷新清单</button></div>
    </div>
    <div class="am-stats" id="up-stats"></div>
    <div id="up-note"></div>
    <div class="admin-toolbar">
      <div class="row gap-8 wrap">
        <input class="input" id="up-q" placeholder="搜索文件名 / 路径 / 引用对象" aria-label="搜索上传文件路径或引用对象" style="height:34px;width:220px;font-size:12.5px">
        <select class="input" id="up-source" aria-label="按文件来源筛选" style="height:34px;width:150px;font-size:12.5px">
          ${AM_SOURCES.map(([v, l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}
        </select>
        <select class="input" id="up-state" aria-label="按引用状态筛选" style="height:34px;width:140px;font-size:12.5px">
          <option value="">全部状态</option>
          <option value="referenced">引用中</option>
          <option value="orphan">未引用可清理</option>
          <option value="missing">文件缺失</option>
        </select>
        <select class="input" id="up-kind" aria-label="按文件类型筛选" style="height:34px;width:130px;font-size:12.5px">
          <option value="">全部类型</option>
          <option value="image">仅图片</option>
          <option value="file">仅非图片文件</option>
        </select>
        <select class="input" id="up-storage" aria-label="按存储位置筛选" style="height:34px;width:130px;font-size:12.5px">
          <option value="">全部存储</option>
          <option value="local">本地 uploads</option>
          <option value="remote">对象存储</option>
        </select>
      </div>
    </div>
    <div id="up-list"></div>
    <div class="pagination" id="up-pager"></div>`;

  let searchTimer = null;
  main.querySelector('#up-q').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load(false); }, 320);
  });
  main.querySelector('#up-source').addEventListener('change', (e) => { state.source = e.target.value; state.page = 1; load(false); });
  main.querySelector('#up-state').addEventListener('change', (e) => { state.state = e.target.value; state.page = 1; load(false); });
  main.querySelector('#up-kind').addEventListener('change', (e) => { state.kind = e.target.value; state.page = 1; load(false); });
  main.querySelector('#up-storage').addEventListener('change', (e) => { state.storage = e.target.value; state.page = 1; load(false); });
  main.querySelector('#up-refresh').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '刷新中…';
    await load(true);
    btn.disabled = false;
    btn.textContent = '刷新清单';
  });

  function paintSummary(d) {
    const s = d.summary || {};
    main.querySelector('#up-stats').innerHTML = `
      <div class="am-stat"><span>文件总数</span><b>${fmtNum(s.total || 0)}</b></div>
      <div class="am-stat"><span>占用空间</span><b>${fmtSize(s.size || 0)}</b></div>
      <div class="am-stat"><span>引用中</span><b>${fmtNum(s.protected || 0)}</b></div>
      <div class="am-stat"><span>未引用可清理</span><b>${fmtNum(s.orphan || 0)}</b></div>
      <div class="am-stat"><span>文件缺失</span><b>${fmtNum(s.missing || 0)}</b></div>`;
    const r = d.remote || {};
    const notes = [];
    if (r.enabled && !r.ready) notes.push('对象存储已启用但配置不完整，暂只显示本地文件与数据库已引用对象键');
    if (r.error) notes.push('对象存储列举失败：' + r.error + '（当前仍显示本地文件与数据库已引用对象）');
    else if (r.truncated) notes.push('对象较多，仅列举了前 ' + fmtNum(r.count || 0) + ' 个对象；可按需刷新重试');
    else if (r.note) notes.push(r.note);
    if (r.enabled && r.ready && r.checkedAt) notes.push('对象存储上次列举：' + fmtDate(new Date(r.checkedAt * 1000).toISOString(), true));
    main.querySelector('#up-note').innerHTML = `<div class="am-note">${notes.length ? notes.map(escapeHtml).join('<br>') + '<br>' : ''}只允许删除<strong>未被使用中内容引用</strong>的文件（例如已删除回复遗留的图片、未使用的上传）；引用中的文件请先到「回复与评论」「私信管理」或对应编辑页移除引用。</div>`;
  }

  async function load(refresh) {
    const listEl = main.querySelector('#up-list');
    const pagerEl = main.querySelector('#up-pager');
    const params = new URLSearchParams({ page: String(state.page), pageSize: '24' });
    if (state.q) params.set('q', state.q);
    if (state.source) params.set('source', state.source);
    if (state.state) params.set('state', state.state);
    if (state.storage) params.set('storage', state.storage);
    if (state.kind) params.set('kind', state.kind);
    if (refresh) params.set('refresh', '1');
    listEl.innerHTML = '<div class="empty">加载中…</div>';
    pagerEl.innerHTML = '';
    let d;
    try {
      d = await api('/api/admin/uploads?' + params.toString(), { timeout: 60000 });
    } catch (e) {
      listEl.innerHTML = `<div class="empty"><div class="empty-ico">${icon('alert', 22)}</div><div class="empty-title">加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
      return;
    }
    cache = d.items || [];
    paintSummary(d);
    if (!cache.length) {
      const filtered = Boolean(state.q || state.source || state.state || state.storage || state.kind);
      listEl.innerHTML = `<div class="empty"><div class="empty-ico">${icon('image', 22)}</div><div class="empty-title">${filtered ? '没有符合条件的文件' : '暂无上传文件'}</div><div>${filtered ? '可以调整搜索或筛选条件' : '用户上传头像、资源文件或回复图片后会出现在这里'}</div></div>`;
      return;
    }
    listEl.innerHTML = `<div class="table-wrap"><table class="table">
      <thead><tr>
        <th>文件</th>
        <th>来源 / 引用</th>
        <th>大小</th>
        <th>上传时间</th>
        <th>存储 / 状态</th>
        <th style="text-align:right">操作</th>
      </tr></thead>
      <tbody>${cache.map(renderRow).join('')}</tbody>
    </table></div>`;
    if (d.pages > 1) renderPager(d, pagerEl, (pg) => { state.page = pg; load(false); });
    listEl.querySelectorAll('[data-up-del]').forEach((b) => b.addEventListener('click', async () => {
      const it = cache.find((x) => x.id === b.dataset.upDel);
      if (!it) return;
      const ok = await confirmDialog({
        title: '删除未引用文件？',
        message: `将${it.storage === 'remote' ? '从对象存储' : '从服务器 uploads/'}永久删除：${it.path}（${fmtSize(it.size)}）。该文件当前没有被使用中的内容引用，删除后不可恢复。`,
        confirmText: '确认删除',
        danger: true,
      });
      if (!ok) return;
      b.disabled = true;
      try {
        await post('/api/admin/uploads/delete', { path: it.path, storage: it.storage });
        toast('文件已删除', 'success');
        await load(false);
      } catch (e) {
        toast(e.message, 'error');
        b.disabled = false;
      }
    }));
  }

  function renderRow(it) {
    const fileName = it.path.split('/').pop();
    const thumb = it.isImage && it.previewUrl
      ? `<a class="am-thumb" href="${escapeHtml(it.previewUrl)}" target="_blank" rel="noopener"><img src="${escapeHtml(it.previewUrl)}" alt="${escapeHtml(fileName)}" loading="lazy" decoding="async"></a>`
      : `<span class="am-file-ico">${icon('file', 18)}</span>`;
    const fileCell = `<div class="am-upload-name">${thumb}<span style="min-width:0"><b class="am-fname">${escapeHtml(fileName)}</b><span class="am-path mono">${escapeHtml(it.path)}</span></span></div>`;
    const refsCell = it.refs.length
      ? `<div class="am-refs">${it.refs.slice(0, 4).map((r) => `<span class="am-ref ${r.active ? '' : 'is-off'}"><span class="tag ${r.active ? 'tag-brand' : 'tag-gray'}" style="font-size:10px;padding:1px 5px">${escapeHtml(sourceLabel(r.source))}</span>${r.link ? `<a href="${escapeHtml(r.link)}" target="_blank" rel="noopener">${escapeHtml(r.label)}</a>` : `<span>${escapeHtml(r.label)}</span>`}${r.title ? `<em>${escapeHtml(r.title)}</em>` : ''}</span>`).join('')}${it.refs.length > 4 ? `<span class="text-3" style="font-size:11px">等 ${it.refs.length} 处引用</span>` : ''}</div>`
      : '<span class="tag tag-gray">未引用</span>';
    const badges = [];
    if (it.missing) badges.push('<span class="tag tag-red">文件缺失</span>');
    if (it.unverified) badges.push('<span class="tag tag-amber">待核对</span>');
    if (it.protected) badges.push('<span class="tag tag-green">引用中</span>');
    else if (!it.missing && !it.unverified) badges.push('<span class="tag tag-amber">可清理</span>');
    const actions = [];
    if (!it.missing && !it.unverified) actions.push(`<a class="mini-btn" href="${escapeHtml(it.downloadUrl)}" target="_blank" rel="noopener">下载</a>`);
    if (isAdmin) {
      const blocked = it.protected || it.missing || it.unverified;
      const tip = it.protected ? '仍被使用中的内容引用，需先移除引用' : (it.missing ? '文件不存在' : (it.unverified ? '对象存储未列出，暂不能确认' : '删除未引用文件'));
      actions.push(`<button type="button" class="mini-btn danger" data-up-del="${escapeHtml(it.id)}" ${blocked ? 'disabled' : ''} title="${escapeHtml(tip)}" aria-label="${escapeHtml(tip + '：' + fileName)}">删除</button>`);
    }
    return `<tr>
      <td>${fileCell}</td>
      <td>${refsCell}</td>
      <td class="text-3" style="white-space:nowrap">${it.missing ? '—' : fmtSize(it.size)}</td>
      <td class="text-3" style="white-space:nowrap;font-size:11.5px">${it.updatedAt ? fmtDate(it.updatedAt, true) : '—'}</td>
      <td><span class="tag tag-gray">${escapeHtml(it.storageLabel)}</span><div class="am-badges">${badges.join('')}</div></td>
      <td style="text-align:right;white-space:nowrap"><div class="row gap-4" style="justify-content:flex-end;flex-wrap:nowrap">${actions.join('')}</div></td>
    </tr>`;
  }

  await load(false);
}

/* ---------------- 举报与审核 ---------------- */
async function renderReports() {
  const state = { status: 'pending', type: '', page: 1 };
  const TABS = [['pending', '待处理'], ['resolved', '已处理'], ['ignored', '已忽略'], ['all', '全部']];
  const TYPE_OPTIONS = [['topic', '帖子'], ['reply', '回复'], ['resource', '资源'], ['resource_comment', '资源评论'], ['dm_message', '私信消息'], ['dm_account', '私信账号']];
  const ACTION_META = {
    ignore: { label: '忽略举报', desc: '不处理内容，仅将举报标记为已忽略', danger: false },
    hide: { label: '隐藏内容', desc: '前台立即不可见，可后续在内容管理中恢复', danger: false },
    delete: { label: '删除内容', desc: '删除后不可恢复（资源会同时清理评论、下载与收藏）', danger: true },
    warn: { label: '警告账号', desc: '向该账号负责人发送站内警告通知，不封禁账号；封禁请到用户管理操作', danger: false },
  };
  let reportCache = [];

  main.innerHTML = `
    <div class="admin-head"><div><h2 class="admin-title">举报与审核</h2><div class="admin-sub">处理前台用户提交的内容举报，支持忽略、隐藏或删除被举报内容</div></div></div>
    <div class="report-toolbar">
      <div class="report-tabs" id="report-tabs" role="group" aria-label="举报处理状态">
        ${TABS.map(([k, l]) => `<button type="button" data-rs="${k}" class="${k === state.status ? 'is-on' : ''}">${l}<span class="rc" data-rc="${k}"></span></button>`).join('')}
      </div>
      <select class="input" id="report-type" aria-label="按举报类型筛选">
        <option value="">全部类型</option>
        ${TYPE_OPTIONS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}
      </select>
    </div>
    <div id="report-list"></div>
    <div class="pagination" id="report-pager"></div>`;

  main.querySelectorAll('#report-tabs [data-rs]').forEach((b) => b.addEventListener('click', () => {
    if (state.status === b.dataset.rs) return;
    state.status = b.dataset.rs;
    state.page = 1;
    main.querySelectorAll('#report-tabs [data-rs]').forEach((x) => x.classList.toggle('is-on', x.dataset.rs === state.status));
    loadReports();
  }));
  $('#report-type').addEventListener('change', (e) => {
    state.type = e.target.value;
    state.page = 1;
    loadReports();
  });

  async function loadReports() {
    const listEl = $('#report-list');
    const pager = $('#report-pager');
    const params = new URLSearchParams({ status: state.status, page: String(state.page), pageSize: '15' });
    if (state.type) params.set('type', state.type);
    listEl.innerHTML = '<div class="empty">加载中…</div>';
    pager.innerHTML = '';
    try {
      const [d] = await Promise.all([get('/api/admin/reports?' + params.toString()), loadStickers()]);
      reportCache = d.items || [];
      main.querySelectorAll('[data-rc]').forEach((el) => {
        const n = Number(d.counts?.[el.dataset.rc] || 0);
        el.textContent = n ? ` ${n}` : '';
      });
      if (!reportCache.length) {
        const isPending = state.status === 'pending';
        listEl.innerHTML = `<div class="empty"><div class="empty-ico">${icon('alert', 22)}</div><div class="empty-title">${isPending ? '暂无待处理举报' : '没有符合条件的举报记录'}</div><div>${isPending ? '前台内容被举报后会出现在这里' : '可以切换状态或类型筛选查看'}</div></div>`;
        return;
      }
      listEl.innerHTML = reportCache.map(renderReportCard).join('');
      listEl.querySelectorAll('[data-report-handle]').forEach((b) => b.addEventListener('click', () => {
        const report = reportCache.find((x) => String(x.id) === b.dataset.reportHandle);
        if (report) openReportHandle(report);
      }));
      if (d.pages > 1) renderPager(d, pager, (pg) => { state.page = pg; loadReports(); });
    } catch (e) {
      listEl.innerHTML = `<div class="empty"><div class="empty-ico">${icon('alert', 22)}</div><div class="empty-title">加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
    }
  }

  function renderReportCard(r) {
    const t = r.target || {};
    const title = escapeHtml(t.title || '内容');
    const link = t.url ? `<a class="report-target-link" href="${escapeHtml(t.url)}" target="_blank" rel="noopener">${title} ↗</a>` : title;
    const author = t.author?.username ? `@${escapeHtml(t.author.username)}` : '—';
    const statusTag = r.status === 'pending'
      ? '<span class="tag tag-amber">待处理</span>'
      : r.status === 'resolved' ? '<span class="tag tag-green">已处理</span>' : '<span class="tag tag-gray">已忽略</span>';
    const targetStatus = t.exists
      ? `<span class="tag tag-gray">${escapeHtml(t.statusLabel || t.status || '')}</span>`
      : '<span class="tag tag-red">内容不存在</span>';
    const targetTitleText = r.targetType === 'dm_account' ? '被举报账号' : (r.targetType === 'dm_message' ? '发送者' : '被举报作者');
    const imagesHtml = (Array.isArray(t.images) && t.images.length)
      ? `<div class="report-images">${t.images.map((img) => `<a href="${escapeHtml(img.url)}" target="_blank" rel="noopener"><img src="${escapeHtml(img.url)}" alt="被举报图片" loading="lazy" decoding="async"></a>`).join('')}</div>`
      : '';
    const contextHtml = (r.targetType === 'dm_account' && Array.isArray(t.recentMessages) && t.recentMessages.length)
      ? `<div class="report-context">
          <div class="report-context-title">最近对话摘要（最多 5 条）</div>
          ${t.recentMessages.map((m) => `<div class="report-context-msg">
            <span class="who">${m.fromMe ? '举报人' : escapeHtml(t.title || '对方')}：</span>
            <span class="txt">${renderStickersInHtml(escapeHtml(m.text || ''))}</span>
            <time>${escapeHtml(m.at || '')}</time>
          </div>`).join('')}
        </div>`
      : '';
    return `<article class="report-card">
      <div class="report-card-head">
        ${statusTag}
        <span class="tag tag-brand">${escapeHtml(r.targetTypeLabel)}${r.targetType === 'dm_account' ? '' : ' #' + r.targetId}</span>
        <span class="report-reason">${escapeHtml(r.reasonLabel)}</span>
        <span class="report-time">${fmtDate(r.createdAt, true)}</span>
      </div>
      <div class="report-target">
        <div class="report-target-title">${link}</div>
        <div class="report-target-meta">${targetTitleText}：${author} · 状态：${targetStatus}</div>
        ${t.excerpt ? `<div class="report-excerpt">${renderStickersInHtml(escapeHtml(t.excerpt))}</div>` : ''}
        ${imagesHtml}
        ${contextHtml}
      </div>
      <div class="report-meta">
        <span>举报人：${escapeHtml(r.reporter?.username || '已注销')}</span>
        ${r.detail ? `<span class="report-detail">补充说明：${escapeHtml(r.detail)}</span>` : ''}
      </div>
      ${r.status !== 'pending' ? `<div class="report-result">
          <span>处理人：${escapeHtml(r.handlerName || '—')}</span>
          <span>操作：${escapeHtml(r.handleActionLabel || '—')}</span>
          <span>时间：${fmtDate(r.handledAt, true)}</span>
          ${r.handleNote ? `<div class="report-note">处理说明：${escapeHtml(r.handleNote)}</div>` : ''}
        </div>`
        : `<div class="report-actions"><button type="button" class="btn btn-primary btn-sm" data-report-handle="${r.id}">处理举报</button></div>`}
    </article>`;
  }

  function openReportHandle(report) {
    const t = report.target || {};
    const isAccount = report.targetType === 'dm_account';
    const actionKeys = isAccount ? ['ignore', 'warn'] : ['ignore', 'hide', 'delete'];
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal" style="max-width:560px">
        <div class="modal-title">处理举报</div>
        <div class="modal-sub">${escapeHtml(report.targetTypeLabel)} · ${escapeHtml(t.title || '内容')} · 举报理由：${escapeHtml(report.reasonLabel)}</div>
        <div class="stack gap-12">
          <div class="field">
            <label class="label">处理方式</label>
            <div class="report-actions-pick">
              ${actionKeys.map((k, i) => {
                const m = ACTION_META[k];
                return `
                <label class="report-action-opt ${m.danger ? 'is-danger' : ''}">
                  <input type="radio" name="rh-action" value="${k}" ${i === 0 ? 'checked' : ''}>
                  <span>
                    <b>${escapeHtml(m.label)}</b>
                    <small>${escapeHtml(m.desc)}</small>
                  </span>
                </label>`;
              }).join('')}
            </div>
          </div>
          <div class="field">
            <label class="label">处理说明（选填，会写进通知与操作日志）</label>
            <textarea class="textarea" id="rh-note" rows="3" maxlength="300" placeholder="${isAccount ? '例如：经核实存在骚扰行为，已警告该账号' : '例如：经核实为广告内容，已隐藏处理'}"></textarea>
          </div>
          <div class="report-checks">
            ${isAccount ? '' : '<label><input type="checkbox" id="rh-notify-author" checked> 通知被举报作者 / 发送者（仅隐藏 / 删除时发送）</label>'}
            <label><input type="checkbox" id="rh-notify-reporter" checked> 通知举报人处理结果</label>
          </div>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-x>取消</button>
          <button type="button" class="btn btn-primary" data-ok>确认处理</button>
        </div>
      </div>`;
    document.body.appendChild(mask);

    let onKey = null;
    const close = () => {
      if (onKey) document.removeEventListener('keydown', onKey, true);
      mask.remove();
    };
    mask.querySelector('[data-x]').onclick = close;
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
    onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);

    const okBtn = mask.querySelector('[data-ok]');
    okBtn.onclick = async () => {
      const sel = mask.querySelector('input[name="rh-action"]:checked');
      if (!sel) return toast('请选择处理方式', 'error');
      const action = sel.value;
      const meta = ACTION_META[action];
      const note = mask.querySelector('#rh-note').value.trim();
      if (action === 'delete') {
        const yes = await confirmDialog({
          title: '确认删除被举报内容？',
          message: `${meta.desc}。举报人：${report.reporter?.username || '—'}`,
          confirmText: '确认删除',
          danger: true,
        });
        if (!yes) return;
      }
      okBtn.disabled = true;
      try {
        const res = await post(`/api/admin/reports/${report.id}/handle`, {
          action,
          note,
          notifyAuthor: isAccount ? false : mask.querySelector('#rh-notify-author').checked,
          notifyReporter: mask.querySelector('#rh-notify-reporter').checked,
        });
        toast(`${meta.label}成功${res.affected > 1 ? `，同时结案 ${res.affected} 条举报` : ''}`, 'success');
        close();
        refreshPendingBadge();
        loadReports();
      } catch (e) {
        toast(e.message, 'error');
        okBtn.disabled = false;
      }
    };
  }

  await loadReports();
}

/* ---------------- 日志与审计 ---------------- */
async function renderLogs() {
  if (!isAdmin) {
    main.innerHTML = `<div class="empty" style="margin-top:40px"><div class="empty-ico">${icon('lock', 22)}</div><div class="empty-title">仅管理员可查看日志与审计</div></div>`;
    return;
  }
  const AUDIT_ACTIONS = [
    ['', '全部动作'],
    ['resource', '资源'],
    ['topic', '帖子'],
    ['user', '用户'],
    ['org', '组织'],
    ['announcement', '公告'],
    ['category', '分类'],
    ['board', '板块'],
    ['settings', '设置'],
    ['deploy', '部署'],
    ['file', '文件编辑'],
    ['page', '页面'],
    ['theme', '主题'],
    ['appearance', '外观'],
    ['asset', '素材'],
    ['icon', '图标'],
    ['bg', '卡片背景'],
    ['vcs', 'VCS'],
    ['storage', '存储'],
    ['backup', '备份'],
    ['restore', '恢复'],
    ['batch', '批量操作'],
    ['dm', '私信'],
    ['reply', '回复管理'],
    ['comment', '评论管理'],
    ['upload', '上传文件'],
  ];
  const auditState = { page: 1, q: '', action: '', admin: '', from: '', to: '' };
  const phpState = { file: '', tail: 32 };
  let sub = 'audit';

  main.innerHTML = `
    <div class="admin-head"><div><h2 class="admin-title">日志与审计</h2><div class="admin-sub">查询后台操作审计记录，查看 PHP 错误日志</div></div></div>
    <div class="log-tabs" id="log-tabs" role="group" aria-label="日志类型">
      <button type="button" data-lt="audit" class="is-on">操作审计</button>
      <button type="button" data-lt="php">PHP 错误日志</button>
    </div>
    <div id="log-view"></div>`;

  const view = () => $('#log-view');
  main.querySelectorAll('#log-tabs [data-lt]').forEach((b) => b.addEventListener('click', () => {
    const next = b.dataset.lt === 'php' ? 'php' : 'audit';
    if (next === sub) return;
    sub = next;
    main.querySelectorAll('#log-tabs [data-lt]').forEach((x) => x.classList.toggle('is-on', x.dataset.lt === sub));
    if (sub === 'php') loadPhpLogs(); else renderAudit();
  }));

  /* -------- 操作审计 -------- */
  function renderAudit() {
    view().innerHTML = `
      <div class="log-filters">
        <input class="input" id="lf-q" placeholder="关键词：动作 / 对象 / 详情" aria-label="搜索日志关键词" maxlength="100" value="${escapeHtml(auditState.q)}">
        <select class="input" id="lf-action" aria-label="按动作类型筛选">${AUDIT_ACTIONS.map(([v, l]) => `<option value="${v}" ${auditState.action === v ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select>
        <input class="input" id="lf-admin" placeholder="操作者用户名" aria-label="按操作者用户名筛选" maxlength="50" value="${escapeHtml(auditState.admin)}">
        <label class="log-date"><span>从</span><input class="input" type="date" id="lf-from" aria-label="开始日期" value="${escapeHtml(auditState.from)}"></label>
        <label class="log-date"><span>到</span><input class="input" type="date" id="lf-to" aria-label="结束日期" value="${escapeHtml(auditState.to)}"></label>
        <button type="button" class="btn btn-primary btn-sm" id="lf-search">筛选</button>
        <button type="button" class="btn btn-ghost btn-sm" id="lf-reset">重置</button>
      </div>
      <div id="log-table"></div><div class="pagination" id="log-pager"></div>`;

    const readFilters = () => {
      auditState.q = $('#lf-q').value.trim();
      auditState.action = $('#lf-action').value;
      auditState.admin = $('#lf-admin').value.trim();
      auditState.from = $('#lf-from').value;
      auditState.to = $('#lf-to').value;
    };
    const applyFilters = () => { readFilters(); auditState.page = 1; loadAudit(); };
    $('#lf-search').addEventListener('click', applyFilters);
    ['#lf-q', '#lf-admin'].forEach((sel) => $(sel).addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); applyFilters(); }
    }));
    $('#lf-reset').addEventListener('click', () => {
      Object.assign(auditState, { page: 1, q: '', action: '', admin: '', from: '', to: '' });
      renderAudit();
    });
    loadAudit();
  }

  async function loadAudit() {
    const params = new URLSearchParams({ page: String(auditState.page), pageSize: '20' });
    Object.entries({ q: auditState.q, action: auditState.action, admin: auditState.admin, from: auditState.from, to: auditState.to })
      .forEach(([k, v]) => { if (v) params.set(k, v); });
    const table = $('#log-table');
    const pager = $('#log-pager');
    if (table) table.innerHTML = '<div class="empty">加载中…</div>';
    try {
      const d = await get('/api/admin/logs?' + params.toString());
      const filtered = !!(auditState.q || auditState.action || auditState.admin || auditState.from || auditState.to);
      if (!d.items.length) {
        table.innerHTML = `<div class="empty"><div class="empty-ico">${icon('list', 22)}</div><div class="empty-title">${filtered ? '没有符合条件的记录' : '还没有操作记录'}</div>${filtered ? '<div>可以调整筛选条件后重试</div>' : ''}</div>`;
        pager.innerHTML = '';
        return;
      }
      table.innerHTML = `<div class="table-wrap"><table class="table">
        <thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>对象</th><th>详情</th><th>IP</th></tr></thead>
        <tbody>${d.items.map((l) => `<tr>
          <td class="text-3" style="font-size:11.5px;white-space:nowrap">${fmtDate(l.created_at, true)}</td>
          <td>${escapeHtml(l.admin_name || '—')}</td>
          <td><span class="tag tag-brand" style="font-size:10.5px">${escapeHtml(l.action)}</span></td>
          <td class="mono text-3" style="font-size:11px">${escapeHtml(l.target || '—')}</td>
          <td class="text-3 log-detail" title="${escapeHtml(l.detail || '')}">${escapeHtml(l.detail || '')}</td>
          <td class="mono text-3" style="font-size:10.5px">${escapeHtml(l.ip || '')}</td>
        </tr>`).join('')}</tbody></table></div>
        <div class="text-3" style="font-size:12px;margin-top:10px">共 ${fmtNum(d.total)} 条记录</div>`;
      renderPager(d, pager, (pg) => { auditState.page = pg; loadAudit(); });
    } catch (e) {
      table.innerHTML = `<div class="empty"><div class="empty-ico">${icon('alert', 22)}</div><div class="empty-title">加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
      pager.innerHTML = '';
    }
  }

  /* -------- PHP 错误日志 -------- */
  function loadPhpLogs() {
    view().innerHTML = `
      <div class="log-filters log-php-bar">
        <label class="log-date"><span>日志文件</span><select class="input" id="lp-file" disabled><option>加载中…</option></select></label>
        <label class="log-date"><span>末尾</span><select class="input" id="lp-tail">
          ${[16, 32, 64, 128, 200].map((n) => `<option value="${n}" ${phpState.tail === n ? 'selected' : ''}>${n} KB</option>`).join('')}
        </select></label>
        <button type="button" class="btn btn-soft btn-sm" id="lp-refresh">刷新</button>
        <span class="text-3" id="lp-meta" style="font-size:12px"></span>
      </div>
      <div class="log-pre-wrap"><pre class="log-pre" id="lp-content">加载中…</pre></div>`;
    $('#lp-refresh').addEventListener('click', () => loadPhpLogText());
    $('#lp-tail').addEventListener('change', (e) => { phpState.tail = Number(e.target.value) || 32; loadPhpLogText(); });
    $('#lp-file').addEventListener('change', (e) => { phpState.file = e.target.value; loadPhpLogText(); });
    loadPhpLogText();
  }

  async function loadPhpLogText() {
    const pre = $('#lp-content');
    const fileSel = $('#lp-file');
    const meta = $('#lp-meta');
    if (pre) pre.textContent = '加载中…';
    try {
      const params = new URLSearchParams({ tail: String(phpState.tail) });
      if (phpState.file) params.set('file', phpState.file);
      const d = await get('/api/admin/logs/php?' + params.toString());
      phpState.file = d.file || '';
      if (fileSel) {
        fileSel.disabled = !(d.files && d.files.length);
        fileSel.innerHTML = (d.files && d.files.length)
          ? d.files.map((f) => `<option value="${escapeHtml(f.name)}" ${f.name === d.file ? 'selected' : ''}>${escapeHtml(f.name)}（${fmtSize(f.size)}）</option>`).join('')
          : '<option value="">暂无日志文件</option>';
      }
      if (meta) {
        meta.textContent = d.file
          ? `${d.file} · ${fmtSize(d.size)}${d.truncated ? ` · 仅显示末尾 ${d.tailKb}KB` : ' · 已显示全部'}`
          : 'storage/logs 下还没有 PHP 错误日志';
      }
      if (pre) {
        pre.textContent = d.content || (d.file ? '（暂无内容）' : '（暂无日志文件）');
        pre.scrollTop = pre.scrollHeight;   // 默认滚到底部看最新错误
      }
    } catch (e) {
      if (pre) pre.textContent = '加载失败：' + e.message;
      if (meta) meta.textContent = '';
    }
  }

  renderAudit();
}

/* ---------------- 通用组件 ---------------- */
function renderPager(d, el, onChange) {
  if (!el) return;
  if (!d.pages || d.pages <= 1) { el.innerHTML = ''; return; }
  const btn = (p, label, disabled, active) =>
    `<button class="page-btn ${active ? 'active' : ''} ${disabled ? 'disabled' : ''}" data-p="${p}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  let h = btn(d.page - 1, '‹', d.page <= 1, false);
  for (let i = 1; i <= d.pages; i++) {
    if (d.pages > 7 && i > 2 && i < d.pages - 1 && Math.abs(i - d.page) > 1) {
      if (i === 3) h += '<span class="text-3" style="padding:0 4px">…</span>';
      continue;
    }
    h += btn(i, i, false, i === d.page);
  }
  h += btn(d.page + 1, '›', d.page >= d.pages, false);
  el.innerHTML = h;
  el.querySelectorAll('.page-btn:not(.disabled)').forEach((b) => b.addEventListener('click', () => onChange(Number(b.dataset.p))));
}

function promptModal({ title, label, placeholder = '', value = '', type = 'text' }) {
  return new Promise((resolve) => {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal" style="max-width:420px">
        <div class="modal-title">${escapeHtml(title)}</div>
        <div class="modal-sub">${escapeHtml(label)}</div>
        <input class="input input-lg" id="pm-input" type="${type}" aria-label="${escapeHtml(label || title)}" placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(String(value))}">
        <div class="modal-actions">
          <button class="btn btn-ghost" data-x>取消</button>
          <button class="btn btn-primary" data-ok>确认</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    const inp = mask.querySelector('#pm-input');
    inp.focus();
    const done = (v) => { mask.remove(); resolve(v); };
    mask.querySelector('[data-x]').onclick = () => done(null);
    mask.querySelector('[data-ok]').onclick = () => done(inp.value);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(inp.value); });
    mask.addEventListener('click', (e) => { if (e.target === mask) done(null); });
  });
}

/* ---------------- 通用表单弹窗 ---------------- */

/** 发布人选择器：可搜索用户或已认证组织；选组织后进入二级界面选择该组织成员 */
function userPickerField(name, selected = {}, attr = 'data-f') {
  const uid = Number(selected?.id) || 0;
  const username = selected?.username || '';
  const oid = Number(selected?.orgId) || 0;
  const orgName = selected?.orgName || '';
  const label = oid > 0 && orgName
    ? `${orgName} · @${username || '未知'}（#${uid}）`
    : (uid > 0 ? `${username || '未知'}（#${uid}）· 个人` : '未选择发布人');
  return `
    <div class="user-picker" data-user-picker>
      <input type="hidden" ${attr}="${escapeHtml(name)}" data-user-id value="${uid}">
      <input type="hidden" ${attr}="orgId" data-org-id value="${oid}">
      <button type="button" class="user-picker-cur" data-user-picker-cur>
        <span class="user-picker-name">${escapeHtml(label)}</span>
        <span class="text-3" style="font-size:11.5px">点击搜索更换</span>
      </button>
      <div class="user-picker-panel" data-user-picker-panel hidden>
        <div data-user-picker-search-view>
          <input class="input" type="search" data-user-picker-q aria-label="搜索用户名、邮箱、ID 或组织名" placeholder="搜索用户名 / 邮箱 / ID / 组织名" autocomplete="off">
          <div class="user-picker-list" data-user-picker-list></div>
        </div>
        <div data-user-picker-member-view hidden>
          <div class="user-picker-member-head">
            <button type="button" class="user-picker-back" data-user-picker-back>← 返回搜索</button>
            <span class="text-3" data-user-picker-org-label></span>
          </div>
          <div class="user-picker-list" data-user-picker-member-list></div>
        </div>
      </div>
    </div>`;
}

/** 绑定发布人选择器：搜索用户/组织，选组织后二级选择成员 */
function mountUserPicker(root) {
  root.querySelectorAll('[data-user-picker]').forEach((box) => {
    const hiddenUser = box.querySelector('[data-user-id]');
    const hiddenOrg = box.querySelector('[data-org-id]');
    const cur = box.querySelector('[data-user-picker-cur]');
    const nameEl = box.querySelector('.user-picker-name');
    const panel = box.querySelector('[data-user-picker-panel]');
    const searchView = box.querySelector('[data-user-picker-search-view]');
    const memberView = box.querySelector('[data-user-picker-member-view]');
    const q = box.querySelector('[data-user-picker-q]');
    const list = box.querySelector('[data-user-picker-list]');
    const memberList = box.querySelector('[data-user-picker-member-list]');
    const orgLabel = box.querySelector('[data-user-picker-org-label]');
    const backBtn = box.querySelector('[data-user-picker-back]');
    if (!hiddenUser || !hiddenOrg || !cur || !panel || !q || !list || !memberList) return;
    let seq = 0;
    let timer = null;
    let currentOrg = null;

    const showSearch = () => {
      currentOrg = null;
      if (memberView) memberView.hidden = true;
      if (searchView) searchView.hidden = false;
    };
    const close = () => { panel.hidden = true; showSearch(); };
    const setPersonal = (uid, username) => {
      hiddenUser.value = String(uid);
      hiddenOrg.value = '0';
      nameEl.textContent = `${username}（#${uid}）· 个人`;
      close();
    };
    const setOrgMember = (org, member) => {
      hiddenUser.value = String(member.userId);
      hiddenOrg.value = String(org.id);
      nameEl.textContent = `${org.name} · @${member.username}（#${member.userId}）`;
      close();
    };

    const renderSearch = (orgs, users) => {
      const rows = [];
      (orgs || []).forEach((o) => {
        const active = Number(hiddenOrg.value) === Number(o.id);
        rows.push(`<button type="button" class="user-picker-opt${active ? ' is-active' : ''}" data-pick-org="${o.id}" data-org-name="${escapeHtml(o.name)}" data-org-slug="${escapeHtml(o.slug)}">
          <span class="user-picker-opt-name"><span class="tag" style="font-size:10px;padding:1px 5px;margin-right:6px">组织</span>${escapeHtml(o.name)}</span>
          <span class="text-3">${escapeHtml(o.kindLabel || '')}${o.slug ? ' · ' + escapeHtml(o.slug) : ''}</span>
        </button>`);
      });
      (users || []).forEach((u) => {
        const active = Number(hiddenOrg.value) === 0 && Number(hiddenUser.value) === Number(u.id);
        rows.push(`<button type="button" class="user-picker-opt${active ? ' is-active' : ''}" data-pick-user="${u.id}" data-username="${escapeHtml(u.username)}">
          <span class="user-picker-opt-name">${escapeHtml(u.username)}</span>
          <span class="text-3">#${u.id}${u.status === 'banned' ? ' · 已封禁' : ''}</span>
        </button>`);
      });
      list.innerHTML = rows.length ? rows.join('') : '<div class="user-picker-empty">没有匹配的用户或组织</div>';
      list.querySelectorAll('[data-pick-user]').forEach((b) => b.addEventListener('click', () => {
        setPersonal(Number(b.dataset.pickUser), b.dataset.username);
      }));
      list.querySelectorAll('[data-pick-org]').forEach((b) => b.addEventListener('click', () => {
        openOrgMembers({ id: Number(b.dataset.pickOrg), name: b.dataset.orgName, slug: b.dataset.orgSlug });
      }));
    };

    const loadSearch = async () => {
      const my = ++seq;
      const kw = q.value.trim();
      const qs = kw ? '&q=' + encodeURIComponent(kw) : '';
      try {
        const [ud, od] = await Promise.all([
          get('/api/admin/users?pageSize=15' + qs).catch(() => ({ items: [] })),
          get('/api/admin/orgs?status=active&pageSize=15' + qs).catch(() => ({ items: [] })),
        ]);
        if (my !== seq) return;
        renderSearch(od.items || [], ud.items || []);
      } catch (e) {
        if (my !== seq) return;
        list.innerHTML = `<div class="user-picker-empty">${escapeHtml(e.message || '搜索失败')}</div>`;
      }
    };

    const openOrgMembers = async (org) => {
      currentOrg = org;
      if (searchView) searchView.hidden = true;
      if (memberView) memberView.hidden = false;
      if (orgLabel) orgLabel.textContent = `选择「${org.name}」下的发布成员`;
      memberList.innerHTML = '<div class="user-picker-empty">加载成员中…</div>';
      try {
        const d = await get('/api/orgs/' + encodeURIComponent(org.slug) + '/members');
        const items = (d.items || []).filter((m) => Number(m.userId) > 0);
        if (!items.length) {
          memberList.innerHTML = '<div class="user-picker-empty">该组织暂无有效成员</div>';
          return;
        }
        memberList.innerHTML = items.map((m) => `
          <button type="button" class="user-picker-opt" data-pick-member="${m.userId}" data-member-name="${escapeHtml(m.username)}">
            <span class="user-picker-opt-name">${escapeHtml(m.username)} <span class="text-3">#${m.userId}</span></span>
            <span class="text-3">${escapeHtml(m.roleLabel || '')}${m.title ? ' · ' + escapeHtml(m.title) : ''}</span>
          </button>`).join('');
        memberList.querySelectorAll('[data-pick-member]').forEach((b) => b.addEventListener('click', () => {
          setOrgMember(currentOrg, { userId: Number(b.dataset.pickMember), username: b.dataset.memberName });
        }));
      } catch (e) {
        memberList.innerHTML = `<div class="user-picker-empty">${escapeHtml(e.message || '成员加载失败')}</div>`;
      }
    };

    backBtn?.addEventListener('click', () => showSearch());

    cur.addEventListener('click', (e) => {
      e.stopPropagation();
      if (panel.hidden) {
        panel.hidden = false;
        showSearch();
        q.focus();
        loadSearch();
      } else {
        close();
      }
    });
    q.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(loadSearch, 250);
    });
    q.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
    });
    box.addEventListener('click', (e) => e.stopPropagation());
    const onDocClick = (e) => {
      if (!box.isConnected) { document.removeEventListener('click', onDocClick); return; }
      if (!box.contains(e.target)) close();
    };
    document.addEventListener('click', onDocClick);
  });
}

/** 单个字段：label + 控件 + 提示 */
function fieldBox(f) {
  return `
    <div class="field">
      <label class="label">${escapeHtml(f.label)}</label>
      ${f.type === 'image'
        ? admImageField({
            name: f.name, label: f.label || '图片', value: f.default || '', url: f.url || '',
            uploadUrl: f.uploadUrl, kind: f.kind, pathKey: f.pathKey, urlKey: f.urlKey,
            shape: f.shape || 'wide', maxMb: f.maxMb || 10, attr: f.attr || 'data-f',
          })
        : f.type === 'html'
        ? (f.html || '')
        : f.type === 'rich'
        ? richTextField(f.name, f.default || '', f.placeholder || '')
        : f.type === 'icon'
          ? iconPickerField(f.name, f.default || '')
          : f.type === 'bgpack'
            ? bgPickerField(f.name, f.default || '')
            : f.type === 'color'
            ? colorPickerField(f.name, f.default || '')
            : f.type === 'user'
              ? userPickerField(f.name, f.selected || {})
            : f.type === 'select'
              ? `<select class="input" data-f="${f.name}">${f.options || ''}</select>`
              : f.type === 'checkbox'
                ? `<label class="checkbox"><input type="checkbox" data-f="${f.name}" ${f.default ? 'checked' : ''}> ${escapeHtml(f.hint || '是')}</label>`
                : f.type === 'textarea'
                  ? `<textarea class="textarea" data-f="${f.name}" rows="${f.rows || 3}" placeholder="${escapeHtml(f.placeholder || '')}">${escapeHtml(f.default || '')}</textarea>`
                  : `<input class="input" data-f="${f.name}" type="${f.type === 'number' ? 'number' : 'text'}" placeholder="${escapeHtml(f.placeholder || '')}" value="${escapeHtml(String(f.default ?? ''))}">`}
      ${f.hint ? `<div class="field-hint">${escapeHtml(f.hint)}</div>` : ''}
    </div>`;
}

/** 连续标记 half 的字段两两并排，其余各占一行（表单高时省纵向空间） */
function fieldRows(fields) {
  const rows = [];
  for (const f of fields) {
    const last = rows[rows.length - 1];
    if (f.half && last && last.length === 1 && last[0].half) last.push(f);
    else rows.push([f]);
  }
  return rows;
}

/**
 * 通用后台表单弹窗
 * 新增：图片字段（拖拽/粘贴上传）、Esc 关闭、Ctrl/⌘+S 保存、自定义宽度、onMount 钩子
 */
function openFormModal({ title, subtitle = '', fields, onSubmit, wide = false, maxWidth = 0, onMount }) {
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  const width = maxWidth ? `max-width:${Number(maxWidth)}px` : (wide ? 'max-width:640px' : '');
  mask.innerHTML = `
    <div class="modal"${width ? ` style="${width}"` : ''} role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="modal-title">${escapeHtml(title)}</div>
      <div class="modal-sub">${escapeHtml(subtitle || '填写后点击保存 · Ctrl / ⌘ + S 快速保存')}</div>
      <div class="stack gap-12">
        ${fieldRows(fields).map((row) => (row.length > 1
          ? `<div class="row gap-12" style="align-items:flex-start">${row.map((f) => `<div style="flex:1;min-width:0">${fieldBox(f)}</div>`).join('')}</div>`
          : fieldBox(row[0]))).join('')}
      </div>
      <div class="modal-actions modal-actions-form">
        <button class="btn btn-ghost" type="button" data-x>取消</button>
        <button class="btn btn-primary" type="button" data-ok>保存</button>
      </div>
    </div>`;
  document.body.appendChild(mask);
  mountRichText(mask);
  mountIconPicker(mask);
  mountColorPicker(mask);
  mountBgPicker(mask);
  mountUserPicker(mask);
  mountAdmImageFields(mask);
  if (onMount) { try { onMount(mask); } catch (err) { console.error(err); } }

  let busy = false;
  let unbindKeys = () => {};
  const close = () => { unbindKeys(); mask.remove(); };
  const submit = async () => {
    if (busy || !mask.isConnected) return;
    const v = { ...readRichText(mask) };
    mask.querySelectorAll('[data-f]').forEach((el) => {
      if (el.type === 'checkbox') v[el.dataset.f] = el.checked ? '1' : '0';
      else v[el.dataset.f] = String(el.value).trim();
    });
    busy = true;
    const okBtn = mask.querySelector('[data-ok]');
    if (okBtn) okBtn.disabled = true;
    try {
      const r = await onSubmit(v);
      if (r === false) return; // 允许提交方取消（例如二次确认点了取消），弹窗保持打开
      close();
    } catch (e) { toast(e.message, 'error'); }
    finally { busy = false; if (okBtn && mask.isConnected) okBtn.disabled = false; }
  };
  unbindKeys = bindModalKeys(mask, { onSave: submit, onClose: () => { if (!busy) close(); } });
  mask.querySelector('[data-x]').onclick = close;
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
  mask.querySelector('[data-ok]').onclick = submit;
  const first = mask.querySelector('.modal input:not([type="hidden"]), .modal textarea, .modal select');
  if (first) setTimeout(() => { if (mask.isConnected) first.focus(); }, 40);
  return mask;
}

/* ---------------- start ---------------- */
if (!location.hash) location.replace('#overview');
route();
refreshPendingBadge();

/* ---------------- 外观：主题与素材 ---------------- */
/** 表单上传（multipart），与 JSON 接口分开 */
async function postForm(url, formData) {
  const res = await fetch(apiUrl(url), {
    method: 'POST',
    body: formData,
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'fetch' },
  });
  let data = null;
  try { data = await res.json(); } catch (_) {}
  if (!res.ok) throw new Error((data && data.error) || `上传失败（${res.status}）`);
  return data;
}

function swatch(p, key) {
  return (p && p[key]) || 'transparent';
}

function themePreview(t) {
  const p = t.preview || {};
  const bg = swatch(p, 'bg');
  const surface = swatch(p, 'surface');
  const accent = swatch(p, 'accent');
  const text = swatch(p, 'text');
  return `
    <div class="theme-prev" style="background:${bg}">
      <div class="tp-bar" style="background:${surface}">
        <i style="background:${accent}"></i>
        <span style="background:${text};opacity:.55"></span>
      </div>
      <div class="tp-body">
        <div class="tp-line" style="background:${text};opacity:.75;width:56%"></div>
        <div class="tp-line" style="background:${text};opacity:.3;width:82%"></div>
        <div class="tp-cards">
          <div style="background:${surface};border-color:${text}22"></div>
          <div style="background:${surface};border-color:${text}22"></div>
          <div style="background:${surface};border-color:${text}22"></div>
        </div>
        <div class="tp-btn" style="background:${accent}"></div>
      </div>
    </div>`;
}

const MODES = [
  ['auto', '跟随系统', '访客的系统是深色就用深色'],
  ['light', '亮色', '始终使用浅色版本'],
  ['dark', '暗色', '始终使用深色版本'],
];

async function renderThemes() {
  const [data, meta] = await Promise.all([get('/api/admin/themes'), get('/api/site/meta')]);
  const items = data.items || [];
  const cur = data.current || {};
  const curTheme = items.find((t) => t.id === cur.theme) || items[0] || {};
  const assets = meta.assets || {};

  const slots = [
    ['logo', '站点 Logo', '导航与页脚左上角。建议正方形，透明背景 PNG 或 SVG', '128×128 以上'],
    ['hero', '首页大图', '首页顶部横幅，页面中部会压暗以显示标题。横图，重要内容别放正中', '1600×900 以上'],
    ['background', '页面背景', '铺在内容之下。建议低对比、浅色图，否则文字会难读', '1920×1080 以上'],
    ['favicon', '浏览器图标', '标签页上的小图标。正方形 PNG 或 SVG', '64×64 以上'],
  ];

  main.innerHTML = `
    <div class="admin-head">
      <div>
        <h2 class="admin-title">主题与品牌</h2>
        <div class="admin-sub">主题决定排版与配色；素材是站点自己的品牌图，换主题时不会丢</div>
      </div>
      <div class="row gap-8">
        <a class="btn btn-ghost btn-sm" href="index.html" target="_blank">预览站点 ↗</a>
      </div>
    </div>

    <div class="admin-section" style="margin-bottom:18px">
      <h3 class="admin-card-title"><span class="bar"></span>当前主题与明暗</h3>
      <div class="theme-current">
        <div>
          <div class="theme-cur-name">${escapeHtml(curTheme.name || cur.theme || '—')}
            <span class="tag" style="font-size:10.5px">v${escapeHtml(curTheme.version || '1.0.0')}</span>
          </div>
          <div class="text-3" style="font-size:12px;margin-top:4px">${escapeHtml(curTheme.description || '')}</div>
        </div>
        <div class="mode-group">
          ${MODES.map(([k, label, hint]) => `
            <button class="mode-item ${cur.mode === k ? 'active' : ''}" data-mode="${k}" title="${escapeHtml(hint)}">${label}</button>
          `).join('')}
        </div>
      </div>
      <div class="dl-note" style="margin-top:12px">
        明暗模式对所有主题生效；若主题只提供单套配色（例如内置的星云暗夜只有暗色），选亮色也不会出错，只是沿用原配色。
      </div>
    </div>

    <div class="admin-section" style="margin-bottom:18px">
      <h3 class="admin-card-title"><span class="bar"></span>已安装主题（${items.length}）</h3>
      <div class="theme-grid">
        ${items.map((t) => `
          <div class="theme-card ${t.active ? 'active' : ''}">
            ${themePreview(t)}
            <div class="theme-body">
              <div class="theme-head">
                <b>${escapeHtml(t.name || t.id)}</b>
                ${t.active ? '<span class="theme-flag">使用中</span>' : ''}
                ${t.builtin ? '<span class="theme-flag ghost">内置</span>' : ''}
              </div>
              <div class="theme-desc">${escapeHtml(t.description || '')}</div>
              <div class="theme-meta">
                <span>v${escapeHtml(t.version || '1.0.0')}</span>
                <span>·</span>
                <span>${t.builtin ? '样式内置于核心' : (t.hasCss ? '独立样式包' : '缺少 theme.css')}</span>
                ${t.hasJs ? '<span>·</span><span>含渲染脚本</span>' : ''}
              </div>
              <div class="row gap-8" style="margin-top:12px">
                ${t.active
                  ? `<button class="mini-btn" disabled style="opacity:.5">正在使用</button>`
                  : `<button class="mini-btn ok" data-activate="${t.id}">启用</button>`}
                ${(!t.builtin && !t.active) ? `<button class="mini-btn danger" data-del-theme="${t.id}" data-name="${escapeHtml(t.name || t.id)}">删除</button>` : ''}
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="admin-section" style="margin-bottom:18px">
      <h3 class="admin-card-title"><span class="bar"></span>站点素材（你自己的图片）</h3>
      <div class="asset-grid">
        ${slots.map(([key, label, hint, size]) => {
          const a = assets[key];
          return `
          <div class="asset-slot">
            <div class="asset-prev ${a ? 'has' : ''}" data-slot-prev="${key}">
              ${a ? `<img src="${a.url}" alt="${escapeHtml(label)}" loading="lazy" decoding="async">` : '<span class="asset-empty">未上传</span>'}
            </div>
            <div class="asset-info">
              <b>${escapeHtml(label)}</b>
              <div class="text-3" style="font-size:11.5px;line-height:1.6">${escapeHtml(hint)}</div>
              <div class="asset-size">建议 ${escapeHtml(size)}</div>
            </div>
            <div class="row gap-8" style="margin-top:10px">
              <label class="mini-btn ok" style="cursor:var(--cursor-pointer,pointer)">
                上传
                <input type="file" data-upload="${key}" accept="image/*" style="display:none">
              </label>
              ${a ? `<button class="mini-btn danger" data-rm-asset="${key}">移除</button>` : ''}
            </div>
          </div>`;
        }).join('')}
      </div>
      <div class="dl-note" style="margin-top:14px">
        图片会以原图输出，不做裁剪。换主题不会影响这里上传的素材；上传的 Logo 优先于主题自带的图形。
      </div>
    </div>

    <div class="admin-section">
      <h3 class="admin-card-title"><span class="bar"></span>安装新主题</h3>
      <div class="theme-upload" id="theme-drop" role="button" tabindex="0" aria-label="上传主题压缩包，点击选择或拖入 .zip 文件">
        <div class="dz-ico">${icon('upload', 20)}</div>
        <div style="font-size:13.5px;font-weight:600">拖入主题压缩包，或点击选择</div>
        <div class="text-3" style="font-size:11.5px;margin-top:4px">.zip · 内含 theme.json 与 theme.css · 不超过 20MB</div>
        <input type="file" id="theme-file" accept=".zip" style="display:none">
      </div>
      <div class="dl-note" style="margin-top:12px">
        主题包结构：<code>theme.json</code> + <code>theme.css</code>（必需），可选 <code>theme.js</code> 与图片。安装后可在上面启用。
      </div>
    </div>
  `;

  /* ---- 启用主题 ---- */
  main.querySelectorAll('[data-activate]').forEach((b) => {
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await post('/api/admin/themes/activate', { theme: b.dataset.activate, mode: cur.mode || 'auto' });
        toast('已切换主题，正在刷新…', 'success');
        setTimeout(() => location.reload(), 700);
      } catch (e) {
        toast(e.message, 'error');
        b.disabled = false;
      }
    });
  });

  /* ---- 明暗模式 ---- */
  main.querySelectorAll('[data-mode]').forEach((b) => {
    b.addEventListener('click', async () => {
      const mode = b.dataset.mode;
      main.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('active', x === b));
      try {
        await post('/api/admin/themes/activate', { theme: cur.theme, mode });
        toast('已更新明暗模式', 'success');
        setTimeout(() => location.reload(), 600);
      } catch (e) {
        toast(e.message, 'error');
      }
    });
  });

  /* ---- 删除主题 ---- */
  main.querySelectorAll('[data-del-theme]').forEach((b) => {
    b.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: `删除主题「${b.dataset.name}」`,
        message: '只会删除 themes/ 下的这个主题目录，不影响站点内容与已上传的素材。正在使用的主题无法删除。',
        confirmText: '确认删除',
        danger: true,
      });
      if (!ok) return;
      try {
        await del('/api/admin/themes/' + b.dataset.delTheme);
        toast('已删除', 'success');
        route();
      } catch (e) {
        toast(e.message, 'error');
      }
    });
  });

  /* ---- 素材上传 ---- */
  main.querySelectorAll('[data-upload]').forEach((input) => {
    input.addEventListener('change', async () => {
      const slot = input.dataset.upload;
      const file = input.files && input.files[0];
      if (!file) return;
      const fd = new FormData();
      fd.append('file', file);
      const btn = input.closest('label');
      const oldText = btn.textContent;
      btn.textContent = '上传中…';
      try {
        await postForm(`/api/admin/assets/${slot}`, fd);
        toast('已更新', 'success');
        route();
      } catch (e) {
        toast(e.message, 'error');
        btn.textContent = oldText;
      }
    });
  });

  /* ---- 移除素材 ---- */
  main.querySelectorAll('[data-rm-asset]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await del('/api/admin/assets/' + b.dataset.rmAsset);
        toast('已恢复默认', 'success');
        route();
      } catch (e) {
        toast(e.message, 'error');
      }
    });
  });

  /* ---- 上传主题包 ---- */
  const drop = $('#theme-drop');
  const fileInput = $('#theme-file');
  const uploadTheme = async (file) => {
    if (!file) return;
    if (!/\.zip$/i.test(file.name)) return toast('请选择 .zip 主题包', 'error');
    const fd = new FormData();
    fd.append('file', file);
    drop.classList.add('busy');
    drop.querySelector('div:nth-child(2)').textContent = '正在安装…';
    try {
      const r = await postForm('/api/admin/themes/upload', fd);
      toast(`主题「${r.theme.name || r.theme.id}」安装完成`, 'success');
      route();
    } catch (e) {
      toast(e.message, 'error');
      drop.classList.remove('busy');
      drop.querySelector('div:nth-child(2)').textContent = '拖入主题压缩包，或点击选择';
    }
  };
  drop.addEventListener('click', () => fileInput.click());
  drop.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  fileInput.addEventListener('change', () => uploadTheme(fileInput.files[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('drag'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('drag');
    uploadTheme(e.dataTransfer.files[0]);
  });
}

/* ---------------- 站点设置 ---------------- */
/**
 * 字段用描述表驱动：类型 / 键名 / 标签 / 提示 / 附加参数
 * 想加一项设置，只改这张表 + Settings::defaults() 即可
 */
const SETTING_TABS = [
  {
    id: 'basic', name: '基本', icon: 'grid',
    fields: [
      ['text', 'site.name', '站点名称', '显示在导航、浏览器标题、页脚。留空则沿用安装时填的名字'],
      ['text', 'site.slogan', '站点标语', '首页大图下方可用的短句'],
      ['textarea', 'site.desc', '站点简介（旧版短句）', '一句话说明这个站是做什么的，仅作 SEO 描述兜底；推荐改用下面的「站点简介」', 2],
      ['textarea', 'site.intro', '站点简介', '显示在首页「关于我们」区块，并作为搜索引擎摘要的来源。支持换行与少量 HTML（b/strong/em/i/a/br/p），清空则隐藏该区块', 6],
      ['text', 'site.copyright', '版权信息', '留空自动生成「© 年份 站点名 · 保留所有权利」'],
      ['text', 'site.icp', 'ICP 备案号', '如 京ICP备12345678号，会显示在页脚'],
      ['text', 'site.email', '联系邮箱', '显示在页脚，也用于接收系统通知'],
      ['text', 'site.qq', 'QQ / 社群', '客服 QQ 或群号，显示在页脚'],
    ],
  },
  {
    id: 'seo', name: 'SEO', icon: 'search',
    fields: [
      ['text', 'seo.title', '首页 SEO 标题', '留空则用站点名称。建议 30 字以内'],
      ['text', 'seo.keywords', '关键词', '逗号分隔，如：资源下载,设计素材,技术社区'],
      ['textarea', 'seo.description', '描述', '搜索结果里显示的摘要，建议 80 字以内', 3],
      ['text', 'seo.verify', '站长验证', '搜索引擎给的验证 meta 内容，可留空'],
      ['text', 'seo.indexnow_key', 'IndexNow Key', '8-128 位字母/数字/短横线，建议随机 32 位；保存后自动提供验证文件'],
      ['password', 'seo.baidu_token', '百度普通收录 Token', '百度搜索资源平台 → 普通收录 → API 提交里的 token；填过会显示为掩码'],
    ],
  },
  {
    id: 'ops', name: '运营', icon: 'settings',
    fields: [
      ['switch', 'reg.enabled', '允许注册', '关闭后新用户无法注册，已有用户不受影响'],
      ['text', 'reg.hint', '关闭注册的提示语', '访客尝试注册时会看到这句话'],
      ['switch', 'reg.verify_email', '注册需要邮箱验证码', '开启后注册须先收邮箱 6 位验证码；需先开启并保存 SMTP，否则自动回退为直接注册'],
      ['switch', 'resource.auto_approve', '投稿免审核', '开启后发布的资源直接上线，不再进入待审列表'],
      ['switch', 'checkin.enabled', '开启每日签到', ''],
      ['switch', 'points.enabled', '启用积分体系', '关闭后不再发放积分，所有资源免费下载'],
      ['divider', '积分规则', '每项为单次发放的积分数，填 0 表示不奖励'],
      ['num', 'points.register', '注册奖励', ''],
      ['num', 'points.checkin', '每日签到', '基础奖励，每天都有'],
      ['num', 'points.checkin_bonus_3', '连续 3 天额外奖励', '只在正好连续第 3 天给一次'],
      ['num', 'points.checkin_bonus_7', '连续 7 天额外奖励', '填 0 表示关闭该档次'],
      ['num', 'points.checkin_bonus_30', '连续 30 天额外奖励', '填 0 表示关闭该档次'],
      ['num', 'points.topic', '发布主题', ''],
      ['num', 'points.reply', '回复主题', ''],
      ['num', 'points.approved', '资源过审', ''],
      ['num', 'points.like', '被点赞', ''],
      ['divider', '上传限制', '受服务器 php.ini 限制，实际生效值取两者较小者'],
      ['num', 'upload.max_mb', '单文件上限（MB）', '对象存储直传时文件不经过本站，可设到 4096（4GB）；本地存储则受 php.ini 的 upload_max_filesize 约束'],
      ['num', 'library.trash_days', '资源库回收站保留天数', '用户资源库删除的文件先进回收站，超过天数自动清理（默认 7 天）'],
      ['textarea', 'upload.ext', '允许的扩展名', '逗号分隔。留空则用内置白名单', 2],
      ['divider', '每日次数', '填 0 表示不限制'],
      ['num', 'limit.topic_per_day', '每天最多发帖', ''],
      ['num', 'limit.resource_per_day', '每天最多投稿', ''],
      ['num', 'limit.comment_per_day', '每天最多评论/回帖', ''],
    ],
  },
  {
    id: 'advanced', name: '进阶', icon: 'layers',
    fields: [
      ['switch', 'maintenance.enabled', '维护模式', '开启后主站仅管理员可访问，他人看到“网站建设中”提示页'],
      ['textarea', 'maintenance.message', '提示页文案', '', 2],
      ['divider', '敏感词', '发帖、回帖、评论都会经过过滤'],
      ['switch', 'sensitive.enabled', '启用敏感词过滤', ''],
      ['select', 'sensitive.action', '命中后处理', '', [['block', '拒绝发布'], ['replace', '替换为 *']]],
      ['textarea', 'sensitive.words', '敏感词列表', '每行一个，或用逗号分隔', 3],
      ['divider', '公告弹窗', ''],
      ['switch', 'notice.enabled', '显示公告弹窗', ''],
      ['text', 'notice.title', '弹窗标题', ''],
      ['textarea', 'notice.content', '弹窗内容', '支持纯文本，换行会保留', 3],
      ['select', 'notice.freq', '显示频率', '', [['session', '每次会话一次'], ['day', '每天一次'], ['once', '只显示一次']]],
      ['divider', '在线文件编辑', '开启后可在后台直接修改代码与外观。修改记录会写进操作日志'],
      ['switch', 'editor.enabled', '允许在线编辑文件', '关闭时「文件编辑」页会拒绝一切请求，建议平时关闭、需要时再开'],
      ['num', 'editor.backup_keep', '每个文件保留历史版本数', '默认 20 份，保存在 storage/edit-backups'],
      ['divider', '页脚自定义代码', '统计代码、客服挂件等，原样插入页脚'],
      ['textarea', 'site.footer_html', 'HTML 片段', '请只粘贴可信代码', 3],
    ],
  },
  {
    id: 'forum', name: '论坛', icon: 'chat',
    fields: [
      ['divider', '社区版规', '显示在论坛页右侧栏，一行一条；清空则不再显示条目'],
      ['textarea', 'forum.rules', '版规条目', '每行一条，建议 4-6 条', 6],
      ['text', 'forum.rules_link', '「查看完整规则」链接', '留空则隐藏该按钮。可填站内地址，如 post.html?id=1'],
      ['divider', '求助引导卡片', '显示在论坛页右侧栏底部'],
      ['text', 'forum.help_title', '卡片标题', ''],
      ['textarea', 'forum.help_desc', '卡片说明', '', 2],
      ['text', 'forum.help_board', '跳转的板块标识', '如 request；对应 forum.html?board=request'],
    ],
  },
  {
    id: 'storage', name: '存储', icon: 'server',
    fields: [
      ['divider', '存储位置', '大文件建议放对象存储：浏览器直传，不占本站空间与带宽'],
      ['select', 'storage.driver', '存储方式', '', [['local', '本站服务器（uploads 目录）'], ['s3', '对象存储（S3 兼容）']]],
      ['text', 'storage.endpoint', '端点 Endpoint', '含 https://。R2 形如 https://<账号>.r2.cloudflarestorage.com；COS 形如 https://cos.ap-guangzhou.myqcloud.com'],
      ['text', 'storage.bucket', 'Bucket 名称', ''],
      ['text', 'storage.region', '区域 Region', 'R2 填 auto；其余填地域，如 ap-guangzhou'],
      ['text', 'storage.key', 'AccessKey ID', ''],
      ['password', 'storage.secret', 'Secret Access Key', '填过会显示为掩码，不动它就不会被覆盖'],
      ['text', 'storage.cdn', '访问域名（可选）', '如 https://cdn.example.com。只用于公开直链（头像/封面），私有下载不受此项影响'],
      ['divider', '私有下载走 CDN（Cloudflare Worker）', '只改下载：上传仍走 B2 原生预签名。两项都填了才生效，留空则保持 B2 原生签名链接'],
      ['text', 'storage.download_cdn', '私有下载 CDN 域名', '如 https://cdn.example.com。需先部署 Worker 并绑定该域名，详见工作区《B2私有下载接入CloudflareCDN方案.md》'],
      ['password', 'storage.dl_secret', '下载 Token 共享密钥', '至少 16 位，与 Worker 的 DL_SECRET 一致；填过会显示为掩码。泄露后可随时更换，换完 Worker 也要同步'],
      ['text', 'storage.prefix', '对象前缀', '文件会存到这个目录下，默认 files'],
      ['switch', 'storage.path_style', 'Path-Style 寻址', 'MinIO 等需要开启；R2 / COS / OSS 一般关闭'],
      ['switch', 'storage.private', '私有桶（下载走签名）', '开启后下载链接带签名，有效期 2 小时；关闭则需桶为公开读'],
      ['num', 'storage.presign_ttl', '上传签名有效期（秒）', '默认 900；R2/S3 最高 3600（约 1 小时，传 4GB 大文件建议 3600），腾讯云 COS 上限 900'],
    ],
  },
  {
    id: 'mail', name: '邮件', icon: 'envelope',
    fields: [
      ['switch', 'smtp.enabled', '启用 SMTP', '开启后前台才会出现「忘记密码」'],
      ['text', 'smtp.host', 'SMTP 服务器', '如 smtp.qq.com / smtp.163.com'],
      ['num', 'smtp.port', '端口', '465（SSL）/ 587（STARTTLS）/ 25'],
      ['select', 'smtp.secure', '加密方式', '', [['ssl', 'SSL（465）'], ['tls', 'STARTTLS（587）'], ['none', '不加密（25）']]],
      ['text', 'smtp.user', '登录账号', '通常是完整邮箱地址'],
      ['password', 'smtp.pass', '密码 / 授权码', 'QQ、163 邮箱要用「授权码」，不是登录密码'],
      ['text', 'smtp.from', '发件人邮箱', '留空则用登录账号'],
      ['text', 'smtp.from_name', '发件人显示名', '留空则用站点名称'],
    ],
  },
];

function settingRow(f, values) {
  const [kind, key, label, hint, extra] = f;
  const val = values[key] ?? '';
  const fid = 'set-' + String(key).replace(/[^a-zA-Z0-9_-]/g, '-');

  if (kind === 'divider') {
    return `<div class="set-divider"><span>${escapeHtml(key)}</span>${label ? `<em>${escapeHtml(label)}</em>` : ''}</div>`;
  }

  if (kind === 'switch') {
    const on = val === '1' || val === 'true';
    return `
      <label class="set-switch-row">
        <span class="set-switch-text">
          <b>${escapeHtml(label)}</b>
          ${hint ? `<em>${escapeHtml(hint)}</em>` : ''}
        </span>
        <span class="sw-wrap">
          <span class="sw ${on ? 'on' : ''}">
            <input type="checkbox" data-key="${key}" ${on ? 'checked' : ''}>
            <i></i>
          </span>
          <em class="sw-state">${on ? '开启' : '关闭'}</em>
        </span>
      </label>`;
  }

  if (kind === 'select') {
    const opts = (extra || []).map(([v, t]) =>
      `<option value="${v}" ${String(val) === String(v) ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('');
    return `
      <div class="set-row">
        <label for="${fid}">${escapeHtml(label)}${hint ? `<em>${escapeHtml(hint)}</em>` : ''}</label>
        <select class="input" id="${fid}" data-key="${key}">${opts}</select>
      </div>`;
  }

  if (kind === 'textarea') {
    const rows = extra || 3;
    return `
      <div class="set-row">
        <label for="${fid}">${escapeHtml(label)}${hint ? `<em>${escapeHtml(hint)}</em>` : ''}</label>
        <textarea class="textarea" id="${fid}" data-key="${key}" rows="${rows}">${escapeHtml(val)}</textarea>
      </div>`;
  }

  if (kind === 'num') {
    return `
      <div class="set-row compact">
        <label for="${fid}">${escapeHtml(label)}${hint ? `<em>${escapeHtml(hint)}</em>` : ''}</label>
        <input class="input" type="number" id="${fid}" data-key="${key}" value="${escapeHtml(val)}" min="0">
      </div>`;
  }

  const type = kind === 'password' ? 'password' : 'text';
  return `
    <div class="set-row">
      <label for="${fid}">${escapeHtml(label)}${hint ? `<em>${escapeHtml(hint)}</em>` : ''}</label>
      <input class="input" type="${type}" id="${fid}" data-key="${key}" value="${escapeHtml(val)}" autocomplete="off">
    </div>`;
}

async function renderSettings() {
  const d = await get('/api/admin/settings');
  const values = d.values || {};
  const env = d.env || {};
  const eff = d.effective || {};
  const siteName = values['site.name'] || eff.name || '未命名站点';

  main.innerHTML = `
    <div class="admin-head">
      <div>
        <h2 class="admin-title">站点设置</h2>
        <div class="admin-sub">站点名、SEO、运营开关、积分与邮件 —— 改完点保存即时生效</div>
      </div>
      <div class="row gap-8">
        <a class="btn btn-ghost btn-sm" href="index.html" target="_blank">看前台 ↗</a>
      </div>
    </div>

    <div class="set-tabs" id="set-tabs" role="group" aria-label="设置分类">
      ${SETTING_TABS.map((t, i) => `
        <button class="set-tab ${i === 0 ? 'active' : ''}" data-tab="${t.id}">${icon(t.icon, 14)} ${t.name}</button>
      `).join('')}
    </div>

    <div id="set-body">
      ${SETTING_TABS.map((t, i) => `
        <div class="set-panel ${i === 0 ? 'show' : ''}" data-panel="${t.id}">
          <div class="admin-section">
            ${t.fields.map((f) => settingRow(f, values)).join('')}
            ${t.id === 'seo' ? `
            <div class="set-divider"><span>搜索引擎主动推送</span><em>保存上方配置后点击，把站点公开 URL 推送给 IndexNow（Bing 等）与百度</em></div>
            <div class="row gap-8 wrap" style="align-items:center">
              <button type="button" class="btn btn-soft btn-sm" id="seo-push-btn">提交 URL 到搜索引擎</button>
              <span class="text-3" style="font-size:12px">百度普通收录受每日配额限制；未填写的渠道会自动跳过</span>
            </div>
            <div class="text-3" id="seo-push-result" style="font-size:12px;margin-top:8px;white-space:pre-wrap"></div>` : ''}
          </div>
        </div>
      `).join('')}
    </div>

    <div class="set-actions">
      <div class="text-3" style="font-size:12px">
        当前站点名：<b style="color:var(--text)">${escapeHtml(siteName)}</b>
        <span style="opacity:.6">· 保存后导航与标题会立即更新</span>
      </div>
      <div class="row gap-8">
        <button class="btn btn-ghost btn-sm" id="set-reset">恢复默认</button>
        <button class="btn btn-primary" id="set-save">保存设置</button>
      </div>
    </div>

    <div class="admin-section" style="margin-top:18px">
      <h3 class="admin-card-title"><span class="bar"></span>环境检测</h3>
      <div class="env-grid">
        <div class="env-item ${env.zip ? 'ok' : 'warn'}">
          <b>ZipArchive</b><span>${env.zip ? '可用 · 支持主题包与备份' : '未开启 · 主题上传与备份不可用'}</span>
        </div>
        <div class="env-item ${env.openssl ? 'ok' : 'warn'}">
          <b>OpenSSL</b><span>${env.openssl ? '可用 · 支持 SSL 邮件' : '未开启 · 无法用 465 端口发信'}</span>
        </div>
        <div class="env-item ok">
          <b>PHP ${escapeHtml(env.phpVersion || '')}</b><span>上传上限 ${escapeHtml(env.uploadMax || '-')} · POST ${escapeHtml(env.postMax || '-')}</span>
        </div>
      </div>
    </div>

    <div class="admin-section" style="margin-top:18px">
      <h3 class="admin-card-title"><span class="bar"></span>存储连通性</h3>
      <div class="row gap-12 wrap" style="align-items:center;justify-content:space-between">
        <div style="max-width:520px;font-size:13px;color:var(--text-2);line-height:1.8">
          保存上面的存储配置后，点这里实际写一个探针文件再删掉，验证 Key、Bucket 与权限是否可用。
        </div>
        <button class="btn btn-soft" id="storage-test-btn">测试连接</button>
      </div>
      <div class="text-3" id="storage-test-result" style="font-size:12px;margin-top:10px"></div>
    </div>

    <div class="admin-section" style="margin-top:18px">
      <h3 class="admin-card-title"><span class="bar"></span>数据备份</h3>
      <div class="row gap-12 wrap" style="align-items:center;justify-content:space-between">
        <div style="max-width:520px">
          <div style="font-size:13px;color:var(--text-2);line-height:1.8">
            打包导出数据库（建表语句 + 全部数据）与 uploads 目录，生成一个 zip 直接下载。
            虚拟主机没有 SSH 也能备份，建议每月做一次。
          </div>
          <div class="text-3" style="font-size:11.5px;margin-top:6px" id="backup-info">正在统计…</div>
        </div>
        <button class="btn btn-soft" id="backup-btn">下载备份</button>
      </div>
    </div>

    <div class="admin-section" style="margin-top:18px" id="restore-box">
      <h3 class="admin-card-title"><span class="bar"></span>导入备份（恢复数据）</h3>
      <div class="text-3" style="font-size:12.5px;line-height:1.8;color:var(--text-2)">
        用本站导出的备份 zip 恢复数据。<b style="color:var(--text-amber)">这会覆盖当前全部数据与上传文件</b>，
        导入前系统会自动为当前数据留一份快照。仅站长可操作。
      </div>
      <div class="row gap-8 wrap" style="margin-top:12px;align-items:center">
        <input type="file" id="restore-file" accept=".zip,application/zip" style="display:none">
        <button class="btn btn-soft" id="restore-pick">选择备份文件</button>
        <button class="btn btn-primary" id="restore-start" disabled>开始导入</button>
        <span class="text-3" id="restore-filename" style="font-size:12px"></span>
      </div>
      <div id="restore-preview" style="margin-top:12px"></div>
      <div id="restore-result" style="margin-top:12px"></div>
    </div>

    <div class="admin-section" style="margin-top:18px" id="mail-test-box">
      <h3 class="admin-card-title"><span class="bar"></span>测试发信</h3>
      <div class="row gap-8" style="flex-wrap:wrap">
        <input class="input" id="test-mail-to" placeholder="收件邮箱，留空发给当前账号" aria-label="测试邮件收件邮箱" style="max-width:320px">
        <button class="btn btn-soft btn-sm" id="test-mail-btn">发送测试邮件</button>
        <span class="text-3" style="font-size:12px">先把上面的 SMTP 配置保存，再点这里验证</span>
      </div>
    </div>
  `;

  /* tab 切换 */
  main.querySelectorAll('[data-tab]').forEach((b) => {
    b.addEventListener('click', () => {
      main.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x === b));
      main.querySelectorAll('[data-panel]').forEach((p) => p.classList.toggle('show', p.dataset.panel === b.dataset.tab));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  /* 开关：点击当下就更新颜色与「开启/关闭」文字，不必等保存后刷新 */
  main.querySelectorAll('.sw input[type="checkbox"]').forEach((el) => {
    el.addEventListener('change', () => {
      el.closest('.sw')?.classList.toggle('on', el.checked);
      const state = el.closest('.sw-wrap')?.querySelector('.sw-state');
      if (state) state.textContent = el.checked ? '开启' : '关闭';
    });
  });

  /* 保存 */
  $('#set-save').addEventListener('click', async () => {
    const btn = $('#set-save');
    const payload = {};
    main.querySelectorAll('[data-key]').forEach((el) => {
      payload[el.dataset.key] = el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value.trim();
    });
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      await post('/api/admin/settings', { values: payload });
      toast('已保存，正在刷新…', 'success');
      setTimeout(() => location.reload(), 600);
    } catch (e) {
      toast(e.message, 'error');
      btn.disabled = false;
      btn.textContent = '保存设置';
    }
  });

  /* 恢复默认 */
  $('#set-reset').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '恢复默认设置',
      message: '会把站点名、SEO、开关、积分规则等全部恢复为出厂值，站点内容与用户数据不受影响。',
      confirmText: '恢复默认',
      danger: true,
    });
    if (!ok) return;
    try {
      await post('/api/admin/settings/reset', {});
      toast('已恢复默认', 'success');
      setTimeout(() => location.reload(), 500);
    } catch (e) {
      toast(e.message, 'error');
    }
  });

  /* SEO 主动推送 */
  $('#seo-push-btn')?.addEventListener('click', async () => {
    const btn = $('#seo-push-btn');
    const out = $('#seo-push-result');
    btn.disabled = true;
    out.textContent = '正在提交，请稍候…';
    try {
      const r = await post('/api/admin/seo/push', {});
      const lines = (r.results || []).map((x) => {
        const name = x.engine === 'indexnow' ? 'IndexNow' : '百度';
        return `${x.ok ? '✓' : '✗'} ${name}：${x.message || ''}`;
      });
      out.textContent = lines.join('\n') || '已完成';
      const allOk = (r.results || []).length > 0 && (r.results || []).every((x) => x.ok);
      toast(allOk ? '推送请求已完成' : '部分渠道推送失败，请查看结果', allOk ? 'success' : 'info');
    } catch (e) {
      out.textContent = e.message || '推送失败';
      toast(e.message || '推送失败', 'error');
    } finally {
      btn.disabled = false;
    }
  });

  /* 存储连通性测试 */
  $('#storage-test-btn').addEventListener('click', async () => {
    const btn = $('#storage-test-btn');
    const out = $('#storage-test-result');
    btn.disabled = true;
    btn.textContent = '测试中…';
    out.textContent = '';
    try {
      const r = await post('/api/admin/storage/test', {});
      out.style.color = 'var(--text-green)';
      out.innerHTML = `${icon('check', 13)} ${escapeHtml(r.message || '连接正常')}`;
    } catch (e) {
      out.style.color = 'var(--text-red)';
      const dbg = e.data && e.data.debug;
      if (dbg && typeof dbg === 'object') {
        out.innerHTML = `<div style="font-weight:600;margin-bottom:6px">${icon('close', 13)} ` + escapeHtml(e.message).replace(/\n/g, '<br>') + '</div>'
          + '<pre style="margin:0;padding:10px;border-radius:8px;background:var(--surface-2);border:1px solid var(--border);'
          + 'font-family:var(--mono);font-size:11.5px;line-height:1.7;white-space:pre-wrap;word-break:break-all;color:var(--text-2)">'
          + Object.entries(dbg).filter(([, v]) => v !== '' && v !== null)
              .map(([k, v]) => escapeHtml(k) + '：' + escapeHtml(String(v)))
              .join('\n')
          + '</pre>';
      } else {
        out.innerHTML = `${icon('close', 13)} ` + escapeHtml(e.message);
      }
    }
    btn.disabled = false;
    btn.textContent = '测试连接';
  });

  /* 数据备份 */
  const fmtSize = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1024).toFixed(0) + ' KB';
  get('/api/admin/backup/info').then((b) => {
    const el = $('#backup-info');
    if (!el) return;
    if (!b.zip) {
      el.textContent = '服务器未启用 ZipArchive 扩展，无法打包备份';
      el.style.color = 'var(--text-amber)';
      return;
    }
    el.textContent = `预计包含 ${b.rows} 行数据 · ${fmtSize(b.uploadsBytes || 0)} 文件`;
  }).catch(() => {});

  $('#backup-btn').addEventListener('click', () => {
    toast('正在打包，文件较大时需要等一会儿…', 'info');
    location.href = apiUrl('/api/admin/backup');
  });

  /* 导入备份 */
  (() => {
    const fileInput = $('#restore-file');
    const pickBtn = $('#restore-pick');
    const startBtn = $('#restore-start');
    const nameEl = $('#restore-filename');
    const preview = $('#restore-preview');
    const result = $('#restore-result');
    if (!fileInput) return;
    let token = '';

    const previewHtml = (d) => {
      const warn = (d.warnings || []).map((w) => `<div style="color:var(--text-amber);font-size:12px;margin-top:4px">⚠ ${escapeHtml(w)}</div>`).join('');
      const bad = !d.compatible;
      return `<div style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;background:var(--surface-2)">
        <div style="font-size:13px;font-weight:600;margin-bottom:6px">备份信息</div>
        <div class="text-3" style="font-size:12.5px;line-height:1.9">
          站点：${escapeHtml(d.site || '未知')} · 版本：${escapeHtml(d.version || '未知')}<br>
          备份时间：${escapeHtml(d.createdAt || '未知')} · 数据库：${escapeHtml(d.driver)}<br>
          SQL：${fmtSize(d.sqlBytes || 0)} · 文件：${d.uploadCount || 0} 个
        </div>
        ${warn}
        ${bad ? `<div style="color:var(--text-red);font-size:12.5px;margin-top:8px;font-weight:600">数据库类型不一致，导入很可能失败，建议改用同类型备份。</div>` : ''}
      </div>`;
    };

    pickBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files[0];
      if (!f) return;
      token = '';
      startBtn.disabled = true;
      nameEl.textContent = f.name;
      preview.innerHTML = '<div class="text-3" style="font-size:12.5px">正在校验备份包…</div>';
      result.innerHTML = '';
      const fd = new FormData();
      fd.append('file', f);
      try {
        const d = await api('/api/admin/restore/precheck', { method: 'POST', form: fd });
        token = d.token;
        preview.innerHTML = previewHtml(d);
        startBtn.disabled = false;
      } catch (e) {
        token = '';
        preview.innerHTML = `<div style="color:var(--text-red);font-size:12.5px">校验失败：${escapeHtml(e.message)}</div>`;
      }
    });

    startBtn.addEventListener('click', async () => {
      if (!token) { toast('请先选择并校验备份文件', 'error'); return; }
      const ok = await confirmDialog({
        title: '确认导入备份',
        message: '这会覆盖当前全部数据（账号、帖子、资源、设置）与上传文件，且不可撤销。系统已自动为当前数据留快照。',
        confirmText: '我已了解，继续',
        danger: true,
      });
      if (!ok) return;
      const typed = await promptModal({ title: '高危操作确认', label: '请输入「导入」两个字确认：', placeholder: '导入' });
      if (typed === null || typed.trim() !== '导入') { toast('输入不匹配，已取消', 'info'); return; }

      startBtn.disabled = true;
      pickBtn.disabled = true;
      startBtn.textContent = '导入中…';
      result.innerHTML = '<div class="text-3" style="font-size:12.5px">正在恢复数据，请勿关闭页面…</div>';
      try {
        const d = await post('/api/admin/restore', { token });
        result.innerHTML = `<div style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;background:var(--surface-2)">
          <div style="color:var(--text-green);font-size:13px;font-weight:600;margin-bottom:6px">导入完成</div>
          <div class="text-3" style="font-size:12.5px;line-height:1.9">
            已执行 ${d.statements.executed} 条 SQL · 恢复 ${d.files} 个文件<br>
            导入前快照：<b>${escapeHtml(d.snapshot || '')}</b>（位于 ${escapeHtml(d.snapshotPath || 'storage/backups/')}）
          </div>
          <div style="color:var(--text-amber);font-size:12.5px;margin-top:8px">请重新登录后台以刷新会话，并确认前台数据是否正常。</div>
        </div>`;
        toast('导入完成', 'success');
      } catch (e) {
        result.innerHTML = `<div style="color:var(--text-red);font-size:12.5px">导入失败：${escapeHtml(e.message)}<br>当前数据已自动回滚，导入前快照仍保留在 storage/backups/。</div>`;
        toast('导入失败', 'error');
      } finally {
        startBtn.disabled = false;
        pickBtn.disabled = false;
        startBtn.textContent = '开始导入';
      }
    });
  })();

  /* 测试发信 */
  $('#test-mail-btn').addEventListener('click', async () => {
    const btn = $('#test-mail-btn');
    btn.disabled = true;
    btn.textContent = '发送中…';
    try {
      const r = await post('/api/admin/settings/test-mail', { to: $('#test-mail-to').value.trim() });
      toast('已发送到 ' + r.to + '，请查收（含垃圾箱）', 'success');
    } catch (e) {
      toast(e.message, 'error');
    }
    btn.disabled = false;
    btn.textContent = '发送测试邮件';
  });
}

/* ---------------- 部署实时日志 ----------------
 * 部署要跑十几秒到一分钟，光转圈看不出卡在哪。
 * 后端每走一步往 storage/deploy-progress.log 追加一行 JSON，
 * 这里按字节偏移轮询增量，画成一块终端。
 */
const dpLog = {
  lines: [],
  offset: 0,
  percent: 0,
  lastMs: 0,
  running: false,
  finished: false,
  ok: null,
  epoch: 0,
  fails: 0,
  follow: true,
  open: true,
  timer: null,
  tick: null,
  beginAt: 0,     // 本地点下按钮的时间（秒），用来判断轮询读到的是不是"这一轮"
  runStart: 0,    // 服务端 start 行里的 epoch
  awaiting: false,// 部署请求还没返回
};

const DP_LEVELS = ['start', 'step', 'info', 'ok', 'warn', 'error', 'done'];

function dpLevel(l) {
  const lv = String((l && l.level) || 'info');
  return DP_LEVELS.includes(lv) ? lv : 'info';
}

function dpLineHtml(l) {
  const ms = Number(l && l.ms) || 0;
  const rel = dpLevel(l) === 'start' ? '' : '+' + (ms / 1000).toFixed(1) + 's';
  return `<div class="dp-line lv-${dpLevel(l)}">`
    + `<span class="dp-time">${escapeHtml(String((l && l.t) || ''))}</span>`
    + `<span class="dp-rel">${rel}</span>`
    + `<span class="dp-msg">${escapeHtml(String((l && l.msg) != null ? l.msg : ''))}</span>`
    + `</div>`;
}

function dpElapsedText() {
  if (dpLog.running && dpLog.epoch) {
    return Math.max(0, Date.now() / 1000 - dpLog.epoch).toFixed(1) + 's';
  }
  return dpLog.lastMs ? (dpLog.lastMs / 1000).toFixed(1) + 's' : '0.0s';
}

function dpPaint() {
  const box = $('#dp-log');
  if (!box) return;
  const term = $('#dp-term');
  if (!term) return;

  if (dpLog.lines.length) {
    term.innerHTML = dpLog.lines.map(dpLineHtml).join('');
    if (dpLog.follow) term.scrollTop = term.scrollHeight;
  } else {
    term.innerHTML = `<div class="dp-empty">${dpLog.running ? '正在启动…' : '还没有运行过部署'}</div>`;
  }

  const state = dpLog.running ? 'running' : (dpLog.finished ? (dpLog.ok ? 'ok' : 'fail') : 'idle');
  box.dataset.state = state;
  box.hidden = !(dpLog.lines.length || dpLog.running);
  box.classList.toggle('is-collapsed', !dpLog.open);

  const title = $('#dp-log-title');
  if (title) {
    title.textContent = dpLog.running ? '部署中'
      : dpLog.finished ? (dpLog.ok ? '部署成功' : '部署失败')
      : '部署日志';
  }
  const pct = $('#dp-log-pct');
  if (pct) pct.textContent = dpLog.percent + '%';
  const bar = $('#dp-log-bar');
  if (bar) bar.style.width = Math.max(0, Math.min(100, dpLog.percent)) + '%';
  const el = $('#dp-log-elapsed');
  if (el) el.textContent = dpElapsedText();
  const tg = $('#dp-log-toggle');
  if (tg) tg.textContent = dpLog.open ? '收起' : '展开';
  const jump = $('#dp-jump');
  if (jump) jump.classList.toggle('show', !dpLog.follow && dpLog.lines.length > 8);
}

async function dpPoll() {
  if (!dpLog.running && dpLog.finished) return;

  try {
    const r = await get('/api/admin/deploy/progress?since=' + dpLog.offset);
    dpLog.fails = 0;

    if (r.reset) {
      // 日志被新一轮重写了：本地提示保留，服务端的旧行丢掉
      dpLog.lines = dpLog.lines.filter((l) => l.local);
      dpLog.offset = 0;
    }

    const fresh = Array.isArray(r.lines) ? r.lines : [];

    // 识别轮次：文件里可能还躺着上一次部署的记录，别拿它的 done 当本轮结束
    const st = fresh.find((l) => l.level === 'start');
    if (st && st.epoch) {
      dpLog.runStart = Number(st.epoch);
      dpLog.epoch = Number(st.epoch);
    }
    const beginSec = Math.floor((dpLog.beginAt || 0) / 1000);
    const stale = beginSec > 0 && dpLog.runStart > 0 && dpLog.runStart < beginSec - 1;
    if (stale || (beginSec > 0 && !dpLog.runStart && r.finished)) {
      // 还是上一轮的尾巴：从头再读，等这一轮的 start 出现
      dpLog.lines = dpLog.lines.filter((l) => l.local);
      dpLog.offset = 0;
      dpLog.percent = 0;
      dpPaint();
      return;
    }

    if (fresh.length) {
      let startAt = -1;
      for (let i = 0; i < fresh.length; i++) if (fresh[i].level === 'start') startAt = i;
      if (startAt >= 0) {
        dpLog.lines = fresh.slice(startAt);
        dpLog.finished = false;
        dpLog.ok = null;
        dpLog.percent = 0;
      } else {
        dpLog.lines.push(...fresh.filter((l) => !l.local));
      }
    }
    dpLog.offset = Number(r.next) || dpLog.offset;

    dpLog.percent = Number(r.percent) || dpLog.percent || 0;
    dpLog.lastMs = Number(r.ms) || dpLog.lastMs || 0;
    dpLog.running = !!r.running && !r.finished;
    if (r.finished) {
      dpLog.finished = true;
      dpLog.ok = !!(r.result && r.result.ok);
    }

    dpPaint();
    if (r.running && !dpLog.timer) dpStartPolling();
    // 请求还在途时就别停：响应回来后 dpEndRun 会统一收尾
    if (r.finished && !dpLog.awaiting) dpStopPolling();
  } catch (e) {
    // 单次失败不致命（换页、网络抖动），连续多次才放弃
    dpLog.fails++;
    if (dpLog.fails >= 8) {
      dpStopPolling();
      dpLog.lines.push({
        t: new Date().toTimeString().slice(0, 8),
        ms: dpLog.lastMs,
        level: 'error',
        pct: dpLog.percent,
        msg: '进度接口连续失败：' + (e && e.message ? e.message : e)
          + '。部署可能仍在后台跑，稍后刷新本页看「最近一次部署」。',
      });
      dpLog.running = false;
      dpPaint();
    }
  }
}

function dpStartPolling() {
  if (dpLog.timer) return;
  dpLog.timer = setInterval(dpPoll, 400);
  if (!dpLog.tick) {
    dpLog.tick = setInterval(() => {
      if (!dpLog.running) return;
      const el = $('#dp-log-elapsed');
      if (el) el.textContent = dpElapsedText();
    }, 200);
  }
  dpPoll();
}

function dpStopPolling() {
  if (dpLog.timer) { clearInterval(dpLog.timer); dpLog.timer = null; }
  if (dpLog.tick) { clearInterval(dpLog.tick); dpLog.tick = null; }
}

/** 点按钮后的统一起手：清空面板、立刻开始拉日志（请求本身要挂十几秒，不能等它返回） */
function dpBeginRun(isRollback = false) {
  dpLog.lines = [];
  dpLog.offset = 0;
  dpLog.percent = 0;
  dpLog.lastMs = 0;
  dpLog.epoch = Math.floor(Date.now() / 1000);
  dpLog.running = true;
  dpLog.finished = false;
  dpLog.ok = null;
  dpLog.fails = 0;
  dpLog.follow = true;
  dpLog.open = true;
  dpLog.beginAt = Date.now() / 1000;
  dpLog.runStart = 0;
  dpLog.awaiting = true;
  dpLog.lines.push({
    t: new Date().toTimeString().slice(0, 8),
    ms: 0,
    level: 'step',
    pct: 0,
    local: true,
    msg: isRollback ? '正在连接回滚通道…' : '正在连接部署通道…',
  });
  dpPaint();
  dpStartPolling();
}

/** 请求返回后的统一收尾：把最后几行刷出来，没等到 done 就自己补一条 */
async function dpEndRun(ok) {
  dpLog.awaiting = false;
  dpLog.running = true;
  await dpPoll();
  dpStopPolling();
  dpLog.running = false;

  if (!dpLog.finished) {
    dpLog.finished = true;
    dpLog.ok = ok;
    if (!dpLog.lines.some((l) => l.level === 'done')) {
      dpLog.lines.push({
        t: new Date().toTimeString().slice(0, 8),
        ms: dpLog.lastMs,
        level: 'done',
        ok,
        pct: dpLog.percent,
        msg: (ok ? '✔ 已完成' : '✘ 失败')
          + '（服务端没有写出收尾记录，详见上方日志或主机错误日志）',
      });
    }
  }
  dpPaint();
}

function mountDeployLog() {
  const box = $('#dp-log');
  const term = $('#dp-term');
  if (!box || !term) return;

  dpPaint();

  term.addEventListener('scroll', () => {
    dpLog.follow = term.scrollHeight - term.scrollTop - term.clientHeight < 48;
    const jump = $('#dp-jump');
    if (jump) jump.classList.toggle('show', !dpLog.follow && dpLog.lines.length > 8);
  });

  const tg = $('#dp-log-toggle');
  if (tg) tg.addEventListener('click', () => {
    dpLog.open = !dpLog.open;
    dpPaint();
  });

  const jump = $('#dp-jump');
  if (jump) jump.addEventListener('click', () => {
    dpLog.follow = true;
    term.scrollTop = term.scrollHeight;
    jump.classList.remove('show');
  });

  const cp = $('#dp-log-copy');
  if (cp) cp.addEventListener('click', async () => {
    const text = dpLog.lines.map((l) => {
      const ms = ((Number(l.ms) || 0) / 1000).toFixed(1);
      return `${l.t || '--:--:--'}  +${ms}s  [${l.level}]  ${l.msg}`;
    }).join('\n');
    if (!text) { toast('还没有日志', 'info'); return; }
    try {
      await navigator.clipboard.writeText(text);
      toast('日志已复制', 'success');
    } catch (_) {
      toast('复制失败，请手动选中文本', 'error');
    }
  });

  // 刷新页面时如果部署还在跑，自动接上
  if (dpLog.running) dpStartPolling();
  else dpPoll();
}

/* ---------------- 代码部署 ---------------- */
async function renderDeploy() {
  const d = await get('/api/admin/deploy/status');
  const c = d.config || {};
  const env = d.env || {};
  const secret = d.secret || '';
  const last = d.last;

  const envBadge = (ok, label, bad) =>
    `<span class="tag ${ok ? 'tag-green' : 'tag-amber'}" style="font-size:11px">${ok ? icon('check', 12) : icon('alert', 12)} ${escapeHtml(ok ? label : bad)}</span>`;

  main.innerHTML = `
    <div class="admin-head">
      <div>
        <h2 class="admin-title">代码部署</h2>
        <div class="admin-sub">把代码放 Git 仓库，改动推上去后自动更新到本站</div>
      </div>
      <div class="row gap-8">
        <button class="btn btn-primary" id="dp-run">立即部署</button>
      </div>
    </div>

    <div class="admin-section dp-log" id="dp-log" data-state="idle" hidden>
      <div class="dp-log-head">
        <div class="dp-log-title">
          <span class="dp-dot"></span>
          <span id="dp-log-title">部署日志</span>
          <span class="dp-elapsed" id="dp-log-elapsed">0.0s</span>
        </div>
        <div class="row gap-8" style="align-items:center">
          <span class="dp-pct" id="dp-log-pct">0%</span>
          <button type="button" class="btn btn-ghost btn-sm" id="dp-log-copy">复制</button>
          <button type="button" class="btn btn-ghost btn-sm" id="dp-log-toggle">收起</button>
        </div>
      </div>
      <div class="dp-bar"><i id="dp-log-bar"></i></div>
      <div class="dp-term" id="dp-term"></div>
      <div style="text-align:center;padding:0 12px 10px">
        <button type="button" class="dp-jump" id="dp-jump">回到最新 ↓</button>
      </div>
    </div>

    <div class="admin-section">
      <h3 class="admin-card-title"><span class="bar"></span>运行环境</h3>
      <div class="row gap-12 wrap">
        ${envBadge(env.zip, 'ZipArchive 可用', '缺 ZipArchive，无法解压代码包')}
        ${envBadge(env.canExec, '可执行命令（用 git pull）', '不能执行命令，将走压缩包下载')}
        ${envBadge(env.git, '检测到 .git 目录', '无 .git，走压缩包下载')}
      </div>
      <div class="text-3" style="font-size:12px;margin-top:10px;line-height:1.8">
        ${env.canExec && env.git
          ? '服务器能执行 git，部署时会优先 <code>git pull</code>，比下载整包快。'
          : '当前走「下载仓库压缩包 → 解压覆盖」的方式，不依赖 git 命令，虚拟主机也能用。'}
      </div>
    </div>

    <div class="admin-section" style="margin-top:18px">
      <h3 class="admin-card-title"><span class="bar"></span>部署通道</h3>
      ${d.remote === null ? `
        <div class="text-3" style="font-size:12.5px;line-height:1.85">
          ${secret ? 'deploy.php 没有响应（连接超时或被防火墙丢弃）。' : '还没有部署密钥，deploy.php 暂时无法自检。'}
          生成密钥后再刷新本页就会显示通道状态。
        </div>` : d.remote.ok === false ? `
        <div class="tips-box" style="background:rgba(251,113,133,.06);border-color:rgba(251,113,133,.28);color:var(--text-red)">
          <div>
            <b>后台连不上 deploy.php</b>
            <div style="margin-top:6px;font-size:12.5px;line-height:1.9">${escapeHtml(d.remote.error || '未知原因')}</div>
            <div style="margin-top:8px;font-size:12px;line-height:1.9;color:var(--text-3)">
              可以按这个顺序排除：① 用浏览器直接打开下面的 Webhook 地址，看是否返回一段 JSON；
              ② 主机面板里关掉「网站防火墙 / 防跨站攻击」再试；
              ③ 站点套了 CDN 时，把回源请求放行或临时关闭该域名在 CDN 上的安全策略。
            </div>
          </div>
        </div>` : `
        <div class="row gap-12 wrap" style="align-items:center">
          <span class="tag tag-green" style="font-size:11px">${icon('check', 12)} 通道正常</span>
          <span class="text-3" style="font-size:12px">
            deploy.php v${escapeHtml(d.remote.version || '')} · ${escapeHtml(d.remote.git || '')}
            ${d.remote.zip === false ? ' · 缺 ZipArchive' : ''}
          </span>
        </div>`}
    </div>

    <div class="admin-section" style="margin-top:18px">
      <h3 class="admin-card-title"><span class="bar"></span>代码仓库</h3>
      <div class="set-row">
        <label>平台</label>
        <select class="input" data-k="repo.provider" aria-label="代码托管平台">
          <option value="gitee" ${c.provider === 'gitee' ? 'selected' : ''}>Gitee（国内服务器推荐）</option>
          <option value="github" ${c.provider === 'github' ? 'selected' : ''}>GitHub</option>
        </select>
      </div>
      <div class="set-row">
        <label>仓库路径</label>
        <div class="row gap-8 repo-path">
          <input class="input" data-k="repo.owner" aria-label="仓库所有者或组织名" value="${escapeHtml(c.owner || '')}" placeholder="用户名 / 组织名" style="flex:1">
          <span class="text-3">/</span>
          <input class="input" data-k="repo.name" aria-label="仓库名称" value="${escapeHtml(c.name || '')}" placeholder="仓库名" style="flex:1">
        </div>
      </div>
      <div class="set-row">
        <label>分支</label>
        <input class="input" data-k="repo.branch" aria-label="分支名称" value="${escapeHtml(c.branch || 'main')}" placeholder="main">
      </div>
      <div class="set-row">
        <label>访问令牌<em>私有仓库必填，公开仓库可留空</em></label>
        <input class="input" type="password" data-k="repo.token" aria-label="访问令牌"
               value="${c.hasToken ? '******' : ''}" placeholder="AccessToken / Personal Access Token" autocomplete="off">
      </div>
      <div class="text-3" style="font-size:12px;margin-top:8px">
        Gitee：设置 → 私人令牌（勾选 projects 只读即可）　GitHub：Settings → Developer settings → Tokens（repo 权限）
      </div>
      <div class="row gap-8" style="margin-top:14px">
        <button class="btn btn-soft btn-sm" id="dp-save">保存仓库配置</button>
      </div>
    </div>

    <div class="admin-section" style="margin-top:18px">
      <h3 class="admin-card-title"><span class="bar"></span>Webhook 地址</h3>
      ${secret ? `
        <div class="row gap-8" style="align-items:center;flex-wrap:wrap">
          <input class="input" id="dp-webhook" aria-label="Webhook 地址" value="${escapeHtml(d.webhook)}" readonly style="flex:1;min-width:min(320px,100%);font-family:var(--mono);font-size:11.5px">
          <button class="btn btn-soft btn-sm" id="dp-copy">复制</button>
          <button class="btn btn-ghost btn-sm" id="dp-newsecret">重置密钥</button>
        </div>
        <div class="text-3" style="font-size:12px;margin-top:10px;line-height:1.8">
          到仓库的 <b>Webhooks / 钩子</b> 里新增：填上面的地址，触发事件选 <code>Push</code>，Content type 选 <code>application/json</code>。之后每次 push 都会自动部署。
        </div>
      ` : `
        <div class="tips-box" style="background:rgba(251,113,133,.06);border-color:rgba(251,113,133,.28);color:var(--text-red)">
          <div>
            <b>还没有部署密钥</b>
            <div style="margin-top:6px;font-size:12.5px">没有密钥 deploy.php 会拒绝一切请求。先生成一个，再回来配置仓库。</div>
            <button class="btn btn-primary btn-sm" id="dp-newsecret" style="margin-top:12px">生成部署密钥</button>
          </div>
        </div>
      `}
    </div>

    ${last ? `
    <div class="admin-section" style="margin-top:18px">
      <h3 class="admin-card-title"><span class="bar"></span>最近一次部署</h3>
      <div class="row gap-12 wrap" style="align-items:center">
        <span class="tag ${last.ok ? 'tag-green' : 'tag-red'}">${last.ok ? '成功' : '失败'}</span>
        <span style="font-size:13px">${escapeHtml(last.message || '')}</span>
        <span class="text-3" style="font-size:12px">${escapeHtml(last.at || '')} · ${escapeHtml(last.ip || '')}</span>
      </div>
    </div>` : ''}

    <div class="admin-section" style="margin-top:18px">
      <h3 class="admin-card-title"><span class="bar"></span>可回滚的备份</h3>
      ${(d.backups || []).length ? `
        <div class="table-wrap"><table class="table">
          <thead><tr><th>备份时间</th><th style="text-align:right">操作</th></tr></thead>
          <tbody>${d.backups.map((b) => `
            <tr>
              <td class="mono" style="font-size:12px">${escapeHtml(b)}</td>
              <td style="text-align:right"><button class="mini-btn danger" data-rollback="${escapeHtml(b)}">回滚到此</button></td>
            </tr>`).join('')}</tbody>
        </table></div>
        <div class="text-3" style="font-size:12px;margin-top:8px">每次部署前会自动备份，最多保留 8 份。回滚不会影响数据库与用户上传的文件。</div>
      ` : `<div class="text-3" style="font-size:12.5px">还没有备份。执行一次部署后，这里会按时间倒序列出。</div>`}
    </div>

    <div class="admin-section" style="margin-top:18px">
      <h3 class="admin-card-title"><span class="bar"></span>部署记录</h3>
      ${(d.history || []).length ? `
        <div class="table-wrap"><table class="table">
          <thead><tr><th>时间</th><th>结果</th><th>说明</th><th>IP</th></tr></thead>
          <tbody>${d.history.map((h) => `
            <tr>
              <td class="mono" style="font-size:11.5px">${escapeHtml(h.at || '')}</td>
              <td><span class="tag ${h.ok ? 'tag-green' : 'tag-red'}" style="font-size:10px">${h.ok ? '成功' : '失败'}</span></td>
              <td class="text-2" style="font-size:12px">${escapeHtml(h.message || '')}</td>
              <td class="text-3 mono" style="font-size:11px">${escapeHtml(h.ip || '')}</td>
            </tr>`).join('')}</tbody>
        </table></div>
      ` : `<div class="text-3" style="font-size:12.5px">还没有部署记录。</div>`}
    </div>
  `;

  /* 实时日志：一进页面就接上（可能正在部署，也可能只是显示上一次的） */
  mountDeployLog();

  /* 保存仓库配置 */
  $('#dp-save').addEventListener('click', async () => {
    const btn = $('#dp-save');
    const values = {};
    main.querySelectorAll('[data-k]').forEach((el) => {
      if (el.value.trim() === '******') return;   // 掩码表示不修改
      values[el.dataset.k] = el.value.trim();
    });
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      await post('/api/admin/settings', { values });
      toast('仓库配置已保存', 'success');
      renderDeploy();
    } catch (e) {
      toast(e.message, 'error');
      btn.disabled = false;
      btn.textContent = '保存仓库配置';
    }
  });

  /* 生成密钥 */
  const mk = async () => {
    const ok = await confirmDialog({
      title: '生成部署密钥',
      message: '旧密钥会立即失效，已配置的 webhook 需要同步更新成新地址。',
      confirmText: '生成',
      danger: true,
    });
    if (!ok) return;
    try {
      await get('/api/admin/deploy/secret?_=' + Date.now());
      toast('新密钥已生成', 'success');
      renderDeploy();
    } catch (e) { toast(e.message, 'error'); }
  };
  const nb = $('#dp-newsecret');
  if (nb) nb.addEventListener('click', mk);

  /* 复制 webhook */
  const cp = $('#dp-copy');
  if (cp) cp.addEventListener('click', async () => {
    const v = $('#dp-webhook').value;
    try {
      await navigator.clipboard.writeText(v);
      toast('地址已复制', 'success');
    } catch (_) {
      $('#dp-webhook').select();
      toast('请手动复制（已选中）', 'info');
    }
  });

  /* 立即部署 */
  $('#dp-run').addEventListener('click', async () => {
    const btn = $('#dp-run');
    btn.disabled = true;
    btn.textContent = '部署中…';
    dpBeginRun(false);

    let ok = false;
    try {
      let r;
      try {
        // 优先走 GET：EdgeOne 等 CDN 在边缘层直接拦浏览器 POST（纯文本 Forbidden），
        // 换关键词 / 放请求体都没用；GET 与可用的 status 同走 api.php 入口，能穿过边缘层。
        // 时间戳破缓存，确保每次都是真实部署（后端已对 deploy 接口设 no-store）。
        r = await get('/api/admin/deploy/apply?_=' + Date.now());
      } catch (err) {
        // GET 若因其他原因失败（非 403 / 网络层），退回原 POST 通道作为兜底
        if (!/403|Failed to fetch|网络/.test(String(err && err.message))) throw err;
        try {
          r = await post('/api/admin/deploy/apply', {});
        } catch (err2) {
          if (!/403/.test(String(err2 && err2.message))) throw err2;
          r = await post('/api/admin/deploy/status', { action: 'apply' });
        }
      }
      ok = !!r.ok;
      toast(r.message || '部署完成', ok ? 'success' : 'error', 6000);
    } catch (e) {
      toast(e.message, 'error', 6000);
      dpLog.lines.push({
        t: new Date().toTimeString().slice(0, 8),
        ms: Date.now() - dpLog.epoch * 1000,
        level: 'error',
        pct: dpLog.percent,
        local: true,
        msg: '部署请求失败：' + (e && e.message ? e.message : e),
      });
    }

    await dpEndRun(ok);
    renderDeploy();   // 刷新备份列表与「最近一次部署」；日志在 dpLog 里，会重新画出来
  });

  /* 回滚 */
  main.querySelectorAll('[data-rollback]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.dataset.rollback;
    const ok = await confirmDialog({
      title: '回滚到 ' + id,
      message: '会用这份备份覆盖当前代码，数据库与用户文件不受影响。回滚后建议立刻检查首页。',
      confirmText: '确认回滚',
      danger: true,
    });
    if (!ok) return;
    dpBeginRun(true);
    let done = false;
    try {
      const r = await get('/api/admin/deploy/rollback?id=' + encodeURIComponent(id) + '&_=' + Date.now());
      done = !!r.ok;
      toast(r.message || '已回滚', 'success', 5000);
    } catch (e) {
      toast(e.message, 'error', 5000);
    }
    await dpEndRun(done);
    renderDeploy();
  }));
}

/* ---------------- 在线文件编辑 ---------------- */
async function renderFiles() {
  let curDir = sessionStorage.getItem('editorDir') || '';
  let curFile = null;
  let dirty = false;
  let original = '';

  main.innerHTML = `
    <div class="admin-head">
      <div>
        <h2 class="admin-title">文件编辑</h2>
        <div class="admin-sub">直接改代码与外观；每次保存前自动备份，PHP 会先做语法检查</div>
      </div>
      <div class="row gap-8 wrap">
        <button class="btn btn-ghost btn-sm" id="fe-appearance">外观快捷</button>
        <button class="btn btn-primary btn-sm" id="fe-save" disabled>保存 (Ctrl+S)</button>
      </div>
    </div>

    <div class="editor-shell">
      <aside class="editor-tree" id="fe-tree">
        <div class="editor-crumbs" id="fe-crumbs"></div>
        <div class="editor-list" id="fe-list">加载中…</div>
      </aside>
      <section class="editor-main">
        <div class="editor-bar">
          <span class="mono" id="fe-path">未选择文件</span>
          <span class="text-3" id="fe-meta"></span>
        </div>
        <textarea class="editor-area" id="fe-code" spellcheck="false" disabled aria-label="文件内容编辑器"
          placeholder="从左侧选择要编辑的文件"></textarea>
        <div class="editor-foot">
          <span class="text-3" id="fe-hist"></span>
        </div>
      </section>
    </div>
  `;

  const tree = $('#fe-tree'), list = $('#fe-list'), code = $('#fe-code');

  /* 载入目录 */
  async function loadDir(dir) {
    curDir = dir || '';
    sessionStorage.setItem('editorDir', curDir);
    list.innerHTML = '<div class="text-3" style="padding:12px;font-size:12px">加载中…</div>';
    try {
      const d = await get('/api/admin/files?dir=' + encodeURIComponent(curDir));
      const crumbs = ['<a href="#" data-dir="">根目录</a>']
        .concat((d.crumbs || []).map((c) => `<a href="#" data-dir="${escapeHtml(c.path)}">${escapeHtml(c.name)}</a>`));
      $('#fe-crumbs').innerHTML = crumbs.join('<span class="sep">/</span>');
      $('#fe-crumbs').querySelectorAll('[data-dir]').forEach((a) => {
        a.addEventListener('click', (e) => { e.preventDefault(); loadDir(a.dataset.dir); });
      });

      if (!d.items.length) {
        list.innerHTML = '<div class="text-3" style="padding:12px;font-size:12px">这个目录没有可编辑的文件</div>';
        return;
      }
      list.innerHTML = d.items.map((it) => `
        <button type="button" class="editor-item ${it.type}" data-path="${escapeHtml(it.path)}" data-type="${it.type}">
          <span class="ico">${it.type === 'dir' ? icon('grid', 14) : (it.ext === 'php' ? icon('code', 14) : it.ext === 'css' ? icon('palette', 14) : icon('file', 14))}</span>
          <span class="nm">${escapeHtml(it.name)}</span>
          ${it.type === 'file' ? `<span class="sz">${(it.size / 1024).toFixed(1)}K</span>` : ''}
        </button>`).join('');

      list.querySelectorAll('.editor-item').forEach((el) => {
        el.addEventListener('click', () => {
          if (dirty && !confirm('当前文件有未保存的修改，确定要离开吗？')) return;
          if (el.dataset.type === 'dir') loadDir(el.dataset.path);
          else openFile(el.dataset.path, el);
        });
      });
    } catch (e) {
      list.innerHTML = `<div class="text-3" style="padding:12px;font-size:12px;color:var(--text-red)">${escapeHtml(e.message)}</div>`;
    }
  }

  /* 打开文件 */
  async function openFile(path, el) {
    try {
      const d = await get('/api/admin/files/read?path=' + encodeURIComponent(path));
      curFile = path;
      original = d.content;
      dirty = false;
      code.value = d.content;
      code.disabled = false;
      code.scrollTop = 0;
      $('#fe-path').textContent = path;
      $('#fe-meta').textContent = `${d.ext.toUpperCase()} · ${(d.size / 1024).toFixed(1)}KB · 修改于 ${d.mtime}`;
      $('#fe-save').disabled = true;
      list.querySelectorAll('.editor-item').forEach((x) => x.classList.toggle('active', x === el));
      renderHistory(d.history || []);
    } catch (e) {
      toast(e.message, 'error', 5000);
    }
  }

  function renderHistory(h) {
    const box = $('#fe-hist');
    if (!h.length) { box.textContent = '还没有历史版本'; return; }
    box.innerHTML = '历史版本：' + h.slice(0, 3).map((x) =>
      `<a href="#" data-restore="${escapeHtml(x.file)}">${escapeHtml(x.time)}</a>`).join(' · ')
      + (h.length > 3 ? ` 等 ${h.length} 份` : '');
    box.querySelectorAll('[data-restore]').forEach((a) => {
      a.addEventListener('click', async (e) => {
        e.preventDefault();
        const ok = await confirmDialog({
          title: '恢复历史版本',
          message: '会用这个版本覆盖当前内容，当前内容也会先被备份。',
          confirmText: '恢复',
        });
        if (!ok) return;
        try {
          await post('/api/admin/files/restore', { path: curFile, file: a.dataset.restore });
          toast('已恢复', 'success');
          openFile(curFile, list.querySelector('.editor-item.active'));
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  }

  /* 编辑状态 */
  code.addEventListener('input', () => {
    dirty = code.value !== original;
    $('#fe-save').disabled = !dirty;
  });

  // Tab 缩进，不跳焦点
  code.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = code.selectionStart, t = code.selectionEnd;
      code.value = code.value.slice(0, s) + '  ' + code.value.slice(t);
      code.selectionStart = code.selectionEnd = s + 2;
      code.dispatchEvent(new Event('input'));
    }
  });

  // Ctrl/Cmd + S
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (!$('#fe-save').disabled) $('#fe-save').click();
    }
  });

  /* 保存 */
  $('#fe-save').addEventListener('click', async () => {
    if (!curFile) return;
    const btn = $('#fe-save');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      const r = await post('/api/admin/files/save', { path: curFile, content: code.value });
      original = code.value;
      dirty = false;
      toast(r.message + (r.backup ? '（已备份）' : ''), 'success');
      const d = await get('/api/admin/files/read?path=' + encodeURIComponent(curFile));
      renderHistory(d.history || []);
    } catch (e) {
      toast(e.message, 'error', 7000);
      btn.disabled = false;
    }
    btn.textContent = '保存 (Ctrl+S)';
  });

  /* 外观快捷 */
  $('#fe-appearance').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '跳到外观文件',
      message: '主题样式在 themes/ 目录下，改 CSS 变量就能调整整套配色；前台大部分文案在 index.html 与 app/ 里。',
      confirmText: '去 themes 目录',
    });
    if (ok) loadDir('themes');
  });

  window.addEventListener('beforeunload', (e) => {
    if (dirty) { e.preventDefault(); e.returnValue = ''; }
  });

  await loadDir(curDir);
}

/* ---------------- 外观设计 ---------------- */
async function renderAppearance() {
  const data = await get('/api/admin/appearance');
  let cfg = JSON.parse(JSON.stringify(data.config || {}));
  const presets = data.presets || [];
  const cursorMeta = data.cursor || {};
  const cursorStyles = (cursorMeta.styles || [
    { id: 'hard', name: 'GTA 硬朗风', desc: '白底黑粗边 + 金色棱线' },
    { id: 'violet', name: '品牌紫青', desc: '紫青渐变 + 深色描边' },
    { id: 'mono', name: '极简黑白', desc: '白底细黑边，干净耐看' },
  ]).concat([{ id: 'custom', name: '自定义', desc: '上传自己的箭头与手型' }]);
  const cursorSizes = cursorMeta.sizes || [20, 24, 28, 32];
  const cursorDef = (data.defaults && data.defaults.cursor) || { enabled: true, style: 'hard', size: 24, customId: '', customs: [] };
  cfg.cursor = Object.assign({}, cursorDef, cfg.cursor || {});
  if (!Array.isArray(cfg.cursor.customs)) cfg.cursor.customs = [];
  if (typeof cfg.cursor.customId !== 'string') cfg.cursor.customId = '';
  let curStamp = Date.now();
  let frameReady = false;
  let frame = null;

  const colorFields = [
    ['brand', '主色', '按钮、链接、强调'],
    ['accent', '辅助色', '渐变与次要强调'],
    ['bg', '页面背景', '整站底色'],
    ['surface', '卡片背景', '内容块底色'],
    ['text', '正文颜色', ''],
    ['muted', '次要文字', '说明与注释'],
    ['border', '描边', '分割线与卡片边框'],
  ];

  const moduleFields = [
    ['stats', '数据统计条', '注册用户 / 资源数 / 下载量'],
    ['categories', '按分类浏览', '首页分类卡片'],
    ['featured', '编辑精选', '人工挑选的资源'],
    ['latest', '最新资源', '刚通过审核的内容'],
  ];

  main.innerHTML = `
    <div class="admin-head">
      <div>
        <h2 class="admin-title">外观设计</h2>
        <div class="admin-sub">改配色、文案、首页模块，右侧实时预览</div>
      </div>
      <div class="row gap-8">
        <button class="btn btn-ghost" id="ap-reset">恢复默认</button>
        <button class="btn btn-primary" id="ap-save">保存并发布</button>
      </div>
    </div>

    <div class="ap-shell">
      <aside class="ap-panel">
        <div class="ap-group">
          <div class="ap-group-title">预设风格</div>
          <div class="ap-presets" id="ap-presets"></div>
        </div>

        <div class="ap-group">
          <div class="ap-group-title">配色</div>
          <div class="ap-colors" id="ap-colors"></div>
          <div class="ap-row">
            <label>圆角 <b id="ap-radius-val">${cfg.colors.radius}px</b></label>
            <input type="range" min="0" max="28" step="1" data-c="radius" aria-label="圆角大小（像素）" value="${cfg.colors.radius}">
          </div>
        </div>

        <div class="ap-group">
          <div class="ap-group-title">鼠标指针<em>全站生效</em></div>
          <label class="ap-switch">
            <input type="checkbox" id="ap-cur-enabled"${cfg.cursor.enabled ? ' checked' : ''}>
            <span class="ap-switch-ui"></span>
            <span class="ap-switch-txt">启用自定义鼠标指针<em>关闭后恢复系统原生箭头与手型</em></span>
          </label>
          <div class="ap-field" style="margin-top:12px">
            <label>指针大小</label>
            <div class="ap-cursor-sizes" id="ap-cur-sizes" role="group" aria-label="指针大小"></div>
          </div>
          <div class="ap-field">
            <label>指针风格</label>
            <div class="ap-cursor-styles" id="ap-cur-styles" role="group" aria-label="指针风格"></div>
          </div>
          <div class="ap-cursor-custom" id="ap-cur-custom">
            <div class="ap-cur-lib" id="ap-cur-lib"></div>
            <div class="ap-cursor-up">
              <div class="ap-cursor-thumb" aria-hidden="true"><img id="ap-cur-def-img" alt=""></div>
              <div class="ap-cursor-uinfo"><b>默认箭头</b><span>替换当前选中组的箭头；没有选中组时新建一组</span></div>
              <button class="btn btn-soft btn-sm" type="button" id="ap-cur-def-btn">上传</button>
              <input type="file" id="ap-cur-def-file" accept="image/png,image/webp,image/jpeg" class="hidden">
            </div>
            <div class="ap-cursor-up">
              <div class="ap-cursor-thumb" aria-hidden="true"><img id="ap-cur-ptr-img" alt=""></div>
              <div class="ap-cursor-uinfo"><b>手型指针</b><span>替换当前选中组的手型；没有选中组时新建一组</span></div>
              <button class="btn btn-soft btn-sm" type="button" id="ap-cur-ptr-btn">上传</button>
              <input type="file" id="ap-cur-ptr-file" accept="image/png,image/webp,image/jpeg" class="hidden">
            </div>
            <div class="ap-cursor-up ap-cursor-zip">
              <div class="ap-cursor-uinfo"><b>上传压缩包（zip）</b><span>新建一组并保存到指针库；文件名含 default/arrow 与 pointer/hand 自动识别，≤ 5MB</span></div>
              <button class="btn btn-soft btn-sm" type="button" id="ap-cur-zip-btn">选择 zip</button>
              <input type="file" id="ap-cur-zip-file" accept=".zip,application/zip" class="hidden">
            </div>
            <div class="field-hint">上传的指针会保存在网站「我的指针」里，下次可直接点选；单张与压缩包都按当前尺寸自动缩放，热点按 32 网格比例计算（箭头左上、手型指尖）。</div>
          </div>
          <div class="ap-cursor-tip">修改会立即在本页与右侧实时预览生效；点「保存并发布」后全站生效（清 CDN 后）。</div>
        </div>

        <div class="ap-group">
          <div class="ap-group-title">首页文案</div>
          <div class="ap-field">
            <label>大标题前半</label>
            <input class="input" data-h="title" value="${escapeHtml(cfg.hero.title || '')}" maxlength="20">
          </div>
          <div class="ap-field">
            <label>大标题强调词<em>会显示成渐变色</em></label>
            <input class="input" data-h="titleAccent" value="${escapeHtml(cfg.hero.titleAccent || '')}" maxlength="20">
          </div>
          <div class="ap-field">
            <label>副标题</label>
            <textarea class="input" data-h="lead" rows="3" maxlength="120">${escapeHtml(cfg.hero.lead || '')}</textarea>
          </div>
          <div class="ap-field">
            <label>搜索框提示语</label>
            <input class="input" data-h="searchPlaceholder" value="${escapeHtml(cfg.hero.searchPlaceholder || '')}" maxlength="40">
          </div>
          <div class="ap-field">
            <label>热门标签<em>逗号分隔，最多 8 个</em></label>
            <input class="input" id="ap-tags" value="${escapeHtml((cfg.hero.tags || []).join('，'))}">
          </div>
          <div class="ap-field">
            <label>「按分类浏览」下方说明</label>
            <input class="input" data-h="catDesc" value="${escapeHtml(cfg.hero.catDesc || '')}" maxlength="60">
          </div>
          <div class="ap-field">
            <label>「编辑精选」下方说明</label>
            <input class="input" data-h="featuredDesc" value="${escapeHtml(cfg.hero.featuredDesc || '')}" maxlength="60">
          </div>
          <div class="ap-field">
            <label>「最新资源」下方说明</label>
            <input class="input" data-h="latestDesc" value="${escapeHtml(cfg.hero.latestDesc || '')}" maxlength="60">
          </div>
          <div class="ap-field">
            <label>「社区动态」下方说明</label>
            <input class="input" data-h="topicsDesc" value="${escapeHtml(cfg.hero.topicsDesc || '')}" maxlength="60">
          </div>
        </div>

        <div class="ap-group">
          <div class="ap-group-title">背景图</div>
          <div class="ap-hero" id="ap-hero">
            <div class="ap-hero-preview" id="ap-hero-preview">${cfg.hero.media ? '<img src="' + escapeHtml(cfg.hero.media) + '" alt="">' : '<span>未设置</span>'}</div>
            <div class="row gap-8">
              <button class="btn btn-soft btn-sm" id="ap-hero-upload">上传图片</button>
              <button class="btn btn-ghost btn-sm" id="ap-hero-clear">移除</button>
            </div>
            <input type="file" id="ap-hero-file" accept="image/*" class="hidden">
          </div>
          <div class="ap-row">
            <label>遮罩深浅 <b id="ap-veil-val">${cfg.hero.veil}%</b></label>
            <input type="range" min="0" max="90" step="5" data-h="veil" aria-label="首页背景遮罩深浅百分比" value="${cfg.hero.veil}">
          </div>
        </div>

        <div class="ap-group">
          <div class="ap-group-title">首页模块</div>
          <div id="ap-modules"></div>
        </div>

        <div class="ap-group">
          <div class="ap-group-title">自定义 CSS<em>进阶</em></div>
          <textarea class="input ap-css" data-x="customCss" rows="6" aria-label="自定义 CSS"
            placeholder=".selector { color: red; }">${escapeHtml(cfg.customCss || '')}</textarea>
        </div>
      </aside>

      <section class="ap-preview">
        <div class="ap-preview-bar">
          <span>实时预览</span>
          <div class="row gap-8">
            <button class="btn btn-ghost btn-sm" id="ap-refresh">刷新预览</button>
            <a class="btn btn-ghost btn-sm" href="index.html" target="_blank">新窗口打开</a>
          </div>
        </div>
        <iframe id="ap-frame" src="index.html?preview=1" title="首页预览"></iframe>
      </section>
    </div>
  `;

  frame = $('#ap-frame');

  /* ---------- 渲染预设 ---------- */
  $('#ap-presets').innerHTML = presets.map((p) => `
    <button class="ap-preset ${cfg.preset === p.id ? 'active' : ''}" data-preset="${p.id}" title="${escapeHtml(p.desc)}">
      <span class="ap-preset-dots">
        <i style="background:${p.colors.bg}"></i>
        <i style="background:${p.colors.surface}"></i>
        <i style="background:${p.colors.brand}"></i>
        <i style="background:${p.colors.text}"></i>
      </span>
      <span class="ap-preset-name">${escapeHtml(p.name)}</span>
    </button>`).join('');

  $('#ap-presets').querySelectorAll('[data-preset]').forEach((b) => {
    b.addEventListener('click', () => {
      const p = presets.find((x) => x.id === b.dataset.preset);
      if (!p) return;
      cfg.preset = p.id;
      cfg.colors = { ...p.colors };
      renderColors();
      syncColorInputs();
      update();
      $('#ap-presets').querySelectorAll('.ap-preset').forEach((x) => x.classList.toggle('active', x === b));
    });
  });

  /* ---------- 配色 ---------- */
  function renderColors() {
    $('#ap-colors').innerHTML = colorFields.map(([k, label, hint]) => `
      <div class="ap-color">
        <input type="color" data-c="${k}" aria-label="${label}颜色${hint ? '（' + hint + '）' : ''}" value="${cfg.colors[k] || '#000000'}">
        <div class="ap-color-txt">
          <span>${label}</span>
          ${hint ? `<em>${hint}</em>` : ''}
        </div>
        <code>${cfg.colors[k] || ''}</code>
      </div>`).join('');

    $('#ap-colors').querySelectorAll('input[type=color]').forEach((el) => {
      el.addEventListener('input', () => {
        cfg.colors[el.dataset.c] = el.value;
        el.closest('.ap-color').querySelector('code').textContent = el.value;
        cfg.preset = 'custom';
        update();
      });
    });
  }

  function syncColorInputs() {
    $('#ap-colors').querySelectorAll('input[type=color]').forEach((el) => {
      el.value = cfg.colors[el.dataset.c] || '#000000';
      el.closest('.ap-color').querySelector('code').textContent = el.value;
    });
    main.querySelector('[data-c="radius"]').value = cfg.colors.radius;
    $('#ap-radius-val').textContent = cfg.colors.radius + 'px';
  }

  renderColors();

  $("#ap-colors").addEventListener('input', (e) => {
    if (e.target.dataset.c === 'radius') {
      cfg.colors.radius = Number(e.target.value);
      $('#ap-radius-val').textContent = cfg.colors.radius + 'px';
      update();
    }
  });

  /* ---------- 模块开关 ---------- */
  $('#ap-modules').innerHTML = moduleFields.map(([k, label, hint]) => `
    <label class="ap-switch">
      <input type="checkbox" data-m="${k}" ${cfg.modules[k] !== false ? 'checked' : ''}>
      <span class="ap-switch-ui"></span>
      <span class="ap-switch-txt">${label}${hint ? `<em>${hint}</em>` : ''}</span>
    </label>`).join('');

  $('#ap-modules').addEventListener('change', (e) => {
    if (e.target.dataset.m) {
      cfg.modules[e.target.dataset.m] = e.target.checked;
      update();
    }
  });

  /* ---------- 文案 ---------- */
  main.querySelectorAll('[data-h]').forEach((el) => {
    el.addEventListener('input', () => {
      const k = el.dataset.h;
      if (k === 'veil') {
        cfg.hero.veil = Number(el.value);
        $('#ap-veil-val').textContent = cfg.hero.veil + '%';
      } else {
        cfg.hero[k] = el.value;
      }
      update();
    });
  });

  $('#ap-tags').addEventListener('input', (e) => {
    cfg.hero.tags = e.target.value.split(/[,，\s]+/).filter(Boolean).slice(0, 8);
    update();
  });

  /* ---------- 背景图 ---------- */
  $('#ap-hero-upload').addEventListener('click', () => $('#ap-hero-file').click());
  $('#ap-hero-file').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const fd = new FormData();
    fd.append('file', f);
    try {
      const r = await post('/api/admin/appearance/hero', fd);
      cfg.hero.media = r.path;
      $('#ap-hero-preview').innerHTML = `<img src="${escapeHtml(r.path)}" alt="">`;
      toast('背景图已上传', 'success');
      update();
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#ap-hero-clear').addEventListener('click', () => {
    cfg.hero.media = '';
    $('#ap-hero-preview').innerHTML = '<span>未设置</span>';
    update();
  });

  /* ---------- 鼠标指针管理 ---------- */
  const CUR_SIZE_LABELS = { 20: '小巧', 24: '标准', 28: '偏大', 32: '特大' };

  function cursorLibOf(cu) {
    return Array.isArray(cu && cu.customs) ? cu.customs : [];
  }

  function findCustom(id, cu) {
    return cursorLibOf(cu || cfg.cursor).find((it) => it.id === id) || null;
  }

  function activeCustomId(cu) {
    const c = cu || cfg.cursor;
    const lib = cursorLibOf(c);
    if (!lib.length) return '';
    const cid = String(c.customId || '');
    return lib.some((it) => it.id === cid) ? cid : lib[0].id;
  }

  function cursorEffective(cu) {
    // 没有可用自定义组时按硬朗风预览（与后端保存时的回退一致）
    if (cu.style === 'custom' && !activeCustomId(cu)) return Object.assign({}, cu, { style: 'hard' });
    return cu;
  }

  function cursorAssetUrl(cu, type) {
    const size = Number(cu.size) || 24;
    if (cu.style === 'custom') {
      const id = activeCustomId(cu);
      if (!id) return '';
      return `/uploads/appearance/customs/${id}/${type}.png?t=${curStamp}`;
    }
    return `/assets/cursors/${cu.style || 'hard'}-${type}-${size}.png`;
  }

  function cursorRule(cu) {
    if (!cu.enabled) return { def: 'auto', ptr: 'pointer', d: '', p: '' };
    const eff = cursorEffective(cu);
    const size = Number(eff.size) || 24;
    const ax = Math.round(2 * size / 32), ay = Math.round(2 * size / 32);
    const px = Math.round(8 * size / 32), py = Math.round(2 * size / 32);
    const d = cursorAssetUrl(eff, 'default'), p = cursorAssetUrl(eff, 'pointer');
    return { def: `url("${d}") ${ax} ${ay}, auto`, ptr: `url("${p}") ${px} ${py}, pointer`, d, p };
  }

  function cursorCssText(cu) {
    if (!cu.enabled) return ':root:root{--cursor-default:auto;--cursor-pointer:pointer;}';
    const r = cursorRule(cu);
    return `:root:root{--cursor-default:${r.def};--cursor-pointer:${r.ptr};}`;
  }

  function applyCursorLive() {
    const st = document.documentElement.style;
    if (!cfg.cursor.enabled) {
      st.setProperty('--cursor-default', 'auto');
      st.setProperty('--cursor-pointer', 'pointer');
    } else {
      const r = cursorRule(cfg.cursor);
      st.setProperty('--cursor-default', r.def);
      st.setProperty('--cursor-pointer', r.ptr);
    }
  }

  function cursorSrcUrl(entry, type) {
    const rel = String((type === 'default' ? entry.defaultSrc : entry.pointerSrc) || '').replace(/^\/+/, '');
    return rel ? `/${rel}?t=${curStamp}` : '';
  }

  function renderCursorUI() {
    const cu = cfg.cursor;
    const off = cu.enabled ? '' : ' disabled';
    const size = Number(cu.size) || 24;
    $('#ap-cur-sizes').innerHTML = cursorSizes.map((s) => `
      <button type="button" class="ap-cur-size${size === s ? ' active' : ''}" data-cur-size="${s}" aria-pressed="${size === s}"${off}>${s}px<em>${CUR_SIZE_LABELS[s] || ''}</em></button>`).join('');
    $('#ap-cur-styles').innerHTML = cursorStyles.map((st) => {
      const act = cu.style === st.id;
      const img = st.id === 'custom' ? '' : `<img src="assets/cursors/${st.id}-default-${size}.png" alt="" width="22" height="22">`;
      return `<button type="button" class="ap-cur-style${act ? ' active' : ''}" data-cur-style="${st.id}" aria-pressed="${act}" title="${escapeHtml(st.desc || '')}"${off}>${img}<span>${escapeHtml(st.name)}</span></button>`;
    }).join('');
    $('#ap-cur-custom').classList.toggle('show', cu.style === 'custom');

    // 我的指针：已保存的自定义指针库
    const lib = cursorLibOf(cu);
    const selId = activeCustomId(cu);
    const sel = findCustom(selId, cu);
    const libEl = $('#ap-cur-lib');
    if (!lib.length) {
      libEl.innerHTML = '<div class="ap-cur-lib-empty">还没有保存的自定义指针：上传压缩包或单张图片后会保存在这里，下次可直接点选切换。</div>';
    } else {
      libEl.innerHTML = `<div class="ap-cur-lib-title">我的指针<em>已保存 ${lib.length} 组</em></div><div class="ap-cur-lib-list">` + lib.map((it) => {
        const act = selId === it.id;
        const d = cursorSrcUrl(it, 'default'), p = cursorSrcUrl(it, 'pointer');
        const time = String(it.createdAt || '').slice(0, 10);
        return `<div class="ap-cur-row${act ? ' active' : ''}">
          <button type="button" class="ap-cur-pick" data-cur-pick="${escapeHtml(it.id)}" aria-pressed="${act}" title="点击切换到「${escapeHtml(it.name)}」"${off}>
            <span class="ap-cur-row-thumbs" aria-hidden="true"><img src="${escapeHtml(d)}" alt=""><img src="${escapeHtml(p)}" alt=""></span>
            <span class="ap-cur-row-meta">
              <span class="ap-cur-row-name">${escapeHtml(it.name)}</span>
              <span class="ap-cur-row-sub">${act ? '<em class="ap-cur-row-tag">当前使用</em>' : ''}<span>${escapeHtml(time)}</span></span>
            </span>
          </button>
          <span class="ap-cur-row-ops">
            <button type="button" data-cur-rename="${escapeHtml(it.id)}"${off}>改名</button>
            <button type="button" class="danger" data-cur-del="${escapeHtml(it.id)}"${off}>删除</button>
          </span>
        </div>`;
      }).join('') + '</div>';
    }

    const dImg = $('#ap-cur-def-img'), pImg = $('#ap-cur-ptr-img');
    const dSrc = sel ? cursorSrcUrl(sel, 'default') : '';
    const pSrc = sel ? cursorSrcUrl(sel, 'pointer') : '';
    if (dSrc) { dImg.src = dSrc; dImg.style.visibility = 'visible'; } else { dImg.removeAttribute('src'); dImg.style.visibility = 'hidden'; }
    if (pSrc) { pImg.src = pSrc; pImg.style.visibility = 'visible'; } else { pImg.removeAttribute('src'); pImg.style.visibility = 'hidden'; }
    $('#ap-cur-def-btn').disabled = !cu.enabled;
    $('#ap-cur-ptr-btn').disabled = !cu.enabled;
    $('#ap-cur-zip-btn').disabled = !cu.enabled;
    applyCursorLive();
    update();
  }

  function loadImage(src) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => rej(new Error('图片读取失败'));
      img.src = src;
    });
  }

  function resizeToSquarePng(img, size) {
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const sc = Math.min(size / img.naturalWidth, size / img.naturalHeight);
    const w = Math.max(1, Math.round(img.naturalWidth * sc));
    const h = Math.max(1, Math.round(img.naturalHeight * sc));
    ctx.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
    return new Promise((res, rej) => c.toBlob((b) => b ? res(b) : rej(new Error('图片处理失败')), 'image/png'));
  }

  function applyCursorEntry(r, selectId) {
    if (r && Array.isArray(r.customs)) {
      cfg.cursor.customs = r.customs;
    } else if (r && r.entry) {
      const i = cursorLibOf(cfg.cursor).findIndex((it) => it.id === r.entry.id);
      if (i >= 0) cfg.cursor.customs[i] = r.entry;
      else cfg.cursor.customs.push(r.entry);
    }
    if (selectId) cfg.cursor.customId = selectId;
    curStamp = Date.now();
  }

  async function uploadCustomCursor(type, file) {
    if (!file) return null;
    if (file.size > 2 * 1024 * 1024) throw new Error('图片不要超过 2MB');
    const size = Number(cfg.cursor.size) || 24;
    const url = URL.createObjectURL(file);
    let png;
    try {
      const img = await loadImage(url);
      if (img.naturalWidth > 1024 || img.naturalHeight > 1024) throw new Error('图片边长不要超过 1024px');
      png = await resizeToSquarePng(img, size);
    } finally { URL.revokeObjectURL(url); }
    // 有选中的组就替换它的一侧；没有就新建一组（另一侧先用当前内置风格占位）
    const curId = findCustom(cfg.cursor.customId) ? cfg.cursor.customId : activeCustomId(cfg.cursor);
    const builtin = ['hard', 'violet', 'mono'].includes(cfg.cursor.style) ? cfg.cursor.style : 'hard';
    const fd = new FormData();
    fd.append('type', type);
    fd.append('file', png, 'cursor.png');
    fd.append('src', file, file.name || 'source');
    fd.append('id', curId);
    fd.append('name', String(file.name || '').replace(/\.[^.]+$/, ''));
    fd.append('size', String(size));
    fd.append('style', builtin);
    const r = await postForm('/api/admin/appearance/cursor', fd);
    if (!r || !r.entry) throw new Error('服务器未返回指针条目');
    applyCursorEntry(r, r.entry.id);
    cfg.cursor.style = 'custom';
    return r.entry;
  }

  async function rebuildCustomCursors() {
    const entry = findCustom(activeCustomId(cfg.cursor));
    if (!entry) return;
    const size = Number(cfg.cursor.size) || 24;
    for (const type of ['default', 'pointer']) {
      const src = String((type === 'default' ? entry.defaultSrc : entry.pointerSrc) || '').replace(/^\/+/, '');
      if (!src) continue;
      const img = await loadImage('/' + src + '?t=' + Date.now());
      const png = await resizeToSquarePng(img, size);
      const fd = new FormData();
      fd.append('id', entry.id);
      fd.append('type', type);
      fd.append('file', png, 'cursor.png');
      const r = await postForm('/api/admin/appearance/cursor', fd);
      if (r && r.entry) {
        const i = cursorLibOf(cfg.cursor).findIndex((it) => it.id === r.entry.id);
        if (i >= 0) cfg.cursor.customs[i] = r.entry;
      }
    }
    curStamp = Date.now();
  }

  async function importCursorZip(file) {
    if (!file) return null;
    if (file.size > 5 * 1024 * 1024) throw new Error('压缩包不要超过 5MB');
    const fd = new FormData();
    fd.append('file', file, file.name || 'cursors.zip');
    fd.append('name', String(file.name || '').replace(/\.zip$/i, ''));
    const r = await postForm('/api/admin/appearance/cursor-zip', fd);
    const entry = r && r.entry;
    if (!entry || !entry.defaultSrc || !entry.pointerSrc) throw new Error('压缩包里没有识别到指针图片');
    applyCursorEntry(r, entry.id);
    // 服务端已保存源图，这里按当前所选尺寸生成成品
    const size = Number(cfg.cursor.size) || 24;
    for (const type of ['default', 'pointer']) {
      const src = String((type === 'default' ? entry.defaultSrc : entry.pointerSrc) || '').replace(/^\/+/, '');
      const img = await loadImage('/' + src + '?t=' + Date.now());
      const png = await resizeToSquarePng(img, size);
      const fd2 = new FormData();
      fd2.append('id', entry.id);
      fd2.append('type', type);
      fd2.append('file', png, 'cursor.png');
      const r2 = await postForm('/api/admin/appearance/cursor', fd2);
      if (r2 && r2.entry) {
        const i = cursorLibOf(cfg.cursor).findIndex((it) => it.id === r2.entry.id);
        if (i >= 0) cfg.cursor.customs[i] = r2.entry;
      }
    }
    cfg.cursor.style = 'custom';
    curStamp = Date.now();
    renderCursorUI();
    return { entry: findCustom(entry.id) || entry, sources: r.sources };
  }

  $('#ap-cur-enabled').addEventListener('change', (e) => {
    cfg.cursor.enabled = e.target.checked;
    renderCursorUI();
  });
  $('#ap-cur-sizes').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cur-size]');
    if (!b || b.disabled) return;
    const sz = Number(b.dataset.curSize);
    if (Number(cfg.cursor.size) === sz) return;
    cfg.cursor.size = sz;
    if (cfg.cursor.style === 'custom' && findCustom(activeCustomId(cfg.cursor))) {
      try { await rebuildCustomCursors(); } catch (err) { toast('调整自定义指针尺寸失败：' + err.message, 'error'); }
    }
    renderCursorUI();
  });
  $('#ap-cur-styles').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cur-style]');
    if (!b || b.disabled) return;
    cfg.cursor.style = b.dataset.curStyle;
    if (cfg.cursor.style === 'custom' && !findCustom(cfg.cursor.customId) && cursorLibOf(cfg.cursor).length) {
      cfg.cursor.customId = cursorLibOf(cfg.cursor)[0].id;
      curStamp = Date.now();
    }
    renderCursorUI();
  });

  // 指针库：点选切换 / 改名 / 删除
  $('#ap-cur-lib').addEventListener('click', async (e) => {
    const pick = e.target.closest('[data-cur-pick]');
    if (pick) {
      if (pick.disabled) return;
      cfg.cursor.style = 'custom';
      cfg.cursor.customId = pick.dataset.curPick;
      curStamp = Date.now();
      renderCursorUI();
      return;
    }
    const ren = e.target.closest('[data-cur-rename]');
    if (ren) {
      if (ren.disabled) return;
      const it = findCustom(ren.dataset.curRename);
      if (!it) return;
      await formModal({
        title: '重命名指针',
        subtitle: '只改显示名称，不影响指针图片',
        fields: [{ name: 'name', label: '名称（最多 30 字）', value: it.name }],
        submitText: '保存',
        onSubmit: async (v) => {
          const name = String(v.name || '').trim();
          if (!name) throw new Error('名称不能为空');
          if ([...name].length > 30) throw new Error('名称最多 30 字');
          if (name === it.name) return true;
          const r = await post('/api/admin/appearance/cursor-library/rename', { id: it.id, name });
          if (r && Array.isArray(r.customs)) cfg.cursor.customs = r.customs;
          renderCursorUI();
          toast('已重命名', 'success');
          return true;
        },
      });
      return;
    }
    const del = e.target.closest('[data-cur-del]');
    if (del) {
      if (del.disabled) return;
      const it = findCustom(del.dataset.curDel);
      if (!it) return;
      const ok = await confirmDialog({ title: '删除指针', message: `确定删除「${it.name}」吗？该组箭头与手型图片会一并删除，且不可恢复。`, confirmText: '删除', danger: true });
      if (!ok) return;
      try {
        const wasSelected = activeCustomId(cfg.cursor) === it.id;
        const r = await post('/api/admin/appearance/cursor-library/delete', { id: it.id });
        if (r && Array.isArray(r.customs)) cfg.cursor.customs = r.customs;
        if (wasSelected) {
          if (cursorLibOf(cfg.cursor).length) cfg.cursor.customId = (r && r.selectedId) || cursorLibOf(cfg.cursor)[0].id;
          else {
            cfg.cursor.customId = '';
            if (cfg.cursor.style === 'custom') cfg.cursor.style = 'hard';
          }
        }
        curStamp = Date.now();
        renderCursorUI();
        toast('已删除', 'success');
      } catch (err) { toast(err.message, 'error'); }
      return;
    }
  });

  $('#ap-cur-def-btn').addEventListener('click', () => $('#ap-cur-def-file').click());
  $('#ap-cur-ptr-btn').addEventListener('click', () => $('#ap-cur-ptr-file').click());
  $('#ap-cur-def-file').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const entry = await uploadCustomCursor('default', f);
      renderCursorUI();
      toast(`默认箭头已保存到指针库「${entry.name}」，保存并发布后生效`, 'success');
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#ap-cur-ptr-file').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const entry = await uploadCustomCursor('pointer', f);
      renderCursorUI();
      toast(`手型指针已保存到指针库「${entry.name}」，保存并发布后生效`, 'success');
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#ap-cur-zip-btn').addEventListener('click', () => $('#ap-cur-zip-file').click());
  $('#ap-cur-zip-file').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const res = await importCursorZip(f);
      toast(`已保存到指针库「${res.entry.name}」，保存并发布后生效`, 'success');
    } catch (err) { toast('导入压缩包失败：' + err.message, 'error'); }
  });

  if (cfg.cursor.style === 'custom' && !findCustom(cfg.cursor.customId) && cursorLibOf(cfg.cursor).length) {
    cfg.cursor.customId = cursorLibOf(cfg.cursor)[0].id;
  }
  renderCursorUI();

  /* ---------- 自定义 CSS ---------- */
  main.querySelector('[data-x="customCss"]').addEventListener('input', (e) => {
    cfg.customCss = e.target.value;
    update();
  });

  /* ---------- 实时预览 ---------- */
  function buildCss(c) {
    const rgb = (hex) => {
      let h = String(hex).replace('#', '');
      if (h.length === 3) h = h.split('').map((x) => x + x).join('');
      return [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16)).join(' ');
    };
    const curCss = cursorCssText(c.cursor || { enabled: false });
    return `:root:root{
      --brand:${c.colors.brand};--brand-rgb:${rgb(c.colors.brand)};
      --accent:${c.colors.accent};--blue-rgb:${rgb(c.colors.accent)};
      --bg:${c.colors.bg};--surface:${c.colors.surface};--surface-solid:${c.colors.surface};
      --text:${c.colors.text};--text-2:${c.colors.muted};--text-3:${c.colors.muted};
      --border:${c.colors.border};
      --radius:${c.colors.radius}px;--radius-lg:${Number(c.colors.radius) + 6}px;
      --chrome:rgb(${rgb(c.colors.surface)} / .72);--chrome-solid:${c.colors.surface};
      --deep:${c.colors.surface};--code-bg:rgb(${rgb(c.colors.bg)} / .55);
      --overlay:rgb(${rgb(c.colors.text)} / .45);
    }\n${c.customCss || ''}\n${curCss}`;
  }

  function update() {
    if (!frameReady) return;
    try {
      frame.contentWindow.postMessage({
        type: 'appearance-preview',
        config: cfg,
        css: buildCss(cfg),
      }, '*');
    } catch (_) {}
  }

  window.addEventListener('message', (ev) => {
    if (ev.data && ev.data.type === 'appearance-ready') {
      frameReady = true;
      update();
    }
  });

  $('#ap-refresh').addEventListener('click', () => {
    frameReady = false;
    frame.src = 'index.html?preview=1&t=' + Date.now();
  });

  /* ---------- 保存 ---------- */
  $('#ap-save').addEventListener('click', async () => {
    const btn = $('#ap-save');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      await post('/api/admin/appearance', { config: cfg });
      toast('外观已发布，前台已生效', 'success', 4000);
    } catch (e) {
      toast(e.message, 'error', 5000);
    }
    btn.disabled = false;
    btn.textContent = '保存并发布';
  });

  $('#ap-reset').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '恢复默认外观',
      message: '配色、文案、背景图、模块开关全部回到初始状态。自定义 CSS 也会清空。',
      confirmText: '恢复默认',
      danger: true,
    });
    if (!ok) return;
    try {
      const r = await post('/api/admin/appearance/reset', {});
      toast('已恢复默认', 'success');
      renderAppearance();
    } catch (e) { toast(e.message, 'error'); }
  });
}

/* ---------------- 登录与注册页 ---------------- */
async function renderAuthPages() {
  const data = await get('/api/admin/authpages');
  let cfg = JSON.parse(JSON.stringify(data.config || {}));
  const defs = data.defaults || {};
  const PAGES = ['login', 'register'];
  const PAGE_NAMES = { login: '登录页', register: '注册页' };
  PAGES.forEach((pg) => { cfg[pg] = Object.assign({}, defs[pg] || {}, cfg[pg] || {}); });
  let cur = 'login';
  let frameReady = false;

  const text = (k, label, hint = '') => ({ k, label, hint, type: 'text' });
  const area = (k, label, hint = '', rows = 3, cls = '') => ({ k, label, hint, type: 'textarea', rows, cls });
  const sw = (k, label, hint = '') => ({ k, label, hint, type: 'switch' });
  const link = (k, label, hint = '') => ({ k, label, hint, type: 'url' });
  const img = (k, label, slot, hint = '', veilKey = '') => ({ k, label, slot, hint, type: 'image', veilKey });

  const COMMON_VISUAL = [
    area('visualTitle', '左侧大标题', '支持换行，每行会自动折行', 2),
    area('visualDesc', '左侧说明文字', '支持换行', 3),
    area('feats', '亮点列表', '每行一条，最多 6 条', 4, 'aup-list'),
    text('brandMain', '品牌名前半', '如：GTAmod'),
    text('brandAccent', '品牌名强调词', '如：中文组'),
  ];

  const FIELDS = {
    login: [
      { title: '基础文案', fields: [
        text('title', '页面标题'), text('subtitle', '副标题'), text('submitText', '提交按钮文字'), text('copyright', '版权文字'),
      ] },
      { title: '左侧宣传栏', note: '大标题与宣传语', fields: COMMON_VISUAL },
      { title: '表单文案', fields: [
        text('accountLabel', '账号标签'), text('accountPlaceholder', '账号输入框提示'),
        text('passwordLabel', '密码标签'), text('passwordPlaceholder', '密码输入框提示'),
        text('rememberText', '记住登录文字'), text('forgotText', '忘记密码文字'), link('forgotHref', '忘记密码链接'),
      ] },
      { title: '底部跳转', fields: [
        text('altText', '引导文字'), text('altLinkText', '链接文字'), link('altHref', '链接地址'),
      ] },
      { title: '显示开关', fields: [
        sw('showVisual', '显示左侧宣传栏', '关闭后隐藏左侧整块（品牌、宣传语与亮点）'),
        sw('showFeats', '显示亮点列表', '仅左侧宣传栏显示时有效'),
        sw('showRemember', '显示「记住登录状态」'),
        sw('showForgot', '显示「忘记密码」入口', '同时隐藏表单右侧与底部的入口'),
        sw('showAlt', '显示底部跳转链接'),
      ] },
      { title: '背景与图片', fields: [
        img('logo', '页面 Logo', 'logo', '默认 gta-logo.png；建议透明背景 PNG'),
        img('bgMedia', '背景图', 'bg', '整页铺一张：左侧宣传栏透出背景，登录卡片为磨砂面板', 'bgVeil'),
      ] },
      { title: '自定义 CSS', note: '进阶', fields: [
        area('customCss', '只作用于登录页', '留空则使用默认样式；不能写 </style> 标签', 6, 'ap-css'),
      ] },
    ],
    register: [
      { title: '基础文案', fields: [
        text('title', '页面标题'), text('subtitle', '副标题'), text('submitText', '提交按钮文字'), text('copyright', '版权文字'),
      ] },
      { title: '左侧宣传栏', note: '大标题与宣传语', fields: COMMON_VISUAL },
      { title: '表单文案', fields: [
        text('usernameLabel', '用户名标签'), text('usernamePlaceholder', '用户名输入框提示'),
        text('emailLabel', '邮箱标签'), text('emailPlaceholder', '邮箱输入框提示'),
        text('codeLabel', '验证码标签'), text('codePlaceholder', '验证码输入框提示'), text('codeBtnText', '获取验证码按钮文字'),
        text('passwordLabel', '密码标签'), text('passwordPlaceholder', '密码输入框提示'),
        text('password2Label', '确认密码标签'), text('passwordPlaceholder2', '确认密码输入框提示'),
        text('agreeBefore', '协议前缀文字'), text('agreeLinkText', '协议链接文字'), link('agreeHref', '协议链接地址'),
      ] },
      { title: '底部跳转', fields: [
        text('altText', '引导文字'), text('altLinkText', '链接文字'), link('altHref', '链接地址'),
      ] },
      { title: '显示开关', fields: [
        sw('showVisual', '显示左侧宣传栏', '关闭后隐藏左侧整块（品牌、宣传语与亮点）'),
        sw('showFeats', '显示亮点列表', '仅左侧宣传栏显示时有效'),
        sw('showAlt', '显示底部跳转链接'),
      ] },
      { title: '背景与图片', fields: [
        img('logo', '页面 Logo', 'logo', '默认 gta-logo.png；建议透明背景 PNG'),
        img('bgMedia', '背景图', 'bg', '整页铺一张：左侧宣传栏透出背景，注册卡片为磨砂面板', 'bgVeil'),
      ] },
      { title: '自定义 CSS', note: '进阶', fields: [
        area('customCss', '只作用于注册页', '留空则使用默认样式；不能写 </style> 标签', 6, 'ap-css'),
      ] },
    ],
  };

  main.innerHTML = `
    <div class="admin-head">
      <div>
        <h2 class="admin-title">登录与注册页</h2>
        <div class="admin-sub">登录页与注册页分别配置文案、图片、显示开关与自定义 CSS，右侧实时预览</div>
      </div>
      <div class="row gap-8">
        <button class="btn btn-ghost" id="aup-reset">恢复本页默认</button>
        <button class="btn btn-primary" id="aup-save">保存并发布</button>
      </div>
    </div>
    <div class="ap-tabs" role="tablist" aria-label="选择要编辑的页面">
      <button type="button" class="ap-tab active" role="tab" aria-selected="true" data-aup-tab="login">登录页</button>
      <button type="button" class="ap-tab" role="tab" aria-selected="false" data-aup-tab="register">注册页</button>
    </div>
    <div class="ap-shell">
      <aside class="ap-panel" id="aup-panel"></aside>
      <section class="ap-preview">
        <div class="ap-preview-bar">
          <span id="aup-preview-label">实时预览 · 登录页</span>
          <div class="row gap-8">
            <button class="btn btn-ghost btn-sm" id="aup-refresh">刷新预览</button>
            <a class="btn btn-ghost btn-sm" id="aup-open" href="login.html?preview=1" target="_blank" rel="noopener">新窗口预览</a>
          </div>
        </div>
        <iframe id="aup-frame" title="登录页预览"></iframe>
      </section>
    </div>`;

  const panel = $('#aup-panel');
  const frame = $('#aup-frame');
  const cloneVal = (v) => (Array.isArray(v) ? v.slice() : v);

  function fieldHtml(f, c) {
    const k = f.k;
    const head = `<div class="ap-field-head"><label>${escapeHtml(f.label)}${f.hint ? `<em>${escapeHtml(f.hint)}</em>` : ''}</label><button type="button" class="ap-reset-one" data-aup-reset-field="${escapeHtml(k)}" title="恢复该项默认值">恢复默认</button></div>`;

    if (f.type === 'switch') {
      return `<div class="ap-field">${head}
        <label class="ap-switch"><input type="checkbox" data-aup-bool="${escapeHtml(k)}" aria-label="${escapeHtml(f.label)}"${c[k] !== false ? ' checked' : ''}><span class="ap-switch-ui"></span><span class="ap-switch-txt"><span data-aup-state="${escapeHtml(k)}">${c[k] !== false ? '已开启' : '已关闭'}</span></span></label>
      </div>`;
    }
    if (f.type === 'image') {
      const val = c[k] || '';
      const prev = val ? `<img src="${escapeHtml(val)}" alt="">` : '<span>未设置</span>';
      const clearLabel = f.slot === 'logo' ? '恢复默认' : '移除';
      const veil = f.veilKey ? `
        <div class="ap-row">
          <label>遮罩深浅 <b data-aup-numval="${f.veilKey}">${Number(c[f.veilKey]) || 0}%</b></label>
          <input type="range" min="0" max="90" step="5" data-aup-num="${f.veilKey}" value="${Number(c[f.veilKey]) || 0}" aria-label="${escapeHtml(f.label)}遮罩深浅">
        </div>` : '';
      return `<div class="ap-field">${head}
        <div class="ap-hero">
          <div class="ap-hero-preview" data-aup-imgprev="${escapeHtml(k)}">${prev}</div>
          <div class="row gap-8">
            <button type="button" class="btn btn-soft btn-sm" data-aup-upload="${escapeHtml(k)}" data-slot="${f.slot}">上传图片</button>
            <button type="button" class="btn btn-ghost btn-sm" data-aup-clear="${escapeHtml(k)}">${clearLabel}</button>
          </div>
        </div>${veil}
      </div>`;
    }
    if (f.type === 'textarea' || f.type === 'list') {
      const val = f.type === 'list' ? (Array.isArray(c[k]) ? c[k].join('\n') : '') : (c[k] || '');
      return `<div class="ap-field">${head}<textarea class="input${f.cls ? ' ' + f.cls : ''}" data-aup-${f.type === 'list' ? 'list' : 'text'}="${escapeHtml(k)}" rows="${f.rows || 3}" aria-label="${escapeHtml(f.label)}">${escapeHtml(val)}</textarea></div>`;
    }
    return `<div class="ap-field">${head}<input class="input" type="text" data-aup-text="${escapeHtml(k)}" value="${escapeHtml(c[k] || '')}" aria-label="${escapeHtml(f.label)}"${f.type === 'url' ? ' placeholder="如 help.html 或 https://..."' : ''}></div>`;
  }

  function renderPanel(keepScroll = false) {
    const st = keepScroll ? panel.scrollTop : 0;
    const c = cfg[cur];
    panel.innerHTML = (FIELDS[cur] || []).map((g) => `
      <div class="ap-group">
        <div class="ap-group-title">${escapeHtml(g.title)}${g.note ? `<em>${escapeHtml(g.note)}</em>` : ''}</div>
        ${g.fields.map((f) => fieldHtml(f, c)).join('')}
      </div>`).join('');
    bindPanel();
    panel.scrollTop = st;
  }

  /** 选图后的裁剪弹窗：返回 { file, cropped }，用户取消返回 null */
  function openCropModal(file, slot) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => {
        const W0 = im.naturalWidth || im.width;
        const H0 = im.naturalHeight || im.height;
        if (!W0 || !H0) { URL.revokeObjectURL(url); reject(new Error('图片读取失败，请换一张图片')); return; }

        let aspect = slot === 'logo' ? 1 : 0;
        let crop = { x: 0, y: 0, w: 1, h: 1 };
        let done = false;
        let busy = false;

        const overlay = document.createElement('div');
        overlay.className = 'aup-crop-overlay';
        overlay.innerHTML = `
          <div class="aup-crop-card" role="dialog" aria-modal="true" aria-label="裁剪图片">
            <div class="aup-crop-head">
              <div><b>裁剪图片</b><span>${escapeHtml(file.name || '')} · ${W0}×${H0}</span></div>
              <button type="button" class="aup-crop-x" data-aup-crop-cancel aria-label="取消裁剪">×</button>
            </div>
            <div class="aup-crop-tools" role="group" aria-label="裁剪比例">
              <button type="button" class="aup-crop-ratio${aspect === 0 ? ' active' : ''}" data-aup-ratio="0">自由</button>
              <button type="button" class="aup-crop-ratio${aspect === 1 ? ' active' : ''}" data-aup-ratio="1">1:1</button>
              <button type="button" class="aup-crop-ratio" data-aup-ratio="1.333333">4:3</button>
              <button type="button" class="aup-crop-ratio" data-aup-ratio="1.777778">16:9</button>
              <button type="button" class="aup-crop-ratio" data-aup-ratio="0.75">3:4</button>
            </div>
            <div class="aup-crop-view"><div class="aup-crop-stage"></div></div>
            <div class="aup-crop-foot">
              <span class="aup-crop-tip">拖动方框移动，拖拽四角缩放${slot === 'logo' ? '；Logo 建议 1:1' : ''}</span>
              <div class="row gap-8">
                <button type="button" class="btn btn-ghost btn-sm" data-aup-crop-cancel>取消</button>
                <button type="button" class="btn btn-ghost btn-sm" data-aup-crop-orig>原图上传</button>
                <button type="button" class="btn btn-primary btn-sm" data-aup-crop-ok>确认裁剪并上传</button>
              </div>
            </div>
          </div>`;
        document.body.appendChild(overlay);

        const stage = overlay.querySelector('.aup-crop-stage');
        const box = document.createElement('div');
        box.className = 'aup-crop-box';
        box.innerHTML = '<button type="button" class="aup-crop-h" data-h="nw" aria-label="缩放左上角"></button>'
          + '<button type="button" class="aup-crop-h" data-h="ne" aria-label="缩放右上角"></button>'
          + '<button type="button" class="aup-crop-h" data-h="sw" aria-label="缩放左下角"></button>'
          + '<button type="button" class="aup-crop-h" data-h="se" aria-label="缩放右下角"></button>';
        im.className = 'aup-crop-img';
        im.draggable = false;
        stage.appendChild(im);
        stage.appendChild(box);

        function render() {
          const r = im.getBoundingClientRect();
          const W = r.width || 1, H = r.height || 1;
          box.style.left = (crop.x * W) + 'px';
          box.style.top = (crop.y * H) + 'px';
          box.style.width = (crop.w * W) + 'px';
          box.style.height = (crop.h * H) + 'px';
        }

        function clampCrop() {
          crop.w = Math.max(0.02, Math.min(1, crop.w));
          crop.h = Math.max(0.02, Math.min(1, crop.h));
          crop.x = Math.max(0, Math.min(1 - crop.w, crop.x));
          crop.y = Math.max(0, Math.min(1 - crop.h, crop.y));
        }

        function fitAspect() {
          if (!aspect) return;
          const r = im.getBoundingClientRect();
          const W = r.width || 1, H = r.height || 1;
          let wPx = W * 0.86, hPx = wPx / aspect;
          if (hPx > H * 0.86) { hPx = H * 0.86; wPx = hPx * aspect; }
          const cx = (crop.x + crop.w / 2) * W;
          const cy = (crop.y + crop.h / 2) * H;
          const nw = wPx / W, nh = hPx / H;
          crop = { x: (cx - wPx / 2) / W, y: (cy - hPx / 2) / H, w: nw, h: nh };
          clampCrop();
        }

        function point(ev) {
          const r = im.getBoundingClientRect();
          return { x: ev.clientX - r.left, y: ev.clientY - r.top, W: r.width || 1, H: r.height || 1 };
        }

        function finish(result) {
          if (done) return;
          done = true;
          window.removeEventListener('resize', render);
          window.removeEventListener('keydown', onKey);
          overlay.remove();
          URL.revokeObjectURL(url);
          resolve(result);
        }
        function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); finish(null); } }
        window.addEventListener('keydown', onKey);
        window.addEventListener('resize', render);

        overlay.querySelectorAll('[data-aup-crop-cancel]').forEach((b) => b.addEventListener('click', () => finish(null)));
        overlay.addEventListener('pointerdown', (e) => { if (e.target === overlay) finish(null); });
        overlay.querySelector('[data-aup-crop-orig]').addEventListener('click', () => finish({ file, cropped: false }));
        overlay.querySelector('[data-aup-crop-ok]').addEventListener('click', async () => {
          if (busy) return;
          busy = true;
          const btn = overlay.querySelector('[data-aup-crop-ok]');
          btn.disabled = true;
          btn.textContent = '处理中…';
          try {
            const sx = Math.round(crop.x * W0), sy = Math.round(crop.y * H0);
            const sw = Math.max(1, Math.min(W0 - sx, Math.round(crop.w * W0)));
            const sh = Math.max(1, Math.min(H0 - sy, Math.round(crop.h * H0)));
            const canvas = document.createElement('canvas');
            canvas.width = sw;
            canvas.height = sh;
            const ctx = canvas.getContext('2d');
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh);
            const mime = slot === 'logo' ? 'image/png' : 'image/webp';
            let blob = await new Promise((res) => canvas.toBlob(res, mime, mime === 'image/webp' ? 0.9 : undefined));
            let ext = mime === 'image/png' ? 'png' : 'webp';
            if (!blob && mime === 'image/webp') {
              blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.9));
              ext = 'jpg';
            }
            if (!blob) throw new Error('裁剪失败，请重试');
            const base = (file.name || 'image').replace(/\.[^.]+$/, '');
            finish({ file: new File([blob], base + '.' + ext, { type: blob.type || mime }), cropped: true });
          } catch (e) {
            busy = false;
            btn.disabled = false;
            btn.textContent = '确认裁剪并上传';
            toast(e.message || '裁剪失败，请重试', 'error');
          }
        });

        overlay.querySelectorAll('[data-aup-ratio]').forEach((b) => {
          b.addEventListener('click', () => {
            aspect = Number(b.dataset.aupRatio) || 0;
            overlay.querySelectorAll('[data-aup-ratio]').forEach((x) => x.classList.toggle('active', x === b));
            if (aspect) fitAspect();
            render();
          });
        });

        // 拖动裁剪框
        box.addEventListener('pointerdown', (ev) => {
          if (ev.target.closest('.aup-crop-h')) return;
          ev.preventDefault();
          const start = point(ev);
          const orig = { x: crop.x, y: crop.y, w: crop.w, h: crop.h };
          const move = (e) => {
            const p = point(e);
            crop.x = Math.max(0, Math.min(1 - orig.w, orig.x + (p.x - start.x) / start.W));
            crop.y = Math.max(0, Math.min(1 - orig.h, orig.y + (p.y - start.y) / start.H));
            render();
          };
          const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
        });

        // 拖拽四角缩放
        box.querySelectorAll('.aup-crop-h').forEach((h) => {
          h.addEventListener('pointerdown', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const dir = h.dataset.h;
            const r = im.getBoundingClientRect();
            const W = r.width || 1, H = r.height || 1;
            const fixedX = dir.includes('w') ? crop.x + crop.w : crop.x;
            const fixedY = dir.includes('n') ? crop.y + crop.h : crop.y;
            const ax = fixedX * W, ay = fixedY * H;
            const minPx = 24;
            const move = (e) => {
              const px = Math.max(0, Math.min(W, e.clientX - r.left));
              const py = Math.max(0, Math.min(H, e.clientY - r.top));
              if (aspect) {
                const dx = px < ax ? -1 : 1;
                const dy = py < ay ? -1 : 1;
                let bw = Math.max(minPx, Math.abs(px - ax));
                let bh = Math.max(minPx, Math.abs(py - ay));
                if (bw / bh > aspect) bh = bw / aspect; else bw = bh * aspect;
                const maxW = dx < 0 ? ax : W - ax;
                const maxH = dy < 0 ? ay : H - ay;
                const sc = Math.min(1, maxW / bw, maxH / bh);
                bw *= sc; bh *= sc;
                crop = { x: (dx < 0 ? ax - bw : ax) / W, y: (dy < 0 ? ay - bh : ay) / H, w: bw / W, h: bh / H };
              } else {
                const x0 = Math.min(ax, px), x1 = Math.max(ax, px);
                const y0 = Math.min(ay, py), y1 = Math.max(ay, py);
                let cw = Math.max(minPx, x1 - x0), ch = Math.max(minPx, y1 - y0);
                if (x0 + cw > W) cw = W - x0;
                if (y0 + ch > H) ch = H - y0;
                crop = { x: x0 / W, y: y0 / H, w: cw / W, h: ch / H };
              }
              render();
            };
            const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
          });
        });

        crop = aspect ? { x: 0, y: 0, w: 1, h: 1 } : { x: 0.08, y: 0.08, w: 0.84, h: 0.84 };
        if (aspect) fitAspect();
        requestAnimationFrame(() => { render(); });
      };
      im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片读取失败，请换一张图片')); };
      im.src = url;
    });
  }

  /** 判断是否为动态 PNG（APNG）：包含 acTL 块且在 IDAT 之前；动态图跳过裁剪与压缩，保留动画 */
  async function isAnimatedPng(file) {
    if (!file) return false;
    const name = file.name || '';
    const type = file.type || '';
    if (!/(?:png|apng)/i.test(type) && !/\.(?:png|apng)$/i.test(name)) return false;
    try {
      const head = await file.slice(0, 1024 * 1024).arrayBuffer();
      const b = new Uint8Array(head);
      if (b.length < 24) return false;
      for (let p = 8; p + 8 <= b.length;) {
        const len = ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
        const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
        if (type === 'acTL') return true;
        if (type === 'IDAT') return false;
        p += 12 + len;
      }
    } catch (_) {}
    return false;
  }

  /** 大背景图上传前在浏览器里压缩：长边 ≤2560、大于 1.5MB 或尺寸过大转 WebP（质量 0.85）；Logo 不压缩 */
  async function compressBgImage(file, maxEdge = 2560) {
    if (!/^image\/(png|jpeg|webp|avif)$/i.test(file.type || '')) return file;
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = () => rej(new Error('decode failed'));
        im.src = url;
      });
      const w0 = img.naturalWidth || img.width;
      const h0 = img.naturalHeight || img.height;
      if (!w0 || !h0) return file;
      const needResize = Math.max(w0, h0) > maxEdge;
      if (!needResize && file.size <= 1.5 * 1024 * 1024) return file;
      const scale = Math.min(1, maxEdge / Math.max(w0, h0));
      const w = Math.max(1, Math.round(w0 * scale));
      const h = Math.max(1, Math.round(h0 * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/webp', 0.85));
      if (!blob) return file;
      if (blob.size >= file.size && !needResize) return file;
      const base = (file.name || 'image').replace(/\.[^.]+$/, '');
      return new File([blob], base + '.webp', { type: 'image/webp' });
    } catch (_) {
      return file;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** 带上传进度的 multipart POST（fetch 拿不到上传进度，这里用 XHR） */
  function uploadWithProgress(path, fd, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', apiUrl(path), true);
      xhr.withCredentials = true;
      xhr.timeout = 5 * 60 * 1000;
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && typeof onProgress === 'function') onProgress(e.loaded / e.total);
      };
      xhr.onload = () => {
        let data = null;
        try { data = JSON.parse(xhr.responseText); } catch (_) {}
        if (xhr.status >= 200 && xhr.status < 300 && data && !data.error) resolve(data);
        else reject(new Error((data && (data.error || data.message)) || ('上传失败（HTTP ' + xhr.status + '）')));
      };
      xhr.onerror = () => reject(new Error('网络连接失败，请检查网络后重试'));
      xhr.ontimeout = () => reject(new Error('上传超时，请检查网络后重试'));
      xhr.send(fd);
    });
  }

  function bindPanel() {
    panel.querySelectorAll('[data-aup-text]').forEach((el) => {
      el.addEventListener('input', () => { cfg[cur][el.dataset.aupText] = el.value; update(); });
    });
    panel.querySelectorAll('[data-aup-list]').forEach((el) => {
      el.addEventListener('input', () => {
        cfg[cur][el.dataset.aupList] = el.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 6);
        update();
      });
    });
    panel.querySelectorAll('[data-aup-bool]').forEach((el) => {
      el.addEventListener('change', () => {
        const k = el.dataset.aupBool;
        cfg[cur][k] = el.checked;
        const st = panel.querySelector(`[data-aup-state="${k}"]`);
        if (st) st.textContent = el.checked ? '已开启' : '已关闭';
        update();
      });
    });
    panel.querySelectorAll('[data-aup-num]').forEach((el) => {
      el.addEventListener('input', () => {
        const k = el.dataset.aupNum;
        cfg[cur][k] = Number(el.value);
        const b = panel.querySelector(`[data-aup-numval="${k}"]`);
        if (b) b.textContent = cfg[cur][k] + '%';
        update();
      });
    });
    panel.querySelectorAll('[data-aup-upload]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.aupUpload;
        const slot = btn.dataset.slot || 'visual';
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/png,image/apng,image/jpeg,image/webp,image/avif,.png,.apng';
        input.addEventListener('change', async () => {
          const orig = input.files && input.files[0];
          if (!orig) return;
          const old = btn.textContent;
          btn.disabled = true;
          let file = orig;
          let note = '';
          let animated = false;
          try {
            // 动态 PNG（APNG）不能走 canvas 裁剪/压缩（会变成静态首帧），直接原图上传
            animated = await isAnimatedPng(orig);
            if (!animated) {
              // 正式上传前先在弹窗里裁剪；取消/返回 null 则不上传
              btn.textContent = '裁剪中…';
              const picked = await openCropModal(orig, slot);
              if (!picked) {
                btn.disabled = false;
                btn.textContent = old;
                return;
              }
              file = picked.file;
              if (slot !== 'logo') {
                btn.textContent = '压缩中…';
                const before = file;
                file = await compressBgImage(file);
                if (file !== before && file.size < before.size) {
                  note = (before.size / 1048576).toFixed(1) + 'MB → ' + (file.size / 1024).toFixed(0) + 'KB';
                }
              }
            }
            const fd = new FormData();
            fd.append('file', file, file.name || orig.name);
            fd.append('page', cur);
            fd.append('slot', slot);
            btn.textContent = '上传中… 0%';
            const r = await uploadWithProgress('/api/admin/authpages/upload', fd, (ratio) => {
              btn.textContent = '上传中… ' + Math.min(100, Math.round(ratio * 100)) + '%';
            });
            cfg[cur][key] = r.path || '';
            const prev = panel.querySelector(`[data-aup-imgprev="${key}"]`);
            if (prev) prev.innerHTML = r.path ? `<img src="${escapeHtml(r.path)}" alt="">` : '<span>未设置</span>';
            toast(animated
              ? '动态 PNG 已原图上传（保留动画，不裁剪不压缩），记得点「保存并发布」'
              : (note ? `图片已压缩并上传（${note}），记得点「保存并发布」` : '图片已上传，记得点「保存并发布」'), 'success', 3600);
            update();
          } catch (e) {
            toast(e.message || '上传失败', 'error');
          }
          btn.disabled = false;
          btn.textContent = old;
        });
        input.click();
      });
    });
    panel.querySelectorAll('[data-aup-clear]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.aupClear;
        cfg[cur][key] = key === 'logo' ? (defs[cur].logo || 'gta-logo.png') : '';
        const prev = panel.querySelector(`[data-aup-imgprev="${key}"]`);
        if (prev) prev.innerHTML = cfg[cur][key] ? `<img src="${escapeHtml(cfg[cur][key])}" alt="">` : '<span>未设置</span>';
        update();
      });
    });
    panel.querySelectorAll('[data-aup-reset-field]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.aupResetField;
        if (!(key in (defs[cur] || {}))) return;
        cfg[cur][key] = cloneVal(defs[cur][key]);
        renderPanel(true);
        update();
      });
    });
  }

  function update() {
    if (!frameReady || !frame || !frame.contentWindow) return;
    try {
      frame.contentWindow.postMessage({ type: 'authpage-preview', page: cur, config: cfg[cur] }, '*');
    } catch (_) {}
  }

  function loadFrame() {
    frameReady = false;
    frame.src = cur + '.html?preview=1&t=' + Date.now();
    $('#aup-open').href = cur + '.html?preview=1';
    $('#aup-preview-label').textContent = '实时预览 · ' + PAGE_NAMES[cur];
    frame.title = PAGE_NAMES[cur] + '预览';
  }

  frame.addEventListener('load', () => { frameReady = true; update(); });
  window.addEventListener('message', (ev) => {
    if (!ev.data || ev.data.type !== 'authpage-ready') return;
    if (!frame.isConnected || ev.source !== frame.contentWindow) return;
    frameReady = true;
    update();
  });

  main.querySelectorAll('[data-aup-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.aupTab;
      if (next === cur || !PAGES.includes(next)) return;
      cur = next;
      main.querySelectorAll('[data-aup-tab]').forEach((x) => {
        const on = x === btn;
        x.classList.toggle('active', on);
        x.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      renderPanel();
      loadFrame();
    });
  });

  $('#aup-refresh').addEventListener('click', loadFrame);

  $('#aup-save').addEventListener('click', async () => {
    const btn = $('#aup-save');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      const r = await post('/api/admin/authpages', { config: { login: cfg.login, register: cfg.register } });
      if (r && r.config) {
        PAGES.forEach((pg) => { cfg[pg] = Object.assign({}, defs[pg] || {}, r.config[pg] || cfg[pg]); });
      }
      toast('登录与注册页已保存，前台刷新后生效', 'success', 4000);
      renderPanel(true);
      update();
    } catch (e) {
      toast(e.message, 'error', 5000);
    }
    btn.disabled = false;
    btn.textContent = '保存并发布';
  });

  $('#aup-reset').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: `恢复默认（${PAGE_NAMES[cur]}）`,
      message: `${PAGE_NAMES[cur]}的文案、图片、开关与自定义 CSS 将全部回到默认，不影响另一页。`,
      confirmText: '恢复默认',
      danger: true,
    });
    if (!ok) return;
    try {
      const r = await post('/api/admin/authpages/reset', { page: cur });
      if (r && r.config && r.config[cur]) {
        cfg[cur] = Object.assign({}, defs[cur] || {}, r.config[cur]);
      } else {
        cfg[cur] = JSON.parse(JSON.stringify(defs[cur] || {}));
      }
      renderPanel();
      update();
      toast('已恢复本页默认', 'success');
    } catch (e) { toast(e.message, 'error'); }
  });

  renderPanel();
  loadFrame();
}

/* ---------------- VCS 周年庆典包 ---------------- */
async function renderVcs(host = main) {
  const d = await get('/api/admin/vcs');
  const items = d.items || [];

  host.innerHTML = `
    <h2 class="sr-only">周年庆典包</h2>
    <div class="admin-section">
      <h3 class="admin-card-title"><span class="bar"></span>上传新资源</h3>
      <div class="admin-card" style="padding:18px">
        <div class="row gap-12">
          <div class="field" style="flex:1">
            <label class="label">资源名称（可选，默认用文件名）</label>
            <input class="input" id="vcs-title" placeholder="例如：20 周年纪念整合包">
          </div>
          <div class="field" style="flex:1">
            <label class="label">选择文件（zip / 7z / exe 等）</label>
            <input class="input" type="file" id="vcs-file">
          </div>
          <button class="btn btn-primary" id="vcs-upload" style="align-self:flex-end">上传到对象存储</button>
        </div>
        <div class="field-hint" style="margin-top:10px">文件直传到 COS，不经过网站服务器。上传后自动加入列表，第一条会自动启用。下载时会保留上传时的原始文件名（支持中文）。</div>
        <div class="field-hint" style="margin-top:8px">VCS 分站资源区会自动展示主站资源库中标签含 <b>vcs</b> 的已审核资源；在「内容管理 → 资源」给资源加上该标签即可。</div>
        <div class="field-hint" id="vcs-progress" style="margin-top:8px"></div>
      </div>
    </div>
    <div class="admin-section">
      <h3 class="admin-card-title"><span class="bar"></span>资源列表<em class="ilc-count">${items.length}</em></h3>
      <div class="table-wrap" style="border:none">
        <table class="table">
          <thead><tr><th>资源</th><th>对象键</th><th>大小</th><th>状态</th><th style="text-align:right">操作</th></tr></thead>
          <tbody>${items.length ? items.map((it) => `<tr>
            <td><div>${escapeHtml(it.title)}</div>${it.filename && it.filename !== it.title ? `<div class="text-3" style="font-size:11px;margin-top:2px">原始文件名：${escapeHtml(it.filename)}</div>` : ''}</td>
            <td class="mono text-3" style="font-size:11px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(it.object_key)}">${escapeHtml(it.object_key)}</td>
            <td class="mono text-3">${it.size ? (Number(it.size) / 1048576).toFixed(1) + ' MB' : '—'}</td>
            <td>${it.enabled ? '<span class="mini-btn ok" style="pointer-events:none">使用中</span>' : '<span class="text-3">未启用</span>'}</td>
            <td style="text-align:right;white-space:nowrap">
              ${it.enabled ? `<button class="mini-btn" data-voff="${it.id}">停用</button>` : `<button class="mini-btn ok" data-von="${it.id}">启用</button>`}
              ${isAdmin ? `<button class="mini-btn" data-vname="${it.id}">改名</button><button class="mini-btn danger" data-vdel="${it.id}">删除</button>` : ''}
            </td>
          </tr>`).join('') : `<tr><td colspan="5" class="text-3" style="text-align:center;padding:26px">还没有资源，先在上面上传一个 zip</td></tr>`}</tbody>
        </table>
      </div>
      <div class="field-hint" style="margin-top:10px">VCS 页按钮使用的下载接口：<span class="mono">${escapeHtml(apiUrl('/api/vcs/download'))}</span></div>
    </div>`;

  $('#vcs-upload').addEventListener('click', async () => {
    const file = $('#vcs-file').files && $('#vcs-file').files[0];
    if (!file) return toast('请先选择文件', 'error');
    const title = $('#vcs-title').value.trim();
    const btn = $('#vcs-upload');
    btn.disabled = true;
    btn.textContent = '上传中…';
    try {
      const sign = await post('/api/upload/sign', { filename: file.name, size: file.size, scope: 'file' });
      if (sign.driver !== 's3') throw new Error('当前是本地存储，VCS 资源包需要先在「站点设置 → 存储」配置对象存储');
      await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', sign.uploadUrl, true);
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) $('#vcs-progress').textContent = '上传中 ' + Math.round(ev.loaded / ev.total * 100) + '%';
        };
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300) ? resolve() : reject(new Error('上传到对象存储失败（HTTP ' + xhr.status + '）——请检查桶 CORS'));
        xhr.onerror = () => reject(new Error('无法连接对象存储，请检查 CORS 配置'));
        xhr.send(file);
      });
      await post('/api/admin/vcs', {
        title, objectKey: sign.objectKey, filename: file.name, size: file.size,
        mime: file.type || 'application/zip', enabled: items.length === 0
      });
      toast('已上传并加入列表', 'success');
      renderVcs(host);
    } catch (e) {
      toast(e.message, 'error');
      btn.disabled = false;
      btn.textContent = '上传到对象存储';
    }
  });

  host.querySelectorAll('[data-von],[data-voff]').forEach((b) => b.addEventListener('click', async () => {
    const on = b.dataset.von ? 1 : 0;
    const id = b.dataset.von || b.dataset.voff;
    try {
      await post(`/api/admin/vcs/${id}/toggle`, { enabled: on });
      toast(on ? '已启用，VCS 按钮现在下载这个包' : '已停用', 'success');
      renderVcs(host);
    } catch (e) { toast(e.message, 'error'); }
  }));

  host.querySelectorAll('[data-vname]').forEach((b) => b.addEventListener('click', async () => {
    const it = items.find((x) => String(x.id) === b.dataset.vname);
    if (!it) return;
    await formModal({
      title: '修改资源信息', subtitle: '可改后台显示名与下载文件名，不影响对象存储里的文件',
      fields: [
        { name: 'title', label: '资源名称', value: it.title },
        { name: 'filename', label: '下载显示文件名（可选）', value: it.filename || '', placeholder: '留空或填例如 GTAVCS-20th.zip' },
      ], submitText: '保存',
      onSubmit: async (v) => {
        const title = String(v.title || '').trim();
        const filename = String(v.filename || '').trim();
        if (!title) throw new Error('资源名称不能为空');
        await patch(`/api/admin/vcs/${it.id}`, { title, filename });
        toast('已保存', 'success');
        renderVcs(host);
        return true;
      },
    });
  }));

  host.querySelectorAll('[data-vdel]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '删除资源', message: '删除后不可恢复，记录与存储桶中的文件将一并清除。确定继续吗？',
      confirmText: '删除', danger: true,
    });
    if (!ok) return;
    try {
      await del(`/api/admin/vcs/${b.dataset.vdel}`);
      toast('已删除', 'success');
      renderVcs(host);
    } catch (e) { toast(e.message, 'error'); }
  }));
}

/* ---------------- 下载统计 ---------------- */
async function renderDownloadStats(host = main) {
  const d = await get('/api/admin/download-stats');
  const res = d.resources || [];
  const vcs = d.vcs || [];
  const sum = d.summary || {};
  const mb = (n) => (n ? (Number(n) / 1048576).toFixed(1) + ' MB' : '—');
  const resStatus = { approved: '已通过', pending: '待审核', rejected: '已拒绝' };
  const num = (n) => fmtNum(n || 0);

  host.innerHTML = `
    <h2 class="sr-only">下载统计</h2>
    <div class="admin-section">
      <div class="row gap-12" style="align-items:center;flex-wrap:wrap">
        <h3 class="admin-card-title" style="margin:0"><span class="bar"></span>下载统计</h3>
        <button class="btn btn-ghost btn-sm" id="dl-refresh">${icon('trend', 14)} 刷新数据</button>
      </div>
      <div class="field-hint" style="margin-top:8px">统计口径：同一登录用户（未登录按 IP）每天对同一文件只计 1 次。打开或刷新本页获取的就是最新数据。</div>
      <div class="field-hint" style="margin-top:4px">数据时间：${escapeHtml(d.generatedAt || '')}</div>
    </div>
    <div class="admin-section">
      <h3 class="admin-card-title"><span class="bar"></span>主站资源文件<em class="ilc-count">${res.length}</em><span class="text-3" style="margin-left:12px;font-size:12px">累计下载 <b>${num(sum.resourceDownloads)}</b> 次</span></h3>
      <div class="table-wrap" style="border:none">
        <table class="table">
          <thead><tr><th>资源 / 文件</th><th>大小</th><th>状态</th><th style="text-align:right">累计下载次数</th></tr></thead>
          <tbody>${res.length ? res.map((r) => `<tr>
            <td><div>${escapeHtml(r.title)}</div><div class="text-3" style="font-size:11px;margin-top:2px">${escapeHtml(r.fileName || '—')}${r.author ? ' · ' + escapeHtml(r.author) : ''}</div></td>
            <td class="mono text-3">${mb(r.fileSize)}</td>
            <td class="text-3">${escapeHtml(resStatus[r.status] || r.status || '—')}</td>
            <td class="mono" style="text-align:right;font-weight:600">${num(r.downloads)}</td>
          </tr>`).join('') : `<tr><td colspan="4" class="text-3" style="text-align:center;padding:26px">暂无带文件的资源</td></tr>`}</tbody>
        </table>
      </div>
    </div>
    <div class="admin-section">
      <h3 class="admin-card-title"><span class="bar"></span>VCS 庆典包<em class="ilc-count">${vcs.length}</em><span class="text-3" style="margin-left:12px;font-size:12px">累计下载 <b>${num(sum.vcsDownloads)}</b> 次</span></h3>
      <div class="table-wrap" style="border:none">
        <table class="table">
          <thead><tr><th>资源 / 文件</th><th>大小</th><th>状态</th><th style="text-align:right">累计下载次数</th></tr></thead>
          <tbody>${vcs.length ? vcs.map((it) => `<tr>
            <td><div>${escapeHtml(it.title)}</div>${it.filename && it.filename !== it.title ? `<div class="text-3" style="font-size:11px;margin-top:2px">${escapeHtml(it.filename)}</div>` : ''}</td>
            <td class="mono text-3">${mb(it.size)}</td>
            <td>${it.enabled ? '<span class="mini-btn ok" style="pointer-events:none">使用中</span>' : '<span class="text-3">未启用</span>'}</td>
            <td class="mono" style="text-align:right;font-weight:600">${num(it.downloads)}</td>
          </tr>`).join('') : `<tr><td colspan="4" class="text-3" style="text-align:center;padding:26px">还没有上传庆典包</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;

  $('#dl-refresh').addEventListener('click', () => renderDownloadStats(host));
}

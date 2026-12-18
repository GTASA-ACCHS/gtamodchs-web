import { api, get, post, escapeHtml, fmtNum, timeAgo, toast, sanitizeHtml } from './api.js?v=398fc8e9';
import { initLayout, avatarHtml, userAvatarLink, orgAvatarLink, stars, icon, observeReveal, resCard, catIcon, boardIcon, topicBadges, getAssets, levelBadge, backgroundById, backgroundsByIds, skeletonCards, refreshNavUnread } from './ui.js?v=398fc8e9';
import { packCardLayers, packVars, packCarouselLayers, initPackCards, initPackCarousels } from './packcard.js?v=398fc8e9';

const $ = (s) => document.querySelector(s);
/* 通知类型 → 图标：必须早于 setupDashboard 调用（下方会立即拉通知） */
const NOTI_ICONS = { like: 'heart', reply: 'chat', comment: 'write', system: 'bell', follow: 'user' };

const me = await initLayout('home');

/* ---------- 数字滚动 ---------- */
function countUp(el, target, dur = 1100) {
  const start = performance.now();
  const from = 0;
  const step = (now) => {
    const p = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - p, 3);
    const v = Math.round(from + (target - from) * eased);
    el.textContent = fmtNum(v);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- 加载 ---------- */
setupDashboard(me);
setupHero();

// 首屏加载骨架，避免等待 overview 接口时大片空白
const skRes = $('#latest-resources');
if (skRes) skRes.innerHTML = skeletonCards(4, 240);
const skFeat = $('#featured');
if (skFeat) skFeat.innerHTML = skeletonCards(3, 220);
const skTopics = $('#latest-topics');
if (skTopics) skTopics.innerHTML = Array.from({ length: 5 }, () => '<div class="skeleton" style="height:54px;margin-bottom:10px"></div>').join('');

try {
  const data = await get('/api/site/overview');
  render(data);
} catch (e) {
  console.error('[home] 首页渲染失败：', e);
  toast(e.message || '加载失败', 'error');
  $('#latest-resources').innerHTML = `<div class="empty" style="grid-column:1/-1"><div class="empty-ico">${icon('alert', 22)}</div><div class="empty-title">数据加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
}

function setupHero() {
  const hero = document.getElementById('hero');
  // 登录态不展示 Hero，也省掉首图请求
  if (!hero || document.documentElement.classList.contains('is-member')) return;
  const media = document.getElementById('hero-media');
  const img = getAssets() && getAssets().hero;
  if (img && img.url && media) {
    hero.classList.remove('no-media');
    media.style.backgroundImage = `url("${img.url}")`;
    media.style.opacity = '1';
  } else {
    hero.classList.add('no-media');
  }
}

function render(d) {
  // 统计
  $('#hero-members').textContent = fmtNum(d.stats.members);
  const nums = {
    resources: d.stats.resources,
    members: d.stats.members,
    topics: d.stats.topics,
    downloads: d.stats.downloads,
  };
  const keys = ['resources', 'members', 'topics', 'downloads'];
  document.querySelectorAll('#hero-stats .stat-num').forEach((el, i) => countUp(el, nums[keys[i]] || 0));

  // 讨论板块
  const boards = d.boards || [];
  $('#home-board-count').textContent = boards.length;
  $('#home-boards').innerHTML = boards.map((b) => {
    const packs = b.background ? backgroundsByIds(b.background) : [];
    const pack = packs[0] || null;
    const body = pack
      ? `
      <span class="rf-board-top">
        <span class="rf-board-ico">${boardIcon(b, 18)}</span>
        <span style="min-width:0">
          <span class="rf-board-name" style="display:block">${escapeHtml(b.name)}</span>
          <span class="rf-board-desc">${sanitizeHtml(b.description || '进入板块查看讨论', { inline: true })}</span>
        </span>
      </span>
      <span class="rf-board-last">${icon('chat', 12)}<span class="rf-board-last-t">${fmtNum(b.topics)} 主题 · ${fmtNum(b.posts)} 发言</span></span>`
      : `
      <span class="rf-board-top">
        <span class="rf-board-ico">${boardIcon(b, 18)}</span>
        <span style="min-width:0">
          <span class="rf-board-name" style="display:block">${escapeHtml(b.name)}</span>
          <span class="rf-board-desc">${sanitizeHtml(b.description || '进入板块查看讨论', { inline: true })}</span>
        </span>
        <span class="rf-board-nums">
          <span><b>${fmtNum(b.topics)}</b>主题</span>
          <span><b>${fmtNum(b.posts)}</b>发言</span>
        </span>
      </span>
      <span class="rf-board-last">${icon('arrowRight', 12)}<span>进入板块</span></span>`;
    const multi = packs.length > 1;
    return pack
      ? `<a class="rf-board pb-card" href="forum.html?board=${encodeURIComponent(b.slug)}" style="${packVars(pack)};--c:${b.color}"${multi ? ' data-pack-carousel' : ''}>
          ${multi ? packCarouselLayers(packs) : packCardLayers(pack)}
          <span class="pb-inner">${body}</span>
        </a>`
      : `<a class="rf-board" href="forum.html?board=${encodeURIComponent(b.slug)}" style="--c:${b.color}">${body}</a>`;
  }).join('');

  // 资源分类
  $('#cat-grid').innerHTML = d.categories.map((c) => {
    const packs = c.background ? backgroundsByIds(c.background) : [];
    const pack = packs[0] || null;
    if (pack) {
      const multi = packs.length > 1;
      return `<a class="cat-card pb-card" href="resources.html?category=${encodeURIComponent(c.slug)}" style="${packVars(pack)};--c:${c.color}" title="${escapeHtml(c.description || '')}"${multi ? ' data-pack-carousel' : ''}>
        ${multi ? packCarouselLayers(packs) : packCardLayers(pack)}
        <span class="cat-ico pb-ico">${catIcon(c.icon, c)}</span>
        <span class="pb-inner">
          <span class="cat-name pb-title" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(c.name)}</span>
          <span class="cat-count pb-desc" style="display:block">${c.count} 个资源</span>
        </span>
      </a>`;
    }
    return `<a class="cat-card" href="resources.html?category=${encodeURIComponent(c.slug)}" style="--c:${c.color}" title="${escapeHtml(c.description || '')}">
      <span class="cat-ico">${catIcon(c.icon, c)}</span>
      <span style="min-width:0">
        <span class="cat-name" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(c.name)}</span>
        <span class="cat-count">${c.count} 个资源</span>
      </span>
    </a>`;
  }).join('');

  // 精选
  $('#featured').innerHTML = d.featured.map((r) => `
    <a class="feat-card reveal" href="resource.html?id=${r.id}" style="--c:${r.category.color}">
      <div class="feat-top">
        <span class="feat-ico">${catIcon(r.category.icon, r.category)}</span>
        <div style="min-width:0">
          <div class="text-3" style="font-size:11.5px">${escapeHtml(r.category.name)}</div>
          <div style="font-size:11.5px;color:var(--text-2)">${r.org ? 'by ' + escapeHtml(r.org.name) : 'by ' + escapeHtml(r.author.username)}</div>
        </div>
      </div>
      <div class="feat-title">${escapeHtml(r.title)}</div>
      <div class="feat-desc">${escapeHtml(r.summary || '')}</div>
      <div class="feat-foot">
        <span class="row gap-8">
          ${stars(r.rating)} <b style="color:var(--text-amber)">${r.rating || '—'}</b>
        </span>
        <span class="row gap-12" style="font-size:11.5px">
          <span class="row gap-4">${icon('download', 13)} ${fmtNum(r.downloads)}</span>
          <span class="row gap-4">${icon('heart', 13)} ${fmtNum(r.likes)}</span>
        </span>
      </div>
    </a>`).join('');

  // 最新资源
  $('#latest-resources').innerHTML = d.latestResources.map((r) => resCard(r)).join('');

  // 最新讨论
  $('#home-topic-count').textContent = d.latestTopics.length;
  // 与论坛页共用同一套卡片结构：摘要、徽章、浏览量、最近回复、整卡可点
  $('#latest-topics').innerHTML = d.latestTopics.map((t) => `
    <article class="rf-topic ${t.pinned ? 'is-pinned' : ''}" data-id="${t.id}">
      <div class="rf-topic-avatar">${t.org ? orgAvatarLink(t.org, '') : userAvatarLink(t.author, '')}</div>
      <div class="rf-topic-main">
        <h2 class="rf-topic-title">
          ${topicBadges(t)}
          <a class="t" href="post.html?id=${t.id}">${escapeHtml(t.title)}</a>
        </h2>
        ${t.excerpt ? `<p class="rf-topic-excerpt">${escapeHtml(t.excerpt)}</p>` : ''}
        <div class="rf-topic-meta">
          <span class="rf-chip" style="--c:${t.board.color}">${boardIcon(t.board, 11)}${escapeHtml(t.board.name)}</span>
          <span class="rf-topic-author">${t.org ? escapeHtml(t.org.name) + `<span class="rf-topic-by">· 由 @${escapeHtml(t.author.username)} 发布</span>` : escapeHtml(t.author.username)}</span>
          <span class="dot">·</span>
          <span class="m">${icon('clock', 12)}${timeAgo(t.createdAt)}</span>
          <span class="dot">·</span>
          <span class="m">${icon('eye', 12)}${fmtNum(t.views)}</span>
        </div>
      </div>
      <div class="rf-topic-side">
        <span class="rf-replies ${t.replies > 0 ? 'has' : ''}"><b>${fmtNum(t.replies)}</b>回复</span>
        <span class="rf-topic-last">${icon('chat', 11)}${t.replies > 0 ? timeAgo(t.lastReplyAt) : '暂无回复'}</span>
      </div>
    </article>`).join('');

  $('#latest-topics').querySelectorAll('.rf-topic').forEach((row) => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      location.href = 'post.html?id=' + row.dataset.id;
    });
  });

  // 公告
  const annLabel = { success: '更新', warning: '提醒', info: '公告' };
  $('#ann-list').innerHTML = d.announcements.length
    ? d.announcements.map((a) => {
      const level = annLabel[a.level] ? a.level : 'info';
      return `
      <div class="rf-ann">
        <span class="rf-ann-tag ${level}">${annLabel[level]}</span>
        <div style="min-width:0">
          <div class="rf-ann-t">${escapeHtml(a.title)}</div>
          <div class="rf-ann-d">${escapeHtml(a.excerpt || (a.content || '').slice(0, 60))}</div>
        </div>
      </div>`;
    }).join('')
    : '<div class="text-3" style="font-size:12.5px">暂无公告</div>';

  // 活跃用户
  $('#active-users').innerHTML = d.activeUsers.map((u, i) => `
    <a class="rf-rank" href="user.html?u=${encodeURIComponent(u.username)}">
      <span class="rf-rank-n">${i + 1}</span>
      ${avatarHtml(u, 'sm')}
      <span style="min-width:0">
        <span class="rf-rank-name" style="display:block">${escapeHtml(u.username)}</span>
        <span class="rf-rank-meta">${u.resourceCount ?? 0} 资源 · ${(u.topicCount ?? 0) + (u.replyCount ?? 0)} 发言</span>
      </span>
      <span class="rf-rank-val">${fmtNum(u.points)}</span>
    </a>`).join('');

  // 热门下载
  $('#hot-list').innerHTML = d.hotResources.map((r, i) => `
    <a class="rf-rank" href="resource.html?id=${r.id}" style="--c:${r.cat_color}">
      <span class="rf-rank-n">${i + 1}</span>
      <span class="rf-side-ico">${catIcon(r.cat_icon, { icon: r.cat_icon })}</span>
      <span style="min-width:0">
        <span class="rf-rank-name" style="display:block">${escapeHtml(r.title)}</span>
        <span class="rf-rank-meta">${fmtNum(r.download_count)} 次下载</span>
      </span>
    </a>`).join('');

  // 标签
  const tagsP = get('/api/resources/tags').catch(() => ({ items: [] }));
  tagsP.then(({ items }) => {
    $('#tag-cloud').innerHTML = items.slice(0, 18).map((t) =>
      `<a href="resources.html?tag=${encodeURIComponent(t.name)}">${escapeHtml(t.name)} <span style="opacity:.5">${t.count}</span></a>`).join('');
  });

  observeReveal();
}

/* ---------- 登录态工作台（未登录时保持隐藏） ---------- */

function setupDashboard(user) {
  const host = document.getElementById('member-dashboard');
  const root = document.documentElement;
  if (!user) {
    // 未登录：清掉首屏提示用的登录态标记，Hero 正常显示
    root.classList.remove('is-member');
    if (host) host.hidden = true;
    return;
  }

  // 登录态：首页不再展示 Hero，工作台直接顶到导航下方
  root.classList.add('is-member');
  if (!host) return;

  host.hidden = false;
  host.innerHTML = `
    <h1 class="sr-only">首页工作台</h1>
    <div class="dash-head">
      <div class="dash-user">
        ${userAvatarLink(user, 'lg')}
        <div class="dash-user-meta">
          <div class="dash-hi">欢迎回来，<b>${escapeHtml(user.username)}</b></div>
          <div class="dash-sub">${levelBadge(user.points)} <span class="dash-points">${fmtNum(user.points)} 积分</span></div>
        </div>
      </div>
      <a class="dash-head-link" href="messages.html">消息中心 ${icon('arrowRight', 14)}</a>
    </div>

    <div class="dash-grid">
      <section class="dash-card dash-notice" aria-labelledby="dash-notice-t">
        <div class="dash-card-head">
          <h2 id="dash-notice-t">${icon('bell', 16)} 最近通知 <span class="dash-unread hidden" id="dash-unread" aria-label="未读通知数">0</span></h2>
          <a class="dash-more" href="messages.html">全部 ${icon('arrowRight', 13)}</a>
        </div>
        <div class="dash-notice-list" id="dash-notices" aria-live="polite"><div class="dash-muted">加载中…</div></div>
      </section>

      <section class="dash-card dash-checkin" aria-labelledby="dash-checkin-t">
        <div class="dash-card-head"><h2 id="dash-checkin-t">${icon('calendar', 16)} 每日签到</h2><span class="dash-tag">+10 积分</span></div>
        <div class="dash-checkin-body">
          <div class="dash-checkin-num"><b data-checkin-days>—</b><span>累计签到天数</span></div>
          <button class="btn btn-primary" type="button" data-checkin-btn>签到 +10</button>
        </div>
      </section>

      <section class="dash-card dash-publish" aria-labelledby="dash-publish-t">
        <div class="dash-card-head"><h2 id="dash-publish-t">${icon('layers', 16)} 快捷发布</h2></div>
        <div class="dash-publish-grid">
          <a class="dash-pub-item" href="creator.html?pane=publish-resource">
            <span class="dash-pub-ico">${icon('upload', 18)}</span>
            <span class="dash-pub-txt"><b>发布资源</b><small>审核通过后上线</small></span>
            ${icon('arrowRight', 14)}
          </a>
          <a class="dash-pub-item" href="creator.html?pane=publish-topic">
            <span class="dash-pub-ico">${icon('write', 18)}</span>
            <span class="dash-pub-txt"><b>发布主题</b><small>发帖 +5 积分</small></span>
            ${icon('arrowRight', 14)}
          </a>
          <a class="dash-pub-item" href="creator.html?pane=library">
            <span class="dash-pub-ico">${icon('layers', 18)}</span>
            <span class="dash-pub-txt"><b>我的资源库</b><small>管理已上传文件</small></span>
            ${icon('arrowRight', 14)}
          </a>
        </div>
      </section>
    </div>`;

  loadDashNotices();
}

async function loadDashNotices() {
  const list = document.getElementById('dash-notices');
  if (!list) return;
  try {
    const [d, acct] = await Promise.all([
      get('/api/users/me/notifications?page=1&pageSize=5'),
      get('/api/auth/me').catch(() => ({})),
    ]);
    const unread = Number(acct.unread || 0);
    const badge = document.getElementById('dash-unread');
    if (badge) {
      badge.textContent = unread;
      badge.classList.toggle('hidden', unread === 0);
      badge.setAttribute('aria-label', `${unread} 条未读通知`);
    }

    const items = d.items || [];
    if (!items.length) {
      list.innerHTML = `<div class="dash-empty">${icon('inbox', 20)}<span>暂无通知</span><small>有人点赞、回复或评论时会显示在这里</small></div>`;
      return;
    }
    list.innerHTML = items.map((n) => `
      <a class="dash-notice-item${n.read ? '' : ' unread'}" href="${escapeHtml(n.link || 'messages.html')}" data-notice-id="${n.id}">
        <span class="dash-notice-ico">${icon(NOTI_ICONS[n.type] || 'bell', 15)}</span>
        <span class="dash-notice-body"><b>${escapeHtml(n.title)}</b>${n.content ? `<small>${escapeHtml(n.content)}</small>` : ''}</span>
        <time>${timeAgo(n.createdAt)}</time>
      </a>`).join('');

    list.querySelectorAll('.dash-notice-item').forEach((el) => {
      el.addEventListener('click', async () => {
        if (!el.classList.contains('unread')) return;
        const id = Number(el.dataset.noticeId);
        post('/api/users/me/notifications/read', { id }).then(() => refreshNavUnread()).catch(() => {});
        el.classList.remove('unread');
        if (badge && !badge.classList.contains('hidden')) {
          const left = Math.max(0, Number(badge.textContent) - 1);
          badge.textContent = left;
          if (!left) badge.classList.add('hidden');
        }
      });
    });
  } catch (err) {
    console.error('[dash] 通知加载失败', err);
    list.innerHTML = `<div class="dash-muted">通知加载失败，<a href="messages.html">前往消息中心</a></div>`;
  }
}

/* ---------- 搜索 / 签到 ---------- */
$('#hero-search')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = new FormData(e.target).get('q')?.toString().trim();
  location.href = q ? `/search.html?q=${encodeURIComponent(q)}` : '/resources.html';
});

async function refreshCheckin() {
  try {
    const s = await get('/api/auth/checkin/status');
    const btns = document.querySelectorAll('[data-checkin-btn]');
    const days = document.querySelectorAll('[data-checkin-days]');
    if (!s.loggedIn) {
      days.forEach((el) => { el.textContent = '—'; });
      btns.forEach((btn) => {
        btn.textContent = '登录后签到';
        btn.disabled = false;
        btn.onclick = () => { location.href = 'login.html?next=' + encodeURIComponent('/'); };
      });
      return;
    }
    days.forEach((el) => { el.textContent = s.totalDays; });
    btns.forEach((btn) => {
      if (s.checkedIn) {
        btn.textContent = '今日已签到';
        btn.disabled = true;
        btn.classList.remove('btn-primary');
        btn.classList.add('btn-soft');
        btn.onclick = null;
      } else {
        btn.textContent = '签到 +10';
        btn.disabled = false;
        btn.classList.add('btn-primary');
        btn.classList.remove('btn-soft');
        btn.onclick = doCheckin;
      }
    });
  } catch (_) {}
}

async function doCheckin() {
  const btns = document.querySelectorAll('[data-checkin-btn]');
  btns.forEach((btn) => { btn.disabled = true; });
  try {
    const r = await post('/api/auth/checkin', {});
    const msg = r.bonus > 0
      ? `签到成功 +${r.points + r.bonus} 积分（基础 ${r.points} + 连续 ${r.streak} 天奖励 ${r.bonus}）`
      : `签到成功，+${r.points} 积分（连续 ${r.streak} 天）`;
    toast(msg, 'success', 4500);
    await refreshCheckin();
    await renderCheckinCalendar();
  } catch (e) {
    toast(e.message, 'error');
    btns.forEach((btn) => { btn.disabled = false; });
  }
}

/** 当月签到日历 */
async function renderCheckinCalendar() {
  const box = $('#checkin-cal');
  if (!box) return;
  try {
    const d = await get('/api/auth/checkin/calendar');
    if (!d.loggedIn) { box.innerHTML = ''; return; }

    const now = new Date();
    const today = now.getDate();
    const isThisMonth = d.month === `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const cells = [];

    // 周一为一周起点，前面补空格
    for (let i = 1; i < d.firstDay; i++) cells.push('<i class="cal-d pad"></i>');

    for (let day = 1; day <= d.total; day++) {
      const signed = d.days[day] !== undefined;
      const isToday = isThisMonth && day === today;
      const cls = ['cal-d'];
      if (signed) cls.push('on');
      if (isToday) cls.push('today');
      const title = signed ? `${day} 日 · 已签到 +${d.days[day]}` : `${day} 日`;
      cells.push(`<i class="${cls.join(' ')}" title="${title}">${day}</i>`);
    }

    const signedCount = Object.keys(d.days).length;
    box.innerHTML =
      `<div class="cal-head"><span>本月签到 ${signedCount} 天</span><span>${d.month}</span></div>` +
      `<div class="cal-week"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div>` +
      `<div class="cal-grid">${cells.join('')}</div>`;
  } catch (_) {
    box.innerHTML = '';
  }
}

refreshCheckin();
renderCheckinCalendar();

/* 背景包卡片：磁吸指针交互（事件委托，调用一次即可） */
initPackCards();
initPackCarousels();

import { api, get, post, escapeHtml, fmtNum, fmtSize, timeAgo, toast } from './api.js';
import { initLayout, avatarHtml, stars, icon, observeReveal, getMe, resCard, catIcon, getAssets } from './ui.js';

const $ = (s) => document.querySelector(s);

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
setupHero();

try {
  const data = await get('/api/site/overview');
  render(data);
} catch (e) {
  console.error('[home] 首页渲染失败：', e);
  toast(e.message || '加载失败', 'error');
  $('#latest-resources').innerHTML = `<div class="empty" style="grid-column:1/-1"><div class="empty-ico">⚠️</div><div class="empty-title">数据加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
}

function setupHero() {
  const hero = document.getElementById('hero');
  const media = document.getElementById('hero-media');
  const img = getAssets() && getAssets().hero;
  if (img && img.url && media) {
    media.style.backgroundImage = `url("${img.url}")`;
    media.style.opacity = '1';
  } else if (hero) {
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
  document.querySelectorAll('#hero-stats .stat-num').forEach((el, i) => {
    countUp(el, nums[keys[i]] || 0);
  });

  // 分类
  $('#cat-grid').innerHTML = d.categories.map((c) => `
    <a class="cat-card" href="resources.html?category=${encodeURIComponent(c.slug)}" style="--c:${c.color}">
      <span class="cat-ico">${catIcon(c.icon, c)}</span>
      <span style="min-width:0">
        <span class="cat-name" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(c.name)}</span>
        <span class="cat-count">${c.count} 个资源</span>
      </span>
    </a>`).join('');

  // 精选
  $('#featured').innerHTML = d.featured.map((r) => `
    <a class="feat-card reveal" href="resource.html?id=${r.id}" style="--c:${r.category.color}">
      <div class="feat-top">
        <span class="feat-ico">${catIcon(r.category.icon, r.category)}</span>
        <div style="min-width:0">
          <div class="text-3" style="font-size:11.5px">${escapeHtml(r.category.name)}</div>
          <div style="font-size:11.5px;color:var(--text-2)">by ${escapeHtml(r.author.username)}</div>
        </div>
      </div>
      <div class="feat-title">${escapeHtml(r.title)}</div>
      <div class="feat-desc">${escapeHtml(r.summary || '')}</div>
      <div class="feat-foot">
        <span class="row gap-8">
          ${stars(r.rating)} <b style="color:#fbbf24">${r.rating || '—'}</b>
        </span>
        <span class="row gap-12" style="font-size:11.5px">
          <span class="row gap-4">${icon('download', 13)} ${fmtNum(r.downloads)}</span>
          <span class="row gap-4">${icon('heart', 13)} ${fmtNum(r.likes)}</span>
        </span>
      </div>
    </a>`).join('');

  // 最新资源
  $('#latest-resources').innerHTML = d.latestResources.map((r, i) => resCard(r, i)).join('');

  // 最新讨论
  $('#latest-topics').innerHTML = d.latestTopics.map((t) => `
    <a class="topic-row" href="post.html?id=${t.id}">
      ${avatarHtml(t.author, '')}
      <div class="grow">
        <div class="topic-title">${t.board.icon} ${escapeHtml(t.title)}</div>
        <div class="topic-meta">
          <span>${escapeHtml(t.author.username)}</span>
          <span>·</span>
          <span>${escapeHtml(t.board.name)}</span>
          <span>·</span>
          <span>${timeAgo(t.at)}</span>
        </div>
      </div>
      <div class="topic-stats">
        <b>${fmtNum(t.replies)}</b>
        <span>回复 · ${fmtNum(t.views)} 浏览</span>
      </div>
    </a>`).join('');

  // 公告
  $('#ann-list').innerHTML = d.announcements.length
    ? d.announcements.map((a) => `
      <div class="ann-item">
        <div class="ann-title">
          <span style="color:${a.level === 'success' ? '#6ee7b7' : a.level === 'warning' ? '#fcd34d' : '#c4b5fd'}">•</span>
          ${escapeHtml(a.title)}
        </div>
        <div class="ann-desc">${escapeHtml((a.content || '').slice(0, 46))}…</div>
      </div>`).join('')
    : '<div class="text-3" style="font-size:12.5px">暂无公告</div>';

  // 活跃用户
  $('#active-users').innerHTML = d.activeUsers.map((u, i) => `
    <a class="user-rank" href="user.html?u=${encodeURIComponent(u.username)}">
      <span class="rank-n">${i + 1}</span>
      ${avatarHtml(u, 'sm')}
      <span class="grow" style="min-width:0">
        <span class="user-rank-name" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(u.username)}</span>
        <span class="user-rank-meta">${u.resource_count ?? u.resourceCount ?? 0} 资源 · ${(u.topic_count ?? u.topicCount ?? 0) + (u.reply_count ?? u.replyCount ?? 0)} 发言</span>
      </span>
      <span class="mono" style="font-size:11px;color:var(--text-3)">${fmtNum(u.points)}</span>
    </a>`).join('');

  // 热门下载
  $('#hot-list').innerHTML = d.hotResources.map((r, i) => `
    <a class="res-row" href="resource.html?id=${r.id}" style="padding:9px 11px;background:transparent;border:none">
      <span class="mono" style="width:16px;font-size:11px;color:${i < 3 ? '#c4b5fd' : 'var(--text-3)'}">${i + 1}</span>
      <span class="res-row-ico" style="--c:${r.cat_color};width:30px;height:30px;font-size:14px;border-radius:8px">${r.cat_icon}</span>
      <span class="grow" style="min-width:0">
        <span class="res-row-title" style="font-size:12.5px;display:block">${escapeHtml(r.title)}</span>
        <span class="res-row-meta">${fmtNum(r.download_count)} 次下载</span>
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

/* ---------- 搜索 / 签到 ---------- */
$('#hero-search')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = new FormData(e.target).get('q')?.toString().trim();
  location.href = q ? `/search.html?q=${encodeURIComponent(q)}` : '/resources.html';
});

async function refreshCheckin() {
  try {
    const s = await get('/api/auth/checkin/status');
    const btn = $('#checkin-btn');
    if (!s.loggedIn) {
      $('#checkin-days').textContent = '—';
      btn.textContent = '登录后签到';
      btn.onclick = () => { location.href = 'login.html?next=' + encodeURIComponent('/'); };
      return;
    }
    $('#checkin-days').textContent = s.totalDays;
    if (s.checkedIn) {
      btn.textContent = '今日已签到';
      btn.disabled = true;
      btn.classList.remove('btn-primary');
      btn.classList.add('btn-soft');
    } else {
      btn.disabled = false;
      btn.onclick = doCheckin;
    }
  } catch (_) {}
}

async function doCheckin() {
  const btn = $('#checkin-btn');
  btn.disabled = true;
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
    btn.disabled = false;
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


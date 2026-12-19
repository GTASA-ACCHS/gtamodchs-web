import { get, api, post, del, patch, escapeHtml, fmtNum, fmtDate, timeAgo, toast, qs, levelOf, levelByPoints, LEVELS, md } from './api.js?v=63375fd8';
import { initLayout, avatarHtml, avatarUrl, orgAvatarHtml, icon, catIcon, boardIcon, resCard, confirmDialog, isStaff, siteName } from './ui.js?v=63375fd8';
import { compressImage } from './image-compress.js?v=63375fd8';
import { getHistory, removeHistory, clearHistory } from './history.js?v=63375fd8';

const $ = (s) => document.querySelector(s);
const me = await initLayout('');
const targetName = qs('u') || '';
if (!me && !targetName) location.replace('login.html?next=' + encodeURIComponent('/user.html'));

let profile = null;
let isSelf = false;
let currentTab = (location.hash || '#resources').replace('#', '');

try {
  if (targetName && targetName !== me?.username) {
    profile = JSON.parse(JSON.stringify((await get(`/api/users/${encodeURIComponent(targetName)}`)).user));
    profile.isMe = false;
  } else {
    const d = await get('/api/users/me');
    profile = d.user;
    isSelf = true;
  }
  renderShell();
  loadTab(currentTab);
} catch (e) {
  $('#profile-root').innerHTML = `<div class="empty"><div class="empty-ico">${icon('user', 22)}</div><div class="empty-title">${escapeHtml(e.message)}</div><div><a href="index.html">返回首页</a></div></div>`;
}

function renderShell() {
  const p = profile;
  // 徽章用手动指定等级；升级进度条始终按真实积分计算，两者互不干扰
  const LV = levelOf(p);
  const LV_BY_POINTS = levelByPoints(p.points || 0);
  const nextLv = LEVELS.find((l) => l.lv === LV_BY_POINTS.lv + 1);
  const progress = nextLv
    ? Math.min(100, Math.max(0, Math.round(((p.points - LV_BY_POINTS.min) / (nextLv.min - LV_BY_POINTS.min)) * 100)))
    : 100;
  document.title = `${p.username} 的主页 — ${siteName()}`;
  $('#profile-root').innerHTML = `
    <div class="profile-hero">
      <div class="profile-hero-inner">
        <div class="${isSelf ? 'avatar-edit' : ''}" id="avatar-wrap">
          ${avatarHtml(p, 'xl')}
          ${isSelf ? '<div class="edit-mask">更换头像</div>' : ''}
          <input type="file" id="avatar-input" class="hidden" accept="image/*">
        </div>
        <div class="profile-main">
          <div class="profile-name">
            ${escapeHtml(p.username)}
            ${p.role === 'admin' ? '<span class="tag tag-red">管理员</span>' : p.role === 'moderator' ? '<span class="tag tag-cyan">版主</span>' : ''}
            <span class="tag tag-lv" style="color:${LV.color};background:${LV.color}18" ${LV.desc ? `title="${escapeHtml(LV.desc)}"` : ''}>Lv${LV.lv} ${LV.name}</span>
            ${p.levelOverride || p.level_override ? '<span class="text-3" style="font-size:10px">管理员指定</span>' : ''}
          </div>
          <div class="profile-bio">${escapeHtml(p.bio || (isSelf ? '还没有填写个人简介' : '这个人很神秘，什么也没写'))}</div>
          ${p.signature ? `<div class="profile-sign">“${escapeHtml(p.signature)}”</div>` : ''}
          ${(p.orgs && p.orgs.length) ? `<div class="profile-orgs">${p.orgs.map((o) => `
            <a class="org-chip" href="org.html?o=${encodeURIComponent(o.slug)}" style="--oc:${o.color}">
              ${orgAvatarHtml(o, '')}<span>${escapeHtml(o.name)}</span><em>${escapeHtml(o.roleLabel)}</em>
            </a>`).join('')}</div>` : ''}
          <div class="profile-badges">
            <span class="tag tag-gray">加入于 ${fmtDate(p.createdAt)}</span>
            ${p.email ? `<span class="tag tag-gray">${escapeHtml(p.email)}</span>` : ''}
            ${isSelf ? `<span class="tag tag-amber">${fmtNum(p.checkinDays)} 天签到</span>` : ''}
          </div>
        </div>
        <div class="stack gap-8 profile-actions">
          ${isSelf ? `
            <button class="btn btn-soft btn-sm" id="edit-profile">编辑资料</button>
            <a class="btn btn-primary btn-sm" href="creator.html?pane=publish-resource">发布资源</a>
            <a class="btn btn-ghost btn-sm" href="messages.html">消息中心</a>
            <a class="btn btn-ghost btn-sm" href="dm.html">私信</a>
            ${isStaff(p) ? '<a class="btn btn-ghost btn-sm" href="admin.html">管理后台</a>' : ''}
          ` : `
            ${me ? `<a class="btn btn-soft btn-sm" href="dm.html?with=${encodeURIComponent(p.username)}">私信 TA</a>` : ''}
            <button class="btn ${p.isFollowing ? 'btn-soft' : 'btn-primary'} btn-sm" id="follow-btn"
                    data-following="${p.isFollowing ? '1' : '0'}" aria-pressed="${p.isFollowing ? 'true' : 'false'}">
              ${p.isFollowing ? '已关注' : '+ 关注'}
            </button>
            <a class="btn btn-ghost btn-sm" href="forum.html?user=${encodeURIComponent(p.username)}">TA 的主题</a>
            <a class="btn btn-soft btn-sm" href="resources.html?q=">浏览资源</a>
          `}
        </div>
      </div>

      <div class="profile-nums">
        <div class="stat"><span class="stat-num">${fmtNum(p.resourceCount)}</span><span class="stat-label">资源</span></div>
        <div class="stat"><span class="stat-num">${fmtNum(p.topicCount)}</span><span class="stat-label">主题</span></div>
        <div class="stat"><span class="stat-num">${fmtNum(p.replyCount)}</span><span class="stat-label">回复</span></div>
        <div class="stat"><span class="stat-num is-points">${fmtNum(p.points)}</span><span class="stat-label">积分</span></div>
        <div class="stat"><span class="stat-num">${fmtNum(p.likesReceived || 0)}</span><span class="stat-label">获赞</span></div>
        <div class="stat"><span class="stat-num" id="stat-followers">${fmtNum(p.followers || 0)}</span><span class="stat-label">粉丝</span></div>
      </div>

      ${nextLv ? `
      <div class="profile-lv">
        <div class="profile-lv-head">
          <span class="profile-lv-cur">Lv${LV.lv} ${LV.name}</span>
          <span>距 Lv${nextLv.lv} ${nextLv.name} 还差 ${fmtNum(Math.max(0, nextLv.min - p.points))} 积分</span>
        </div>
        ${LV.desc ? `<div class="text-3" style="font-size:11px;margin-bottom:6px">${escapeHtml(LV.desc)}</div>` : ''}
        <div class="progress profile-lv-bar"><i style="width:${progress}%"></i></div>
      </div>` : ''}
    </div>

    <div class="tabs mt-24" id="tabs">
      ${isSelf ? '<a class="tab tab-link" href="creator.html?pane=library">我的资源库</a>' : ''}
      <button class="tab" data-tab="resources">资源</button>
      <button class="tab" data-tab="topics">主题</button>
      ${isSelf ? `
        <button class="tab" data-tab="followers">粉丝 / 关注</button>
        <button class="tab" data-tab="favorites">收藏</button>
        <button class="tab" data-tab="subscriptions">订阅</button>
        <button class="tab" data-tab="history">浏览历史</button>
        <button class="tab" data-tab="downloads">下载记录</button>
        <button class="tab" data-tab="points">积分明细</button>
        <button class="tab" data-tab="orgs">我的组织</button>
        <button class="tab" data-tab="settings">账号设置</button>` : ''}
    </div>
    <div id="tab-content" class="mt-16"></div>`;

  document.querySelectorAll('#tabs .tab[data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === currentTab);
    b.addEventListener('click', () => {
      currentTab = b.dataset.tab;
      document.querySelectorAll('#tabs .tab[data-tab]').forEach((x) => x.classList.toggle('active', x === b));
      history.replaceState(null, '', '#' + currentTab);
      loadTab(currentTab);
    });
  });

  if (isSelf) {
    $('#edit-profile')?.addEventListener('click', openEditModal);
    $('#avatar-input')?.addEventListener('change', uploadAvatar);
    $('#avatar-wrap')?.addEventListener('click', (e) => {
      if (e.target.closest('#avatar-input')) return;
      $('#avatar-input').click();
    });
  } else {
    bindFollowButton();
  }
}

/* 关注 / 取关：接口幂等，按钮按当前状态调用 POST 或 DELETE */
function bindFollowButton() {
  const btn = $('#follow-btn');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const following = btn.dataset.following === '1';
    const path = `/api/users/${encodeURIComponent(profile.username)}/follow`;
    btn.disabled = true;
    try {
      const r = following ? await del(path) : await post(path, {});
      btn.dataset.following = r.following ? '1' : '0';
      btn.setAttribute('aria-pressed', r.following ? 'true' : 'false');
      btn.textContent = r.following ? '已关注' : '+ 关注';
      btn.classList.toggle('btn-primary', !r.following);
      btn.classList.toggle('btn-soft', r.following);
      profile.followers = r.followers;
      profile.followingCount = r.followingCount;
      profile.isFollowing = r.following;
      const stat = $('#stat-followers');
      if (stat) stat.textContent = fmtNum(r.followers);
      toast(r.following ? '已关注，TA 的新动态会出现在消息中心' : '已取消关注', 'success');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

/* ---------------- Tabs ---------------- */
async function loadTab(tab) {
  const host = $('#tab-content');
  host.innerHTML = `<div class="card card-pad"><div class="skeleton" style="height:14px;width:60%;margin-bottom:10px"></div><div class="skeleton" style="height:12px;width:80%"></div></div>`;

  if (!['resources', 'topics', 'followers', 'favorites', 'subscriptions', 'history', 'downloads', 'points', 'orgs', 'settings'].includes(tab)) tab = 'resources';
  if (!isSelf && !['resources', 'topics'].includes(tab)) tab = 'resources';

  try {
    if (tab === 'resources') {
      const url = isSelf ? '/api/users/me/resources?pageSize=12' : `/api/users/${encodeURIComponent(profile.username)}/resources?pageSize=12`;
      const d = await get(url);
      if (!d.items.length) return empty(host, '还没有发布资源', isSelf ? '发布你的第一个资源' : '', isSelf ? '/creator.html?pane=publish-resource' : '');
      host.innerHTML = isSelf
        ? `<div class="res-list">${d.items.map(myResRow).join('')}</div>`
        : `<div class="res-grid">${d.items.map((r) => resCard({ ...r, downloadCount: r.downloads, author: { username: profile.username, avatar: profile.avatar, points: profile.points }, category: r.category })).join('')}</div>`;
      return;
    }

    if (tab === 'topics') {
      const url = isSelf ? `/api/forum/topics?user=${encodeURIComponent(profile.username)}&pageSize=15` : `/api/users/${encodeURIComponent(profile.username)}/topics?pageSize=15`;
      const d = await get(url);
      if (!d.items.length) return empty(host, '还没有发布主题', '去论坛发第一帖', '/creator.html?pane=publish-topic');
      host.innerHTML = `<div class="card" style="padding:4px 18px"><div class="topic-list">${d.items.map((t) => `
        <a class="topic-row" href="post.html?id=${t.id}">
          <div class="grow">
            <div class="topic-title">${boardIcon(t.board || {}, 14)} ${escapeHtml(t.title)}</div>
            <div class="topic-meta">
              <span>${escapeHtml(t.board?.name || '')}</span><span>·</span>
              <span>${t.replies ?? t.replyCount} 回复</span><span>·</span>
              <span>${timeAgo(t.lastReplyAt || t.createdAt)}</span>
            </div>
          </div>
          <div class="topic-stats"><b>${fmtNum(t.views)}</b><span>浏览</span></div>
        </a>`).join('')}</div></div>`;
      return;
    }

    if (tab === 'followers') {
      const u = encodeURIComponent(profile.username);
      const [fs, fg] = await Promise.all([
        get(`/api/users/${u}/followers?pageSize=24`),
        get(`/api/users/${u}/following?pageSize=24`),
      ]);
      const card = (title, list, tip) => `<div class="card card-pad">
        <div class="profile-card-head">${title}
          <span class="profile-card-count">${list.length} 人</span></div>
        ${list.length ? `<div class="row gap-8 wrap">${list.map((p) => p.type === 'org'
          ? `<a class="org-chip" href="org.html?o=${encodeURIComponent(p.slug)}" style="--oc:${escapeHtml(p.color || '#7c5cff')}">
              ${orgAvatarHtml({ name: p.name, avatar: p.avatar }, 'sm')}<span>${escapeHtml(p.name)}</span><em>组织</em>
            </a>`
          : `<a class="org-chip" href="user.html?u=${encodeURIComponent(p.username)}">
              ${avatarHtml(p, 'sm')}<span>${escapeHtml(p.username)}</span><em>Lv${Number(p.level?.lv) || 1}</em>
            </a>`).join('')}</div>` : `<div class="profile-empty-note">${tip}</div>`}
      </div>`;
      host.innerHTML = `<div class="stack gap-12">
        ${card('粉丝', fs.items || [], '还没有人关注你')}
        ${card('正在关注', fg.items || [], '你还没有关注别人')}
      </div>`;
      return;
    }

    if (tab === 'favorites') {
      host.innerHTML = `
        <div class="row gap-6 mb-16" id="fav-switch">
          <button type="button" class="search-tab active" data-ft="resource">收藏的资源</button>
          <button type="button" class="search-tab" data-ft="topic">收藏的帖子</button>
        </div>
        <div id="fav-body"></div>`;
      const body = $('#fav-body');
      const loadFav = async (ft) => {
        body.innerHTML = `<div class="card card-pad"><div class="skeleton" style="height:14px;width:60%;margin-bottom:10px"></div><div class="skeleton" style="height:12px;width:80%"></div></div>`;
        try {
          if (ft === 'topic') {
            const d = await get('/api/users/me/favorites?type=topic&pageSize=30');
            if (!d.items.length) return empty(body, '还没有收藏帖子', '在帖子页点「收藏」就能在这里找到', '/forum.html');
            body.innerHTML = `<div class="card" style="padding:4px 18px"><div class="topic-list">${d.items.map((t) => `
              <a class="topic-row" href="post.html?id=${t.id}">
                <div class="grow" style="min-width:0">
                  <div class="topic-title">${boardIcon(t.board || {}, 14)} ${escapeHtml(t.title)}</div>
                  <div class="topic-meta">
                    <span>${escapeHtml(t.board?.name || '')}</span><span>·</span>
                    <span>${escapeHtml(t.author?.username || '')}</span><span>·</span>
                    <span>${fmtNum(t.replies)} 回复</span><span>·</span>
                    <span>收藏于 ${fmtDate(t.favoritedAt, true)}</span>
                  </div>
                </div>
                <div class="topic-stats"><b>${fmtNum(t.views)}</b><span>浏览</span></div>
              </a>`).join('')}</div></div>`;
            return;
          }
          const d = await get('/api/users/me/favorites?pageSize=12');
          if (!d.items.length) return empty(body, '还没有收藏资源', '看到喜欢的资源点个收藏', '/resources.html');
          body.innerHTML = `<div class="res-grid">${d.items.map((r) => resCard({
            id: r.id, title: r.title, summary: r.summary, points: r.points, downloadCount: r.downloads,
            rating: r.rating, tags: [], category: r.category, author: r.author,
          })).join('')}</div>`;
        } catch (e) {
          body.innerHTML = `<div class="text-3" style="padding:20px 0">${escapeHtml(e.message || '加载失败')}</div>`;
        }
      };
      $('#fav-switch').addEventListener('click', (e) => {
        const b = e.target.closest('[data-ft]');
        if (!b) return;
        $('#fav-switch').querySelectorAll('.search-tab').forEach((x) => x.classList.toggle('active', x === b));
        loadFav(b.dataset.ft);
      });
      return loadFav('resource');
    }

    if (tab === 'subscriptions') {
      await loadSubscriptions(host);
      return;
    }

    if (tab === 'history') {
      const list = getHistory();
      if (!list.length) return empty(host, '还没有浏览记录', '看过的资源与帖子会记录在这里（仅保存在本机浏览器）', '/resources.html');
      host.innerHTML = `
        <div class="row gap-8 mb-16" style="align-items:center">
          <span class="text-3" style="font-size:12.5px">最近浏览 ${list.length} 条 · 仅保存在本机浏览器</span>
          <span class="grow"></span>
          <button type="button" class="btn btn-ghost btn-sm" id="hist-clear">清空历史</button>
        </div>
        <div class="card" style="padding:4px 18px"><div class="topic-list">
          ${list.map((it) => `
            <div class="topic-row" style="cursor:var(--cursor-default,default)">
              <a class="grow" style="min-width:0" href="${it.type === 'topic' ? 'post.html?id=' : 'resource.html?id='}${it.id}">
                <div class="topic-title">${it.type === 'topic' ? boardIcon({}, 14) : icon('file', 14)} ${escapeHtml(it.title || '未命名')}</div>
                <div class="topic-meta">
                  <span>${it.type === 'topic' ? '帖子' : '资源'}</span>
                  ${it.sub ? `<span>·</span><span>${escapeHtml(it.sub)}</span>` : ''}
                  <span>·</span><span>${timeAgo(new Date(it.at).toISOString())}</span>
                </div>
              </a>
              <button type="button" class="rf-mini" data-hist-rm="${it.type}:${it.id}" title="从历史中移除" aria-label="移除记录">×</button>
            </div>`).join('')}
        </div></div>`;
      $('#hist-clear')?.addEventListener('click', () => { clearHistory(); loadTab('history'); });
      host.querySelectorAll('[data-hist-rm]').forEach((b) => b.addEventListener('click', () => {
        const [ty, hid] = String(b.dataset.histRm || '').split(':');
        removeHistory(ty, Number(hid));
        loadTab('history');
      }));
      return;
    }

    if (tab === 'downloads') {
      const d = await get('/api/users/me/downloads?pageSize=20');
      if (!d.items.length) return empty(host, '还没有下载记录', '', '');
      host.innerHTML = `<div class="table-wrap"><table class="table">
        <thead><tr><th>资源</th><th>作者</th><th>消耗积分</th><th>时间</th></tr></thead>
        <tbody>${d.items.map((x) => `<tr>
          <td><a href="resource.html?id=${x.resourceId}" style="font-weight:560">${escapeHtml(x.title)}</a></td>
          <td class="text-3">${escapeHtml(x.author)}</td>
          <td>${x.points ? `<span class="tag tag-amber">-${x.points}</span>` : '<span class="tag tag-green">免费</span>'}</td>
          <td class="text-3">${fmtDate(x.createdAt, true)}</td>
        </tr>`).join('')}</tbody></table></div>`;
      return;
    }

    if (tab === 'points') {
      const d = await get('/api/users/me/points?pageSize=30');
      host.innerHTML = `
        <div class="card card-pad mb-16 profile-points-card">
          <div><div class="profile-points-label">当前积分</div><div class="profile-points-bal">${fmtNum(d.balance)}</div></div>
          <div class="grow"></div>
          <div class="profile-points-rule">签到 +10 · 发帖 +5 · 回复 +2 · 资源通过审核 +50 · 被点赞 +2</div>
        </div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>变动</th><th>原因</th><th>余额</th><th>时间</th></tr></thead>
          <tbody>${(d.items || []).map((x) => `<tr>
            <td><b class="${x.amount >= 0 ? 'pts-pos' : 'pts-neg'}">${x.amount >= 0 ? '+' : ''}${x.amount}</b></td>
            <td>${escapeHtml(x.reason)}</td>
            <td class="text-3 mono">${x.balance}</td>
            <td class="text-3">${fmtDate(x.createdAt, true)}</td>
          </tr>`).join('')}</tbody></table></div>`;
      return;
    }

    if (tab === 'orgs') {
      return loadOrgs(host);
    }

    if (tab === 'settings') {
      host.innerHTML = `
        <div class="card card-pad" style="max-width:560px">
          <div class="section-title" style="font-size:15px;margin-bottom:14px"><span class="bar"></span>修改密码</div>
          <div class="stack gap-12">
            <input class="input" type="password" id="old-pwd" placeholder="原密码" autocomplete="current-password">
            <input class="input" type="password" id="new-pwd" placeholder="新密码（至少 8 位，含字母与数字）" autocomplete="new-password">
            <button class="btn btn-primary" id="change-pwd">更新密码</button>
          </div>
          <div class="divider"></div>
          <div class="text-3" style="font-size:12px;line-height:1.8">
            账号：${escapeHtml(profile.username)}<br>
            邮箱：${escapeHtml(profile.email || '—')}<br>
            注册时间：${fmtDate(profile.createdAt, true)}
          </div>
        </div>`;
      $('#change-pwd').addEventListener('click', async () => {
        const oldPassword = $('#old-pwd').value;
        const newPassword = $('#new-pwd').value;
        if (!oldPassword || !newPassword) return toast('请填写完整', 'error');
        try {
          await post('/api/users/me/password', { oldPassword, newPassword });
          toast('密码已更新', 'success');
          $('#old-pwd').value = '';
          $('#new-pwd').value = '';
        } catch (e) { toast(e.message, 'error'); }
      });
      return;
    }
  } catch (e) {
    host.innerHTML = `<div class="empty"><div class="empty-ico">${icon('alert', 22)}</div><div class="empty-title">加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
  }
}

/* ---------------- 我的组织 ---------------- */
async function loadOrgs(host) {
  let d;
  try { d = await get('/api/orgs/mine'); }
  catch (e) {
    host.innerHTML = `<div class="empty"><div class="empty-ico">${icon('alert', 22)}</div><div class="empty-title">加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
    return;
  }
  const orgs = d.orgs || [];
  const invites = d.invites || [];
  const app = d.application;

  host.innerHTML = `<div class="org-page">
    ${invites.length ? `
    <div class="org-panel mb-16">
      <div class="org-panel-head"><span class="bar"></span>待处理的邀请 <span class="org-role">${invites.length}</span></div>
      <div class="org-member-list">
        ${invites.map((v) => `
        <div class="org-member">
          ${orgAvatarHtml(v.org, 'sm')}
          <div class="grow">
            <div class="nm">${escapeHtml(v.org.name)}<span class="org-role">${escapeHtml(v.roleLabel)}</span></div>
            <div class="sub">${escapeHtml(v.inviter || '管理员')} 邀请你加入 · ${fmtDate(v.invitedAt, true)}</div>
          </div>
          <div class="ops" style="opacity:1">
            <button class="mini-btn ok" data-accept="${v.id}">接受</button>
            <button class="mini-btn" data-decline="${v.id}">拒绝</button>
          </div>
        </div>`).join('')}
      </div>
    </div>` : ''}

    <div class="org-panel mb-16">
      <div class="org-panel-head"><span class="bar"></span>我加入的组织
        <a class="more" href="orgs.html">发现更多组织 →</a></div>
      ${orgs.length ? `<div class="org-member-list">${orgs.map((o) => `
        <div class="org-member">
          ${orgAvatarHtml(o, 'sm')}
          <div class="grow">
            <div class="nm">
              <a href="org.html?o=${encodeURIComponent(o.slug)}">${escapeHtml(o.name)}</a>
              <span class="org-role ${o.role === 'owner' ? 'is-owner' : o.role === 'admin' ? 'is-admin' : ''}">${escapeHtml(o.roleLabel)}</span>
              ${o.title ? `<span class="text-3" style="font-size:11px">${escapeHtml(o.title)}</span>` : ''}
              ${o.status !== 'active' ? `<span class="tag tag-amber" style="font-size:10px">${escapeHtml(o.statusLabel)}</span>` : ''}
            </div>
            <div class="sub">${o.stats?.members ?? 0} 位成员 · ${o.stats?.resources ?? 0} 个资源 · ${escapeHtml(o.kindLabel)}</div>
          </div>
          <div class="ops" style="opacity:1">
            <a class="mini-btn" href="org.html?o=${encodeURIComponent(o.slug)}">主页</a>
            ${o.role === 'owner' || o.role === 'admin' ? `<a class="mini-btn" href="org.html?o=${encodeURIComponent(o.slug)}#members">管理</a>` : ''}
          </div>
        </div>`).join('')}</div>` : `<div class="org-empty">还没有加入任何组织。可以自己申请一个，或等负责人邀请。</div>`}
    </div>

    <div class="org-panel is-accent-amber">
      <div class="org-panel-head"><span class="bar"></span>创建组织</div>
      ${app ? `
        <div class="text-3" style="font-size:13px;line-height:1.8">
          「${escapeHtml(app.name)}」当前状态：<b style="color:var(--text)">${escapeHtml(app.statusLabel)}</b>
          ${app.status === 'rejected' ? `<br>未通过原因：${escapeHtml(app.rejectReason || '—')}` : ''}
          ${app.status === 'pending' ? '<br>管理员审核通过后会发站内通知。' : ''}
        </div>
        <div class="row gap-8 wrap mt-12">
          <a class="btn btn-soft btn-sm" href="org.html?o=${encodeURIComponent(app.slug)}">打开组织主页</a>
          ${app.status === 'rejected' ? '<a class="btn btn-primary btn-sm" href="org-apply.html">修改资料重新申请</a>' : ''}
        </div>` : `
        <div class="text-3" style="font-size:13px;line-height:1.8">
          工作室、团队、社区都可以申请组织账号：审核通过后，成员能以组织名义发布内容，组织主页集中展示资源、帖子与成员。
        </div>
        <a class="btn btn-primary btn-sm mt-12" href="org-apply.html">申请创建组织</a>`}
    </div></div>`;

  host.querySelectorAll('[data-accept]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await post(`/api/orgs/invites/${b.dataset.accept}/accept`, {});
      toast('已加入组织', 'success');
      loadTab('orgs');
    } catch (e) { toast(e.message, 'error'); }
  }));
  host.querySelectorAll('[data-decline]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '拒绝邀请', message: '拒绝后需要对方重新邀请才能加入。', confirmText: '拒绝', danger: true });
    if (!ok) return;
    try {
      await post(`/api/orgs/invites/${b.dataset.decline}/decline`, {});
      toast('已拒绝邀请', 'success');
      loadTab('orgs');
    } catch (e) { toast(e.message, 'error'); }
  }));
}

/* ---------------- 我的订阅 ---------------- */
async function loadSubscriptions(host) {
  let page = 1;
  let total = 0;
  let canEmail = false;
  let mailAvailable = true;
  let items = [];

  host.innerHTML = `<div class="card card-pad"><div class="skeleton" style="height:14px;width:40%;margin-bottom:10px"></div><div class="skeleton" style="height:12px;width:70%"></div></div>`;

  function render() {
    if (!items.length) {
      host.innerHTML = `<div class="empty"><div class="empty-ico">${icon('bell', 22)}</div><div class="empty-title">还没有订阅资源</div><div>在资源详情页点「订阅更新」，有新版本时会通知你</div><a class="btn btn-primary btn-sm mt-16" href="resources.html">去逛资源库 →</a></div>`;
      return;
    }
    const hasMail = items.some((x) => x.notifyEmail);
    const mailNote = !canEmail
      ? `<div class="sub-mail-note">${icon('info', 12)} ${mailAvailable ? '账号未绑定邮箱，暂时无法开启邮件通知。' : '站点暂未开启邮件通知，已开启的邮件订阅会先保留、暂停发送。'}</div>`
      : '';
    host.innerHTML = `
      <div class="sub-mgr-head">
        <div>
          <div class="sub-mgr-title">我订阅的资源 <span class="text-3">(${items.length}${items.length < total ? ' / ' + total : ''})</span></div>
          <div class="sub-mgr-desc">资源发布新版本或更新日志时按你选的渠道通知；只改标题、标签、封面等不会打扰。</div>
        </div>
        ${hasMail ? `<button type="button" class="btn btn-ghost btn-sm" id="sub-mail-off">关闭全部邮件通知</button>` : ''}
      </div>
      ${mailNote}
      <div class="sub-list">
        ${items.map((it) => `
          <div class="sub-item card" data-sub-item="${it.id}">
            <a class="sub-cover" href="resource.html?id=${it.id}" aria-hidden="true" tabindex="-1">
              ${it.coverImage
                ? `<img src="${escapeHtml(it.coverImage)}" alt="" loading="lazy" decoding="async">`
                : `<span class="sub-cover-emoji">${catIcon(it.category?.icon || '', it.category)}</span>`}
            </a>
            <div class="sub-main">
              <a class="sub-title" href="resource.html?id=${it.id}">${escapeHtml(it.title)}</a>
              <div class="sub-meta">
                <span>${escapeHtml(it.category?.name || '')}</span><span>·</span>
                <span>作者 ${escapeHtml(it.author?.username || '已注销')}</span><span>·</span>
                <span>订阅于 ${fmtDate(it.subscribedAt, true)}</span>
                ${it.version ? `<span>·</span><span>当前 ${escapeHtml(it.version)}</span>` : ''}
                ${it.status !== 'approved' ? `<span class="tag tag-amber" style="font-size:10px">${it.status === 'hidden' ? '已隐藏' : it.status === 'pending' ? '待审核' : '未通过'}</span>` : ''}
              </div>
              <div class="sub-latest">
                ${it.latestUpdate
                  ? `${icon('bell', 12)} 最近更新${it.latestUpdate.version ? `（${escapeHtml(it.latestUpdate.version)}）` : ''}：${escapeHtml(it.latestUpdate.excerpt || '资源内容有更新')} · <a href="resource.html?id=${it.id}#updates">查看更新</a>`
                  : `${icon('bell', 12)} 暂时还没有更新记录，有新版本会第一时间通知你`}
              </div>
              <div class="sub-channels">
                <span class="sub-chk-label">通知方式</span>
                <label class="sub-chk"><input type="checkbox" data-sub-site="${it.id}" ${it.notifySite ? 'checked' : ''}> 站内消息</label>
                <label class="sub-chk ${canEmail ? '' : 'is-disabled'}"><input type="checkbox" data-sub-email="${it.id}" ${it.notifyEmail ? 'checked' : ''} ${canEmail ? '' : 'disabled'}> 邮件通知</label>
              </div>
            </div>
            <div class="sub-actions">
              <a class="mini-btn" href="resource.html?id=${it.id}">查看</a>
              <button type="button" class="mini-btn danger" data-sub-remove="${it.id}">取消订阅</button>
            </div>
          </div>`).join('')}
      </div>
      ${items.length < total ? `<div class="row" style="justify-content:center;margin-top:14px"><button type="button" class="btn btn-soft btn-sm" id="sub-more">加载更多</button></div>` : ''}`;
    bind();
  }

  function bind() {
    host.querySelectorAll('[data-sub-site],[data-sub-email]').forEach((cb) => cb.addEventListener('change', async () => {
      const rid = Number(cb.dataset.subSite || cb.dataset.subEmail);
      const it = items.find((x) => x.id === rid);
      if (!it) return;
      const siteBox = host.querySelector(`[data-sub-site="${rid}"]`);
      const emailBox = host.querySelector(`[data-sub-email="${rid}"]`);
      const site = siteBox ? siteBox.checked : false;
      // 站点暂未开启邮件通知时，保留远程已有的邮件选择，不因切换站内开关而丢失
      const email = canEmail ? (emailBox ? emailBox.checked : false) : it.notifyEmail;
      if (!site && !email) {
        if (siteBox) siteBox.checked = it.notifySite;
        if (emailBox) emailBox.checked = it.notifyEmail;
        toast('至少保留一种通知方式，或点击「取消订阅」', 'error');
        return;
      }
      cb.disabled = true;
      try {
        const res = await post(`/api/resources/${rid}/subscribe`, { site, email });
        it.notifySite = res.subscription.site;
        it.notifyEmail = res.subscription.email;
        render();
        toast('通知方式已更新', 'success', 1600);
      } catch (e) {
        toast(e.message, 'error');
        if (siteBox) siteBox.checked = it.notifySite;
        if (emailBox) emailBox.checked = it.notifyEmail;
      } finally {
        if (siteBox) siteBox.disabled = false;
        if (emailBox) emailBox.disabled = !canEmail;
      }
    }));
    host.querySelectorAll('[data-sub-remove]').forEach((b) => b.addEventListener('click', async () => {
      const rid = Number(b.dataset.subRemove);
      const ok = await confirmDialog({ title: '取消订阅', message: '取消后将不再收到该资源的更新通知。', confirmText: '取消订阅', danger: true });
      if (!ok) return;
      b.disabled = true;
      try {
        await del(`/api/resources/${rid}/subscribe`);
        items = items.filter((x) => x.id !== rid);
        total = Math.max(0, total - 1);
        render();
        toast('已取消订阅', 'info', 1600);
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    host.querySelector('#sub-more')?.addEventListener('click', () => load(true));
    host.querySelector('#sub-mail-off')?.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: '关闭全部邮件通知', message: '所有订阅将不再发送更新邮件；站内消息仍会保留，之后可随时重新勾选邮件通知。', confirmText: '确认关闭' });
      if (!ok) return;
      try {
        const res = await post('/api/users/me/subscriptions/mail-off', {});
        items.forEach((x) => { x.notifyEmail = false; });
        render();
        toast(res.changed > 0 ? `已关闭 ${res.changed} 个订阅的邮件通知` : '当前没有开启邮件通知的订阅', 'success');
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  async function load(append = false) {
    try {
      if (append) page += 1;
      const d = await get(`/api/users/me/subscriptions?page=${page}&pageSize=20`);
      canEmail = !!d.canEmail;
      mailAvailable = !!d.mailAvailable;
      total = Number(d.total || 0);
      items = append ? items.concat(d.items || []) : (d.items || []);
      render();
    } catch (e) {
      host.innerHTML = `<div class="empty"><div class="empty-ico">${icon('alert', 22)}</div><div class="empty-title">加载失败</div><div>${escapeHtml(e.message || '')}</div></div>`;
    }
  }
  await load(false);
}

function empty(host, title, sub, link) {
  host.innerHTML = `<div class="empty"><div class="empty-ico">${icon('inbox', 22)}</div><div class="empty-title">${escapeHtml(title)}</div>
    ${sub ? `<div>${escapeHtml(sub)}</div>` : ''}
    ${link ? `<a class="btn btn-primary btn-sm mt-16" href="${link}">去创建 →</a>` : ''}</div>`;
}

function myResRow(r) {
  const badge = r.status === 'approved' ? 'tag-green' : r.status === 'pending' ? 'tag-amber' : r.status === 'rejected' ? 'tag-red' : 'tag-gray';
  const label = r.status === 'approved' ? '已上线' : r.status === 'pending' ? '审核中' : r.status === 'rejected' ? '未通过' : '已隐藏';
  const free = !r.points;
  return `<a class="res-row res-row-action" href="resource.html?id=${r.id}">
    <span class="res-row-ico" style="--c:${r.category?.color || '#7c5cff'}">${catIcon(r.category?.icon || '', r.category)}</span>
    <span class="grow" style="min-width:0">
      <span class="res-row-title" style="display:block">${escapeHtml(r.title)}</span>
      <span class="res-row-meta">
        <span class="tag ${badge}" style="font-size:10px;padding:1px 6px">${label}</span>
        ${fmtDate(r.createdAt)}
        ${r.rejectReason ? `<span class="res-reject">· 原因：${escapeHtml(r.rejectReason)}</span>` : ''}
      </span>
    </span>
    <span class="res-row-stats">
      <span class="res-row-price${free ? ' free' : ''}">
        <small>${free ? '资源价格' : '所需积分'}</small>
        <b>${free ? '免费' : fmtNum(r.points)}</b>
      </span>
      <span class="res-row-dl" title="下载">${icon('download', 12)} ${fmtNum(r.downloads)}</span>
    </span>
    <span class="res-row-cta" aria-hidden="true">查看 ${icon('arrowRight', 13)}</span>
  </a>`;
}

/* ---------------- 编辑资料 ---------------- */
function openEditModal() {
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML = `
    <div class="modal">
      <div class="modal-title">编辑资料</div>
      <div class="modal-sub">完善资料能让别人更了解你</div>
      <div class="stack gap-14">
        <div class="field">
          <label class="label">个人简介（200 字以内）</label>
          <textarea class="textarea" id="m-bio" rows="3" maxlength="200">${escapeHtml(profile.bio || '')}</textarea>
        </div>
        <div class="field">
          <label class="label">个性签名（100 字以内）</label>
          <input class="input" id="m-sign" maxlength="100" value="${escapeHtml(profile.signature || '')}">
        </div>
      </div>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-x>取消</button>
        <button class="btn btn-primary" data-ok>保存</button>
      </div>
    </div>`;
  document.body.appendChild(mask);
  const close = () => mask.remove();
  mask.querySelector('[data-x]').onclick = close;
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
  mask.querySelector('[data-ok]').onclick = async () => {
    try {
      await patch('/api/users/me', {
        bio: mask.querySelector('#m-bio').value,
        signature: mask.querySelector('#m-sign').value,
      });
      toast('资料已更新', 'success');
      close();
      profile.bio = mask.querySelector('#m-bio').value;
      profile.signature = mask.querySelector('#m-sign').value;
      renderShell();
      loadTab(currentTab);
    } catch (e) { toast(e.message, 'error'); }
  };
}

async function uploadAvatar(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.size > 60 * 1024 * 1024) return toast('头像不能超过 60MB', 'error');
  // 头像压缩到 512px 长边，减小体积
  const out = await compressImage(file, { maxDim: 512, quality: 0.85 }).catch(() => file);
  const fd = new FormData();
  fd.append('avatar', out, out.name || file.name);
  try {
    const r = await api('/api/users/me/avatar', { method: 'POST', form: fd });
    profile.avatar = r.avatar;
    toast('头像已更新', 'success');
    const wrap = $('#avatar-wrap');
    wrap.innerHTML = `${avatarHtml(profile, 'xl')}<div class="edit-mask">更换头像</div><input type="file" id="avatar-input" class="hidden" accept="image/*">`;
    $('#avatar-input').addEventListener('change', uploadAvatar);
    location.reload();
  } catch (err) { toast(err.message, 'error'); }
}

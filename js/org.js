/**
 * 组织主页
 * 与个人主页的区别：封面横幅 + 组织资料带（类型/所在地/成立/负责人）+ 成员与合作作品，
 * 管理员在这里直接编辑资料、邀请成员、任免角色。
 */
import { get, post, patch, del, api, escapeHtml, fmtNum, fmtDate, timeAgo, toast, qs } from './api.js?v=21837a9f';
import { initLayout, avatarHtml, userAvatarLink, orgAvatarHtml, orgCoverUrl, orgCoverPos, icon, boardIcon, resCard, pagination, confirmDialog, formModal, siteName } from './ui.js?v=21837a9f';

const me = await initLayout('orgs');
const root = document.querySelector('#org-root');
const slug = qs('o') || '';

const TABS = [['overview', '概览'], ['resources', '资源'], ['topics', '主题'], ['announcements', '公告'], ['members', '成员'], ['about', '关于']];
let tab = (location.hash || '#overview').replace('#', '');
if (!TABS.some(([k]) => k === tab)) tab = 'overview';

let org = null;
let stats = { members: 0, resources: 0, topics: 0, downloads: 0, followers: 0 };
let viewer = {};
let coreMembers = [];
let annCache = [];
let annPage = 1;

if (!slug) {
  root.innerHTML = `<div class="container" style="padding-top:40px">${emptyState('缺少组织参数', '链接里需要带上组织标识，例如 org.html?o=studio-name')}</div>`;
} else {
  try {
    const d = await get(`/api/orgs/${encodeURIComponent(slug)}`);
    org = d.org;
    stats = d.stats || stats;
    viewer = d.viewer || {};
    coreMembers = d.members || [];
    renderShell();
    setTab(tab, true);
  } catch (e) {
    document.title = '组织不存在 — ' + siteName();
    root.innerHTML = `<div class="container" style="padding-top:40px">${emptyState('打不开这个组织主页', e.message)}</div>`;
  }
}

function emptyState(title, sub) {
  return `<div class="empty"><div class="empty-ico">${icon('users', 22)}</div>
    <div class="empty-title">${escapeHtml(title)}</div>
    <div>${escapeHtml(sub || '')}</div>
    <a class="btn btn-primary btn-sm mt-16" href="orgs.html">看看其他组织 →</a></div>`;
}

/* ---------------- 页面骨架 ---------------- */

function renderShell() {
  document.title = `${org.name} — ${siteName()}`;
  applySocialMeta();
  const coverUrl = orgCoverUrl(org.cover);
  const coverPos = orgCoverPos(org.coverPos);
  const cur = TABS.find(([k]) => k === tab) || TABS[0];
  const stateBanner = org.status === 'active' ? '' : `
    <div class="org-state ${org.status === 'rejected' ? 'is-danger' : ''}">
      ${icon('info', 15)}
      <div>
        <b>${escapeHtml(org.statusLabel)}</b>
        ${org.status === 'pending' ? '：资料已提交，管理员审核通过后组织就会公开，成员可以先用组织名义发布内容。' : ''}
        ${org.status === 'rejected' ? '：' + escapeHtml(org.rejectReason || '未通过审核，请修改资料后联系管理员。') : ''}
        ${org.status === 'suspended' ? '：组织被暂停使用，期间内容不再以组织名义展示。' : ''}
      </div>
    </div>`;

  root.innerHTML = `
    <div class="org-cover" id="org-cover" style="--oc:${org.color};--oc-pos:${coverPos}">
      ${coverUrl ? `<img src="${escapeHtml(coverUrl)}" alt="${escapeHtml(org.name)} 的封面" style="object-position:center ${coverPos}" loading="lazy" decoding="async">` : ''}
      <div class="org-cover-veil"></div>
      ${viewer.canManage ? `<button class="org-cover-edit" id="cover-btn">${icon('image', 14)} 更换头图</button>` : ''}
      <input type="file" id="cover-input" accept="image/*" class="hidden">
    </div>

    <div class="container">
      <div class="org-shell">
        <div class="org-head">
          <div class="org-ava-wrap ${viewer.canManage ? 'is-editable' : ''}" id="org-ava">
            ${orgAvatarHtml(org, 'xl org-ava')}
            ${viewer.canManage ? '<input type="file" id="ava-input" accept="image/*" class="hidden">' : ''}
          </div>
          <div class="org-id">
            <div class="org-name">
              ${escapeHtml(org.name)}
              <span class="tag tag-gray">${escapeHtml(org.kindLabel)}</span>
              ${org.status === 'active' ? '<span class="tag tag-green">已认证</span>' : `<span class="tag tag-amber">${escapeHtml(org.statusLabel)}</span>`}
            </div>
            <div class="org-intro">${escapeHtml(org.intro || '这个组织还没有写简介')}</div>
          </div>
          <div class="org-actions">${headActions()}</div>
        </div>

        ${stateBanner}

        <div class="org-facts">
          <span>${icon('users', 14)}<b>${fmtNum(stats.members)}</b> 位成员</span>
          <span>${icon('heart', 14)}<b id="org-followers">${fmtNum(stats.followers || 0)}</b> 人关注</span>
          <span>${icon('layers', 14)}<b>${fmtNum(stats.resources)}</b> 个资源</span>
          <span>${icon('chat', 14)}<b>${fmtNum(stats.topics)}</b> 个主题</span>
          ${org.location ? `<span>${icon('globe', 14)}${escapeHtml(org.location)}</span>` : ''}
          ${org.founded ? `<span>${icon('calendar', 14)}成立于 ${escapeHtml(org.founded)}</span>` : ''}
          ${org.owner ? `<span>${icon('user', 14)}负责人 <a href="user.html?u=${encodeURIComponent(org.owner.username)}" style="color:var(--text-2)">${escapeHtml(org.owner.username)}</a></span>` : ''}
        </div>

        <div class="org-tabs" id="org-tabs">
          ${TABS.map(([k, label]) => {
            const num = k === 'resources' ? stats.resources : k === 'topics' ? stats.topics : k === 'announcements' ? stats.announcements : k === 'members' ? stats.members : 0;
            return `<button data-tab="${k}" class="${k === tab ? 'is-on' : ''}">${label}${num ? `<span class="num">${fmtNum(num)}</span>` : ''}</button>`;
          }).join('')}
        </div>

        <div id="org-tab"><div class="org-empty">加载中…</div></div>
      </div>
    </div>`;

  document.querySelectorAll('#org-tabs button').forEach((b) => {
    b.addEventListener('click', () => setTab(b.dataset.tab));
  });
  document.querySelectorAll('[data-go]').forEach((a) => {
    a.addEventListener('click', (e) => { e.preventDefault(); setTab(a.dataset.go); });
  });
  bindHead();
}

function headActions() {
  const acts = [];
  // 组织与个人账号共用同一套社交入口：可被关注、可被私信；负责人/管理员进入组织收件箱
  if (org.status === 'active') {
    if (viewer.canInbox) {
      acts.push(`<a class="btn btn-soft btn-sm" href="dm.html?as=${encodeURIComponent('org:' + org.slug)}">${icon('chat', 14)} 组织私信</a>`);
    } else if (me && !viewer.role) {
      acts.push(`<a class="btn btn-soft btn-sm" href="dm.html?with=${encodeURIComponent('org:' + org.slug)}">${icon('chat', 14)} 私信</a>`);
      acts.push(`<button class="btn ${viewer.isFollowing ? 'btn-soft' : 'btn-primary'} btn-sm" id="org-follow-btn" type="button" data-following="${viewer.isFollowing ? '1' : '0'}" aria-pressed="${viewer.isFollowing ? 'true' : 'false'}">${viewer.isFollowing ? '已关注' : '+ 关注'}</button>`);
    } else if (!me) {
      acts.push(`<button class="btn btn-primary btn-sm" id="org-follow-btn" type="button" data-following="0" aria-pressed="false">+ 关注</button>`);
    }
  }
  if (viewer.canManage) {
    acts.push(`<button class="btn btn-soft btn-sm" id="org-edit">${icon('edit', 14)} 编辑组织</button>`);
    acts.push(`<button class="btn btn-ghost btn-sm" id="org-invite">${icon('plus', 14)} 邀请成员</button>`);
  }
  if (viewer.canPublish) {
    acts.push(`<a class="btn btn-primary btn-sm" href="publish.html?org=${encodeURIComponent(org.slug)}">以组织名义发布</a>`);
  }
  if (!viewer.role && !viewer.canManage && org.status === 'active') {
    acts.push('<span class="text-3" style="font-size:12px;align-self:center">成员由负责人邀请加入</span>');
  }
  if (viewer.isStaff) acts.push(`<a class="btn btn-ghost btn-sm" href="admin.html#orgs">后台管理</a>`);
  return acts.join('');
}

function bindHead() {
  document.querySelector('#org-edit')?.addEventListener('click', openEditOrg);
  document.querySelector('#org-invite')?.addEventListener('click', openInvite);
  document.querySelector('#org-follow-btn')?.addEventListener('click', (e) => toggleOrgFollow(e.currentTarget));

  const avaWrap = document.querySelector('#org-ava');
  const avaInput = document.querySelector('#ava-input');
  if (avaInput && avaWrap) {
    avaWrap.addEventListener('click', (e) => { if (e.target !== avaInput) avaInput.click(); });
    avaInput.addEventListener('change', () => uploadImage('avatar', avaInput));
  }
  const coverBtn = document.querySelector('#cover-btn');
  const coverInput = document.querySelector('#cover-input');
  if (coverBtn && coverInput) {
    coverBtn.addEventListener('click', (e) => { e.stopPropagation(); coverInput.click(); });
    coverInput.addEventListener('change', () => uploadImage('cover', coverInput));
  }
}

/* 关注 / 取消关注组织：与个人主页同款幂等调用（POST 关注 / DELETE 取关） */
async function toggleOrgFollow(btn) {
  if (!btn || btn.disabled) return;
  const following = btn.dataset.following === '1';
  const path = `/api/orgs/${encodeURIComponent(slug)}/follow`;
  btn.disabled = true;
  try {
    const r = following ? await del(path) : await post(path, {});
    const now = !!r.following;
    btn.dataset.following = now ? '1' : '0';
    btn.setAttribute('aria-pressed', now ? 'true' : 'false');
    btn.textContent = now ? '已关注' : '+ 关注';
    btn.classList.toggle('btn-primary', !now);
    btn.classList.toggle('btn-soft', now);
    viewer.isFollowing = now;
    if (r.followers !== undefined && r.followers !== null) {
      stats.followers = Number(r.followers) || 0;
      const el = document.querySelector('#org-followers');
      if (el) el.textContent = fmtNum(stats.followers);
    }
    toast(now ? `已关注「${org.name}」` : '已取消关注', 'success');
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function uploadImage(kind, input) {
  const file = input.files?.[0];
  if (!file) return;
  const limit = kind === 'cover' ? 6 : 3;
  if (file.size > limit * 1024 * 1024) return toast(`图片不能超过 ${limit}MB`, 'error');
  const fd = new FormData();
  fd.append(kind, file);
  try {
    const r = await api(`/api/orgs/${encodeURIComponent(slug)}/${kind}`, { method: 'POST', form: fd });
    if (kind === 'avatar') org.avatar = r.avatar;
    else { org.cover = r.cover; org.coverPos = r.coverPos || 'center'; }
    toast(kind === 'avatar' ? '头像已更新' : '头图已更新', 'success');
    renderShell();
    setTab(tab, true);
  } catch (e) { toast(e.message, 'error'); }
  finally { input.value = ''; }
}

/** 分享卡片兜底：让客户端/执行 JS 的爬虫也能拿到组织名、简介与头图 */
function applySocialMeta() {
  const setMeta = (attr, key, val) => {
    let el = document.head.querySelector(`meta[${attr}="${key}"]`);
    if (!val) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attr, key);
      document.head.appendChild(el);
    }
    el.setAttribute('content', val);
  };
  setMeta('name', 'description', org.intro || '');
  setMeta('property', 'og:title', `${org.name} — ${siteName()}`);
  setMeta('property', 'og:description', org.intro || '');
  const img = orgCoverUrl(org.cover);
  setMeta('property', 'og:image', img ? new URL(img, location.href).href : '');
}

/* ---------------- Tab 切换 ---------------- */

function setTab(next, force = false) {
  if (!TABS.some(([k]) => k === next)) next = 'overview';
  tab = next;
  if (!force) history.replaceState(null, '', '#' + tab);
  document.querySelectorAll('#org-tabs button').forEach((b) => b.classList.toggle('is-on', b.dataset.tab === tab));
  const host = document.querySelector('#org-tab');
  if (!host) return;
  host.innerHTML = '<div class="org-empty">加载中…</div>';
  if (tab === 'overview') return loadOverview(host);
  if (tab === 'resources') return loadResources(host, 1);
  if (tab === 'topics') return loadTopics(host, 1);
  if (tab === 'announcements') return loadAnnouncements(host, 1);
  if (tab === 'members') return loadMembers(host);
  return loadAbout(host);
}

/* ---------------- 概览 ---------------- */

async function loadOverview(host) {
  let res = [], tops = [], anns = [];
  try {
    [res, tops, anns] = await Promise.all([
      get(`/api/orgs/${encodeURIComponent(slug)}/resources?pageSize=3`).then((d) => d.items || []).catch(() => []),
      get(`/api/orgs/${encodeURIComponent(slug)}/topics?pageSize=4`).then((d) => d.items || []).catch(() => []),
      get(`/api/orgs/${encodeURIComponent(slug)}/announcements?pageSize=3`).then((d) => d.items || []).catch(() => []),
    ]);
  } catch (_) { /* 内容加载失败不影响资料展示 */ }

  const tags = (org.tags || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('');
  const core = coreMembers.length ? coreMembers.map((m) => `
    <div class="org-member">
      ${userAvatarLink(m, 'sm')}
      <div class="grow">
        <div class="nm">${escapeHtml(m.username)}
          <span class="org-role ${m.role === 'owner' ? 'is-owner' : m.role === 'admin' ? 'is-admin' : m.role === 'editor' ? 'is-editor' : ''}">${escapeHtml(m.roleLabel)}</span>
        </div>
        <div class="sub">${m.title ? escapeHtml(m.title) : '组织成员'}</div>
      </div>
    </div>`).join('') : '<div class="org-empty">还没有成员</div>';

  host.innerHTML = `
    <div class="org-grid">
      <div class="org-col">
        ${(anns.length || viewer.canAnnounce) ? `
        <section class="org-panel is-accent-amber">
          <div class="org-panel-head"><span class="bar"></span>组织公告
            <span class="org-ann-head-actions">
              ${viewer.canAnnounce ? `<button class="btn btn-soft btn-sm" id="ov-ann-new">${icon('plus', 13)} 发布公告</button>` : ''}
              <a class="more" data-go="announcements">全部公告 →</a>
            </span>
          </div>
          ${anns.length
            ? `<div class="org-ann-list">${anns.map(annItemCompact).join('')}</div>`
            : '<div class="org-empty">还没有公告，发布公告后成员与关注者会收到通知</div>'}
        </section>` : ''}
        <section class="org-panel">
          <div class="org-panel-head"><span class="bar"></span>组织简介
            ${org.about ? '<a class="more" data-go="about">完整介绍 →</a>' : ''}</div>
          <div class="org-prose is-clamp">${escapeHtml(org.about || org.intro || '暂时没有更多介绍')}</div>
          ${org.notice ? `<div class="divider" style="margin:14px 0"></div><div class="org-panel-head" style="margin-bottom:8px;font-size:13px">${icon('megaphone', 14)} 简介便签</div><div class="org-notice">${escapeHtml(org.notice)}</div>` : ''}
          ${tags ? `<div class="divider" style="margin:14px 0"></div><div class="org-tagrow">${tags}</div>` : ''}
        </section>

        <section class="org-panel is-accent-cyan">
          <div class="org-panel-head"><span class="bar"></span>组织作品
            ${stats.resources ? '<a class="more" data-go="resources">全部资源 →</a>' : ''}</div>
          ${res.length ? `<div class="res-grid">${res.map((r) => resCard(r)).join('')}</div>` : '<div class="org-empty">这个组织还没有以组织名义发布资源</div>'}
        </section>

        <section class="org-panel is-accent-amber">
          <div class="org-panel-head"><span class="bar"></span>组织动态
            ${stats.topics ? '<a class="more" data-go="topics">全部主题 →</a>' : ''}</div>
          ${tops.length ? `<div class="topic-list">${tops.map(topicRow).join('')}</div>` : '<div class="org-empty">还没有以组织名义发布的主题</div>'}
        </section>
      </div>

      <div class="org-col">
        <section class="org-panel" style="padding:0">
          <div class="org-statgrid">
            <div><b>${fmtNum(stats.members)}</b><span>成员</span></div>
            <div><b>${fmtNum(stats.resources)}</b><span>资源</span></div>
            <div><b>${fmtNum(stats.topics)}</b><span>主题</span></div>
            <div><b>${fmtNum(stats.downloads)}</b><span>累计下载</span></div>
          </div>
        </section>

        <section class="org-panel">
          <div class="org-panel-head"><span class="bar"></span>核心成员
            ${stats.members > coreMembers.length ? '<a class="more" data-go="members">全部成员 →</a>' : ''}</div>
          <div class="org-member-list">${core}</div>
        </section>

        <section class="org-panel is-accent-green">
          <div class="org-panel-head"><span class="bar"></span>组织资料</div>
          ${factList()}
        </section>
      </div>
    </div>`;

  host.querySelectorAll('[data-go]').forEach((a) => {
    a.addEventListener('click', (e) => { e.preventDefault(); setTab(a.dataset.go); });
  });
  host.querySelector('#ov-ann-new')?.addEventListener('click', () => openAnnouncementModal(null));
}

function factList() {
  const rows = [];
  if (org.owner) rows.push(['负责人', `<a href="user.html?u=${encodeURIComponent(org.owner.username)}">@${escapeHtml(org.owner.username)}</a>`]);
  rows.push(['组织类型', escapeHtml(org.kindLabel)]);
  if (org.location) rows.push(['所在地', escapeHtml(org.location)]);
  if (org.founded) rows.push(['成立年份', escapeHtml(org.founded)]);
  if (org.website) rows.push(['官网', `<a href="${escapeHtml(org.website)}" target="_blank" rel="noopener noreferrer">${escapeHtml(org.website.replace(/^https?:\/\//, ''))}</a>`]);
  if (org.contact) rows.push(['联系', escapeHtml(org.contact)]);
  rows.push(['创建于', fmtDate(org.createdAt)]);
  return `<dl class="org-factlist">${rows.map(([k, v]) => `<div><span class="k">${k}</span><span class="v">${v}</span></div>`).join('')}</dl>`;
}

function topicRow(t) {
  return `<a class="topic-row" href="post.html?id=${t.id}">
    <div class="grow">
      <div class="topic-title">${boardIcon(t.board || {}, 14)} ${escapeHtml(t.title)}</div>
      <div class="topic-meta">
        <span>${escapeHtml(t.board?.name || '')}</span><span>·</span>
        <span>${t.replies ?? 0} 回复</span><span>·</span>
        <span>${timeAgo(t.lastReplyAt || t.createdAt)}</span>
      </div>
    </div>
    <div class="topic-stats"><b>${fmtNum(t.views)}</b><span>浏览</span></div>
  </a>`;
}

/* ---------------- 资源 / 主题 ---------------- */

async function loadResources(host, page) {
  try {
    const d = await get(`/api/orgs/${encodeURIComponent(slug)}/resources?page=${page}&pageSize=12`);
    if (!d.items.length) {
      host.innerHTML = `<div class="org-empty">还没有以组织名义发布的资源${viewer.canPublish ? '<div style="margin-top:12px"><a class="btn btn-primary btn-sm" href="publish.html?org=' + encodeURIComponent(slug) + '">发布第一个资源</a></div>' : ''}</div>`;
      return;
    }
    host.innerHTML = `
      <div class="res-grid">${d.items.map((r) => resCard(r)).join('')}</div>
      <div class="pagination" id="org-res-pager"></div>`;
    pagination(document.querySelector('#org-res-pager'), d, (p) => {
      document.querySelector('#org-tab').innerHTML = '<div class="org-empty">加载中…</div>';
      loadResources(document.querySelector('#org-tab'), p);
    });
  } catch (e) {
    host.innerHTML = `<div class="org-empty">${escapeHtml(e.message)}</div>`;
  }
}

async function loadTopics(host, page) {
  try {
    const d = await get(`/api/orgs/${encodeURIComponent(slug)}/topics?page=${page}&pageSize=15`);
    if (!d.items.length) {
      host.innerHTML = `<div class="org-empty">还没有以组织名义发布的主题${viewer.canPublish ? '<div style="margin-top:12px"><a class="btn btn-primary btn-sm" href="new-topic.html?org=' + encodeURIComponent(slug) + '">发布第一个主题</a></div>' : ''}</div>`;
      return;
    }
    host.innerHTML = `
      <div class="org-panel" style="padding:4px 18px"><div class="topic-list">${d.items.map(topicRow).join('')}</div></div>
      <div class="pagination" id="org-topic-pager"></div>`;
    pagination(document.querySelector('#org-topic-pager'), d, (p) => {
      document.querySelector('#org-tab').innerHTML = '<div class="org-empty">加载中…</div>';
      loadTopics(document.querySelector('#org-tab'), p);
    });
  } catch (e) {
    host.innerHTML = `<div class="org-empty">${escapeHtml(e.message)}</div>`;
  }
}

/* ---------------- 公告 ---------------- */

function updateAnnTabCount(n) {
  const btn = document.querySelector('#org-tabs button[data-tab="announcements"]');
  if (!btn) return;
  btn.innerHTML = `公告${n ? `<span class="num">${fmtNum(n)}</span>` : ''}`;
}

function annItemCompact(a) {
  return `<div class="org-ann is-compact">
    <div class="org-ann-top">
      ${a.pinned ? `<span class="org-ann-pin">${icon('pin', 12)} 置顶</span>` : ''}
      <span class="org-ann-title">${escapeHtml(a.title)}</span>
      <span class="org-ann-meta">${escapeHtml(a.author?.username || '')} · ${timeAgo(a.createdAt)}</span>
    </div>
    <div class="org-ann-body is-clamp">${escapeHtml(a.content)}</div>
  </div>`;
}

function annItem(a) {
  const can = !!viewer.canAnnounce;
  return `<article class="org-ann" data-ann-id="${a.id}">
    <div class="org-ann-top">
      ${a.pinned ? `<span class="org-ann-pin">${icon('pin', 12)} 置顶</span>` : ''}
      <h3 class="org-ann-title">${escapeHtml(a.title)}</h3>
      <span class="org-ann-meta">${escapeHtml(a.author?.username || '已注销')} · ${fmtDate(a.createdAt, true)}${a.updatedAt && a.updatedAt !== a.createdAt ? ' · 已编辑' : ''}</span>
    </div>
    <div class="org-ann-body">${escapeHtml(a.content)}</div>
    ${can ? `<div class="org-ann-ops">
      <button class="mini-btn" data-ann-pin="${a.id}" data-pin="${a.pinned ? '0' : '1'}">${a.pinned ? '取消置顶' : '置顶'}</button>
      <button class="mini-btn" data-ann-edit="${a.id}">编辑</button>
      <button class="mini-btn danger" data-ann-del="${a.id}">删除</button>
    </div>` : ''}
  </article>`;
}

async function loadAnnouncements(host, page = 1) {
  annPage = page;
  try {
    const d = await get(`/api/orgs/${encodeURIComponent(slug)}/announcements?page=${page}&pageSize=10`);
    annCache = d.items || [];
    if (d.total !== undefined) {
      stats.announcements = Number(d.total) || 0;
      updateAnnTabCount(stats.announcements);
    }
    const can = !!viewer.canAnnounce;
    host.innerHTML = `
      <div class="org-panel">
        <div class="org-panel-head"><span class="bar"></span>组织公告
          <span class="text-3" style="font-weight:500;font-size:12px">${fmtNum(d.total || 0)} 条</span>
          ${can ? `<button class="btn btn-primary btn-sm" id="ann-new" style="margin-left:auto">${icon('plus', 13)} 发布公告</button>` : ''}
        </div>
        ${annCache.length
          ? `<div class="org-ann-list">${annCache.map(annItem).join('')}</div>`
          : `<div class="org-empty">${can ? '还没有公告，发布第一条公告通知成员与关注者' : '这个组织还没有发布公告'}</div>`}
      </div>
      <div class="pagination" id="org-ann-pager"></div>`;

    if (annCache.length && d.pages > 1) {
      pagination(document.querySelector('#org-ann-pager'), d, (pg) => {
        const h = document.querySelector('#org-tab');
        if (!h) return;
        h.innerHTML = '<div class="org-empty">加载中…</div>';
        loadAnnouncements(h, pg);
      });
    }

    document.querySelector('#ann-new')?.addEventListener('click', () => openAnnouncementModal(null));
    host.querySelectorAll('[data-ann-edit]').forEach((b) => b.addEventListener('click', () => {
      const item = annCache.find((a) => String(a.id) === b.dataset.annEdit);
      if (item) openAnnouncementModal(item);
    }));
    host.querySelectorAll('[data-ann-pin]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await patch(`/api/orgs/${encodeURIComponent(slug)}/announcements/${b.dataset.annPin}`, { pinned: b.dataset.pin === '1' });
        toast(b.dataset.pin === '1' ? '已置顶' : '已取消置顶', 'success');
        loadAnnouncements(host, annPage);
      } catch (e) { b.disabled = false; toast(e.message, 'error'); }
    }));
    host.querySelectorAll('[data-ann-del]').forEach((b) => b.addEventListener('click', async () => {
      const item = annCache.find((a) => String(a.id) === b.dataset.annDel);
      const ok = await confirmDialog({
        title: '删除公告',
        message: `删除「${item?.title || '这条公告'}」后不可恢复。`,
        confirmText: '删除',
        danger: true,
      });
      if (!ok) return;
      try {
        await del(`/api/orgs/${encodeURIComponent(slug)}/announcements/${b.dataset.annDel}`);
        toast('公告已删除', 'success');
        const nextPage = annCache.length === 1 && annPage > 1 ? annPage - 1 : annPage;
        loadAnnouncements(host, nextPage);
      } catch (e) { toast(e.message, 'error'); }
    }));
  } catch (e) {
    host.innerHTML = `<div class="org-empty">${escapeHtml(e.message)}</div>`;
  }
}

async function openAnnouncementModal(item) {
  const editing = !!item;
  const ok = await formModal({
    title: editing ? '编辑公告' : '发布公告',
    subtitle: editing ? '修改后立即生效' : '发布后会通知组织成员与关注者',
    fields: [
      { name: 'title', label: '公告标题', value: item?.title || '', placeholder: '例如：新版本发布 / 招募成员' },
      { name: 'content', label: '公告内容', type: 'textarea', rows: 6, value: item?.content || '', placeholder: '写清楚公告内容，支持多行文本' },
    ],
    submitText: editing ? '保存修改' : '发布公告',
    onSubmit: async (v) => {
      const title = v.title.trim();
      const content = v.content.trim();
      if (title.length < 2) throw new Error('公告标题至少 2 个字');
      if (content.length < 2) throw new Error('公告内容至少 2 个字');
      if (editing) {
        await patch(`/api/orgs/${encodeURIComponent(slug)}/announcements/${item.id}`, { title, content });
      } else {
        await post(`/api/orgs/${encodeURIComponent(slug)}/announcements`, { title, content });
      }
      return true;
    },
  });
  if (!ok) return;
  toast(editing ? '公告已更新' : '公告已发布', 'success');
  const h = document.querySelector('#org-tab');
  if (!h) return;
  if (tab === 'announcements') loadAnnouncements(h, editing ? annPage : 1);
  else if (tab === 'overview') loadOverview(h);
}

/* ---------------- 成员 ---------------- */

async function loadMembers(host) {
  try {
    const d = await get(`/api/orgs/${encodeURIComponent(slug)}/members`);
    const canManage = d.viewer?.canManage;
    const isOwner = d.viewer?.isOwner;
    const myId = me?.id;

    const roleOptions = [['admin', '管理员'], ['editor', '编辑'], ['member', '成员']];
    const ops = (m) => {
      if (!canManage || m.role === 'owner') return '';
      const btns = [];
      if (isOwner) {
        btns.push(`<select class="mini-select" data-role-select="${m.userId}" data-cur="${escapeHtml(m.role)}" data-name="${escapeHtml(m.username)}" title="调整成员角色">
          ${roleOptions.map(([v, l]) => `<option value="${v}" ${m.role === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>`);
        btns.push(`<button class="mini-btn" data-title="${m.userId}" data-name="${escapeHtml(m.username)}" data-cur="${escapeHtml(m.title || '')}">设头衔</button>`);
      }
      if (m.userId !== myId || isOwner) {
        btns.push(`<button class="mini-btn danger" data-remove="${m.userId}" data-name="${escapeHtml(m.username)}">移除</button>`);
      }
      return `<div class="ops">${btns.join('')}</div>`;
    };

    host.innerHTML = `
      <div class="org-panel">
        <div class="org-panel-head"><span class="bar"></span>全部成员 <span class="text-3" style="font-weight:500;font-size:12px">${d.items.length} 人</span>
          ${canManage ? `<button class="btn btn-soft btn-sm" id="m-invite" style="margin-left:auto">${icon('plus', 13)} 邀请成员</button>` : ''}
        </div>
        <div class="org-member-list">
          ${d.items.map((m) => `
          <div class="org-member">
            ${userAvatarLink(m, 'sm')}
            <div class="grow">
              <div class="nm">
                <a href="user.html?u=${encodeURIComponent(m.username)}">${escapeHtml(m.username)}</a>
                <span class="org-role ${m.role === 'owner' ? 'is-owner' : m.role === 'admin' ? 'is-admin' : m.role === 'editor' ? 'is-editor' : ''}">${escapeHtml(m.roleLabel)}</span>
                ${m.title ? `<span class="text-3" style="font-size:11px">${escapeHtml(m.title)}</span>` : ''}
              </div>
              <div class="sub">加入于 ${fmtDate(m.joinedAt)} · ${fmtNum(m.points)} 积分</div>
            </div>
            ${ops(m)}
          </div>`).join('')}
        </div>
      </div>

      ${canManage && d.invites?.length ? `
      <div class="org-panel is-accent-amber" style="margin-top:16px">
        <div class="org-panel-head"><span class="bar"></span>待接受的邀请</div>
        <div class="org-member-list">
          ${d.invites.map((v) => `
          <div class="org-member">
            ${userAvatarLink(v, 'sm')}
            <div class="grow">
              <div class="nm">${escapeHtml(v.username)} <span class="org-role">${escapeHtml(v.roleLabel)}</span></div>
              <div class="sub">邀请于 ${fmtDate(v.invitedAt)}，等待对方在「我的组织」确认</div>
            </div>
            <div class="ops" style="opacity:1">
              <button class="mini-btn danger" data-cancel-invite="${v.userId}" data-name="${escapeHtml(v.username)}">撤回</button>
            </div>
          </div>`).join('')}
        </div>
      </div>` : ''}`;

    document.querySelector('#m-invite')?.addEventListener('click', openInvite);

    const ROLE_DESC = {
      admin: '管理员可以编辑组织资料、邀请与移除成员、管理公告，也能以组织名义发布内容。',
      editor: '编辑可以发布与管理组织公告，并以组织名义发布内容，但不能修改组织资料与成员。',
      member: '成员可以以组织名义发布内容，但不能管理公告、资料与成员。',
    };
    const ROLE_LABEL = { admin: '管理员', editor: '编辑', member: '成员' };
    host.querySelectorAll('[data-role-select]').forEach((sel) => sel.addEventListener('change', async () => {
      const to = sel.value;
      const cur = sel.dataset.cur || '';
      const who = sel.dataset.name || '该成员';
      const ok = await confirmDialog({
        title: `把 ${who} 设为${ROLE_LABEL[to] || to}`,
        message: ROLE_DESC[to] || '',
        confirmText: '确认调整',
      });
      if (!ok) { sel.value = cur; return; }
      try {
        await patch(`/api/orgs/${encodeURIComponent(slug)}/members/${sel.dataset.roleSelect}`, { role: to });
        toast('成员身份已更新', 'success');
        loadMembers(host);
      } catch (e) { sel.value = cur; toast(e.message, 'error'); }
    }));

    host.querySelectorAll('[data-title]').forEach((b) => b.addEventListener('click', async () => {
      const uid = b.dataset.title;
      const who = b.dataset.name || '该成员';
      const ok = await formModal({
        title: `设置 ${who} 的组织头衔`,
        subtitle: '头衔会显示在成员列表与组织主页，留空则清除',
        fields: [{ name: 'title', label: '头衔', value: b.dataset.cur || '', placeholder: '例如：主程序 / 美术负责人' }],
        submitText: '保存头衔',
        onSubmit: async (v) => {
          await patch(`/api/orgs/${encodeURIComponent(slug)}/members/${uid}`, { title: v.title.trim() });
          return true;
        },
      });
      if (!ok) return;
      toast('头衔已更新', 'success');
      loadMembers(host);
    }));

    const removeFn = async (uid, name, invited) => {
      const ok = await confirmDialog({
        title: invited ? `撤回对 ${name} 的邀请` : `把 ${name} 移出组织`,
        message: invited ? '对方将不再看到这条邀请。' : '移出后 TA 不能再以组织名义发布内容，已发布的内容会保留。',
        confirmText: invited ? '撤回邀请' : '移出组织',
        danger: true,
      });
      if (!ok) return;
      try {
        await del(`/api/orgs/${encodeURIComponent(slug)}/members/${uid}`);
        toast(invited ? '邀请已撤回' : '已移出组织', 'success');
        loadMembers(host);
      } catch (e) { toast(e.message, 'error'); }
    };
    host.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => removeFn(b.dataset.remove, b.dataset.name, false)));
    host.querySelectorAll('[data-cancel-invite]').forEach((b) => b.addEventListener('click', () => removeFn(b.dataset.cancelInvite, b.dataset.name, true)));
  } catch (e) {
    host.innerHTML = `<div class="org-empty">${escapeHtml(e.message)}</div>`;
  }
}

/* ---------------- 关于 ---------------- */

function loadAbout(host) {
  host.innerHTML = `
    <div class="org-grid">
      <div class="org-col">
        <section class="org-panel">
          <div class="org-panel-head"><span class="bar"></span>关于 ${escapeHtml(org.name)}</div>
          <div class="org-prose">${escapeHtml(org.about || org.intro || '这个组织还没有写详细介绍')}</div>
          ${(org.tags || []).length ? `<div class="divider" style="margin:16px 0"></div><div class="org-tagrow">${org.tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
        </section>
        ${viewer.isOwner ? `
        <section class="org-panel is-accent-red">
          <div class="org-panel-head"><span class="bar"></span>危险区</div>
          <div class="text-3" style="font-size:12.5px;line-height:1.8">解散后成员关系会被清除，已发布的内容不再以组织名义展示；操作不可撤销。</div>
          <button class="btn btn-danger btn-sm mt-12" id="org-dissolve">解散组织</button>
        </section>` : ''}
      </div>
      <div class="org-col">
        <section class="org-panel">
          <div class="org-panel-head"><span class="bar"></span>资料</div>
          ${factList()}
        </section>
        <section class="org-panel is-accent-cyan">
          <div class="org-panel-head"><span class="bar"></span>合作与联系</div>
          ${org.contact || org.website ? `<div class="org-prose" style="font-size:13px">${org.contact ? `联系：${escapeHtml(org.contact)}\n` : ''}${org.website ? `官网：${escapeHtml(org.website)}` : ''}</div>` : '<div class="org-empty">暂未公开联系方式</div>'}
        </section>
      </div>
    </div>`;

  document.querySelector('#org-dissolve')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '解散组织',
      message: `「${org.name}」的成员关系会被清除，已发布内容将回落为个人署名。此操作不可撤销。`,
      confirmText: '确认解散',
      danger: true,
    });
    if (!ok) return;
    try {
      await del(`/api/orgs/${encodeURIComponent(slug)}`);
      toast('组织已解散', 'success');
      setTimeout(() => location.href = 'orgs.html', 800);
    } catch (e) { toast(e.message, 'error'); }
  });
}

/* ---------------- 编辑 / 邀请弹窗 ---------------- */

function modalShell(title, sub, bodyHTML, okText = '保存') {
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML = `
    <div class="modal" style="max-width:560px">
      <div class="modal-title">${escapeHtml(title)}</div>
      <div class="modal-sub">${escapeHtml(sub)}</div>
      <div class="stack gap-12">${bodyHTML}</div>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-x>取消</button>
        <button class="btn btn-primary" data-ok>${escapeHtml(okText)}</button>
      </div>
    </div>`;
  document.body.appendChild(mask);
  const close = () => mask.remove();
  mask.querySelector('[data-x]').onclick = close;
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
  return { mask, close };
}

function openEditOrg() {
  const kinds = ['studio', 'team', 'community', 'media', 'other'];
  const kindLabels = { studio: '工作室', team: '团队', community: '社区', media: '媒体', other: '其他' };
  const initialCover = orgCoverUrl(org.cover);
  const initialExternal = /^https?:\/\//i.test(String(org.cover || '')) ? String(org.cover) : '';
  const coverState = {
    file: null,                 // 待上传的本机文件（点保存才上传）
    url: initialCover,          // 预览地址：已有图 / 外链 / blob
    removed: !initialCover,     // 是否已移除原头图
    pos: orgCoverPos(org.coverPos),
  };
  const posLabels = [['top', '上部'], ['center', '居中'], ['bottom', '下部']];
  const body = `
    <div class="field">
      <label class="label">组织头图</label>
      <div class="org-cover-editor" id="ed-cover">
        <div class="org-cover-prev" id="ed-cover-prev" style="--oc:${escapeHtml(org.color || '#7c5cff')};--oc-pos:${coverState.pos}"></div>
        <div class="row gap-8 wrap" style="margin-top:10px;align-items:center">
          <button type="button" class="btn btn-soft btn-sm" id="ed-cover-pick">${icon('upload', 13)} 上传图片</button>
          <button type="button" class="btn btn-ghost btn-sm" id="ed-cover-rm">移除头图</button>
          <span class="text-3" style="font-size:11.5px;margin-left:auto">JPG / PNG / WEBP / GIF，≤ 6MB</span>
          <input type="file" id="ed-cover-file" accept="image/*" class="hidden">
        </div>
        <input class="input" id="ed-cover-url" maxlength="255" placeholder="或粘贴图片外链 https://…" value="${escapeHtml(initialExternal)}" style="margin-top:10px">
        <div class="org-cover-posrow">
          <span>图片焦点</span>
          <div class="org-cover-pos" id="ed-cover-pos">
            ${posLabels.map(([v, l]) => `<button type="button" data-pos="${v}" class="${coverState.pos === v ? 'is-on' : ''}">${l}</button>`).join('')}
          </div>
        </div>
        <div class="field-hint">显示在组织主页顶部与组织目录卡片；选图后点下方「保存」才生效。</div>
      </div>
    </div>
    <div class="row gap-12" style="align-items:flex-start">
      <div class="field grow"><label class="label">组织名称</label>
        <input class="input" data-f="name" maxlength="60" value="${escapeHtml(org.name)}"></div>
      <div class="field" style="width:150px;flex:none"><label class="label">类型</label>
        <select class="input" data-f="kind">${kinds.map((k) => `<option value="${k}" ${org.kind === k ? 'selected' : ''}>${kindLabels[k]}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label class="label">一句话简介</label>
      <input class="input" data-f="intro" maxlength="255" value="${escapeHtml(org.intro || '')}"></div>
    <div class="field"><label class="label">详细介绍</label>
      <textarea class="textarea" data-f="about" rows="5" placeholder="你们做什么、擅长什么、希望和谁合作">${escapeHtml(org.about || '')}</textarea></div>
    <div class="field"><label class="label">简介便签（可选）</label>
      <input class="input" data-f="notice" maxlength="500" placeholder="例如：长期招募场景美术，私信负责人" value="${escapeHtml(org.notice || '')}"></div>
    <div class="row gap-12" style="align-items:flex-start">
      <div class="field grow"><label class="label">官网</label>
        <input class="input" data-f="website" maxlength="255" placeholder="example.com" value="${escapeHtml(org.website || '')}"></div>
      <div class="field grow"><label class="label">所在地</label>
        <input class="input" data-f="location" maxlength="100" value="${escapeHtml(org.location || '')}"></div>
    </div>
    <div class="row gap-12" style="align-items:flex-start">
      <div class="field grow"><label class="label">联系方式</label>
        <input class="input" data-f="contact" maxlength="120" placeholder="邮箱 / 群号" value="${escapeHtml(org.contact || '')}"></div>
      <div class="field" style="width:130px;flex:none"><label class="label">成立年份</label>
        <input class="input" data-f="founded" maxlength="10" placeholder="2021" value="${escapeHtml(org.founded || '')}"></div>
    </div>
    <div class="row gap-12" style="align-items:flex-start">
      <div class="field grow"><label class="label">领域标签</label>
        <input class="input" data-f="tags" maxlength="255" placeholder="用逗号分隔，最多 6 个" value="${escapeHtml((org.tags || []).join(','))}"></div>
      <div class="field" style="width:130px;flex:none"><label class="label">主色</label>
        <input class="input" data-f="color" type="color" style="height:42px;padding:4px" value="${escapeHtml(org.color || '#7c5cff')}"></div>
    </div>`;
  const { mask, close } = modalShell('编辑组织资料', '资料会立刻展示在组织主页上', body);

  /* 头图编辑器：本地预览，点保存才统一提交 */
  const edPrev = mask.querySelector('#ed-cover-prev');
  const edFile = mask.querySelector('#ed-cover-file');
  const edUrl = mask.querySelector('#ed-cover-url');
  const edRm = mask.querySelector('#ed-cover-rm');
  const revokeBlob = () => {
    if (coverState.url.startsWith('blob:')) URL.revokeObjectURL(coverState.url);
  };
  const drawCover = () => {
    edPrev.style.setProperty('--oc-pos', coverState.pos);
    edPrev.classList.toggle('is-empty', !coverState.url);
    edPrev.innerHTML = coverState.url
      ? `<img src="${escapeHtml(coverState.url)}" alt="头图预览" style="object-position:center ${coverState.pos}">`
      : `<span class="org-cover-prev-empty">${icon('image', 18)} 未设置头图，使用主色渐变底</span>`;
    edRm.disabled = !coverState.url;
  };
  drawCover();
  mask.querySelector('#ed-cover-pick').addEventListener('click', () => edFile.click());
  mask.querySelector('[data-f="color"]')?.addEventListener('input', (e) => {
    edPrev.style.setProperty('--oc', e.target.value);
  });
  edPrev.addEventListener('click', () => edFile.click());
  edFile.addEventListener('change', () => {
    const f = edFile.files?.[0];
    if (!f) return;
    if (!/^image\//.test(f.type)) { edFile.value = ''; return toast('请选择图片文件', 'error'); }
    if (f.size > 6 * 1024 * 1024) { edFile.value = ''; return toast('头图不能超过 6MB', 'error'); }
    revokeBlob();
    coverState.file = f;
    coverState.url = URL.createObjectURL(f);
    coverState.removed = false;
    edUrl.value = '';
    drawCover();
  });
  edUrl.addEventListener('input', () => {
    const v = edUrl.value.trim();
    if (coverState.file) { revokeBlob(); coverState.file = null; edFile.value = ''; }
    if (v) { coverState.url = v; coverState.removed = false; }
    else { coverState.url = initialCover; coverState.removed = false; }   // 清空外链输入恢复原头图，要移除请点「移除头图」
    drawCover();
  });
  edRm.addEventListener('click', () => {
    revokeBlob();
    coverState.file = null;
    coverState.url = '';
    coverState.removed = true;
    edFile.value = '';
    edUrl.value = '';
    drawCover();
  });
  mask.querySelectorAll('#ed-cover-pos [data-pos]').forEach((b) => b.addEventListener('click', () => {
    coverState.pos = b.dataset.pos;
    mask.querySelectorAll('#ed-cover-pos [data-pos]').forEach((x) => x.classList.toggle('is-on', x === b));
    drawCover();
  }));

  mask.querySelector('[data-ok]').onclick = async () => {
    const okBtn = mask.querySelector('[data-ok]');
    const v = {};
    mask.querySelectorAll('[data-f]').forEach((el) => { v[el.dataset.f] = String(el.value).trim(); });

    const urlVal = edUrl.value.trim();
    let coverPatch;                       // undefined=不动；null=移除；string=外链
    if (!coverState.file) {
      if (coverState.removed) { if (initialCover) coverPatch = null; }
      else if (urlVal !== initialExternal) coverPatch = urlVal || null;
    }
    if (coverPatch !== undefined) v.cover = coverPatch === null ? '' : coverPatch;
    if (coverState.pos !== orgCoverPos(org.coverPos)) v.coverPos = coverState.pos;

    okBtn.disabled = true;
    try {
      const r = await patch(`/api/orgs/${encodeURIComponent(slug)}`, v);
      org = r.org;
    } catch (e) {
      okBtn.disabled = false;
      return toast(e.message, 'error');
    }

    let uploadErr = '';
    if (coverState.file) {
      try {
        const fd = new FormData();
        fd.append('cover', coverState.file);
        fd.append('pos', coverState.pos);
        const up = await api(`/api/orgs/${encodeURIComponent(slug)}/cover`, { method: 'POST', form: fd });
        org.cover = up.cover;
        org.coverPos = up.coverPos || coverState.pos;
      } catch (e) {
        uploadErr = e.message;
      }
    }

    close();
    renderShell();
    setTab(tab, true);
    if (uploadErr) toast('资料已保存，但头图上传失败：' + uploadErr, 'error', 4500);
    else toast('组织资料已更新', 'success');
  };
}

function openInvite() {
  const body = `
    <div class="field"><label class="label" for="inv-user-input">用户名</label>
      <input class="input" id="inv-user-input" data-f="username" placeholder="输入部分用户名搜索，或填写完整用户名" maxlength="50" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="inv-user-results">
      <div class="invite-user-results hidden" id="inv-user-results" role="listbox"></div>
      <div class="field-hint" id="inv-user-hint">输入关键词即可搜索本站用户并选择；对方会收到站内通知，在「我的组织」里确认后才算正式加入</div></div>
    <div class="row gap-12" style="align-items:flex-start">
      <div class="field grow"><label class="label">身份</label>
        <select class="input" data-f="role"><option value="member" selected>成员（可发布内容）</option><option value="editor">编辑（可管理公告与内容）</option><option value="admin">管理员（可管资料与成员）</option></select></div>
      <div class="field grow"><label class="label">组织内头衔（可选）</label>
        <input class="input" data-f="title" maxlength="40" placeholder="例如：主程序"></div>
    </div>`;
  const { mask, close } = modalShell('邀请成员', '搜索并选择用户，对方同意后加入', body, '发出邀请');
  const userInput = mask.querySelector('#inv-user-input');
  const resultsEl = mask.querySelector('#inv-user-results');
  const hintEl = mask.querySelector('#inv-user-hint');
  const okBtn = mask.querySelector('[data-ok]');
  const DEFAULT_HINT = '输入关键词即可搜索本站用户并选择；对方会收到站内通知，在「我的组织」里确认后才算正式加入';
  const cache = new Map();
  let candidates = [];
  let activeIndex = -1;
  let reqSeq = 0;
  let timer = 0;

  const closeResults = () => {
    resultsEl.classList.add('hidden');
    resultsEl.innerHTML = '';
    userInput.setAttribute('aria-expanded', 'false');
    candidates = [];
    activeIndex = -1;
  };

  const highlight = (idx) => {
    activeIndex = idx;
    resultsEl.querySelectorAll('.invite-user-item').forEach((el, i) => {
      el.classList.toggle('is-active', i === idx);
      el.setAttribute('aria-selected', i === idx ? 'true' : 'false');
      if (i === idx) el.scrollIntoView({ block: 'nearest' });
    });
  };

  const moveActive = (dir) => {
    if (!candidates.length) return;
    let i = activeIndex;
    for (let step = 0; step < candidates.length; step++) {
      i = (i + dir + candidates.length) % candidates.length;
      if (candidates[i].state === 'available') { highlight(i); return; }
    }
  };

  const pick = (idx) => {
    const u = candidates[idx];
    if (!u || u.state !== 'available') return;
    userInput.value = u.username;
    userInput.dataset.picked = u.username;
    const roleTag = u.role === 'admin' ? '（管理员）' : u.role === 'moderator' ? '（版主）' : '';
    hintEl.innerHTML = `已选择 <b>@${escapeHtml(u.username)}</b>${roleTag}，可直接发出邀请；修改输入框可重新搜索`;
    closeResults();
    userInput.focus();
  };

  const renderResults = (list, q) => {
    candidates = list;
    activeIndex = -1;
    if (!list.length) {
      resultsEl.innerHTML = `<div class="invite-user-empty">${q ? '没有找到匹配的用户，可直接填写完整用户名' : '暂无可邀请的用户'}</div>`;
      resultsEl.classList.remove('hidden');
      userInput.setAttribute('aria-expanded', 'true');
      return;
    }
    resultsEl.innerHTML = list.map((u, i) => {
      const disabled = u.state !== 'available';
      const roleTag = u.role === 'admin' ? '管理员' : u.role === 'moderator' ? '版主' : '';
      const right = disabled
        ? `<span class="invite-user-state ${u.state === 'member' ? 'is-member' : 'is-invited'}">${escapeHtml(u.stateLabel || (u.state === 'member' ? '已是成员' : '已邀请'))}</span>`
        : (roleTag ? `<span class="invite-user-role">${roleTag}</span>` : '');
      return `<button type="button" class="invite-user-item${disabled ? ' is-disabled' : ''}" data-i="${i}" role="option" aria-selected="false" ${disabled ? 'disabled' : ''}>
        ${avatarHtml(u, 'sm')}
        <span class="invite-user-name">@${escapeHtml(u.username)}</span>
        ${right}
      </button>`;
    }).join('');
    resultsEl.querySelectorAll('.invite-user-item:not(.is-disabled)').forEach((b) => {
      b.addEventListener('click', () => pick(Number(b.dataset.i)));
    });
    resultsEl.classList.remove('hidden');
    userInput.setAttribute('aria-expanded', 'true');
  };

  const fetchResults = async (q) => {
    const key = q.toLowerCase();
    if (cache.has(key)) { renderResults(cache.get(key), q); return; }
    const seq = ++reqSeq;
    try {
      const res = await get(`/api/orgs/${encodeURIComponent(slug)}/invite-candidates?q=${encodeURIComponent(q)}`);
      if (seq !== reqSeq) return;
      const list = Array.isArray(res?.items) ? res.items : [];
      cache.set(key, list);
      renderResults(list, q);
    } catch (e) {
      if (seq !== reqSeq) return;
      closeResults();
      hintEl.textContent = e.message || '搜索失败，可直接填写完整用户名';
    }
  };

  resultsEl.addEventListener('mousedown', (e) => e.preventDefault());
  mask.addEventListener('mousedown', (e) => {
    if (e.target === userInput || resultsEl.contains(e.target)) return;
    if (!resultsEl.classList.contains('hidden')) closeResults();
  });

  userInput.addEventListener('input', () => {
    delete userInput.dataset.picked;
    hintEl.textContent = DEFAULT_HINT;
    clearTimeout(timer);
    const q = userInput.value.trim().replace(/^[@＠]/, '');
    timer = setTimeout(() => fetchResults(q), 160);
  });

  userInput.addEventListener('focus', () => {
    const q = userInput.value.trim().replace(/^[@＠]/, '');
    if (userInput.dataset.picked && userInput.dataset.picked === q) return;
    if (!resultsEl.classList.contains('hidden')) return;
    fetchResults(q);
  });

  userInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (resultsEl.classList.contains('hidden')) fetchResults(userInput.value.trim().replace(/^[@＠]/, ''));
      else moveActive(1);
    } else if (e.key === 'ArrowUp') {
      if (!resultsEl.classList.contains('hidden')) { e.preventDefault(); moveActive(-1); }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!resultsEl.classList.contains('hidden') && activeIndex >= 0 && candidates[activeIndex]?.state === 'available') {
        pick(activeIndex);
      } else {
        okBtn.click();
      }
    } else if (e.key === 'Escape' && !resultsEl.classList.contains('hidden')) {
      e.preventDefault();
      e.stopPropagation();
      closeResults();
    }
  });

  const resolveUsername = async (raw) => {
    const q = raw.replace(/^[@＠]/, '').trim();
    if (!q) { toast('请填写用户名', 'error'); return null; }
    const stateError = (u) => {
      if (u.state === 'member') { toast(`@${u.username} 已经是组织成员`, 'error'); return true; }
      if (u.state === 'invited') { toast(`已向 @${u.username} 发出邀请，等待对方接受`, 'error'); return true; }
      return false;
    };
    // 当前已加载候选里精确匹配
    const exact = candidates.find((c) => c.username.toLowerCase() === q.toLowerCase());
    if (exact) {
      if (stateError(exact)) return null;
      return exact.username;
    }
    if (userInput.dataset.picked && userInput.dataset.picked.toLowerCase() === q.toLowerCase()) {
      return userInput.dataset.picked;
    }
    // 重新搜索：兼容完整用户名与唯一模糊匹配
    let list = [];
    try {
      const res = await get(`/api/orgs/${encodeURIComponent(slug)}/invite-candidates?q=${encodeURIComponent(q)}`);
      list = Array.isArray(res?.items) ? res.items : [];
      cache.set(q.toLowerCase(), list);
    } catch (e) {
      toast(e.message || '搜索失败，请稍后重试', 'error');
      return null;
    }
    const exact2 = list.find((c) => c.username.toLowerCase() === q.toLowerCase());
    if (exact2) {
      if (stateError(exact2)) return null;
      return exact2.username;
    }
    if (!list.length) {
      toast(`未找到用户：${q}`, 'error');
      return null;
    }
    const available = list.filter((c) => c.state === 'available');
    if (!available.length) {
      renderResults(list, q);
      toast('匹配到的用户都已是成员或已邀请，请换一个关键词', 'error');
      return null;
    }
    if (available.length === 1 && list.length === 1) {
      return available[0].username;
    }
    renderResults(list, q);
    toast('匹配到多个用户，请从下拉列表中选择', 'error');
    return null;
  };

  okBtn.onclick = async () => {
    const v = {};
    mask.querySelectorAll('[data-f]').forEach((el) => { v[el.dataset.f] = String(el.value).trim(); });
    if (!v.username) return toast('请填写用户名', 'error');
    okBtn.disabled = true;
    try {
      const username = await resolveUsername(v.username);
      if (!username) { okBtn.disabled = false; return; }
      await post(`/api/orgs/${encodeURIComponent(slug)}/members`, { ...v, username });
      toast('邀请已发出', 'success');
      close();
      setTab('members');
    } catch (e) {
      okBtn.disabled = false;
      toast(e.message, 'error');
    }
  };

  setTimeout(() => userInput.focus(), 60);
}

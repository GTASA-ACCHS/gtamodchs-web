/**
 * 组织目录：搜索、按类型/规模筛选，登录用户还能看到自己所在的组织与待处理邀请
 */
import { get, post, escapeHtml, fmtNum, toast } from './api.js?v=a886d3db';
import { initLayout, orgAvatarHtml, orgCoverUrl, orgCoverPos, icon, pagination, confirmDialog, skeletonCards } from './ui.js?v=a886d3db';

const me = await initLayout('orgs');
const $ = (s) => document.querySelector(s);

let q = '';
let kind = '';
let sort = 'newest';
let page = 1;

/* 我的组织（仅登录可见） */
if (me) {
  try {
    const d = await get('/api/orgs/mine');
    renderMine(d);
  } catch (_) { /* 未登录/接口异常时静默 */ }
}

function renderMine(d) {
  const host = $('#my-orgs');
  if (!host) return;
  const orgs = d.orgs || [];
  const invites = d.invites || [];
  const app = d.application;
  if (!orgs.length && !invites.length && !app) return;

  host.innerHTML = `
    <div class="org-panel" style="margin-bottom:18px">
      <div class="org-panel-head"><span class="bar"></span>我的组织
        <a class="more" href="user.html#orgs">管理 →</a></div>
      ${invites.length ? `
      <div class="stack gap-8" style="margin-bottom:12px">
        ${invites.map((v) => `
        <div class="org-member" style="border-bottom:0;padding:8px 0">
          ${orgAvatarHtml(v.org, 'sm')}
          <div class="grow">
            <div class="nm">${escapeHtml(v.org.name)} 邀请你以「${escapeHtml(v.roleLabel)}」身份加入</div>
            <div class="sub">来自 ${escapeHtml(v.inviter || '组织管理员')} · ${escapeHtml(v.invitedAt || '')}</div>
          </div>
          <button class="mini-btn ok" data-accept="${v.id}">接受</button>
          <button class="mini-btn" data-decline="${v.id}">拒绝</button>
        </div>`).join('')}
      </div>` : ''}
      ${orgs.length ? `
      <div class="row gap-8 wrap">
        ${orgs.map((o) => `
        <a class="row gap-8" href="org.html?o=${encodeURIComponent(o.slug)}"
           style="padding:7px 12px;background:var(--tile-fill);box-shadow:inset 0 0 0 1px var(--tile-edge)">
          ${orgAvatarHtml(o, 'sm')}
          <span style="font-size:13px;font-weight:600">${escapeHtml(o.name)}</span>
          <span class="text-3" style="font-size:11px">${escapeHtml(o.roleLabel)}</span>
        </a>`).join('')}
      </div>` : ''}
      ${app && app.status !== 'active' ? `
      <div class="text-3" style="font-size:12.5px;margin-top:12px">
        「${escapeHtml(app.name)}」${app.status === 'pending' ? '正在审核中，通过后会通知你' : app.status === 'rejected' ? '未通过审核：' + escapeHtml(app.rejectReason || '') : '当前状态：' + escapeHtml(app.statusLabel)}
      </div>` : ''}
    </div>`;

  host.querySelectorAll('[data-accept]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await post(`/api/orgs/invites/${b.dataset.accept}/accept`, {});
      toast('已加入组织', 'success');
      location.reload();
    } catch (e) { toast(e.message, 'error'); }
  }));
  host.querySelectorAll('[data-decline]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '拒绝邀请', message: '拒绝后需要对方重新邀请才能加入。', confirmText: '拒绝', danger: true });
    if (!ok) return;
    try {
      await post(`/api/orgs/invites/${b.dataset.decline}/decline`, {});
      toast('已拒绝邀请', 'success');
      location.reload();
    } catch (e) { toast(e.message, 'error'); }
  }));
}

/* 列表 */
async function load() {
  const params = new URLSearchParams({ page, pageSize: 12, sort });
  if (q) params.set('q', q);
  if (kind) params.set('kind', kind);
  $('#org-list').innerHTML = skeletonCards(6, 190);
  try {
    const d = await get('/api/orgs?' + params.toString());
    $('#org-total').textContent = `${d.total} 个组织`;
    if (!d.kinds) return;
    if (!$('#org-kind').dataset.filled) {
      $('#org-kind').insertAdjacentHTML('beforeend', d.kinds.map((k) => `<option value="${k.value}">${escapeHtml(k.label)}</option>`).join(''));
      $('#org-kind').dataset.filled = '1';
    }
    if (!d.items.length) {
      $('#org-list').innerHTML = `<div class="empty" style="grid-column:1/-1"><div class="empty-ico">${icon('users', 22)}</div>
        <div class="empty-title">还没有匹配的组织</div>
        <div>换个关键词，或者申请创建第一个组织</div>
        <a class="btn btn-primary btn-sm mt-16" href="org-apply.html">申请创建组织 →</a></div>`;
      $('#org-pager').innerHTML = '';
      return;
    }
    $('#org-list').innerHTML = d.items.map(tile).join('');
    pagination($('#org-pager'), d, (p) => { page = p; load(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  } catch (e) {
    $('#org-list').innerHTML = `<div class="empty" style="grid-column:1/-1"><div class="empty-title">加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
  }
}

function tile(o) {
  const coverUrl = orgCoverUrl(o.cover);
  const pos = orgCoverPos(o.coverPos);
  // CSS url() 内单引号需转义，避免外链带引号/括号破坏样式
  const safeUrl = coverUrl.replace(/['"()\s]/g, (c) => encodeURIComponent(c));
  const cover = coverUrl
    ? `style="--oc:${escapeHtml(o.color || '#7c5cff')};background-position:center ${pos};background-image:url('${escapeHtml(safeUrl)}')"`
    : `style="--oc:${escapeHtml(o.color || '#7c5cff')}"`;
  return `
    <a class="orgtile" href="org.html?o=${encodeURIComponent(o.slug)}" style="--oc:${escapeHtml(o.color || '#7c5cff')}">
      <div class="orgtile-top" ${cover}></div>
      <div class="orgtile-body">
        ${orgAvatarHtml(o, 'orgtile-ava')}
        <div class="orgtile-name">${escapeHtml(o.name)}<span class="orgtile-kind">${escapeHtml(o.kindLabel)}</span></div>
        <div class="orgtile-intro">${escapeHtml(o.intro || '这个组织还没有写简介')}</div>
        <div class="orgtile-foot">
          <span><b>${fmtNum(o.stats?.members ?? 0)}</b> 成员</span>
          <span><b>${fmtNum(o.stats?.resources ?? 0)}</b> 资源</span>
          ${o.location ? `<span style="margin-left:auto">${escapeHtml(o.location)}</span>` : ''}
        </div>
      </div>
    </a>`;
}

/* 筛选交互 */
let timer;
$('#org-q').addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(() => { q = $('#org-q').value.trim(); page = 1; load(); }, 300);
});
$('#org-kind').addEventListener('change', () => { kind = $('#org-kind').value; page = 1; load(); });
$('#org-sort').addEventListener('change', () => { sort = $('#org-sort').value; page = 1; load(); });

load();

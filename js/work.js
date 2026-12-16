import { get, escapeHtml, fmtNum, fmtDate, qs, md, linkifyMentionsHtml, plainText } from './api.js?v=f4915010';
import { initLayout, icon, userAvatarLink, siteName, applyPageMeta } from './ui.js?v=f4915010';
import { loadStickers, renderStickersInHtml } from './stickers.js?v=f4915010';

const $ = (s) => document.querySelector(s);
const id = Number(qs('id')) || 0;
const me = await initLayout('creator');
const root = $('#work-root');

function renderEmpty(message) {
  $('#work-crumb').textContent = '作品';
  root.innerHTML = `<div class="empty">
    <div class="empty-ico">${icon('ban', 22)}</div>
    <div class="empty-title">${escapeHtml(message)}</div>
    <div class="cw-empty-desc">这篇作品可能已被删除、转为草稿，或者链接有误。</div>
    <div class="row gap-8 wrap" style="justify-content:center;margin-top:16px">
      <a class="btn btn-soft btn-sm" href="creator.html?tab=all">去作品广场看看</a>
      ${me ? '<a class="btn btn-primary btn-sm" href="creator.html">返回创作中心</a>' : ''}
    </div>
  </div>`;
}

function renderWork(w) {
  const a = w.author || {};
  const pub = w.status === 'published';
  const title = w.title || '未命名作品';
  document.title = `${title} — 创作中心 — ${siteName()}`;
  $('#work-crumb').textContent = title;
  applyPageMeta({
    title: `${title} — ${siteName()}`,
    description: w.summary || plainText(w.content || '').slice(0, 150),
    type: 'article',
    url: new URL('work.html?id=' + w.id, location.href).href,
    noindex: !pub,
  });

  const tagChips = (w.tags || []).map((t) =>
    `<a class="rf-chip" href="creator.html?tab=all&q=${encodeURIComponent(t)}">${icon('hash', 11)}${escapeHtml(t)}</a>`).join('');
  const roleTag = a.role === 'admin'
    ? '<span class="tag tag-brand">管理员</span>'
    : a.role === 'moderator' ? '<span class="tag tag-brand">版主</span>' : '';

  root.innerHTML = `
    <div class="layout-2col work-layout">
      <article class="card card-pad work-article">
        ${!pub ? `<div class="work-draft-banner">${icon('eyeOff', 15)}<span>这是一篇草稿，仅作者本人与管理员可见；发布后才会出现在作品广场。</span></div>` : ''}
        <div class="row gap-8 wrap work-topline">
          <a class="rf-chip" style="--c:var(--brand)" href="creator.html?tab=all&category=${encodeURIComponent(w.category || '其他')}">${icon('write', 11)}${escapeHtml(w.category || '其他')}</a>
          ${tagChips}
        </div>

        <h1 class="work-title">${escapeHtml(title)}</h1>

        <div class="work-meta-row">
          <div class="work-author">
            ${userAvatarLink(a, '')}
            <div style="min-width:0">
              <div class="row gap-6 wrap">
                <a class="work-author-name" href="user.html?u=${encodeURIComponent(a.username || '')}">${escapeHtml(a.username || '已注销')}</a>
                ${roleTag}
              </div>
              <div class="text-3" style="font-size:11.5px">
                ${pub
                  ? `发布于 ${escapeHtml(fmtDate(w.publishedAt || w.createdAt, true))}`
                  : `创建于 ${escapeHtml(fmtDate(w.createdAt, true))}`}
                ${w.updatedAt && w.updatedAt !== w.createdAt ? ` · 更新于 ${escapeHtml(fmtDate(w.updatedAt, true))}` : ''}
              </div>
            </div>
          </div>
          <div class="work-stats">
            <span>${icon('write', 13)} ${fmtNum(w.wordCount)} 字</span>
            <span>${icon('eye', 13)} ${fmtNum(w.viewCount)} 浏览</span>
          </div>
        </div>

        ${w.summary ? `<div class="work-summary">${escapeHtml(w.summary)}</div>` : ''}

        <div class="divider"></div>
        <div class="md-body work-body">${renderStickersInHtml(linkifyMentionsHtml(md(w.content || '')))}</div>
        <div class="divider"></div>

        <div class="work-foot">
          <a class="btn btn-soft btn-sm" href="creator.html?tab=all">${icon('compass', 14)} 更多作品</a>
          <span class="spacer"></span>
          ${w.canEdit ? `<a class="btn btn-primary btn-sm" href="creator-edit.html?id=${w.id}">${icon('edit', 14)} 编辑作品</a>` : ''}
        </div>
      </article>

      <aside class="side-stack">
        <div class="card card-pad side-card work-author-card">
          <div class="side-title">作者</div>
          <div class="work-author-head">
            ${userAvatarLink(a, 'lg')}
            <div style="min-width:0">
              <a class="work-author-name" href="user.html?u=${encodeURIComponent(a.username || '')}">${escapeHtml(a.username || '已注销')}</a>
              <div class="text-3" style="font-size:12px">${a.signature ? escapeHtml(a.signature) : (a.role === 'admin' ? '站点管理员' : a.role === 'moderator' ? '站点版主' : '社区创作者')}</div>
            </div>
          </div>
          <a class="btn btn-soft btn-sm btn-block" style="margin-top:14px" href="user.html?u=${encodeURIComponent(a.username || '')}">${icon('user', 14)} 查看作者主页</a>
        </div>

        <div class="card card-pad side-card">
          <div class="side-title">作品信息</div>
          <div class="work-info-list">
            <div><span>分类</span><b>${escapeHtml(w.category || '其他')}</b></div>
            <div><span>状态</span><b>${pub ? '已发布' : '草稿'}</b></div>
            <div><span>字数</span><b>${fmtNum(w.wordCount)} 字</b></div>
            <div><span>浏览</span><b>${fmtNum(w.viewCount)} 次</b></div>
            ${pub
              ? `<div><span>发布时间</span><b>${escapeHtml(fmtDate(w.publishedAt || w.createdAt, true))}</b></div>`
              : `<div><span>创建时间</span><b>${escapeHtml(fmtDate(w.createdAt, true))}</b></div>`}
            <div><span>最近更新</span><b>${escapeHtml(fmtDate(w.updatedAt, true))}</b></div>
          </div>
        </div>

        ${w.canEdit ? `<div class="card card-pad side-card">
          <div class="side-title">创作管理</div>
          <div class="cw-manage-links">
            <a class="btn btn-primary btn-sm btn-block" href="creator-edit.html?id=${w.id}">${icon('edit', 14)} 编辑这篇作品</a>
            <a class="btn btn-ghost btn-sm btn-block" href="creator.html">${icon('write', 14)} 返回创作中心</a>
          </div>
        </div>` : ''}
      </aside>
    </div>`;
}

if (!id) {
  renderEmpty('缺少作品编号');
} else {
  try {
    await loadStickers();
    const d = await get('/api/creator/works/' + id);
    if (!d || !d.work) throw new Error('作品不存在');
    renderWork(d.work);
  } catch (e) {
    renderEmpty(e.message || '作品不存在');
  }
}

import { get, post, patch, del, escapeHtml, fmtNum, fmtSize, timeAgo, fmtDate, toast, md, qs, levelOf, apiUrl, linkifyMentions, linkifyMentionsHtml, plainText } from './api.js?v=17558dac';
import { initLayout, avatarHtml, userAvatarLink, orgAvatarLink, stars, icon, catIcon, getMe, isStaff, observeReveal, confirmDialog, formModal, siteName, applyPageMeta } from './ui.js?v=17558dac';
import { slideVerify } from './slide-verify.js?v=17558dac';
import { attachMention } from './mention.js?v=17558dac';
import { openReportDialog } from './report.js?v=17558dac';
import { loadStickers, renderStickersInHtml, attachStickerPicker } from './stickers.js?v=17558dac';
import { attachCommentImages } from './comment-images.js?v=17558dac';
import { recordView } from './history.js?v=17558dac';
import { bindImageViewer } from './image-viewer.js?v=17558dac';

bindImageViewer();
const $ = (s) => document.querySelector(s);
const id = Number(qs('id')) || 0;
const me = await initLayout('resources');

if (!id) {
  $('#detail-root').innerHTML = `<div class="empty"><div class="empty-ico">${icon('compass', 22)}</div><div class="empty-title">缺少资源编号</div><div><a href="resources.html">返回资源库</a></div></div>`;
  throw new Error('no id');
}

let data = null;
let myRating = 0;
let commentMention = null;
let commentImages = null;

try {
  await loadStickers();
  data = await get('/api/resources/' + id);
  render(data);
  recordView('resource', { id: data.resource.id, title: data.resource.title, sub: data.resource.category?.name || '' });
} catch (e) {
  $('#detail-root').innerHTML = `<div class="empty"><div class="empty-ico">${icon('ban', 22)}</div><div class="empty-title">${escapeHtml(e.message)}</div><div><a href="resources.html">返回资源库</a></div></div>`;
}

function render(d) {
  const r = d.resource;
  const cat = r.category || { name: '', icon: '📦', color: '#7c5cff' };
  const free = !r.points;
  const canDownload = !!(r.hasFile || r.externalUrl);
  const pending = r.status !== 'approved';
  document.title = r.title + ' — ' + siteName();
  const coverAbs = r.coverImage ? new URL(r.coverImage, location.href).href : (r.bannerImage ? new URL(r.bannerImage, location.href).href : '');
  applyPageMeta({
    title: r.title + ' — ' + siteName(),
    description: plainText(r.summary || r.content || '').slice(0, 150),
    image: coverAbs,
    type: 'article',
    url: new URL('resource.html?id=' + id, location.href).href,
    noindex: r.status !== 'approved',
  });
  $('#crumb-title').textContent = r.title;

  $('#detail-root').innerHTML = `
    <div class="detail-hero reveal${r.bannerImage ? ' has-banner' : ''}" style="--c:${cat.color}"${r.bannerImage ? `\n      data-banner="${escapeHtml(r.bannerImage)}"` : ''}>
      ${r.bannerImage ? `<div class="detail-banner" style="background-image:url('${escapeHtml(r.bannerImage).replace(/'/g, '%27')}')"></div>` : ''}
      <div class="detail-top">
        <div class="detail-ico">${catIcon(cat.icon, cat)}</div>
        <div style="min-width:0;flex:1">
          <h1 class="detail-title">${escapeHtml(r.title)}</h1>
          <div class="detail-sub">
            <a class="tag" href="resources.html?category=${encodeURIComponent(cat.slug)}" style="color:${cat.color};border-color:${cat.color}44;background:${cat.color}18">${escapeHtml(cat.name)}</a>
            ${r.version ? `<span>版本 ${escapeHtml(r.version)}</span><span>·</span>` : ''}
            ${r.license ? `<span>${escapeHtml(r.license)}</span><span>·</span>` : ''}
            <span>更新于 ${fmtDate(r.updatedAt || r.createdAt)}</span>
            ${pending ? `<span class="tag tag-amber">${r.status === 'pending' ? '待审核' : r.status === 'rejected' ? '未通过' : '已隐藏'}</span>` : ''}
          </div>
          ${r.tags.length ? `<div class="row gap-6 wrap mt-12">${r.tags.map((t) => `<a class="tag" href="resources.html?tag=${encodeURIComponent(t)}"># ${escapeHtml(t)}</a>`).join('')}</div>` : ''}
        </div>
      </div>
      <div class="detail-stats">
        <div class="detail-stat"><b>${fmtNum(r.downloadCount)}</b><span>下载</span></div>
        <div class="detail-stat"><b>${fmtNum(r.viewCount)}</b><span>浏览</span></div>
        <div class="detail-stat"><b>${fmtNum(r.likeCount)}</b><span>点赞</span></div>
        <div class="detail-stat"><b style="color:#fbbf24">${r.rating || '—'}</b><span>评分 (${r.ratingCount})</span></div>
        <div class="detail-stat"><b>${fmtSize(r.fileSize)}</b><span>大小</span></div>
      </div>
    </div>

    <div class="detail-grid mt-24">
      <div class="stack gap-24" style="min-width:0">
        ${r.demoVideoUrl ? `
        <div class="card card-pad">
          <div class="section-title" style="font-size:16px;margin-bottom:14px"><span class="bar"></span>演示 / 教程视频</div>
          <div class="video-player" data-video-player data-video-src="${escapeHtml(r.demoVideoUrl)}"${r.coverImage ? ` data-video-poster="${escapeHtml(r.coverImage)}"` : ''}>
            <video controls playsinline preload="metadata" src="${escapeHtml(r.demoVideoUrl)}"${r.coverImage ? ` poster="${escapeHtml(r.coverImage)}"` : ''}></video>
          </div>
        </div>` : ''}
        <div class="card card-pad">
          <div class="section-title" style="font-size:16px;margin-bottom:14px"><span class="bar"></span>资源说明</div>
          <div class="md-body">${renderStickersInHtml(linkifyMentionsHtml(md(r.content || r.summary || '作者还没有填写详细说明。')))}</div>
        </div>

        ${r.changelog ? `
        <div class="card card-pad">
          <div class="section-title" style="font-size:16px;margin-bottom:14px"><span class="bar"></span>更新日志</div>
          <div class="md-body">${renderStickersInHtml(linkifyMentionsHtml(md(r.changelog)))}</div>
        </div>` : ''}

        <div class="card card-pad" id="comments-card">
          <div class="section-title" style="font-size:16px;margin-bottom:6px"><span class="bar"></span>评论与评分 <span class="text-3" style="font-size:13px;font-weight:400">(${r.commentCount})</span></div>
          <div id="comment-form-wrap"></div>
          <div id="comment-list"></div>
        </div>

        ${d.related.length ? `
        <div>
          <div class="section-head" style="margin-bottom:14px">
            <div><div class="section-title" style="font-size:16px"><span class="bar"></span>同类资源</div></div>
            <a class="more-link" href="resources.html?category=${encodeURIComponent(cat.slug)}">更多 →</a>
          </div>
          <div class="res-grid related-grid">${d.related.map((x) => relCard(x)).join('')}</div>
        </div>` : ''}
      </div>

      <aside class="stack gap-16 detail-aside">
        <div class="download-box reveal">
          <div class="text-3" style="font-size:12px">下载所需</div>
          <div class="dl-price ${free ? 'free' : ''}">
            ${free ? '<b>免费</b>' : `<b>${r.points}</b><span>积分</span>`}
          </div>
          ${r.hasFile ? `
            <div class="dl-file">
              <span class="ext">${escapeHtml(r.fileType || 'FILE')}</span>
              <div style="min-width:0">
                <div style="font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(r.fileName || '资源文件')}</div>
                <div class="text-3" style="font-size:11px">${fmtSize(r.fileSize)}</div>
              </div>
            </div>` : r.externalUrl ? `
            <div class="dl-file">
              <span class="ext">URL</span>
              <div style="min-width:0">
                <div style="font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(r.externalUrl)}</div>
                <div class="text-3" style="font-size:11px">外部链接</div>
              </div>
            </div>` : `
            <div class="dl-file" style="color:var(--text-3)">
              <span class="ext">—</span><div style="font-size:12.5px">该资源暂未提供下载文件</div>
            </div>`}
          <div class="dl-meta"><span>下载 ${fmtNum(r.downloadCount)} 次</span><span>${r.downloaded ? '你已下载过' : (free ? '无需积分' : '仅首次扣除')}</span></div>
          <div class="dl-actions">
            <button class="btn btn-primary" id="dl-btn" ${canDownload ? '' : 'disabled'}>
              ${icon('download', 16)} ${r.downloaded ? '再次下载' : '立即下载'}
            </button>
            <button class="btn btn-soft" id="fav-btn" title="收藏" style="width:44px;padding:0">${icon('heart', 17)}</button>
            <button class="btn btn-soft" id="like-btn" title="点赞" style="width:44px;padding:0">${icon('star', 17)}</button>
          </div>
          ${r.sha256 ? `
          <div class="dl-sha">
            <div class="dl-sha-head"><span>SHA-256 校验和</span><button type="button" class="dl-copy" id="sha-copy">复制</button></div>
            <code class="dl-sha-code">${escapeHtml(r.sha256)}</code>
          </div>` : ''}
          ${(r.mirrorUrls && r.mirrorUrls.length) ? `
          <div class="dl-mirrors">
            <div class="dl-mirrors-title">备用下载链接</div>
            ${r.mirrorUrls.map((u, i) => `<a class="dl-mirror" href="${escapeHtml(u)}" target="_blank" rel="noopener nofollow">↗ 备用链接 ${i + 1}<span>${escapeHtml(mirrorHost(u))}</span></a>`).join('')}
          </div>` : ''}
          <div class="dl-note">
            ${icon('sparkle', 14)}
            <span>${free ? '本资源免费，登录后即可下载。' : `下载将扣除 ${r.points} 积分，其中 80% 归创作者所有。`}已下载过的不再重复扣分。</span>
          </div>
          ${(me && (me.id === r.author?.id || isStaff(me))) ? `
          <div class="divider"></div>
          <div class="row gap-8">
            <button class="btn btn-ghost btn-sm grow" id="edit-btn">编辑</button>
            <button class="btn btn-danger btn-sm" id="del-btn">删除</button>
          </div>
          ${pending && r.rejectReason ? `<div class="dl-note" style="color:#fda4af">未通过原因：${escapeHtml(r.rejectReason)}</div>` : ''}` : ''}
        </div>

        <div class="card card-pad detail-author">
          ${r.org ? `
          <div class="detail-author-row">
            ${orgAvatarLink(r.org, 'lg')}
            <div class="detail-author-info">
              <a class="detail-author-name" href="org.html?o=${encodeURIComponent(r.org.slug)}">${escapeHtml(r.org.name)}</a>
              <div class="detail-author-sub text-3">组织发布 · 由 @${escapeHtml(r.author.username)} 发布</div>
            </div>
          </div>
          <div class="divider detail-author-divider"></div>
          <div class="detail-author-actions">
            <a class="btn btn-soft btn-block btn-sm" href="org.html?o=${encodeURIComponent(r.org.slug)}">查看组织主页</a>
            <a class="btn btn-ghost btn-block btn-sm" href="user.html?u=${encodeURIComponent(r.author.username)}">发布者：${escapeHtml(r.author.username)}</a>
          </div>` : `
          <div class="detail-author-row">
            ${userAvatarLink(r.author, 'lg')}
            <div class="detail-author-info">
              <a class="detail-author-name" href="user.html?u=${encodeURIComponent(r.author.username)}">${escapeHtml(r.author.username)}</a>
              <div class="detail-author-sub text-3">${levelOf(r.author.points).name} · ${fmtNum(r.author.points)} 积分</div>
            </div>
          </div>
          <div class="divider detail-author-divider"></div>
          <div class="detail-author-actions">
            <a class="btn btn-soft btn-block btn-sm" href="user.html?u=${encodeURIComponent(r.author.username)}">查看主页</a>
            <a class="btn btn-ghost btn-block btn-sm" href="creator.html?pane=publish-resource">我也要投稿</a>
          </div>`}
        </div>
        ${r.status === 'approved' && !(me && me.id === r.author?.id) ? `<button class="btn btn-ghost btn-block btn-sm" id="report-resource">${icon('alert', 13)} 举报该资源</button>` : ''}
      </aside>
    </div>`;

  // 按钮状态
  if (r.favorited) $('#fav-btn')?.classList.replace('btn-soft', 'btn-danger');
  if (r.liked) $('#like-btn')?.classList.replace('btn-soft', 'btn-primary');

  bindActions(d);
  renderComments(d.comments);
  bindCommentForm();
  observeReveal();
}

function mirrorHost(u) {
  try { return new URL(u).hostname.replace(/^www\./i, ''); } catch (_) { return '外部链接'; }
}

function relCard(x) {
  return `
    <a class="res-row" href="resource.html?id=${x.id}">
      <span class="res-row-ico" style="--c:${x.category?.color}">${catIcon(x.category?.icon || '', x.category)}</span>
      <span class="grow" style="min-width:0">
        <span class="res-row-title" style="display:block">${escapeHtml(x.title)}</span>
        <span class="res-row-meta">${fmtNum(x.downloadCount)} 次下载 · ${x.points ? x.points + ' 积分' : '免费'}</span>
      </span>
    </a>`;
}

/* ---------------- 下载 / 点赞 / 收藏 ---------------- */
function bindActions(d) {
  const r = d.resource;

  $('#sha-copy')?.addEventListener('click', async () => {
    if (!r.sha256) return;
    try {
      await navigator.clipboard.writeText(r.sha256);
      toast('SHA-256 已复制', 'success', 1500);
    } catch (_) {
      toast('复制失败，请手动选中复制', 'error');
    }
  });

  $('#dl-btn')?.addEventListener('click', async () => {
    if (!me) return (location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search));
    if (r.externalUrl && !r.hasFile) {
      const ok = await slideVerify();
      if (!ok) return;
      window.open(r.externalUrl, '_blank', 'noopener');
      return;
    }
    const needPay = r.points > 0 && !r.downloaded && me.id !== r.author?.id && !isStaff(me);
    if (needPay && me.points < r.points) {
      return toast(`积分不足：需要 ${r.points}，当前 ${me.points}。可通过签到或投稿获取积分`, 'error', 4200);
    }
    if (needPay) {
      const ok = await confirmDialog({
        title: '确认下载',
        message: `本次下载将扣除 ${r.points} 积分，作者将获得 80% 分成。`,
        confirmText: '确认并下载',
      });
      if (!ok) return;
    }

    // 人机验证：所有资源下载都需通过滑块拼图
    const verified = await slideVerify();
    if (!verified) return;

    window.location.href = apiUrl(`/api/resources/${r.id}/file`);
    setTimeout(() => {
      const el = $('#dl-count');
      if (el) el.textContent = fmtNum(r.downloadCount + 1);
    }, 1200);
  });

  $('#like-btn')?.addEventListener('click', async () => {
    if (!me) return (location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search));
    try {
      const res = await post(`/api/resources/${r.id}/like`, {});
      const btn = $('#like-btn');
      btn.classList.toggle('btn-primary', res.liked);
      btn.classList.toggle('btn-soft', !res.liked);
      document.querySelectorAll('.detail-stat')[2].querySelector('b').textContent = fmtNum(res.count);
      toast(res.liked ? '已点赞，感谢支持' : '已取消点赞', res.liked ? 'success' : 'info', 1800);
    } catch (e) { toast(e.message, 'error'); }
  });

  $('#fav-btn')?.addEventListener('click', async () => {
    if (!me) return (location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search));
    try {
      const res = await post(`/api/resources/${r.id}/favorite`, {});
      const btn = $('#fav-btn');
      btn.classList.toggle('btn-danger', res.favorited);
      btn.classList.toggle('btn-soft', !res.favorited);
      toast(res.favorited ? '已收藏' : '已取消收藏', 'info', 1600);
    } catch (e) { toast(e.message, 'error'); }
  });

  $('#edit-btn')?.addEventListener('click', async () => {
    const saved = await formModal({
      title: '编辑资源',
      subtitle: '修改后立即生效；如被隐藏可联系管理员重新审核',
      fields: [
        { name: 'title', label: '标题', value: r.title },
        { name: 'summary', label: '一句话简介', value: r.summary || '' },
        { name: 'content', label: '详细说明（Markdown）', type: 'textarea', rows: 12, value: r.content || '' },
        { name: 'coverImage', label: '封面图地址（images/ 对象键或 http(s) 外链，留空清除）', value: r.coverImageKey || '' },
        { name: 'bannerImage', label: '顶部横幅地址（同上，留空清除）', value: r.bannerImageKey || '' },
        { name: 'points', label: '所需积分（0 为免费）', type: 'number', value: r.points },
        { name: 'changelog', label: '更新日志（Markdown，留空不显示）', type: 'textarea', rows: 6, value: r.changelog || '' },
        { name: 'mirrorUrls', label: '备用下载链接（每行一个 http(s) 链接，最多 5 条）', type: 'textarea', rows: 3, value: (r.mirrorUrls || []).join('\n') },
      ],
      onSubmit: async (v) => {
        if (v.title.length < 4) throw new Error('标题至少 4 个字');
        await patch('/api/resources/' + r.id, {
          title: v.title, summary: v.summary, content: v.content, points: Number(v.points) || 0,
          coverImage: v.coverImage || '', bannerImage: v.bannerImage || '',
          changelog: v.changelog || '', mirrorUrls: v.mirrorUrls || '',
        });
        toast('已保存', 'success');
        const nd = await get('/api/resources/' + r.id);
        data = nd;
        render(nd);
      },
    });
  });

  $('#del-btn')?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '删除资源', message: '删除后不可恢复，相关评论与下载记录将一并移除。', confirmText: '确认删除', danger: true });
    if (!ok) return;
    try {
      await del('/api/resources/' + r.id);
      toast('已删除', 'success');
      setTimeout(() => (location.href = 'resources.html'), 700);
    } catch (e) { toast(e.message, 'error'); }
  });

  $('#report-resource')?.addEventListener('click', () => {
    if (!me) return (location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search));
    openReportDialog('resource', r.id, '资源');
  });
}

/* ---------------- 评论 ---------------- */
function renderComments(list) {
  const host = $('#comment-list');
  if (!list.length) {
    host.innerHTML = `<div class="empty" style="padding:34px 16px;margin-top:10px"><div class="empty-ico">${icon('chat', 22)}</div><div class="empty-title">还没有评论</div><div>成为第一个留下评价的人</div></div>`;
    return;
  }
  host.innerHTML = list.map((c) => `
    <div class="comment" id="comment-${c.id}" data-cid="${c.id}">
      ${userAvatarLink(c.user, '')}
      <div class="comment-main">
        <div class="comment-head">
          <a class="comment-name" href="user.html?u=${encodeURIComponent(c.user.username)}">${escapeHtml(c.user.username)}</a>
          <span class="tag" style="font-size:10px;padding:1px 6px">${levelOf(c.user.points).name}</span>
          ${c.rating ? `<span style="color:var(--text-amber);display:inline-flex;align-items:center;gap:3px">${icon('star', 13)} ${c.rating}</span>` : ''}
          <span class="comment-time">${timeAgo(c.createdAt)}</span>
        </div>
        ${c.content ? `<div class="comment-body" style="white-space:pre-wrap">${renderStickersInHtml(linkifyMentions(c.content))}</div>` : ''}
        ${(c.images && c.images.length) ? `<div class="comment-images" data-iv-group>${c.images.map((img) => `<a class="comment-img" href="${escapeHtml(img.url)}" target="_blank" rel="noopener" data-iv><img src="${escapeHtml(img.url)}" alt="评论图片" loading="lazy" decoding="async"></a>`).join('')}</div>` : ''}
        <div class="comment-actions">
          ${!c.mine ? `<button data-report="${c.id}">举报</button>` : ''}
          ${(me && (c.mine || isStaff(me))) ? `<button data-del="${c.id}">删除</button>` : ''}
        </div>
      </div>
    </div>`).join('');

  host.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '删除评论', message: '确定删除这条评论吗？', confirmText: '删除', danger: true });
    if (!ok) return;
    try {
      await del(`/api/resources/${id}/comments/${b.dataset.del}`);
      b.closest('.comment').remove();
      toast('已删除', 'success');
    } catch (e) { toast(e.message, 'error'); }
  }));

  host.querySelectorAll('[data-report]').forEach((b) => b.addEventListener('click', () => {
    if (!me) return (location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search));
    openReportDialog('resource_comment', Number(b.dataset.report), '资源评论');
  }));

  // 评论渲染完成后，如果地址带 #comment-ID（来自通知链接）就滚动定位并高亮
  setTimeout(jumpToCommentFromHash, 80);
}

function jumpToCommentFromHash() {
  const m = /^#comment-(\d+)$/.exec(location.hash || '');
  if (!m) return;
  const el = document.getElementById('comment-' + m[1]);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('is-target');
  void el.offsetWidth;
  el.classList.add('is-target');
  clearTimeout(el._targetTimer);
  el._targetTimer = setTimeout(() => el.classList.remove('is-target'), 2600);
}

window.addEventListener('hashchange', jumpToCommentFromHash);

function bindCommentForm() {
  const host = $('#comment-form-wrap');
  commentMention?.destroy();
  commentMention = null;
  commentImages?.destroy();
  commentImages = null;
  if (!me) {
    host.innerHTML = `<div class="card" style="padding:16px;margin:14px 0;background:rgba(255,255,255,.03)">
      <span class="text-2" style="font-size:13px">登录后可以发表评论与评分 · </span>
      <a href="login.html?next=${encodeURIComponent(location.pathname + location.search)}" style="color:#c4b5fd;font-weight:600">去登录 →</a>
    </div>`;
    return;
  }
  host.innerHTML = `
    <div class="card" style="padding:16px;margin:14px 0;background:rgba(255,255,255,.028)">
      <div class="row between wrap gap-8" style="margin-bottom:10px">
        <div class="row gap-8">
          ${avatarHtml(me, 'sm')}
          <span style="font-size:12.5px;color:var(--text-2)">为这个资源评分</span>
        </div>
        <div class="rating-input" id="rating-input">
          ${[1, 2, 3, 4, 5].map((i) => `<span data-v="${i}">${icon('star', 18).replace('<svg', '<svg fill="none"')}</span>`).join('')}
        </div>
      </div>
      <textarea class="textarea" id="comment-text" rows="3" placeholder="说说你的使用体验，支持 @ 提及用户、粘贴或拖入图片…"></textarea>
      <div class="comment-img-preview hidden" id="comment-image-preview"></div>
      <div class="row between mt-12">
        <span class="text-3" style="font-size:11.5px">请友善表达，禁止垃圾内容</span>
        <div class="row gap-8" style="align-items:center">
          <button type="button" class="sticker-open-btn" id="comment-image-btn" title="上传图片（支持粘贴、拖拽）">${icon('image', 14)} 图片</button>
          <button type="button" class="sticker-open-btn" id="comment-sticker-btn" title="选择表情包">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5s1.3 2 3.5 2 3.5-2 3.5-2"/><line x1="9" y1="9.5" x2="9.01" y2="9.5"/><line x1="15" y1="9.5" x2="15.01" y2="9.5"/></svg>
            表情包
          </button>
          <button class="btn btn-primary btn-sm" id="comment-submit">发表评论</button>
        </div>
      </div>
    </div>`;

  commentMention = attachMention($('#comment-text'));
  attachStickerPicker({ input: $('#comment-text'), button: $('#comment-sticker-btn') });
  commentImages = attachCommentImages({
    textarea: $('#comment-text'),
    button: $('#comment-image-btn'),
    preview: $('#comment-image-preview'),
  });

  const box = $('#rating-input');
  box.querySelectorAll('span').forEach((s) => {
    s.addEventListener('mouseenter', () => paintRating(Number(s.dataset.v)));
    s.addEventListener('click', () => { myRating = Number(s.dataset.v); paintRating(myRating, true); });
  });
  box.addEventListener('mouseleave', () => paintRating(myRating, true));

  function paintRating(v, lock = false) {
    box.querySelectorAll('span').forEach((el, i) => {
      const on = i < (v || 0);
      el.querySelector('svg').style.fill = on ? '#fbbf24' : 'none';
      el.querySelector('svg').style.stroke = on ? '#fbbf24' : '#4b5563';
    });
  }

  $('#comment-submit').addEventListener('click', async () => {
    const content = $('#comment-text').value.trim();
    if (commentImages?.isUploading()) return toast('图片正在上传，请稍候再发布', 'error');
    const images = commentImages ? commentImages.getImages().map((x) => x.key) : [];
    if (content.length < 2 && !images.length) return toast('评论内容太短，或请至少上传一张图片', 'error');
    const btn = $('#comment-submit');
    btn.disabled = true;
    try {
      await post(`/api/resources/${id}/comments`, { content, rating: myRating || undefined, images });
      toast('评论已发布，+0 积分', 'success');
      const d2 = await get('/api/resources/' + id);
      data = d2;
      renderComments(d2.comments);
      bindCommentForm();
      $('#comment-text').value = '';
      myRating = 0;
      document.querySelector('#comments-card .section-title span').textContent = `(${d2.resource.commentCount})`;
    } catch (e) {
      toast(e.message, 'error');
      btn.disabled = false;
    }
  });
}

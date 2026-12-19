import { get, post, patch, del, escapeHtml, fmtNum, timeAgo, fmtDate, toast, md, qs, levelOf, linkifyMentions, linkifyMentionsHtml, plainText } from './api.js?v=450755ec';
import { initLayout, avatarHtml, userAvatarLink, orgAvatarLink, icon, boardIcon, badge, topicBadges, isStaff, confirmDialog, formModal, siteName, applyPageMeta } from './ui.js?v=450755ec';
import { attachMention } from './mention.js?v=450755ec';
import { openReportDialog } from './report.js?v=450755ec';
import { loadStickers, renderStickersInHtml, attachStickerPicker } from './stickers.js?v=450755ec';
import { attachCommentImages, refreshLibSaveOpt } from './comment-images.js?v=450755ec';
import { recordView } from './history.js?v=450755ec';
import { bindImageViewer } from './image-viewer.js?v=450755ec';
import { mdEditorHtml, mountMdEditor } from './md-editor.js?v=450755ec';

bindImageViewer();
const $ = (s) => document.querySelector(s);
const id = Number(qs('id')) || 0;
const me = await initLayout('forum');

if (!id) {
  $('#post-root').innerHTML = `<div class="empty"><div class="empty-ico">${icon('compass', 22)}</div><div class="empty-title">缺少主题编号</div><div><a href="forum.html">返回论坛</a></div></div>`;
  throw new Error('no id');
}

let data = null;
let replyTo = null;
let replyMention = null;
let replyImages = null;
// 帖子详情快照：楼层筛选/排序/锚点跳转都基于它重渲染回复区
let topicData = null;
const replyView = { onlyOp: false, desc: false };

try {
  await loadStickers();
  data = await get('/api/forum/topics/' + id);
  render(data);
  recordView('topic', { id: data.topic.id, title: data.topic.title, sub: data.topic.board?.name || '' });
  handleHashJump();
} catch (e) {
  $('#post-root').innerHTML = `<div class="empty"><div class="empty-ico">${icon('ban', 22)}</div><div class="empty-title">${escapeHtml(e.message)}</div><div><a href="forum.html">返回论坛</a></div></div>`;
}

function render(d) {
  topicData = d;
  const t = d.topic;
  const b = t.board;
  const floorCount = d.replies.length;
  document.title = t.title + ' — ' + siteName();
  applyPageMeta({
    title: t.title + ' — ' + siteName(),
    description: plainText(t.content || '').slice(0, 150),
    type: 'article',
    url: new URL('post.html?id=' + id, location.href).href,
  });
  $('#crumb').textContent = t.title;

  $('#post-root').innerHTML = `
    <div class="layout-2col">
      <div class="stack gap-16" style="min-width:0">
        <article class="card card-pad rf-post">
          <div class="row gap-8 wrap" style="margin-bottom:12px">
            <a class="rf-chip" style="--c:${b.color}" href="forum.html?board=${b.slug}">${boardIcon(b, 11)}${escapeHtml(b.name)}</a>
            ${topicBadges(t)}
          </div>
          <h1 class="post-title">${escapeHtml(t.title)}</h1>
          ${(t.tags && t.tags.length) ? `<div class="row gap-6 wrap" style="margin-top:10px">${t.tags.map((tag) => `<span class="rf-chip">${icon('hash', 11)}${escapeHtml(tag)}</span>`).join('')}</div>` : ''}

          <div class="rf-post-author">
            ${t.org ? orgAvatarLink(t.org, '') : userAvatarLink(t.author, '')}
            <div style="min-width:0">
              <div class="row gap-8 wrap">
                ${t.org ? `
                <a href="org.html?o=${encodeURIComponent(t.org.slug)}" style="font-weight:640;font-size:13.5px">${escapeHtml(t.org.name)}</a>
                <span class="tag tag-brand">${escapeHtml(t.org.kindLabel || '组织')}</span>
                <span class="tag" title="实际发布者">由 @${escapeHtml(t.author.username)} 发布</span>` : `
                <a href="user.html?u=${encodeURIComponent(t.author.username)}" style="font-weight:640;font-size:13.5px">${escapeHtml(t.author.username)}</a>
                <span class="tag">${escapeHtml(levelOf(t.author.points).name)}</span>
                ${t.author.role !== 'user' ? `<span class="tag tag-brand">${t.author.role === 'admin' ? '管理员' : '版主'}</span>` : ''}`}
              </div>
              <div class="text-3" style="font-size:11.5px">发表于 ${fmtDate(t.createdAt, true)}</div>
            </div>
            <div class="post-stats">
              <span class="row gap-4">${icon('eye', 14)} ${fmtNum(t.views)}</span>
              <span class="row gap-4">${icon('chat', 14)} ${fmtNum(t.replies)}</span>
            </div>
          </div>

          <div class="divider"></div>
          <div class="md-body">${renderStickersInHtml(linkifyMentionsHtml(md(t.content)))}</div>

          <div class="divider"></div>
          <div class="rf-actions">
            <button class="rf-act ${t.liked ? 'is-on' : ''}" id="like-topic">
              ${icon('heart', 15)} <span id="like-count">${fmtNum(t.likes)}</span> 赞
            </button>
            <button class="rf-act ${t.favorited ? 'is-on' : ''}" id="fav-topic">
              ${icon('star', 15)} <span id="fav-label">${t.favorited ? '已收藏' : '收藏'}</span>
            </button>
            <a class="rf-act" href="#replies">${icon('reply', 14)} 跳到回复</a>
            <button class="rf-act" id="copy-link" title="复制主题链接">${icon('link', 14)} 复制链接</button>
            ${!t.mine ? `<button class="rf-act" id="report-topic">${icon('alert', 14)} 举报</button>` : ''}
            <span class="spacer"></span>
            <span class="rf-act-group">
              ${isStaff(me) ? `
                <button class="rf-act" data-mod="pinned">${icon('pin', 13)}${t.pinned ? '取消置顶' : '置顶'}</button>
                <button class="rf-act" data-mod="digest">${icon('award', 13)}${t.digest ? '取消精华' : '设为精华'}</button>
                <button class="rf-act" data-mod="locked">${icon('lock', 13)}${t.locked ? '解除锁定' : '锁定'}</button>` : ''}
              ${(me && t.mine && !isStaff(me)) ? `
                <button class="rf-act" data-mod="locked">${icon('lock', 13)}${t.locked ? '开启评论' : '关闭评论'}</button>` : ''}
              ${(me && (t.mine || isStaff(me))) ? `
                <button class="rf-act" id="edit-topic">${icon('edit', 13)}编辑</button>
                <button class="rf-act is-danger" id="del-topic">${icon('trash', 13)}删除</button>` : ''}
            </span>
          </div>
        </article>

        <section class="card card-pad" id="replies-section">
          <div class="rf-replies-head">
            ${icon('chat', 16)}
            <span class="rf-sec-title" style="font-size:15px">全部回复</span>
            <span class="rf-sec-count" id="rf-count">${floorCount}</span>
            ${t.locked ? badge('locked') : ''}
            ${floorCount ? `<div class="rf-reply-tools">
              <button class="rf-tool-btn" type="button" id="rf-only-op" aria-pressed="false" title="只显示楼主发布的回复">只看楼主</button>
              <button class="rf-tool-btn" type="button" id="rf-sort" title="切换回复排序">正序</button>
              <span class="rf-floor-jump">
                <input id="rf-floor-input" type="number" min="1" max="${floorCount}" inputmode="numeric" placeholder="楼层" aria-label="跳转到指定楼层">
                <button class="rf-tool-btn" type="button" id="rf-floor-go">跳转</button>
              </span>
            </div>` : ''}
          </div>
          <div id="replies"></div>
        </section>

        <section class="card card-pad" id="reply-box">
          <div class="rf-replybox-head">
            ${icon('pen', 16)}
            <span class="rf-sec-title" style="font-size:15px">写下你的回复</span>
            <span id="reply-target"></span>
          </div>
          <div id="reply-form-host"></div>
        </section>
      </div>

      <aside class="side-stack">
        <div class="card card-pad">
          <div class="text-3" style="font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;margin-bottom:12px">${t.org ? '发布组织' : '关于作者'}</div>
          ${t.org ? `
          <div class="row gap-12">
            ${orgAvatarLink(t.org, 'lg')}
            <div style="min-width:0">
              <a href="org.html?o=${encodeURIComponent(t.org.slug)}" style="font-weight:650">${escapeHtml(t.org.name)}</a>
              <div class="text-3" style="font-size:11.5px">${escapeHtml(t.org.kindLabel || '组织')}</div>
            </div>
          </div>
          <div class="text-3" style="font-size:12px;margin-top:12px;padding-top:12px;border-top:1px solid var(--border);line-height:1.7">
            由 <a href="user.html?u=${encodeURIComponent(t.author.username)}">@${escapeHtml(t.author.username)}</a> 代表组织发布
          </div>` : `
          <div class="row gap-12">
            ${userAvatarLink(t.author, 'lg')}
            <div style="min-width:0">
              <a href="user.html?u=${encodeURIComponent(t.author.username)}" style="font-weight:650">${escapeHtml(t.author.username)}</a>
              <div class="text-3" style="font-size:11.5px">${escapeHtml(levelOf(t.author.points).name)} · ${fmtNum(t.author.points)} 积分</div>
            </div>
          </div>
          ${t.author.signature ? `<div class="text-3" style="font-size:12px;margin-top:12px;padding-top:12px;border-top:1px solid var(--border);line-height:1.7">“${escapeHtml(t.author.signature)}”</div>` : ''}`}
        </div>

        <div class="side-card card">
          <div class="side-title">所在板块</div>
          <a class="row gap-12" href="forum.html?board=${b.slug}">
            <span class="rf-side-ico" style="width:38px;height:38px;--c:${b.color};font-size:13px">${boardIcon(b, 17)}</span>
            <span>
              <span style="display:block;font-weight:600;font-size:13px">${escapeHtml(b.name)}</span>
              <span class="text-3" style="font-size:11.5px">浏览更多主题</span>
            </span>
          </a>
        </div>

        <div class="side-card card">
          <div class="side-title">快捷操作</div>
          <div class="stack gap-8">
            <a class="btn btn-primary btn-block btn-sm" href="creator.html?pane=publish-topic">${icon('pen', 14)} 发布新主题</a>
            <a class="btn btn-ghost btn-block btn-sm" href="resources.html">${icon('layers', 14)} 浏览资源库</a>
          </div>
        </div>
      </aside>
    </div>`;

  renderReplies();
  bindTopicActions(t);
  bindReplyForm(t);
}

function renderReplies() {
  const host = $('#replies');
  if (!host || !topicData) return;
  const list = topicData.replies || [];
  const topic = topicData.topic;
  const opId = topic?.author?.id;
  const total = list.length;
  const opCount = opId ? list.filter((r) => r.user?.id === opId).length : 0;

  const onlyBtn = $('#rf-only-op');
  const sortBtn = $('#rf-sort');
  const countEl = $('#rf-count');
  const jumpInput = $('#rf-floor-input');
  const goBtn = $('#rf-floor-go');

  if (onlyBtn) {
    if (!opId) replyView.onlyOp = false;
    onlyBtn.disabled = !opId || !total;
    onlyBtn.classList.toggle('is-on', replyView.onlyOp);
    onlyBtn.setAttribute('aria-pressed', replyView.onlyOp ? 'true' : 'false');
    onlyBtn.title = opCount ? `只显示楼主发布的回复（共 ${opCount} 条）` : '楼主还没有回复';
    onlyBtn.onclick = () => {
      if (!opId || !total) return;
      replyView.onlyOp = !replyView.onlyOp;
      renderReplies();
    };
  }
  if (sortBtn) {
    sortBtn.disabled = !total;
    sortBtn.classList.toggle('is-on', replyView.desc);
    sortBtn.textContent = replyView.desc ? '倒序' : '正序';
    sortBtn.title = replyView.desc ? '当前倒序，点击切换为正序' : '当前正序，点击切换为倒序';
    sortBtn.onclick = () => {
      if (!total) return;
      replyView.desc = !replyView.desc;
      renderReplies();
    };
  }
  if (jumpInput) {
    jumpInput.max = String(total);
    jumpInput.disabled = !total;
  }
  if (goBtn) goBtn.disabled = !total;

  const doJump = () => {
    if (!jumpInput) return;
    const v = Number(jumpInput.value);
    if (!Number.isInteger(v) || v < 1) return toast('请输入要跳转的楼层号', 'error');
    if (v > total) return toast(`本帖共 ${total} 层回复`, 'error');
    if (focusFloor(v)) {
      history.replaceState(null, '', `#floor-${v}`);
      jumpInput.value = '';
    }
  };
  if (goBtn) goBtn.onclick = doJump;
  if (jumpInput) jumpInput.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); doJump(); } };

  if (!total) {
    if (countEl) countEl.textContent = '0';
    host.innerHTML = `
      <div class="rf-empty">
        <span class="rf-empty-ico">${icon('chat', 18)}</span>
        <div class="rf-empty-t">还没有回复</div>
        <div class="rf-empty-s">抢占 1 楼，参与讨论</div>
      </div>`;
    return;
  }

  const visible = list.filter((r) => !replyView.onlyOp || (opId && r.user?.id === opId));
  if (replyView.desc) visible.reverse();

  if (countEl) {
    countEl.textContent = (replyView.onlyOp || replyView.desc)
      ? `${visible.length}${visible.length !== total ? '/' + total : ''}`
      : String(total);
  }

  if (!visible.length) {
    host.innerHTML = `
      <div class="rf-empty">
        <span class="rf-empty-ico">${icon('chat', 18)}</span>
        <div class="rf-empty-t">楼主还没有回复</div>
        <div class="rf-empty-s">目前只有其他用户的回复，点「只看楼主」可恢复显示全部</div>
      </div>`;
    return;
  }

  // 引用关系：接口只返回 replyTo 的 id，用完整回复列表还原，避免只看楼主时引用上下文丢失
  const byId = new Map(list.map((r) => [r.id, r]));

  host.innerHTML = visible.map((r) => {
    const quoted = r.replyTo && byId.get(r.replyTo);
    const isOp = opId && r.user?.id === opId;
    return `
    <article class="rf-reply" id="floor-${r.floor}" data-rid="${r.id}" data-floor="${r.floor}">
      ${userAvatarLink(r.user, '')}
      <div class="rf-reply-main">
        <div class="rf-reply-head">
          <a class="rf-reply-name" href="user.html?u=${encodeURIComponent(r.user.username)}">${escapeHtml(r.user.username)}</a>
          <span class="tag">${escapeHtml(levelOf(r.user.points).name)}</span>
          ${isOp ? badge('op') : ''}
          ${r.user.role !== 'user' ? `<span class="tag tag-brand">${r.user.role === 'admin' ? '管理员' : '版主'}</span>` : ''}
          <span class="rf-reply-time">${icon('clock', 11)}${timeAgo(r.createdAt)}</span>
          <a class="rf-reply-floor" href="#floor-${r.floor}" data-floor-link="${r.floor}" title="点击复制本楼链接">#${r.floor}</a>
        </div>
        ${quoted ? `
        <div class="rf-quote">
          ${icon('quote', 12)}
          <span class="q"><a class="mention-link" href="user.html?u=${encodeURIComponent(quoted.user.username)}">@${escapeHtml(quoted.user.username)}</a>：${quoted.content ? renderStickersInHtml(linkifyMentions(quoted.content.slice(0, 120))) : '[图片]'}</span>
        </div>` : ''}
        ${r.content ? `<div class="rf-reply-content">${renderStickersInHtml(linkifyMentions(r.content))}</div>` : ''}
        ${(r.images && r.images.length) ? `<div class="rf-reply-images" data-iv-group>${r.images.map((img) => `<a class="rf-reply-img" href="${escapeHtml(img.url)}" target="_blank" rel="noopener" data-iv><img src="${escapeHtml(img.url)}" alt="回复图片" loading="lazy" decoding="async"></a>`).join('')}</div>` : ''}
        <div class="rf-reply-actions">
          <button class="rf-mini like-reply ${r.liked ? 'is-on' : ''}" data-rid="${r.id}" title="点赞">
            ${icon('heart', 12)} <span>${r.likes}</span>
          </button>
          <button class="rf-mini reply-to" data-rid="${r.id}" data-user="${escapeHtml(r.user.username)}">${icon('reply', 12)} 回复</button>
          ${!r.mine ? `<button class="rf-mini report-reply" data-rid="${r.id}" data-user="${escapeHtml(r.user.username)}">${icon('alert', 12)} 举报</button>` : ''}
          ${(me && (r.mine || isStaff(me))) ? `<button class="rf-mini is-danger del-reply" data-rid="${r.id}">${icon('trash', 12)} 删除</button>` : ''}
        </div>
      </div>
    </article>`;
  }).join('');

  host.querySelectorAll('[data-floor-link]').forEach((a) => a.addEventListener('click', async (e) => {
    e.preventDefault();
    const floor = Number(a.dataset.floorLink);
    history.replaceState(null, '', `#floor-${floor}`);
    focusFloor(floor);
    const ok = await copyText(location.href);
    if (ok) toast(`已复制 #${floor} 楼链接`, 'success');
    else toast('已定位，复制链接失败，请手动复制地址栏链接', 'error');
  }));

  host.querySelectorAll('.like-reply').forEach((b) => b.addEventListener('click', async () => {
    if (!me) return (location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search));
    try {
      const res = await post(`/api/forum/replies/${b.dataset.rid}/like`, {});
      b.classList.toggle('is-on', res.liked);
      b.querySelector('span').textContent = res.count;
      const item = topicData?.replies?.find((r) => String(r.id) === String(b.dataset.rid));
      if (item) { item.liked = !!res.liked; item.likes = Number(res.count) || 0; }
    } catch (e) { toast(e.message, 'error'); }
  }));

  host.querySelectorAll('.reply-to').forEach((b) => b.addEventListener('click', () => {
    replyTo = { id: Number(b.dataset.rid), user: b.dataset.user };
    $('#reply-target').innerHTML = `
      <span class="rf-target">${icon('reply', 12)} 回复 @${escapeHtml(b.dataset.user)}
        <button id="cancel-reply" title="取消">${icon('close', 12)}</button>
      </span>`;
    $('#cancel-reply').onclick = () => { replyTo = null; $('#reply-target').innerHTML = ''; };
    $('#reply-content')?.focus();
    $('#reply-box').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));

  host.querySelectorAll('.report-reply').forEach((b) => b.addEventListener('click', () => {
    if (!me) return (location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search));
    openReportDialog('reply', Number(b.dataset.rid), `回复 @${b.dataset.user}`);
  }));

  host.querySelectorAll('.del-reply').forEach((b) => b.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '删除回复', message: '删除后不可恢复。', confirmText: '删除', danger: true });
    if (!ok) return;
    try {
      await del('/api/forum/replies/' + b.dataset.rid);
      if (topicData) {
        const rid = Number(b.dataset.rid);
        topicData.replies = (topicData.replies || []).filter((r) => Number(r.id) !== rid);
        if (topicData.topic) topicData.topic.replies = Math.max(0, (Number(topicData.topic.replies) || 0) - 1);
      }
      renderReplies();
      toast('已删除', 'success');
    } catch (e) { toast(e.message, 'error'); }
  }));
}

/** 定位到指定楼层并高亮（只看楼主过滤掉该楼时会自动恢复全部显示） */
function focusFloor(floor, smooth = true) {
  const list = topicData?.replies || [];
  const target = list.find((r) => Number(r.floor) === Number(floor));
  if (!target) {
    toast(`没有找到 #${floor} 楼`, 'error');
    return false;
  }
  const opId = topicData.topic?.author?.id;
  if (replyView.onlyOp && opId && target.user?.id !== opId) {
    replyView.onlyOp = false;
    renderReplies();
  }
  const el = document.getElementById(`floor-${floor}`);
  if (!el) return false;
  el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
  el.classList.remove('is-target');
  void el.offsetWidth;
  el.classList.add('is-target');
  clearTimeout(el._targetTimer);
  el._targetTimer = setTimeout(() => el.classList.remove('is-target'), 2600);
  return true;
}

function handleHashJump() {
  if (!topicData) return;
  const m = /^#floor-(\d+)$/.exec(location.hash || '');
  if (!m) return;
  const floor = Number(m[1]);
  // 等页面渲染与布局完成后再定位
  setTimeout(() => focusFloor(floor), 80);
}

window.addEventListener('hashchange', handleHashJump);

/** 复制文本：优先 Clipboard API，失败回退到临时 textarea */
async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (_) {
    return false;
  }
}

function bindTopicActions(t) {
  $('#like-topic')?.addEventListener('click', async () => {
    if (!me) return (location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search));
    try {
      const r = await post(`/api/forum/topics/${t.id}/like`, {});
      const btn = $('#like-topic');
      btn.classList.toggle('is-on', r.liked);
      $('#like-count').textContent = fmtNum(r.count);
    } catch (e) { toast(e.message, 'error'); }
  });

  $('#fav-topic')?.addEventListener('click', async () => {
    if (!me) return (location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search));
    const btn = $('#fav-topic');
    btn.disabled = true;
    try {
      const r = await post(`/api/forum/topics/${t.id}/favorite`, {});
      btn.classList.toggle('is-on', r.favorited);
      const label = $('#fav-label');
      if (label) label.textContent = r.favorited ? '已收藏' : '收藏';
      toast(r.favorited ? '已收藏帖子' : '已取消收藏', 'info', 1500);
    } catch (e) { toast(e.message, 'error'); }
    finally { btn.disabled = false; }
  });

  $('#copy-link')?.addEventListener('click', async () => {
    if (await copyText(location.href)) toast('链接已复制', 'success');
    else toast('复制失败，请手动复制地址栏链接', 'error');
  });

  $('#report-topic')?.addEventListener('click', () => {
    if (!me) return (location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search));
    openReportDialog('topic', t.id, '帖子');
  });

  document.querySelectorAll('[data-mod]').forEach((b) => b.addEventListener('click', async () => {
    const field = b.dataset.mod;
    const cur = { pinned: t.pinned, digest: t.digest, locked: t.locked }[field];
    try {
      await patch(`/api/forum/topics/${t.id}`, { [field]: !cur });
      toast(field === 'locked' ? (!cur ? '已关闭评论，其他用户暂时无法回复' : '已开启评论') : '已更新', 'success');
      const d = await get('/api/forum/topics/' + id);
      render(d);
    } catch (e) { toast(e.message, 'error'); }
  }));

  $('#edit-topic')?.addEventListener('click', async () => {
    await formModal({
      title: '编辑主题',
      subtitle: '修改标题与正文，保存后立即生效',
      fields: [
        { name: 'title', label: '标题', value: t.title },
        { name: 'content', html: `
          <label class="label">正文（Markdown）</label>
          ${mdEditorHtml({ attr: 'data-f="content"', value: t.content || '', rows: 14, idPrefix: 'post-edit', placeholder: '支持 Markdown：标题、列表、代码块、图片、视频等；输入 @ 可提及用户', counter: true })}` },
      ],
      onMount: (mask) => {
        mountMdEditor({
          root: mask,
          draftKey: 'nebula.draft.topiccontent.' + (me?.username || 'guest') + '.' + t.id,
          onSave: () => mask.querySelector('[data-ok]')?.click(),
        });
      },
      onSubmit: async (v) => {
        if (v.title.length < 6) throw new Error('标题至少 6 个字');
        if (v.content.length < 10) throw new Error('正文至少 10 个字');
        await patch('/api/forum/topics/' + t.id, { title: v.title, content: v.content });
        toast('已保存', 'success');
        const nd = await get('/api/forum/topics/' + id);
        render(nd);
      },
    });
  });

  $('#del-topic')?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '删除主题', message: '主题及其全部回复将被隐藏，不可恢复。', confirmText: '删除', danger: true });
    if (!ok) return;
    try {
      await del('/api/forum/topics/' + t.id);
      toast('已删除', 'success');
      setTimeout(() => (location.href = 'forum.html'), 600);
    } catch (e) { toast(e.message, 'error'); }
  });
}

function bindReplyForm(t) {
  const host = $('#reply-form-host');
  replyMention?.destroy();
  replyMention = null;
  replyImages?.destroy();
  replyImages = null;
  if (!me) {
    host.innerHTML = `
      <div class="rf-locked-note">
        ${icon('info', 15)}
        <span>登录后即可参与讨论 · <a href="login.html?next=${encodeURIComponent(location.pathname + location.search)}" style="color:var(--text-brand);font-weight:600">去登录</a></span>
      </div>`;
    return;
  }
  if (t.locked && !isStaff(me)) {
    const mine = !!(me && t.mine);
    host.innerHTML = `<div class="rf-locked-note">${icon('lock', 15)}${mine ? '你已关闭本帖评论，点击上方「开启评论」可重新开放。' : '作者已关闭本帖评论，暂时无法回复。'}</div>`;
    return;
  }

  host.innerHTML = `
    <div class="rf-replybox-who">
      ${avatarHtml(me, 'sm')}
      <span>以 <b>${escapeHtml(me.username)}</b> 的身份回复</span>
    </div>
    <div class="editor-shell">
      <textarea class="textarea" id="reply-content" rows="4" placeholder="友善讨论，支持 @ 提及用户、换行、Ctrl+Enter 快速发送；可粘贴或拖入图片…"></textarea>
      <div class="comment-img-preview hidden" id="reply-image-preview"></div>
    </div>
    <div class="rf-replybox-foot">
      <span class="hint">${icon('info', 12)} 回复可获得 +2 积分</span>
      <span class="hint hidden" id="reply-draft-hint">已恢复上次未发送的草稿</span>
      <label class="lib-save-opt" for="reply-save-lib" style="margin:0"><input type="checkbox" id="reply-save-lib" data-lib-save><span>存入资源库</span></label>
      <div class="row gap-8" style="align-items:center;margin-left:auto">
        <button type="button" class="sticker-open-btn" id="reply-image-btn" title="上传图片（支持粘贴、拖拽）">${icon('image', 14)} 图片</button>
        <button type="button" class="sticker-open-btn" id="reply-sticker-btn" title="选择表情包">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5s1.3 2 3.5 2 3.5-2 3.5-2"/><line x1="9" y1="9.5" x2="9.01" y2="9.5"/><line x1="15" y1="9.5" x2="15.01" y2="9.5"/></svg>
          表情包
        </button>
        <button class="btn btn-primary btn-sm" id="reply-submit">${icon('reply', 14)} 发布回复</button>
      </div>
    </div>`;

  const box = $('#reply-content');
  replyMention = attachMention(box);
  attachStickerPicker({ input: box, button: $('#reply-sticker-btn') });

  // 回复草稿：按主题 + 账号分键，保留 7 天，发送成功后清除（含已上传图片）
  const draftKey = `nebula.draft.reply.${id}.${me.username}`;
  let draftTimer = 0;
  let restoringDraft = false;
  const saveReplyDraft = () => {
    try {
      const imgs = replyImages ? replyImages.getImages() : [];
      if (!box.value.trim() && !imgs.length) localStorage.removeItem(draftKey);
      else localStorage.setItem(draftKey, JSON.stringify({ content: box.value, images: imgs, at: Date.now() }));
    } catch (_) {}
  };
  const queueDraftSave = () => {
    if (!restoringDraft) $('#reply-draft-hint')?.classList.add('hidden');
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveReplyDraft, 400);
  };

  replyImages = attachCommentImages({
    textarea: box,
    button: $('#reply-image-btn'),
    preview: $('#reply-image-preview'),
    onChange: queueDraftSave,
  });
  refreshLibSaveOpt(); // 恢复"存入资源库"勾选的上次选择（回复框是动态重建的）

  try {
    const raw = localStorage.getItem(draftKey);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && typeof d.content === 'string' && (!d.at || Date.now() - Number(d.at) <= 7 * 86400 * 1000)) {
        restoringDraft = true;
        try {
          if (d.content) box.value = d.content;
          if (Array.isArray(d.images) && d.images.length) replyImages?.setImages(d.images);
        } finally {
          restoringDraft = false;
        }
        if (d.content || (Array.isArray(d.images) && d.images.length)) {
          $('#reply-draft-hint')?.classList.remove('hidden');
        }
      } else {
        localStorage.removeItem(draftKey);
      }
    }
  } catch (_) {}
  box.addEventListener('input', queueDraftSave);

  box.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); submitReply(); }
  });
  $('#reply-submit').addEventListener('click', submitReply);
}

async function submitReply() {
  const box = $('#reply-content');
  const content = box.value.trim();
  if (replyImages?.isUploading()) return toast('图片正在上传，请稍候再发布', 'error');
  const images = replyImages ? replyImages.getImages().map((x) => x.key) : [];
  if (content.length < 2 && !images.length) return toast('回复内容太短，或请至少上传一张图片', 'error');
  const btn = $('#reply-submit');
  btn.disabled = true;
  try {
    await post(`/api/forum/topics/${id}/replies`, { content, replyTo: replyTo?.id, images });
    if (me) { try { localStorage.removeItem(`nebula.draft.reply.${id}.${me.username}`); } catch (_) {} }
    toast('回复成功，+2 积分', 'success');
    replyTo = null;
    $('#reply-target').innerHTML = '';
    box.value = '';
    replyImages?.clear();
    const d = await get('/api/forum/topics/' + id);
    render(d);
    $('#replies-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    toast(e.message, 'error');
    btn.disabled = false;
  }
}

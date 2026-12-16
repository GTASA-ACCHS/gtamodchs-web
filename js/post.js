import { get, post, patch, del, escapeHtml, fmtNum, timeAgo, fmtDate, toast, md, qs, levelOf, linkifyMentions, linkifyMentionsHtml } from './api.js?v=6c3752c1';
import { initLayout, avatarHtml, userAvatarLink, orgAvatarLink, icon, boardIcon, badge, topicBadges, isStaff, confirmDialog, formModal, siteName } from './ui.js?v=6c3752c1';
import { attachMention } from './mention.js?v=6c3752c1';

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

try {
  data = await get('/api/forum/topics/' + id);
  render(data);
} catch (e) {
  $('#post-root').innerHTML = `<div class="empty"><div class="empty-ico">${icon('ban', 22)}</div><div class="empty-title">${escapeHtml(e.message)}</div><div><a href="forum.html">返回论坛</a></div></div>`;
}

function render(d) {
  const t = d.topic;
  const b = t.board;
  const floorCount = d.replies.length;
  document.title = t.title + ' — ' + siteName();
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
          <div class="md-body">${linkifyMentionsHtml(md(t.content))}</div>

          <div class="divider"></div>
          <div class="rf-actions">
            <button class="rf-act ${t.liked ? 'is-on' : ''}" id="like-topic">
              ${icon('heart', 15)} <span id="like-count">${fmtNum(t.likes)}</span> 赞
            </button>
            <a class="rf-act" href="#replies">${icon('reply', 14)} 跳到回复</a>
            <button class="rf-act" id="copy-link" title="复制主题链接">${icon('link', 14)} 复制链接</button>
            <span class="spacer"></span>
            <span class="rf-act-group">
              ${isStaff(me) ? `
                <button class="rf-act" data-mod="pinned">${icon('pin', 13)}${t.pinned ? '取消置顶' : '置顶'}</button>
                <button class="rf-act" data-mod="digest">${icon('award', 13)}${t.digest ? '取消精华' : '设为精华'}</button>
                <button class="rf-act" data-mod="locked">${icon('lock', 13)}${t.locked ? '解除锁定' : '锁定'}</button>` : ''}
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
            <span class="rf-sec-count">${floorCount}</span>
            ${t.locked ? badge('locked') : ''}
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
            <a class="btn btn-primary btn-block btn-sm" href="new-topic.html">${icon('pen', 14)} 发布新主题</a>
            <a class="btn btn-ghost btn-block btn-sm" href="resources.html">${icon('layers', 14)} 浏览资源库</a>
          </div>
        </div>
      </aside>
    </div>`;

  renderReplies(d.replies, t);
  bindTopicActions(t);
  bindReplyForm(t);
}

function renderReplies(list, topic) {
  const host = $('#replies');
  if (!list.length) {
    host.innerHTML = `
      <div class="rf-empty">
        <span class="rf-empty-ico">${icon('chat', 18)}</span>
        <div class="rf-empty-t">还没有回复</div>
        <div class="rf-empty-s">抢占 1 楼，参与讨论</div>
      </div>`;
    return;
  }

  // 引用关系：接口只返回 replyTo 的 id，这里用已加载的回复列表还原上下文
  const byId = new Map(list.map((r) => [r.id, r]));
  const opId = topic.author?.id;

  host.innerHTML = list.map((r) => {
    const quoted = r.replyTo && byId.get(r.replyTo);
    const isOp = opId && r.user?.id === opId;
    return `
    <article class="rf-reply" data-rid="${r.id}">
      ${userAvatarLink(r.user, '')}
      <div class="rf-reply-main">
        <div class="rf-reply-head">
          <a class="rf-reply-name" href="user.html?u=${encodeURIComponent(r.user.username)}">${escapeHtml(r.user.username)}</a>
          <span class="tag">${escapeHtml(levelOf(r.user.points).name)}</span>
          ${isOp ? badge('op') : ''}
          ${r.user.role !== 'user' ? `<span class="tag tag-brand">${r.user.role === 'admin' ? '管理员' : '版主'}</span>` : ''}
          <span class="rf-reply-time">${icon('clock', 11)}${timeAgo(r.createdAt)}</span>
          <span class="rf-reply-floor">#${r.floor}</span>
        </div>
        ${quoted ? `
        <div class="rf-quote">
          ${icon('quote', 12)}
          <span class="q"><a class="mention-link" href="user.html?u=${encodeURIComponent(quoted.user.username)}"><b>@${escapeHtml(quoted.user.username)}</b></a>：${linkifyMentions(quoted.content.slice(0, 120))}</span>
        </div>` : ''}
        <div class="rf-reply-content">${linkifyMentions(r.content)}</div>
        <div class="rf-reply-actions">
          <button class="rf-mini like-reply ${r.liked ? 'is-on' : ''}" data-rid="${r.id}" title="点赞">
            ${icon('heart', 12)} <span>${r.likes}</span>
          </button>
          <button class="rf-mini reply-to" data-rid="${r.id}" data-user="${escapeHtml(r.user.username)}">${icon('reply', 12)} 回复</button>
          ${(me && (r.mine || isStaff(me))) ? `<button class="rf-mini is-danger del-reply" data-rid="${r.id}">${icon('trash', 12)} 删除</button>` : ''}
        </div>
      </div>
    </article>`;
  }).join('');

  host.querySelectorAll('.like-reply').forEach((b) => b.addEventListener('click', async () => {
    if (!me) return (location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search));
    try {
      const res = await post(`/api/forum/replies/${b.dataset.rid}/like`, {});
      b.classList.toggle('is-on', res.liked);
      b.querySelector('span').textContent = res.count;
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

  host.querySelectorAll('.del-reply').forEach((b) => b.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '删除回复', message: '删除后不可恢复。', confirmText: '删除', danger: true });
    if (!ok) return;
    try {
      await del('/api/forum/replies/' + b.dataset.rid);
      b.closest('.rf-reply')?.remove();
      toast('已删除', 'success');
    } catch (e) { toast(e.message, 'error'); }
  }));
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

  $('#copy-link')?.addEventListener('click', async () => {
    const url = location.href;
    try {
      await navigator.clipboard.writeText(url);
      toast('链接已复制', 'success');
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast('链接已复制', 'success'); }
      catch (e) { toast('复制失败，请手动复制地址栏链接', 'error'); }
      ta.remove();
    }
  });

  document.querySelectorAll('[data-mod]').forEach((b) => b.addEventListener('click', async () => {
    const field = b.dataset.mod;
    const cur = { pinned: t.pinned, digest: t.digest, locked: t.locked }[field];
    try {
      await patch(`/api/forum/topics/${t.id}`, { [field]: !cur });
      toast('已更新', 'success');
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
        { name: 'content', label: '正文（Markdown）', type: 'textarea', rows: 14, value: t.content },
      ],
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
  if (!me) {
    host.innerHTML = `
      <div class="rf-locked-note">
        ${icon('info', 15)}
        <span>登录后即可参与讨论 · <a href="login.html?next=${encodeURIComponent(location.pathname + location.search)}" style="color:var(--text-brand);font-weight:600">去登录</a></span>
      </div>`;
    return;
  }
  if (t.locked && !isStaff(me)) {
    host.innerHTML = `<div class="rf-locked-note">${icon('lock', 15)}该主题已被锁定，无法回复。</div>`;
    return;
  }

  host.innerHTML = `
    <div class="rf-replybox-who">
      ${avatarHtml(me, 'sm')}
      <span>以 <b>${escapeHtml(me.username)}</b> 的身份回复</span>
    </div>
    <div class="editor-shell">
      <textarea class="textarea" id="reply-content" rows="4" placeholder="友善讨论，支持 @ 提及用户、换行、Ctrl+Enter 快速发送…"></textarea>
    </div>
    <div class="rf-replybox-foot">
      <span class="hint">${icon('info', 12)} 回复可获得 +2 积分</span>
      <span class="hint hidden" id="reply-draft-hint">已恢复上次未发送的草稿</span>
      <button class="btn btn-primary btn-sm" id="reply-submit">${icon('reply', 14)} 发布回复</button>
    </div>`;

  const box = $('#reply-content');
  replyMention = attachMention(box);

  // 回复草稿：按主题 + 账号分键，保留 7 天，发送成功后清除
  const draftKey = `nebula.draft.reply.${id}.${me.username}`;
  let draftTimer = 0;
  try {
    const raw = localStorage.getItem(draftKey);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && typeof d.content === 'string' && (!d.at || Date.now() - Number(d.at) <= 7 * 86400 * 1000)) {
        if (d.content) {
          box.value = d.content;
          $('#reply-draft-hint')?.classList.remove('hidden');
        }
      } else {
        localStorage.removeItem(draftKey);
      }
    }
  } catch (_) {}
  const saveReplyDraft = () => {
    try {
      if (!box.value.trim()) localStorage.removeItem(draftKey);
      else localStorage.setItem(draftKey, JSON.stringify({ content: box.value, at: Date.now() }));
    } catch (_) {}
  };
  box.addEventListener('input', () => {
    $('#reply-draft-hint')?.classList.add('hidden');
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveReplyDraft, 400);
  });

  box.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); submitReply(); }
  });
  $('#reply-submit').addEventListener('click', submitReply);
}

async function submitReply() {
  const box = $('#reply-content');
  const content = box.value.trim();
  if (content.length < 2) return toast('回复内容太短', 'error');
  const btn = $('#reply-submit');
  btn.disabled = true;
  try {
    await post(`/api/forum/topics/${id}/replies`, { content, replyTo: replyTo?.id });
    if (me) { try { localStorage.removeItem(`nebula.draft.reply.${id}.${me.username}`); } catch (_) {} }
    toast('回复成功，+2 积分', 'success');
    replyTo = null;
    $('#reply-target').innerHTML = '';
    box.value = '';
    const d = await get('/api/forum/topics/' + id);
    render(d);
    $('#replies-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    toast(e.message, 'error');
    btn.disabled = false;
  }
}

import { get, post, patch, del, escapeHtml, fmtNum, timeAgo, fmtDate, toast, md, qs, levelOf } from './api.js';
import { initLayout, avatarHtml, icon, isStaff, confirmDialog, formModal } from './ui.js';

const $ = (s) => document.querySelector(s);
const id = Number(qs('id')) || 0;
const me = await initLayout('forum');

if (!id) {
  $('#post-root').innerHTML = `<div class="empty"><div class="empty-ico">🧭</div><div class="empty-title">缺少主题编号</div><div><a href="forum.html">返回论坛</a></div></div>`;
  throw new Error('no id');
}

let data = null;
let replyTo = null;

try {
  data = await get('/api/forum/topics/' + id);
  render(data);
} catch (e) {
  $('#post-root').innerHTML = `<div class="empty"><div class="empty-ico">🚫</div><div class="empty-title">${escapeHtml(e.message)}</div><div><a href="forum.html">返回论坛</a></div></div>`;
}

function render(d) {
  const t = d.topic;
  const b = t.board;
  const floorCount = d.replies.length;
  document.title = t.title + ' — Nebula Hub';
  $('#crumb').textContent = t.title;

  $('#post-root').innerHTML = `
    <div class="layout-2col">
      <div class="stack gap-16" style="min-width:0">
        <article class="card card-pad">
          <div class="row gap-8 wrap" style="margin-bottom:14px">
            <a class="tag" href="forum.html?board=${b.slug}" style="color:${b.color};border-color:${b.color}40;background:${b.color}16">${b.icon} ${escapeHtml(b.name)}</a>
            ${t.pinned ? '<span class="tag badge-pin">置顶</span>' : ''}
            ${t.digest ? '<span class="tag badge-digest">精华</span>' : ''}
            ${t.locked ? '<span class="tag tag-gray">已锁定</span>' : ''}
            ${t.status !== 'published' ? '<span class="tag tag-red">已隐藏</span>' : ''}
          </div>
          <h1 class="post-title">${escapeHtml(t.title)}</h1>

          <div class="post-head">
            ${avatarHtml(t.author, '')}
            <div style="min-width:0">
              <a href="user.html?u=${encodeURIComponent(t.author.username)}" style="font-weight:640;font-size:13.5px">${escapeHtml(t.author.username)}</a>
              <div class="text-3" style="font-size:11.5px">${levelOf(t.author.points).name} · 发表于 ${fmtDate(t.createdAt, true)}</div>
            </div>
            <div class="grow"></div>
            <div class="post-stats">
              <span class="row gap-4">${icon('eye', 14)} ${fmtNum(t.views)}</span>
              <span class="row gap-4">${icon('chat', 14)} ${fmtNum(t.replies)}</span>
            </div>
          </div>

          <div class="divider"></div>
          <div class="md-body">${md(t.content)}</div>

          <div class="divider"></div>
          <div class="row between wrap gap-12">
            <button class="btn ${t.liked ? 'btn-primary' : 'btn-soft'} btn-sm" id="like-topic">
              ${icon('heart', 15)} <span id="like-count">${fmtNum(t.likes)}</span> 赞
            </button>
            <div class="row gap-8 wrap">
              ${isStaff(me) ? `
                <button class="btn btn-ghost btn-sm" data-mod="pinned">${t.pinned ? '取消置顶' : '置顶'}</button>
                <button class="btn btn-ghost btn-sm" data-mod="digest">${t.digest ? '取消精华' : '设为精华'}</button>
                <button class="btn btn-ghost btn-sm" data-mod="locked">${t.locked ? '解除锁定' : '锁定主题'}</button>` : ''}
              ${(me && (t.mine || isStaff(me))) ? `<button class="btn btn-ghost btn-sm" id="edit-topic">编辑</button>
              <button class="btn btn-danger btn-sm" id="del-topic">删除</button>` : ''}
            </div>
          </div>
        </article>

        <div class="card card-pad">
          <div class="section-title" style="font-size:16px;margin-bottom:4px"><span class="bar"></span>全部回复 <span class="text-3" style="font-weight:400;font-size:13px">${floorCount}</span></div>
          <div id="replies"></div>
        </div>

        <div class="card card-pad" id="reply-box">
          <div class="row between wrap gap-8" style="margin-bottom:12px">
            <div class="section-title" style="font-size:15px"><span class="bar"></span>写下你的回复</div>
            <span class="text-3" style="font-size:11.5px" id="reply-to-hint"></span>
          </div>
          <div id="reply-form-host"></div>
        </div>
      </div>

      <aside class="side-stack">
        <div class="card card-pad">
          <div class="text-3" style="font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;margin-bottom:12px">关于作者</div>
          <div class="row gap-12">
            ${avatarHtml(t.author, 'lg')}
            <div style="min-width:0">
              <a href="user.html?u=${encodeURIComponent(t.author.username)}" style="font-weight:650">${escapeHtml(t.author.username)}</a>
              <div class="text-3" style="font-size:11.5px">${levelOf(t.author.points).name} · ${fmtNum(t.author.points)} 积分</div>
            </div>
          </div>
          ${t.author.signature ? `<div class="text-3" style="font-size:12px;margin-top:12px;padding-top:12px;border-top:1px solid var(--border);line-height:1.7">“${escapeHtml(t.author.signature)}”</div>` : ''}
        </div>

        <div class="side-card card">
          <div class="side-title"><span class="dot-i"></span> 板块</div>
          <a class="row gap-12" href="forum.html?board=${b.slug}">
            <span style="width:38px;height:38px;border-radius:10px;display:grid;place-items:center;font-size:18px;background:${b.color}18;border:1px solid ${b.color}33">${b.icon}</span>
            <span>
              <span style="display:block;font-weight:600;font-size:13px">${escapeHtml(b.name)}</span>
              <span class="text-3" style="font-size:11.5px">浏览更多主题</span>
            </span>
          </a>
        </div>

        <div class="side-card card">
          <div class="side-title"><span class="dot-i" style="background:#34d399;box-shadow:0 0 8px #34d399"></span> 快捷操作</div>
          <a class="btn btn-primary btn-block btn-sm" href="new-topic.html">发布新主题</a>
          <a class="btn btn-ghost btn-block btn-sm mt-8" href="resources.html">浏览资源库</a>
        </div>
      </aside>
    </div>`;

  renderReplies(d.replies);
  bindTopicActions(t);
  bindReplyForm(t);
}

function renderReplies(list) {
  const host = $('#replies');
  if (!list.length) {
    host.innerHTML = `<div class="empty" style="padding:34px 16px;margin-top:12px"><div class="empty-ico">🫧</div><div class="empty-title">还没有回复</div><div>抢占 1 楼</div></div>`;
    return;
  }
  host.innerHTML = list.map((r) => `
    <div class="reply-item" data-rid="${r.id}">
      ${avatarHtml(r.user, '')}
      <div class="reply-main">
        <div class="reply-head">
          <a href="user.html?u=${encodeURIComponent(r.user.username)}" style="font-weight:620">${escapeHtml(r.user.username)}</a>
          <span class="tag" style="font-size:10px;padding:1px 6px">${levelOf(r.user.points).name}</span>
          ${r.user.role !== 'user' ? `<span class="tag tag-brand" style="font-size:10px;padding:1px 6px">${r.user.role === 'admin' ? '管理员' : '版主'}</span>` : ''}
          <span class="text-3" style="font-size:11.5px">${timeAgo(r.createdAt)}</span>
        </div>
        <div class="reply-content">${escapeHtml(r.content)}</div>
        <div class="reply-actions">
          <button class="like-reply ${r.liked ? 'liked' : ''}" data-rid="${r.id}">♥ <span>${r.likes}</span></button>
          <button class="reply-to" data-rid="${r.id}" data-user="${escapeHtml(r.user.username)}">回复</button>
          ${(me && (r.mine || isStaff(me))) ? `<button class="del-reply" data-rid="${r.id}">删除</button>` : ''}
        </div>
      </div>
      <span class="floor-badge">#${r.floor}</span>
    </div>`).join('');

  host.querySelectorAll('.like-reply').forEach((b) => b.addEventListener('click', async () => {
    if (!me) return (location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search));
    try {
      const res = await post(`/api/forum/replies/${b.dataset.rid}/like`, {});
      b.classList.toggle('liked', res.liked);
      b.querySelector('span').textContent = res.count;
    } catch (e) { toast(e.message, 'error'); }
  }));

  host.querySelectorAll('.reply-to').forEach((b) => b.addEventListener('click', () => {
    replyTo = { id: Number(b.dataset.rid), user: b.dataset.user };
    $('#reply-to-hint').innerHTML = `回复 <b style="color:#c4b5fd">@${escapeHtml(b.dataset.user)}</b> · <button style="background:none;border:none;color:var(--text-3);cursor:pointer;font-size:11.5px" id="cancel-reply">取消</button>`;
    $('#cancel-reply').onclick = () => { replyTo = null; $('#reply-to-hint').textContent = ''; };
    $('#reply-content')?.focus();
    $('#reply-box').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));

  host.querySelectorAll('.del-reply').forEach((b) => b.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '删除回复', message: '删除后不可恢复。', confirmText: '删除', danger: true });
    if (!ok) return;
    try {
      await del('/api/forum/replies/' + b.dataset.rid);
      b.closest('.reply-item').remove();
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
      btn.classList.toggle('btn-primary', r.liked);
      btn.classList.toggle('btn-soft', !r.liked);
      $('#like-count').textContent = fmtNum(r.count);
    } catch (e) { toast(e.message, 'error'); }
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
  if (!me) {
    host.innerHTML = `<div style="font-size:13px;color:var(--text-2)">登录后即可参与讨论 · <a href="login.html?next=${encodeURIComponent(location.pathname + location.search)}" style="color:#c4b5fd;font-weight:600">去登录 →</a></div>`;
    return;
  }
  if (t.locked && !isStaff(me)) {
    host.innerHTML = `<div class="text-3" style="font-size:13px">该主题已被锁定，无法回复。</div>`;
    return;
  }

  host.innerHTML = `
    <div class="row gap-8" style="margin-bottom:10px">
      ${avatarHtml(me, 'sm')}
      <span class="text-3" style="font-size:12px">以 <b style="color:var(--text-2)">${escapeHtml(me.username)}</b> 的身份回复</span>
    </div>
    <div class="editor-shell">
      <textarea class="textarea" id="reply-content" rows="4" placeholder="友善讨论，理性表达。支持换行，Ctrl+Enter 快速发送…"></textarea>
    </div>
    <div class="row between mt-12">
      <span class="text-3" style="font-size:11.5px">回复可获得 +2 积分</span>
      <button class="btn btn-primary btn-sm" id="reply-submit">发布回复</button>
    </div>`;

  $('#reply-content').addEventListener('keydown', (e) => {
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
    toast('回复成功，+2 积分', 'success');
    replyTo = null;
    $('#reply-to-hint').textContent = '';
    box.value = '';
    const d = await get('/api/forum/topics/' + id);
    render(d);
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  } catch (e) {
    toast(e.message, 'error');
    btn.disabled = false;
  }
}

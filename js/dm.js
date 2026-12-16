import { get, post, del, escapeHtml, timeAgo, toast } from './api.js?v=3f5e34bd';
import { initLayout, icon, userAvatarLink, pagination } from './ui.js?v=3f5e34bd';

const $ = (s) => document.querySelector(s);
const me = await initLayout('');
if (!me) location.replace('login.html?next=' + encodeURIComponent('/dm.html'));

const state = {
  conversations: [],
  active: null,           // 当前对话对象 username
  activeUser: null,       // 对方用户对象
  messages: [],
  pollTimer: null,
  openSeq: 0,             // 切换会话时的请求序号，丢弃过期响应
};

/* ============= 展示辅助 ============= */

const BACK_ICON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';

const prefersReducedMotion = () =>
  !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const isMobile = () =>
  !!(window.matchMedia && window.matchMedia('(max-width: 760px)').matches);

function roleLabel(role) {
  return role === 'admin' ? '管理员' : role === 'moderator' ? '版主' : '成员';
}

/** 解析后端 "YYYY-MM-DD HH:MM:SS" 本地时间 */
function parseTime(value) {
  const raw = String(value || '').replace(' ', 'T');
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 消息流日期分隔：今天 / 昨天 / M 月 D 日（跨年补年份） */
function dayLabel(value) {
  const d = parseTime(value);
  if (!d) return '';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yest = new Date(today);
  yest.setDate(today.getDate() - 1);
  if (d >= today) return '今天';
  if (d >= yest) return '昨天';
  const md = `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
  return d.getFullYear() === today.getFullYear() ? md : `${d.getFullYear()} 年 ${md}`;
}

/** 连续同一人 10 分钟内的消息合并成一组，共用头像与时间 */
function sameRun(a, b) {
  if (!a || !b) return false;
  if (Number(a.senderId) !== Number(b.senderId)) return false;
  const ta = parseTime(a.createdAt);
  const tb = parseTime(b.createdAt);
  if (!ta || !tb) return false;
  return Math.abs(ta.getTime() - tb.getTime()) < 10 * 60 * 1000;
}

function focusChat() {
  try {
    const el = $('#dm-chat');
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - 76;
    window.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  } catch (e) {}
}

function focusConvList() {
  try {
    const list = $('.dm-conv-list');
    if (list) {
      const top = list.getBoundingClientRect().top + window.scrollY - 76;
      window.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }
    const item = document.querySelector('.dm-conv-item.active');
    item?.focus({ preventScroll: true });
  } catch (e) {}
}

/* ============= 会话列表 ============= */

async function loadConversations() {
  try {
    const d = await get('/api/dm/conversations');
    state.conversations = d.items || [];
    renderConversations();
  } catch (e) {
    toast(e.message || '加载失败', 'error');
  }
}

function renderConversations() {
  const list = $('#dm-conv-list');
  const countEl = $('#dm-conv-count');
  if (countEl) countEl.textContent = String(state.conversations.length);

  if (!state.conversations.length) {
    list.innerHTML = `<div class="dm-list-empty">
      <span class="dm-list-empty-ico" aria-hidden="true">${icon('chat', 20)}</span>
      <strong>还没有会话</strong>
      <span>在上方输入用户名，回车即可发起新对话</span>
    </div>`;
    return;
  }

  list.innerHTML = state.conversations.map((c) => {
    const other = c.other || {};
    const last = c.lastMsg || {};
    const preview = escapeHtml(last.content || '');
    const mine = Number(last.senderId) === Number(me.id);
    const unread = Number(c.unread || 0);
    const active = state.active === other.username;
    const time = last.createdAt ? timeAgo(last.createdAt) : '';
    return `<button type="button" class="dm-conv-item ${active ? 'active' : ''} ${unread > 0 ? 'has-unread' : ''}" data-user="${escapeHtml(other.username)}" aria-current="${active ? 'true' : 'false'}">
      ${userAvatarLink(other, '', { asSpan: true })}
      <span class="dm-conv-body">
        <span class="dm-conv-top">
          <span class="dm-conv-name">${escapeHtml(other.username)}</span>
          ${time ? `<span class="dm-conv-time">${escapeHtml(time)}</span>` : ''}
        </span>
        <span class="dm-conv-bottom">
          <span class="dm-conv-preview">${mine ? '你：' : ''}${preview || '（暂无消息）'}</span>
          <span class="dm-conv-unread" aria-label="${unread} 条未读">${unread > 0 ? (unread > 99 ? '99+' : unread) : ''}</span>
        </span>
      </span>
    </button>`;
  }).join('');
  list.querySelectorAll('.dm-conv-item').forEach((b) => {
    b.addEventListener('click', () => openConversation(b.dataset.user));
  });
}

/* ============= 打开 / 加载对话 ============= */

async function openConversation(username) {
  if (!username || username === me.username) return;
  const seq = ++state.openSeq;
  state.active = username;
  state.activeUser = null;
  state.messages = [];

  // 更新会话列表选中态
  renderConversations();

  // 隐藏空状态，显示聊天区
  const shell = $('#dm-shell');
  if (shell) shell.classList.add('has-active');
  $('#dm-empty').classList.add('dm-chat-hidden');
  $('#dm-chat-inner').classList.remove('dm-chat-hidden');

  $('#dm-chat-head').innerHTML = `<span class="skeleton dm-skel-avatar"></span>
    <div class="dm-head-info">
      <div class="skeleton" style="height:15px;width:120px"></div>
      <div class="skeleton" style="height:11px;width:78px;margin-top:6px"></div>
    </div>`;
  $('#dm-messages').innerHTML = `<div class="skeleton dm-skel-bubble" style="width:42%"></div>
    <div class="skeleton dm-skel-bubble dm-skel-mine" style="width:52%"></div>
    <div class="skeleton dm-skel-bubble" style="width:46%"></div>`;

  if (isMobile()) focusChat();

  try {
    const d = await get('/api/dm/history?with=' + encodeURIComponent(username));
    if (seq !== state.openSeq) return;
    state.activeUser = d.other;
    state.messages = d.messages || [];

    const other = state.activeUser || {};
    const safeName = escapeHtml(other.username || username);
    const profileUrl = `user.html?u=${encodeURIComponent(other.username || username)}`;
    const staff = other.role === 'admin' || other.role === 'moderator';
    $('#dm-chat-head').innerHTML = `
      <button type="button" class="dm-head-back" aria-label="返回会话列表">${BACK_ICON}</button>
      ${userAvatarLink(other.username ? other : { id: other.id, username }, '', { asSpan: true })}
      <div class="dm-head-info">
        <div class="dm-head-row">
          <span class="dm-head-name"><a href="${profileUrl}">${safeName}</a></span>
          <span class="dm-head-role ${staff ? 'is-staff' : ''}">${roleLabel(other.role)}</span>
        </div>
        <div class="dm-head-sub">私信内容仅双方可见</div>
      </div>
      <a class="dm-head-link" href="${profileUrl}" aria-label="查看 ${safeName} 的主页">${icon('user', 14)}<span>主页</span></a>`;
    $('#dm-chat-head .dm-head-back')?.addEventListener('click', focusConvList);

    renderMessages();

    // 打开后把对方发的未读全部标为已读
    post('/api/dm/read', { with: username }).catch(() => {});
    // 刷新左侧未读数
    loadConversations();
    // 顶部红点更新
    refreshNavUnread();

    // 启动轮询
    startPolling();
  } catch (e) {
    if (seq !== state.openSeq) return;
    toast(e.message || '加载失败', 'error');
    state.active = null;
    state.activeUser = null;
    state.messages = [];
    stopPolling();
    if (shell) shell.classList.remove('has-active');
    $('#dm-chat-head').innerHTML = '';
    $('#dm-chat-inner').classList.add('dm-chat-hidden');
    $('#dm-empty').classList.remove('dm-chat-hidden');
    renderConversations();
  }
}

function renderMessages() {
  const host = $('#dm-messages');
  if (!state.messages.length) {
    const who = escapeHtml(state.activeUser?.username || state.active || '对方');
    host.innerHTML = `<div class="dm-msg-empty">
      <span class="dm-msg-empty-ico" aria-hidden="true">${icon('chat', 22)}</span>
      <b>还没有消息</b>
      <span>在下方输入内容，向 ${who} 打个招呼吧</span>
    </div>`;
    host.scrollTop = 0;
    return;
  }

  let lastDay = '';
  const html = [];
  state.messages.forEach((m, i) => {
    const mine = Number(m.senderId) === Number(me.id);
    const prev = state.messages[i - 1];
    const next = state.messages[i + 1];
    const grouped = sameRun(prev, m);
    const showAvatar = !grouped;
    const showTime = !sameRun(m, next);
    const avatarUser = mine ? me : (state.activeUser || { id: m.senderId, username: state.active || '' });
    const rawTime = String(m.createdAt || '');

    const day = dayLabel(m.createdAt);
    if (day && day !== lastDay) {
      html.push(`<div class="dm-day" role="separator">${escapeHtml(day)}</div>`);
      lastDay = day;
    }

    html.push(`<div class="dm-msg ${mine ? 'mine' : ''} ${grouped ? 'grouped' : ''}">
      <span class="dm-msg-avatar">${showAvatar ? userAvatarLink(avatarUser, '', { asSpan: true }) : ''}</span>
      <div class="dm-msg-body">
        <div class="dm-msg-bubble">${escapeHtml(m.content || '')}</div>
        ${showTime ? `<time class="dm-msg-time" datetime="${escapeHtml(rawTime.replace(' ', 'T'))}">${escapeHtml(timeAgo(m.createdAt))}</time>` : ''}
      </div>
    </div>`);
  });
  host.innerHTML = html.join('');
  // 滚到底部
  host.scrollTop = host.scrollHeight;
}

/* ============= 发送 ============= */

async function sendMessage() {
  if (!state.active) return;
  const ta = $('#dm-input');
  const text = ta.value.trim();
  if (!text) return;
  if (text.length > 500) { toast('内容不能超过 500 字', 'error'); return; }

  const btn = $('#dm-send');
  btn.disabled = true;

  try {
    await post('/api/dm/send', { receiver: state.active, content: ta.value });
    ta.value = '';
    updateCount();
    // 立即刷新历史（带上新消息）
    const d = await get('/api/dm/history?with=' + encodeURIComponent(state.active));
    state.messages = d.messages || [];
    renderMessages();
    loadConversations();
  } catch (e) {
    toast(e.message || '发送失败', 'error');
  } finally {
    btn.disabled = false;
    ta.focus();
  }
}

/* ============= 轮询 ============= */

function startPolling() {
  stopPolling();
  state.pollTimer = setInterval(async () => {
    if (!state.active) return;
    try {
      // 刷新历史（有新消息就追加）
      const d = await get('/api/dm/history?with=' + encodeURIComponent(state.active));
      const newList = d.messages || [];
      if (newList.length !== state.messages.length ||
          (newList.length && newList[newList.length - 1].id !== state.messages[state.messages.length - 1].id)) {
        state.messages = newList;
        renderMessages();
        // 把对方发的标为已读
        post('/api/dm/read', { with: state.active }).catch(() => {});
      }
      // 刷新会话列表（未读数）
      loadConversations();
      refreshNavUnread();
    } catch (e) { /* 静默 */ }
  }, 15000);
}

function stopPolling() {
  if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
}

async function refreshNavUnread() {
  try {
    // 简单粗暴：重新拉 auth/me 拿 unread（合并后的）
    const d = await get('/api/auth/me');
    if ((d.unread || 0) > 0) {
      const dot = document.getElementById('nav-bell-dot');
      dot?.classList.remove('hidden');
    }
  } catch (e) {}
}

/* ============= 输入事件 ============= */

function updateCount() {
  const len = $('#dm-input').value.length;
  const el = $('#dm-count');
  el.textContent = `${len} / 500`;
  el.classList.toggle('is-near', len > 450);
}

/* ============= 新对话 ============= */

function tryNewConversation() {
  const val = $('#dm-new-input').value.trim();
  if (!val) return;
  if (val === me.username) { toast('不能给自己发私信', 'error'); return; }
  openConversation(val);
}

/* ============= 绑定事件 ============= */

$('#dm-input').addEventListener('input', updateCount);
$('#dm-input').addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); sendMessage(); }
});
$('#dm-send').addEventListener('click', sendMessage);
$('#dm-new-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); tryNewConversation(); }
});

/* ============= 启动 ============= */

updateCount();
await loadConversations();
// URL ?with=username 自动打开
const withUser = new URLSearchParams(location.search).get('with');
if (withUser) openConversation(withUser);

// 页面不可见时暂停轮询，节省请求
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopPolling();
  else if (state.active) startPolling();
});

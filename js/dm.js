import { get, post, del, escapeHtml, timeAgo, toast } from './api.js?v=a54b745d';
import { initLayout, icon, userAvatarLink, pagination } from './ui.js?v=a54b745d';

const $ = (s) => document.querySelector(s);
const me = await initLayout('');
if (!me) location.replace('login.html?next=' + encodeURIComponent('/dm.html'));

const state = {
  conversations: [],
  active: null,           // 当前对话对象 username
  activeUser: null,       // 对方用户对象
  messages: [],
  pollTimer: null,
};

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
  if (!state.conversations.length) {
    list.innerHTML = `<div class="empty"><div>暂无会话</div><div class="text-3" style="font-size:12px;margin-top:6px">搜索上方用户名发起新对话</div></div>`;
    return;
  }
  list.innerHTML = state.conversations.map((c) => {
    const other = c.other;
    const last = c.lastMsg || {};
    const preview = escapeHtml(last.content || '');
    const mine = Number(last.senderId) === Number(me.id);
    const unread = Number(c.unread || 0);
    return `<button type="button" class="dm-conv-item ${state.active === other.username ? 'active' : ''}" data-user="${escapeHtml(other.username)}">
      ${userAvatarLink(other, '', { asSpan: true, size: 36 })}
      <div class="dm-conv-body">
        <div class="dm-conv-name">${escapeHtml(other.username)}</div>
        <div class="dm-conv-preview">${mine ? '你：' : ''}${preview}</div>
      </div>
      <span class="dm-conv-unread" title="${unread} 条未读">${unread > 0 ? (unread > 99 ? '99+' : unread) : ''}</span>
    </button>`;
  }).join('');
  list.querySelectorAll('.dm-conv-item').forEach((b) => {
    b.addEventListener('click', () => openConversation(b.dataset.user));
  });
}

/* ============= 打开 / 加载对话 ============= */

async function openConversation(username) {
  if (!username || username === me.username) return;
  state.active = username;
  state.messages = [];

  // 更新会话列表选中态
  renderConversations();

  // 隐藏空状态，显示聊天区
  $('#dm-empty').classList.add('dm-chat-hidden');
  $('#dm-chat-inner').classList.remove('dm-chat-hidden');

  $('#dm-chat-head').innerHTML = `<div class="skeleton" style="height:22px;width:120px;margin-bottom:6px"></div><div class="skeleton" style="height:13px;width:80px"></div>`;
  $('#dm-messages').innerHTML = `<div class="skeleton" style="height:32px;width:40%"></div><div class="skeleton" style="height:32px;width:55%;margin-left:auto"></div><div class="skeleton" style="height:32px;width:45%"></div>`;

  try {
    const d = await get('/api/dm/history?with=' + encodeURIComponent(username));
    state.activeUser = d.other;
    state.messages = d.messages || [];

    $('#dm-chat-head').innerHTML = `
      ${userAvatarLink(state.activeUser, '', { asSpan: true, size: 36 })}
      <div class="dm-head-info">
        <div class="dm-head-name"><a href="user.html?u=${encodeURIComponent(state.activeUser.username)}">${escapeHtml(state.activeUser.username)}</a></div>
        <div class="dm-head-sub">${escapeHtml(state.activeUser.role === 'admin' ? '管理员' : state.activeUser.role === 'moderator' ? '版主' : '成员')}</div>
      </div>`;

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
    toast(e.message || '加载失败', 'error');
  }
}

function renderMessages() {
  const host = $('#dm-messages');
  host.innerHTML = state.messages.map((m) => {
    const mine = Number(m.senderId) === Number(me.id);
    const time = timeAgo(m.createdAt);
    const safe = escapeHtml(m.content);
    return `<div class="dm-msg ${mine ? 'mine' : ''}">
      ${mine ? '' : userAvatarLink({ id: m.senderId }, '', { asSpan: true, size: 32 })}
      <div class="dm-msg-body">
        <div class="dm-msg-bubble">${safe.replace(/\n/g, '<br>')}</div>
        <div class="dm-msg-time">${time}</div>
      </div>
      ${mine ? userAvatarLink(me, '', { asSpan: true, size: 32 }) : ''}
    </div>`;
  }).join('');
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
  $('#dm-count').textContent = `${len} / 500`;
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

await loadConversations();
// URL ?with=username 自动打开
const withUser = new URLSearchParams(location.search).get('with');
if (withUser) openConversation(withUser);

// 页面不可见时暂停轮询，节省请求
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopPolling();
  else if (state.active) startPolling();
});

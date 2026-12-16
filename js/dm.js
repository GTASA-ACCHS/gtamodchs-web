import { get, post, del, escapeHtml, timeAgo, toast } from './api.js?v=0eda6af0';
import { initLayout, icon, userAvatarLink, pagination } from './ui.js?v=0eda6af0';

const $ = (s) => document.querySelector(s);
const me = await initLayout('');
if (!me) location.replace('login.html?next=' + encodeURIComponent('/dm.html'));

const SEARCH_DEBOUNCE = 200;
const SEARCH_CACHE_MAX = 30;

const state = {
  conversations: [],
  active: null,           // 当前对话对象 username
  activeUser: null,       // 对方用户对象
  messages: [],
  pollTimer: null,
  openSeq: 0,             // 切换会话时的请求序号，丢弃过期响应
  query: '',              // 规范化后的搜索词
  search: {
    timer: null,
    seq: 0,               // 搜索请求序号：输入变化后丢弃过期响应
    loading: false,
    done: false,
    error: '',
    users: [],
    cache: new Map(),     // 小写 query -> 用户数组
    hlKey: '',            // 当前键盘高亮的用户名
  },
};

const searchInput = $('#dm-new-input');
let composing = false;

/* ============= 展示辅助 ============= */

const BACK_ICON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';

const HEAD_SKELETON = `<span class="skeleton dm-skel-avatar"></span>
  <div class="dm-head-info">
    <div class="skeleton" style="height:15px;width:120px"></div>
    <div class="skeleton" style="height:11px;width:78px;margin-top:6px"></div>
  </div>`;
const MSG_SKELETON = `<div class="skeleton dm-skel-bubble" style="width:42%"></div>
  <div class="skeleton dm-skel-bubble dm-skel-mine" style="width:52%"></div>
  <div class="skeleton dm-skel-bubble" style="width:46%"></div>`;

const prefersReducedMotion = () =>
  !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const isMobile = () =>
  !!(window.matchMedia && window.matchMedia('(max-width: 760px)').matches);
const lower = (s) => String(s || '').toLowerCase();

function normalizeQuery(raw) {
  return String(raw || '').trim().replace(/^@+/, '').trim();
}

function roleLabel(role) {
  return role === 'admin' ? '管理员' : role === 'moderator' ? '版主' : '成员';
}

function isStaffRole(role) {
  return role === 'admin' || role === 'moderator';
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

/* ============= 搜索辅助 ============= */

function setStatus(text) {
  const el = $('#dm-search-status');
  if (el && el.textContent !== text) el.textContent = text;
}

function clearSearchTimer() {
  if (state.search.timer) {
    clearTimeout(state.search.timer);
    state.search.timer = null;
  }
}

function pulseSearch() {
  const box = $('#dm-search-box');
  if (!box) return;
  box.classList.remove('is-nope');
  void box.offsetWidth;
  box.classList.add('is-nope');
  setTimeout(() => box.classList.remove('is-nope'), 320);
}

/** 把用户名里命中的关键词用 <mark> 标出来（先转义再拼，避免 XSS） */
function highlightName(name, q) {
  const src = String(name || '');
  if (!q) return escapeHtml(src);
  const i = lower(src).indexOf(lower(q));
  if (i < 0) return escapeHtml(src);
  return escapeHtml(src.slice(0, i))
    + '<mark class="dm-hl">' + escapeHtml(src.slice(i, i + q.length)) + '</mark>'
    + escapeHtml(src.slice(i + q.length));
}

function matchRank(name, qLower) {
  const n = lower(name);
  if (n === qLower) return 0;
  if (n.startsWith(qLower)) return 1;
  return 2;
}

/* ============= 会话列表 / 搜索结果 ============= */

/** 当前展示用会话：尚未发过消息的新会话也临时占一行，方便看到选中态 */
function displayConversations() {
  const list = state.conversations.slice();
  if (state.active && state.activeUser && !list.some((c) => lower(c.other?.username) === lower(state.active))) {
    list.unshift({ other: state.activeUser, lastMsg: null, unread: 0, virtual: true });
  }
  return list;
}

function convEmptyHtml() {
  return `<div class="dm-list-empty">
    <span class="dm-list-empty-ico" aria-hidden="true">${icon('chat', 20)}</span>
    <strong>还没有会话</strong>
    <span>在上方搜索用户名，点击结果或按回车即可发起新对话</span>
  </div>`;
}

function convErrorHtml(msg) {
  return `<div class="dm-list-empty">
    <span class="dm-list-empty-ico" aria-hidden="true">${icon('alert', 20)}</span>
    <strong>会话加载失败</strong>
    <span>${escapeHtml(msg || '请检查网络后重试')}</span>
    <button type="button" class="btn btn-ghost btn-sm dm-list-retry">重新加载</button>
  </div>`;
}

function searchHintHtml(text) {
  return `<div class="dm-search-hint-row"><span class="dm-mini-spin" aria-hidden="true"></span><span>${escapeHtml(text)}</span></div>`;
}

function searchEmptyHtml(q) {
  return `<div class="dm-search-empty">
    <span class="dm-search-empty-ico" aria-hidden="true">${icon('search', 20)}</span>
    <strong>未找到「${escapeHtml(q)}」</strong>
    <span>请检查用户名拼写，或尝试更短的关键词（支持部分匹配）。</span>
    <button type="button" class="btn btn-ghost btn-sm dm-search-reset">清除搜索</button>
  </div>`;
}

function selfHintHtml() {
  return `<div class="dm-search-empty">
    <span class="dm-search-empty-ico" aria-hidden="true">${icon('user', 20)}</span>
    <strong>这是你自己的账号</strong>
    <span>不能给自己发私信，换一个用户名试试。</span>
    <button type="button" class="btn btn-ghost btn-sm dm-search-reset">清除搜索</button>
  </div>`;
}

function searchErrorHtml(msg) {
  return `<div class="dm-search-error">
    <strong>用户搜索暂时不可用</strong>
    <span>${escapeHtml(msg || '网络异常，请稍后重试')}</span>
    <button type="button" class="btn btn-ghost btn-sm dm-search-retry">重试</button>
  </div>`;
}

function convItemHtml(c, q = '') {
  const other = c.other || {};
  const last = c.lastMsg || {};
  const isVirtual = !!c.virtual;
  const preview = escapeHtml(last.content || '');
  const mine = !isVirtual && Number(last.senderId) === Number(me.id);
  const unread = Number(c.unread || 0);
  const active = state.active === other.username;
  const time = !isVirtual && last.createdAt ? timeAgo(last.createdAt) : '';
  const previewHtml = isVirtual
    ? '新会话 · 发送第一条消息后开始记录'
    : `${mine ? '你：' : ''}${preview || '（暂无消息）'}`;
  return `<button type="button" class="dm-conv-item ${active ? 'active' : ''} ${unread > 0 ? 'has-unread' : ''} ${isVirtual ? 'dm-conv-new' : ''}" data-user="${escapeHtml(other.username)}" data-username="${escapeHtml(other.username)}" aria-current="${active ? 'true' : 'false'}">
    ${userAvatarLink(other, '', { asSpan: true })}
    <span class="dm-conv-body">
      <span class="dm-conv-top">
        <span class="dm-conv-name">${highlightName(other.username, q)}</span>
        ${time ? `<span class="dm-conv-time">${escapeHtml(time)}</span>` : ''}
      </span>
      <span class="dm-conv-bottom">
        <span class="dm-conv-preview">${previewHtml}</span>
        <span class="dm-conv-unread" aria-label="${unread} 条未读">${unread > 0 ? (unread > 99 ? '99+' : unread) : ''}</span>
      </span>
    </span>
  </button>`;
}

function userItemHtml(u, q = '') {
  const role = u.role || 'user';
  const bio = String(u.bio || '').trim();
  return `<button type="button" class="dm-user-item" data-username="${escapeHtml(u.username)}" data-user="${escapeHtml(u.username)}" aria-label="给 ${escapeHtml(u.username)} 发私信">
    ${userAvatarLink(u, '', { asSpan: true })}
    <span class="dm-user-body">
      <span class="dm-user-top">
        <span class="dm-user-name">${highlightName(u.username, q)}</span>
        <span class="dm-head-role ${isStaffRole(role) ? 'is-staff' : ''}">${roleLabel(role)}</span>
      </span>
      <span class="dm-user-bio">${escapeHtml(bio || '点击发起私信')}</span>
    </span>
    <span class="dm-user-go" aria-hidden="true"><span>发私信</span>${icon('arrowRight', 12)}</span>
  </button>`;
}

function selectableItems() {
  return Array.from(document.querySelectorAll('#dm-conv-list .dm-conv-item, #dm-conv-list .dm-user-item'));
}

function applyHighlight() {
  const items = selectableItems();
  items.forEach((b) => b.classList.remove('is-hl'));
  if (!items.length) { state.search.hlKey = ''; return; }
  let target = state.search.hlKey
    ? items.find((b) => lower(b.dataset.username) === lower(state.search.hlKey))
    : null;
  if (!target && state.query) {
    target = items.find((b) => lower(b.dataset.username) === lower(state.query));
  }
  if (!target) target = items[0];
  target.classList.add('is-hl');
  state.search.hlKey = target.dataset.username || '';
}

function setHighlight(idx, { scroll = true, silent = false } = {}) {
  const items = selectableItems();
  if (!items.length) return;
  const i = Math.max(0, Math.min(items.length - 1, idx));
  items.forEach((b, j) => b.classList.toggle('is-hl', j === i));
  const el = items[i];
  state.search.hlKey = el.dataset.username || '';
  if (scroll) el.scrollIntoView({ block: 'nearest' });
  if (!silent) {
    setStatus(`第 ${i + 1} 项，共 ${items.length} 项：${state.search.hlKey || ''}`);
  }
}

function renderList() {
  const listEl = $('#dm-conv-list');
  if (!listEl) return;
  const aside = $('.dm-conv-list');
  const searchBox = $('#dm-search-box');
  const clearBtn = $('#dm-search-clear');
  const spinner = $('#dm-search-spinner');
  const titleEl = $('#dm-list-title');
  const countEl = $('#dm-conv-count');
  const raw = searchInput ? searchInput.value : '';
  const q = state.query;
  const searching = q !== '';

  aside?.classList.toggle('is-searching', searching);
  searchBox?.classList.toggle('has-query', raw.length > 0);
  searchBox?.classList.toggle('is-loading', searching && state.search.loading);
  if (spinner) spinner.hidden = !(searching && state.search.loading);
  if (clearBtn) clearBtn.hidden = raw.length === 0;
  if (titleEl) titleEl.textContent = searching ? '搜索结果' : '最近会话';
  if (countEl) countEl.setAttribute('aria-label', searching ? '匹配结果数量' : '会话数量');

  const all = displayConversations();

  /* ---------- 浏览模式 ---------- */
  if (!searching) {
    if (countEl) countEl.textContent = String(state.conversations.length);
    setStatus('');
    if (!all.length) {
      listEl.innerHTML = convEmptyHtml();
      return;
    }
    listEl.innerHTML = all.map((c) => convItemHtml(c, '')).join('');
    return;
  }

  /* ---------- 搜索模式 ---------- */
  const ql = lower(q);
  const convMatches = all
    .filter((c) => lower(c.other?.username).includes(ql))
    .sort((a, b) => matchRank(a.other?.username, ql) - matchRank(b.other?.username, ql));
  const convNames = new Set(all.map((c) => lower(c.other?.username)));
  const userMatches = (state.search.done ? state.search.users : [])
    .filter((u) => !convNames.has(lower(u.username)) && lower(u.username) !== lower(me.username))
    .slice()
    .sort((a, b) => matchRank(a.username, ql) - matchRank(b.username, ql));
  const total = convMatches.length + userMatches.length;
  if (countEl) countEl.textContent = String(total);

  const parts = [];
  if (convMatches.length) {
    parts.push(`<div class="dm-group-label"><span>已有会话</span><span>${convMatches.length}</span></div>`);
    parts.push(convMatches.map((c) => convItemHtml(c, q)).join(''));
  }
  if (state.search.loading) {
    if (convMatches.length) {
      parts.push('<div class="dm-group-label"><span>其他用户</span><span class="dm-group-status">匹配中</span></div>');
      parts.push(searchHintHtml('正在匹配更多用户…'));
    } else {
      parts.push(searchHintHtml('正在搜索用户…'));
    }
  } else if (state.search.error) {
    parts.push(searchErrorHtml(state.search.error));
  } else if (state.search.done && userMatches.length) {
    parts.push(`<div class="dm-group-label"><span>${convMatches.length ? '其他用户' : '匹配用户'}</span><span>${userMatches.length}</span></div>`);
    parts.push(userMatches.map((u) => userItemHtml(u, q)).join(''));
  } else if (state.search.done && !total) {
    parts.push(lower(q) === lower(me.username) ? selfHintHtml() : searchEmptyHtml(q));
  } else if (!state.search.done) {
    parts.push(searchHintHtml('正在搜索用户…'));
  }
  listEl.innerHTML = parts.join('');
  applyHighlight();

  if (state.search.loading) {
    setStatus(`正在搜索 ${q}`);
  } else if (state.search.error) {
    setStatus(`用户搜索失败：${state.search.error}`);
  } else if (state.search.done) {
    if (total > 0) setStatus(`找到 ${total} 个匹配结果`);
    else if (lower(q) === lower(me.username)) setStatus('这是你自己的账号，不能给自己发私信');
    else setStatus('未找到匹配的用户');
  }
}

async function loadConversations() {
  try {
    const d = await get('/api/dm/conversations');
    state.conversations = d.items || [];
    renderList();
  } catch (e) {
    if (!state.conversations.length && !state.query) {
      const listEl = $('#dm-conv-list');
      if (listEl) listEl.innerHTML = convErrorHtml(e.message || '加载失败');
      toast(e.message || '加载失败', 'error');
    }
  }
}

/* ============= 搜索请求（防抖 + 序号防乱序 + 缓存） ============= */

async function fetchUsers(q, seq) {
  try {
    const d = await get('/api/dm/users?q=' + encodeURIComponent(q));
    if (seq !== state.search.seq || state.query !== q) return;
    const items = Array.isArray(d.items) ? d.items : [];
    state.search.users = items;
    state.search.done = true;
    state.search.loading = false;
    state.search.error = '';
    state.search.cache.set(lower(q), items);
    if (state.search.cache.size > SEARCH_CACHE_MAX) {
      state.search.cache.delete(state.search.cache.keys().next().value);
    }
    renderList();
  } catch (e) {
    if (seq !== state.search.seq || state.query !== q) return;
    state.search.loading = false;
    state.search.done = false;
    state.search.error = e.message || '网络异常';
    state.search.users = [];
    renderList();
  }
}

function applySearchQuery(q, { immediate = false } = {}) {
  if (q === state.query) {
    renderList();
    return;
  }
  state.query = q;
  state.search.hlKey = '';
  clearSearchTimer();
  state.search.seq++;
  state.search.error = '';
  state.search.done = false;
  state.search.loading = false;
  state.search.users = [];

  if (!q) {
    renderList();
    return;
  }

  const cached = state.search.cache.get(lower(q));
  if (cached) {
    state.search.users = cached;
    state.search.done = true;
    renderList();
    return;
  }

  state.search.loading = true;
  renderList();
  const seq = state.search.seq;
  if (immediate) {
    fetchUsers(q, seq);
  } else {
    state.search.timer = setTimeout(() => {
      state.search.timer = null;
      fetchUsers(q, seq);
    }, SEARCH_DEBOUNCE);
  }
}

function onSearchInput() {
  if (composing) return;
  applySearchQuery(normalizeQuery(searchInput.value));
}

function resetSearch({ focus = false } = {}) {
  clearSearchTimer();
  state.search.seq++;
  state.query = '';
  state.search.loading = false;
  state.search.done = false;
  state.search.error = '';
  state.search.users = [];
  state.search.hlKey = '';
  if (searchInput) searchInput.value = '';
  renderList();
  if (focus) searchInput?.focus();
}

function retrySearch() {
  const q = state.query;
  if (!q) return;
  clearSearchTimer();
  const seq = ++state.search.seq;
  state.search.loading = true;
  state.search.done = false;
  state.search.error = '';
  state.search.users = [];
  renderList();
  fetchUsers(q, seq);
}

/** 回车时如果还在防抖/请求中，立即发起并等结果回来再决定打开谁 */
async function ensureSearchComplete() {
  const q = state.query;
  if (!q || !state.search.loading) return;
  clearSearchTimer();
  const seq = ++state.search.seq;
  state.search.loading = true;
  state.search.done = false;
  state.search.error = '';
  state.search.users = [];
  renderList();
  await fetchUsers(q, seq);
}

function chooseItem(item) {
  if (!item) return;
  const username = item.dataset.username || item.dataset.user || '';
  if (!username) return;
  resetSearch({ focus: false });
  openConversation(username);
}

async function trySearchSubmit() {
  if (composing) return;
  if (normalizeQuery(searchInput.value) !== state.query) onSearchInput();
  const q = state.query;
  if (!q) return;

  if (lower(q) === lower(me.username)) {
    setStatus('这是你自己的账号，不能给自己发私信');
    toast('不能给自己发私信', 'error');
    return;
  }

  let items = selectableItems();
  if (!items.length && state.search.loading) {
    await ensureSearchComplete();
    items = selectableItems();
  }
  if (!items.length) {
    if (state.search.error) {
      toast('用户搜索暂时不可用，请稍后重试', 'error');
    } else {
      const msg = `未找到用户「${q}」，请检查拼写`;
      setStatus(msg);
      toast(msg, 'error');
      pulseSearch();
    }
    searchInput?.focus();
    return;
  }
  const exact = items.find((b) => lower(b.dataset.username) === lower(q));
  const hl = items.find((b) => b.classList.contains('is-hl'));
  chooseItem(exact || hl || items[0]);
}

/* ============= 打开 / 加载对话 ============= */

async function openConversation(username) {
  const name = String(username || '').trim().replace(/^@+/, '');
  if (!name) return;
  if (lower(name) === lower(me.username)) { toast('不能给自己发私信', 'error'); return; }

  const seq = ++state.openSeq;
  const hadActive = !!(state.active && state.activeUser);
  const shell = $('#dm-shell');
  const chat = $('#dm-chat');

  // 首次打开（空态）时展示骨架屏；从已有会话切换时保留旧内容直到新数据就绪，避免闪白或失败后清空
  if (!hadActive) {
    if (shell) shell.classList.add('has-active');
    $('#dm-empty').classList.add('dm-chat-hidden');
    $('#dm-chat-inner').classList.remove('dm-chat-hidden');
    $('#dm-chat-head').innerHTML = HEAD_SKELETON;
    $('#dm-messages').innerHTML = MSG_SKELETON;
    if (isMobile()) focusChat();
  }
  chat?.setAttribute('aria-busy', 'true');

  try {
    const d = await get('/api/dm/history?with=' + encodeURIComponent(name));
    if (seq !== state.openSeq) return;
    state.active = d.other?.username || name;
    state.activeUser = d.other || null;
    state.messages = d.messages || [];

    if (shell) shell.classList.add('has-active');
    $('#dm-empty').classList.add('dm-chat-hidden');
    $('#dm-chat-inner').classList.remove('dm-chat-hidden');
    renderChatHead();
    renderMessages();
    renderList();

    // 打开后把对方发的未读全部标为已读
    post('/api/dm/read', { with: state.active }).catch(() => {});
    // 刷新左侧未读数
    loadConversations();
    // 顶部红点更新
    refreshNavUnread();
    // 启动轮询
    startPolling();
    if (hadActive && isMobile()) focusChat();
  } catch (e) {
    if (seq !== state.openSeq) return;
    toast(e.message || '加载失败', 'error');
    if (!hadActive) {
      state.active = null;
      state.activeUser = null;
      state.messages = [];
      stopPolling();
      if (shell) shell.classList.remove('has-active');
      $('#dm-chat-head').innerHTML = '';
      $('#dm-chat-inner').classList.add('dm-chat-hidden');
      $('#dm-empty').classList.remove('dm-chat-hidden');
      renderList();
    }
  } finally {
    if (seq === state.openSeq && chat) chat.removeAttribute('aria-busy');
  }
}

function renderChatHead() {
  const other = state.activeUser || {};
  const username = other.username || state.active || '';
  const safeName = escapeHtml(username);
  const profileUrl = `user.html?u=${encodeURIComponent(username)}`;
  $('#dm-chat-head').innerHTML = `
    <button type="button" class="dm-head-back" aria-label="返回会话列表">${BACK_ICON}</button>
    ${userAvatarLink(other.username ? other : { id: other.id, username }, '', { asSpan: true })}
    <div class="dm-head-info">
      <div class="dm-head-row">
        <span class="dm-head-name"><a href="${profileUrl}">${safeName}</a></span>
        <span class="dm-head-role ${isStaffRole(other.role) ? 'is-staff' : ''}">${roleLabel(other.role)}</span>
      </div>
      <div class="dm-head-sub">私信内容仅双方可见</div>
    </div>
    <a class="dm-head-link" href="${profileUrl}" aria-label="查看 ${safeName} 的主页">${icon('user', 14)}<span>主页</span></a>`;
  $('#dm-chat-head .dm-head-back')?.addEventListener('click', focusConvList);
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

/* ============= 输入计数 ============= */

function updateCount() {
  const len = $('#dm-input').value.length;
  const el = $('#dm-count');
  el.textContent = `${len} / 500`;
  el.classList.toggle('is-near', len > 450);
}

/* ============= 绑定事件 ============= */

$('#dm-input').addEventListener('input', updateCount);
$('#dm-input').addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); sendMessage(); }
});
$('#dm-send').addEventListener('click', sendMessage);

searchInput.addEventListener('input', onSearchInput);
searchInput.addEventListener('compositionstart', () => { composing = true; });
searchInput.addEventListener('compositionend', () => {
  composing = false;
  onSearchInput();
});
searchInput.addEventListener('keydown', (e) => {
  if (e.isComposing || composing) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!state.query) return;
    const items = selectableItems();
    if (!items.length) return;
    e.preventDefault();
    const cur = items.findIndex((b) => b.classList.contains('is-hl'));
    let next;
    if (e.key === 'ArrowDown') next = cur < 0 ? 0 : (cur + 1) % items.length;
    else next = cur <= 0 ? items.length - 1 : cur - 1;
    setHighlight(next);
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    trySearchSubmit();
    return;
  }
  if (e.key === 'Escape') {
    if (searchInput.value) {
      e.preventDefault();
      resetSearch({ focus: true });
    } else {
      searchInput.blur();
    }
  }
});

$('#dm-search-clear').addEventListener('click', () => resetSearch({ focus: true }));

$('#dm-conv-list').addEventListener('click', (e) => {
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return;
  if (target.closest('.dm-search-retry')) { retrySearch(); return; }
  if (target.closest('.dm-search-reset')) { resetSearch({ focus: true }); return; }
  if (target.closest('.dm-list-retry')) { loadConversations(); return; }
  const item = target.closest('.dm-conv-item, .dm-user-item');
  if (item) chooseItem(item);
});

$('#dm-conv-list').addEventListener('pointerover', (e) => {
  if (!state.query) return;
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return;
  const item = target.closest('.dm-conv-item, .dm-user-item');
  if (!item || item.classList.contains('is-hl')) return;
  const items = selectableItems();
  const idx = items.indexOf(item);
  if (idx >= 0) setHighlight(idx, { scroll: false, silent: true });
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

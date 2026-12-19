import { get, post, del, escapeHtml, timeAgo, toast } from './api.js?v=61685e33';
import { initLayout, icon, userAvatarLink, orgAvatarLink, orgAvatarHtml, avatarHtml, pagination, confirmDialog, refreshNavUnread } from './ui.js?v=61685e33';
import { openReportDialog } from './report.js?v=61685e33';
import { loadStickers, renderStickerText, attachStickerPicker } from './stickers.js?v=61685e33';
import { compressImage } from './image-compress.js?v=61685e33';
import { bindImageViewer } from './image-viewer.js?v=61685e33';

bindImageViewer();
const $ = (s) => document.querySelector(s);
const me = await initLayout('');
if (!me) location.replace('login.html?next=' + encodeURIComponent('/dm.html'));
await loadStickers();

const SEARCH_DEBOUNCE = 200;
const SEARCH_CACHE_MAX = 30;

const state = {
  identities: [],         // 个人身份 + 可管理的组织身份（来自 /api/dm/accounts）
  identity: null,         // 当前私信身份（个人或组织）
  conversations: [],
  active: null,           // 当前对话账号 ref（用户=用户名，组织=org:slug）
  activeUser: null,       // 对方账号对象
  messages: [],
  hasMoreOlder: false,    // 是否还有更早的历史消息
  loadingOlder: false,    // 正在加载更早消息
  blocked: false,         // 当前身份是否已拉黑对方
  blockedByOther: false,  // 对方是否已拉黑当前身份
  uploadingImage: false,  // 正在上传并发送图片
  pollTimer: null,
  openSeq: 0,             // 切换会话时的请求序号，丢弃过期响应
  query: '',              // 规范化后的搜索词
  search: {
    timer: null,
    seq: 0,               // 搜索请求序号：输入变化后丢弃过期响应
    loading: false,
    done: false,
    error: '',
    items: [],            // 远端搜索到的账号（个人 + 组织混排）
    cache: new Map(),     // 小写 query -> 账号数组
    hlKey: '',            // 当前键盘高亮的账号 key
  },
};

const searchInput = $('#dm-new-input');
let composing = false;

/* ============= 账号展示辅助（个人 / 组织统一） ============= */

const BACK_ICON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';

const HEAD_SKELETON = `<span class="skeleton dm-skel-avatar"></span>
  <div class="dm-head-info">
    <div class="skeleton" style="height:15px;width:120px"></div>
    <div class="skeleton" style="height:11px;width:78px;margin-top:6px"></div>
  </div>`;
const MSG_SKELETON = `<div class="skeleton dm-skel-bubble" style="width:42%"></div>
  <div class="skeleton dm-skel-bubble dm-skel-mine" style="width:52%"></div>
  <div class="skeleton dm-skel-bubble" style="width:46%"></div>`;

const lower = (s) => String(s || '').toLowerCase();
const isOrgAccount = (a) => !!(a && a.type === 'org');
const accountName = (a) => (a ? String(a.name || a.username || a.slug || '') : '');
const accountRef = (a) => (a ? String(a.ref || (isOrgAccount(a) ? 'org:' + (a.slug || '') : (a.username || ''))) : '');
const accountKeyOf = (a) => (a ? String(a.key || (isOrgAccount(a) ? 'o:' + a.id : 'u:' + a.id)) : '');
const accountUrl = (a) => {
  if (a && a.url) return String(a.url);
  return isOrgAccount(a)
    ? 'org.html?o=' + encodeURIComponent(a?.slug || '')
    : 'user.html?u=' + encodeURIComponent(a?.username || '');
};

function identityAccount() {
  if (state.identity) return state.identity;
  return { type: 'user', id: me.id, key: 'u:' + me.id, username: me.username, name: me.username, avatar: me.avatar, role: me.role, as: '' };
}
const identityKey = () => accountKeyOf(identityAccount());
const identityAs = () => (state.identity && state.identity.as) || '';

function accountAvatarLink(a, { asSpan = true } = {}) {
  if (!a) return '';
  if (isOrgAccount(a)) {
    return orgAvatarLink({ slug: a.slug, name: a.name || a.slug, avatar: a.avatar, color: a.color }, '', { asSpan });
  }
  return userAvatarLink({ id: a.id, username: a.username || a.name || '', avatar: a.avatar, role: a.role }, '', { asSpan });
}

/** 给 API 自动带上当前身份（个人身份不带 as，保持旧接口兼容） */
function withAs(path) {
  const as = identityAs();
  if (!as) return path;
  return path + (path.includes('?') ? '&' : '?') + 'as=' + encodeURIComponent(as);
}
function withAsBody(obj) {
  const as = identityAs();
  return as ? { ...obj, as } : obj;
}

const prefersReducedMotion = () =>
  !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const isMobile = () =>
  !!(window.matchMedia && window.matchMedia('(max-width: 760px)').matches);

function normalizeQuery(raw) {
  let q = String(raw || '').trim().replace(/^@+/, '').trim();
  // 允许直接粘贴 org:slug 形式的组织引用
  if (/^org:/i.test(q)) q = q.slice(4).trim();
  return q;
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

/** 连续同一发送账号 10 分钟内的消息合并成一组，共用头像与时间 */
function sameRun(a, b) {
  if (!a || !b) return false;
  if (senderKeyOf(a) !== senderKeyOf(b)) return false;
  const ta = parseTime(a.createdAt);
  const tb = parseTime(b.createdAt);
  if (!ta || !tb) return false;
  return Math.abs(ta.getTime() - tb.getTime()) < 10 * 60 * 1000;
}

function senderKeyOf(m) {
  if (m && m.senderKey) return String(m.senderKey);
  const type = (m && m.senderType) === 'org' ? 'o:' : 'u:';
  return type + Number(m?.senderId || 0);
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

/* ============= 身份切换（个人 / 可管理的组织） ============= */

async function loadIdentities() {
  let items = [];
  try {
    const d = await get('/api/dm/accounts');
    items = Array.isArray(d.items) ? d.items : [];
  } catch (e) {
    toast(e.message || '私信身份加载失败', 'error');
  }
  if (!items.length) {
    items = [{
      type: 'user', as: '', key: 'u:' + me.id, id: me.id, ref: me.username,
      username: me.username, name: me.username, avatar: me.avatar, role: me.role,
      bio: me.bio || '', url: 'user.html?u=' + encodeURIComponent(me.username), unread: 0, identity: '个人',
    }];
  }
  state.identities = items;

  const wantRaw = (new URLSearchParams(location.search).get('as') || '').trim();
  const wantLower = lower(wantRaw);
  let pick = null;
  if (wantLower.startsWith('org:')) {
    pick = items.find((it) => lower(it.as || '') === wantLower) || null;
    if (!pick) toast('无权以该组织身份查看私信，已切回个人身份', 'error');
  }
  if (!pick) pick = items.find((it) => !it.as) || items[0];
  state.identity = pick;

  // URL 里 as 无效时清理掉，避免刷新反复提示
  if (wantRaw && lower(pick.as || '') !== wantLower) {
    const url = new URL(location.href);
    url.searchParams.delete('as');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
  renderIdentitySwitcher();
  return pick;
}

function identityOptionLabel(it) {
  const base = it.as
    ? `${it.identity || '组织'} · ${it.name}`
    : `${it.identity || '个人'} · @${it.username || it.name}`;
  const n = Number(it.unread || 0);
  return n > 0 ? `${base} (${n > 99 ? '99+' : n})` : base;
}

function renderIdentitySwitcher() {
  const box = $('#dm-identity');
  const sel = $('#dm-identity-select');
  const ava = $('#dm-identity-ava');
  if (!box || !sel) return;
  const cur = state.identity || state.identities[0];
  const multi = state.identities.length > 1;
  box.hidden = !multi;
  if (!multi) {
    sel.innerHTML = '';
    if (ava) ava.innerHTML = '';
    return;
  }
  sel.innerHTML = state.identities.map((it) => (
    `<option value="${escapeHtml(it.as || '')}" ${lower(it.as || '') === lower(cur?.as || '') ? 'selected' : ''}>${escapeHtml(identityOptionLabel(it))}</option>`
  )).join('');
  sel.value = (cur && cur.as) || '';
  if (ava) {
    ava.innerHTML = cur
      ? (isOrgAccount(cur) ? orgAvatarHtml(cur, 'sm') : avatarHtml({ ...cur, username: cur.username || cur.name }, 'sm'))
      : '';
  }
  const n = Number(cur?.unread || 0);
  sel.setAttribute('aria-label', n > 0
    ? `切换私信身份，当前 ${identityOptionLabel(cur)}，${n} 条未读`
    : `切换私信身份，当前 ${identityOptionLabel(cur)}`);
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

/** 把账号名/用户名/slug 里命中的关键词用 <mark> 标出来（先转义再拼，避免 XSS） */
function highlightName(name, q) {
  const src = String(name || '');
  if (!q) return escapeHtml(src);
  const i = lower(src).indexOf(lower(q));
  if (i < 0) return escapeHtml(src);
  return escapeHtml(src.slice(0, i))
    + '<mark class="dm-hl">' + escapeHtml(src.slice(i, i + q.length)) + '</mark>'
    + escapeHtml(src.slice(i + q.length));
}

/** 参与匹配的账号标识：用户=用户名；组织=slug + 名称 */
function accountHandles(a) {
  if (!a) return [];
  const raw = isOrgAccount(a)
    ? [a.slug, a.name]
    : [a.username, a.name && a.name !== a.username ? a.name : ''];
  return raw.filter(Boolean).map(lower);
}

function accountMatches(a, qLower) {
  return accountHandles(a).some((h) => h.includes(qLower));
}

function accountRank(a, qLower) {
  const hs = accountHandles(a);
  if (hs.includes(qLower)) return 0;
  return hs.some((h) => h.startsWith(qLower)) ? 1 : 2;
}

function controlledOrgForQuery(q) {
  const ql = lower(q);
  return state.identities.find((it) => it.as && (lower(it.slug) === ql || lower(it.name) === ql)) || null;
}

/* ============= 会话列表 / 搜索结果 ============= */

/** 当前展示用会话：尚未发过消息的新会话也临时占一行，方便看到选中态 */
function displayConversations() {
  const list = state.conversations.slice();
  if (state.active && state.activeUser && !list.some((c) => accountKeyOf(c.other) === accountKeyOf(state.activeUser))) {
    list.unshift({ other: state.activeUser, lastMsg: null, unread: 0, virtual: true });
  }
  return list;
}

function convEmptyHtml() {
  return `<div class="dm-list-empty">
    <span class="dm-list-empty-ico" aria-hidden="true">${icon('chat', 20)}</span>
    <strong>还没有会话</strong>
    <span>在上方搜索用户名或组织，点击结果或按回车即可发起对话</span>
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
    <span>请检查用户名或组织标识拼写，或尝试更短的关键词（支持部分匹配）。</span>
    <button type="button" class="btn btn-ghost btn-sm dm-search-reset">清除搜索</button>
  </div>`;
}

function selfHintHtml() {
  return `<div class="dm-search-empty">
    <span class="dm-search-empty-ico" aria-hidden="true">${icon('user', 20)}</span>
    <strong>这是你自己的账号</strong>
    <span>不能给自己发私信，换一个用户名或组织试试。</span>
    <button type="button" class="btn btn-ghost btn-sm dm-search-reset">清除搜索</button>
  </div>`;
}

function managedOrgHintHtml(it) {
  return `<div class="dm-search-empty">
    <span class="dm-search-empty-ico" aria-hidden="true">${icon('users', 20)}</span>
    <strong>这是你管理的组织账号</strong>
    <span>切换到「${escapeHtml(it.name)}」组织身份即可查看它的私信，无需给自己发消息。</span>
    <button type="button" class="btn btn-ghost btn-sm dm-search-reset">清除搜索</button>
  </div>`;
}

function searchErrorHtml(msg) {
  return `<div class="dm-search-error">
    <strong>账号搜索暂时不可用</strong>
    <span>${escapeHtml(msg || '网络异常，请稍后重试')}</span>
    <button type="button" class="btn btn-ghost btn-sm dm-search-retry">重试</button>
  </div>`;
}

function convItemHtml(c, q = '') {
  const other = c.other || {};
  const last = c.lastMsg || {};
  const isVirtual = !!c.virtual;
  const org = isOrgAccount(other);
  const name = accountName(other);
  const lastStatus = last.status || 'visible';
  const previewRaw = lastStatus === 'recalled'
    ? '消息已撤回'
    : lastStatus === 'hidden'
      ? '该消息因违规已被隐藏'
      : (last.msgType === 'image' ? '[图片]' : (last.content || '').replace(/\[sticker:[a-z0-9][a-z0-9_-]{0,39}\]/gi, '[表情]'));
  const preview = escapeHtml(previewRaw);
  const mine = !isVirtual && last.senderKey ? last.senderKey === identityKey() : false;
  const unread = Number(c.unread || 0);
  const active = lower(accountRef(other)) === lower(state.active || '');
  const time = !isVirtual && last.createdAt ? timeAgo(last.createdAt) : '';
  const previewHtml = isVirtual
    ? '新会话 · 发送第一条消息后开始记录'
    : `${mine ? '你：' : ''}${preview || '（暂无消息）'}`;
  const ref = accountRef(other);
  return `<button type="button" class="dm-conv-item ${active ? 'active' : ''} ${unread > 0 ? 'has-unread' : ''} ${isVirtual ? 'dm-conv-new' : ''}" data-user="${escapeHtml(ref)}" data-ref="${escapeHtml(ref)}" data-key="${escapeHtml(accountKeyOf(other))}" data-type="${org ? 'org' : 'user'}" ${org ? `data-slug="${escapeHtml(other.slug || '')}" data-name="${escapeHtml(name)}"` : `data-username="${escapeHtml(other.username || '')}"`} aria-current="${active ? 'true' : 'false'}">
    ${accountAvatarLink(other, { asSpan: true })}
    <span class="dm-conv-body">
      <span class="dm-conv-top">
        <span class="dm-conv-name">${highlightName(name, q)}</span>
        ${org ? '<span class="dm-conv-org">组织</span>' : ''}
        ${time ? `<span class="dm-conv-time">${escapeHtml(time)}</span>` : ''}
      </span>
      <span class="dm-conv-bottom">
        <span class="dm-conv-preview">${previewHtml}</span>
        <span class="dm-conv-unread" aria-label="${unread} 条未读">${unread > 0 ? (unread > 99 ? '99+' : unread) : ''}</span>
      </span>
    </span>
  </button>`;
}

function accountItemHtml(a, q = '') {
  const org = isOrgAccount(a);
  const name = accountName(a);
  const ref = accountRef(a);
  const role = org ? '' : (a.role || 'user');
  const tag = org
    ? `<span class="dm-head-role is-org">${escapeHtml(a.kindLabel || '组织')}</span>`
    : `<span class="dm-head-role ${isStaffRole(role) ? 'is-staff' : ''}">${roleLabel(role)}</span>`;
  const sub = org
    ? `@${highlightName(a.slug || '', q)}${a.bio ? ` · ${escapeHtml(a.bio)}` : ''}`
    : escapeHtml(a.bio || '点击发起私信');
  return `<button type="button" class="dm-user-item ${org ? 'is-org-item' : ''}" data-ref="${escapeHtml(ref)}" data-user="${escapeHtml(ref)}" data-key="${escapeHtml(accountKeyOf(a))}" data-type="${org ? 'org' : 'user'}" ${org ? `data-slug="${escapeHtml(a.slug || '')}" data-name="${escapeHtml(name)}"` : `data-username="${escapeHtml(a.username || '')}"`} aria-label="给 ${escapeHtml(name)} 发私信">
    ${accountAvatarLink(a, { asSpan: true })}
    <span class="dm-user-body">
      <span class="dm-user-top">
        <span class="dm-user-name">${highlightName(name, q)}</span>
        ${tag}
      </span>
      <span class="dm-user-bio">${sub}</span>
    </span>
    <span class="dm-user-go" aria-hidden="true"><span>发私信</span>${icon('arrowRight', 12)}</span>
  </button>`;
}

function selectableItems() {
  return Array.from(document.querySelectorAll('#dm-conv-list .dm-conv-item, #dm-conv-list .dm-user-item'));
}

function itemHandles(el) {
  return [el.dataset.username, el.dataset.slug, el.dataset.name].filter(Boolean).map(lower);
}

function applyHighlight() {
  const items = selectableItems();
  items.forEach((b) => b.classList.remove('is-hl'));
  if (!items.length) { state.search.hlKey = ''; return; }
  let target = state.search.hlKey
    ? items.find((b) => (b.dataset.key || '') === state.search.hlKey)
    : null;
  if (!target && state.query) {
    const ql = lower(state.query);
    target = items.find((b) => itemHandles(b).includes(ql));
  }
  if (!target) target = items[0];
  target.classList.add('is-hl');
  state.search.hlKey = target.dataset.key || '';
}

function setHighlight(idx, { scroll = true, silent = false } = {}) {
  const items = selectableItems();
  if (!items.length) return;
  const i = Math.max(0, Math.min(items.length - 1, idx));
  items.forEach((b, j) => b.classList.toggle('is-hl', j === i));
  const el = items[i];
  state.search.hlKey = el.dataset.key || '';
  if (scroll) el.scrollIntoView({ block: 'nearest' });
  if (!silent) {
    const name = el.dataset.name || el.dataset.username || el.dataset.slug || el.dataset.ref || '';
    setStatus(`第 ${i + 1} 项，共 ${items.length} 项：${name}`);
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
    .filter((c) => accountMatches(c.other, ql))
    .sort((a, b) => accountRank(a.other, ql) - accountRank(b.other, ql));
  const convKeys = new Set(all.map((c) => accountKeyOf(c.other)));
  const remoteMatches = (state.search.done ? state.search.items : [])
    .filter((a) => !convKeys.has(accountKeyOf(a)))
    .slice()
    .sort((a, b) => accountRank(a, ql) - accountRank(b, ql));
  const total = convMatches.length + remoteMatches.length;
  if (countEl) countEl.textContent = String(total);

  const parts = [];
  if (convMatches.length) {
    parts.push(`<div class="dm-group-label"><span>已有会话</span><span>${convMatches.length}</span></div>`);
    parts.push(convMatches.map((c) => convItemHtml(c, q)).join(''));
  }
  if (state.search.loading) {
    if (convMatches.length) {
      parts.push('<div class="dm-group-label"><span>其他账号</span><span class="dm-group-status">匹配中</span></div>');
      parts.push(searchHintHtml('正在匹配更多账号…'));
    } else {
      parts.push(searchHintHtml('正在搜索账号…'));
    }
  } else if (state.search.error) {
    parts.push(searchErrorHtml(state.search.error));
  } else if (state.search.done && remoteMatches.length) {
    parts.push(`<div class="dm-group-label"><span>${convMatches.length ? '其他账号' : '匹配账号'}</span><span>${remoteMatches.length}</span></div>`);
    parts.push(remoteMatches.map((a) => accountItemHtml(a, q)).join(''));
  } else if (state.search.done && !total) {
    if (lower(q) === lower(me.username)) parts.push(selfHintHtml());
    else {
      const ownOrg = controlledOrgForQuery(q);
      parts.push(ownOrg ? managedOrgHintHtml(ownOrg) : searchEmptyHtml(q));
    }
  } else if (!state.search.done) {
    parts.push(searchHintHtml('正在搜索账号…'));
  }
  listEl.innerHTML = parts.join('');
  applyHighlight();

  if (state.search.loading) {
    setStatus(`正在搜索 ${q}`);
  } else if (state.search.error) {
    setStatus(`账号搜索失败：${state.search.error}`);
  } else if (state.search.done) {
    if (total > 0) setStatus(`找到 ${total} 个匹配结果`);
    else if (lower(q) === lower(me.username)) setStatus('这是你自己的账号，不能给自己发私信');
    else if (controlledOrgForQuery(q)) setStatus('这是你管理的组织账号，可切换组织身份查看私信');
    else setStatus('未找到匹配的账号');
  }
}

async function loadConversations() {
  try {
    const d = await get(withAs('/api/dm/conversations'));
    state.conversations = d.items || [];
    // 用当前身份的真实会话未读同步身份下拉里的未读标记（读完后即时消失）
    if (state.identity) {
      const unread = state.conversations.reduce((n, c) => n + Number(c.unread || 0), 0);
      if (Number(state.identity.unread || 0) !== unread) {
        state.identity.unread = unread;
        renderIdentitySwitcher();
      }
    }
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

async function fetchAccounts(q, seq) {
  try {
    const d = await get(withAs('/api/dm/search?q=' + encodeURIComponent(q)));
    if (seq !== state.search.seq || state.query !== q) return;
    const items = Array.isArray(d.items) ? d.items : [];
    state.search.items = items;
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
    state.search.items = [];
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
  state.search.items = [];

  if (!q) {
    renderList();
    return;
  }

  const cached = state.search.cache.get(lower(q));
  if (cached) {
    state.search.items = cached;
    state.search.done = true;
    renderList();
    return;
  }

  state.search.loading = true;
  renderList();
  const seq = state.search.seq;
  if (immediate) {
    fetchAccounts(q, seq);
  } else {
    state.search.timer = setTimeout(() => {
      state.search.timer = null;
      fetchAccounts(q, seq);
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
  state.search.items = [];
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
  state.search.items = [];
  renderList();
  fetchAccounts(q, seq);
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
  state.search.items = [];
  renderList();
  await fetchAccounts(q, seq);
}

function chooseItem(item) {
  if (!item) return;
  const ref = item.dataset.ref || item.dataset.user || '';
  if (!ref) return;
  resetSearch({ focus: false });
  openConversation(ref);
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
  const ownOrg = controlledOrgForQuery(q);
  if (ownOrg) {
    setStatus('这是你管理的组织账号，可切换组织身份查看私信');
    toast(`这是你管理的组织「${ownOrg.name}」，切换到组织身份即可查看私信`, 'info');
    return;
  }

  let items = selectableItems();
  if (!items.length && state.search.loading) {
    await ensureSearchComplete();
    items = selectableItems();
  }
  if (!items.length) {
    if (state.search.error) {
      toast('账号搜索暂时不可用，请稍后重试', 'error');
    } else {
      const msg = `未找到用户或组织「${q}」，请检查拼写`;
      setStatus(msg);
      toast(msg, 'error');
      pulseSearch();
    }
    searchInput?.focus();
    return;
  }
  const ql = lower(q);
  const exact = items.find((b) => itemHandles(b).includes(ql));
  const hl = items.find((b) => b.classList.contains('is-hl'));
  chooseItem(exact || hl || items[0]);
}

/* ============= 打开 / 加载对话 ============= */

let readSyncSeq = 0;

/** 把当前会话标为已读，等写入成功后再同步左侧未读与私信红点，避免红点读到旧值或永不隐藏 */
async function syncActiveRead() {
  const withRef = state.active;
  if (!withRef) return;
  const seq = ++readSyncSeq;
  try {
    await post('/api/dm/read', withAsBody({ with: withRef }));
  } catch (e) { /* 标已读失败不阻塞聊天 */ }
  if (seq !== readSyncSeq) return;
  await loadConversations();
  await refreshNavUnread();
}

async function openConversation(ref) {
  const targetRef = String(ref || '').trim();
  if (!targetRef) return;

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
    const d = await get(withAs('/api/dm/history?with=' + encodeURIComponent(targetRef)));
    if (seq !== state.openSeq) return;
    state.activeUser = d.other || null;
    state.active = accountRef(state.activeUser) || targetRef;
    state.messages = d.messages || [];
    state.hasMoreOlder = !!d.hasMore;
    state.blocked = !!d.blocked;
    state.blockedByOther = !!d.blockedByOther;
    state.loadingOlder = false;

    if (shell) shell.classList.add('has-active');
    $('#dm-empty').classList.add('dm-chat-hidden');
    $('#dm-chat-inner').classList.remove('dm-chat-hidden');
    renderChatHead();
    renderMessages();
    syncComposerState();
    renderList();

    // 打开后把对方发的未读全部标为已读；写入完成后同步左侧未读与私信红点
    syncActiveRead();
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
      state.hasMoreOlder = false;
      state.blocked = false;
      state.blockedByOther = false;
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
  const org = isOrgAccount(other);
  const name = accountName(other);
  const safeName = escapeHtml(name);
  const profileUrl = accountUrl(other);
  const roleTag = org
    ? `<span class="dm-head-role is-org">${escapeHtml(other.kindLabel || '组织')}</span>`
    : `<span class="dm-head-role ${isStaffRole(other.role) ? 'is-staff' : ''}">${roleLabel(other.role)}</span>`;
  const subText = org ? '组织账号 · 仅管理员可查看回复' : '私信内容仅双方可见';
  const linkIcon = org ? icon('users', 14) : icon('user', 14);
  const linkLabel = org ? `查看 ${safeName} 的组织主页` : `查看 ${safeName} 的主页`;
  $('#dm-chat-head').innerHTML = `
    <button type="button" class="dm-head-back" aria-label="返回会话列表">${BACK_ICON}</button>
    ${accountAvatarLink(other, { asSpan: true })}
    <div class="dm-head-info">
      <div class="dm-head-row">
        <span class="dm-head-name"><a href="${profileUrl}">${safeName}</a></span>
        ${roleTag}
      </div>
      <div class="dm-head-sub">${subText}</div>
    </div>
    <div class="dm-head-tools">
      <button type="button" class="dm-head-act" id="dm-report-account" title="举报该账号">${icon('alert', 14)}<span>举报</span></button>
      <button type="button" class="dm-head-act ${state.blocked ? 'is-danger' : ''}" id="dm-block-btn" title="${state.blocked ? '取消拉黑' : '拉黑'}">${icon('ban', 14)}<span>${state.blocked ? '取消拉黑' : '拉黑'}</span></button>
      <a class="dm-head-link" href="${profileUrl}" aria-label="${linkLabel}">${linkIcon}<span>主页</span></a>
    </div>`;
  $('#dm-chat-head .dm-head-back')?.addEventListener('click', focusConvList);
  $('#dm-report-account')?.addEventListener('click', () => {
    if (!state.active) return;
    openReportDialog('dm_account', 0, `账号 ${accountName(state.activeUser)}`, { targetRef: state.active });
  });
  $('#dm-block-btn')?.addEventListener('click', toggleBlock);
}

function blockBannerHtml() {
  if (!state.blocked && !state.blockedByOther) return '';
  const otherName = escapeHtml(accountName(state.activeUser) || '对方');
  if (state.blocked) {
    return `<div class="dm-block-banner">你已拉黑 ${otherName}，对方无法再给你发送私信。<button type="button" id="dm-unblock-inline">取消拉黑</button></div>`;
  }
  return `<div class="dm-block-banner is-other">对方已拉黑你，无法继续发送私信。</div>`;
}

function bindMessageEvents(host) {
  $('#dm-load-more')?.addEventListener('click', loadOlderMessages);
  $('#dm-unblock-inline')?.addEventListener('click', toggleBlock);
  host.querySelectorAll('.dm-recall-btn').forEach((b) => b.addEventListener('click', () => recallMessage(Number(b.dataset.id))));
  host.querySelectorAll('.dm-report-btn').forEach((b) => b.addEventListener('click', () => {
    openReportDialog('dm_message', Number(b.dataset.id), '私信消息');
  }));
}

function renderMessages(options = {}) {
  const host = $('#dm-messages');
  if (!state.messages.length) {
    const other = state.activeUser || {};
    const otherName = escapeHtml(accountName(other) || '对方');
    const isSelfOrg = isOrgAccount(other);
    host.innerHTML = `${blockBannerHtml()}<div class="dm-msg-empty">
      <span class="dm-msg-empty-ico" aria-hidden="true">${icon('chat', 22)}</span>
      <b>还没有消息</b>
      <span>在下方输入内容，向 ${otherName} 打个招呼吧${isSelfOrg ? '；消息会进入组织收件箱' : ''}。</span>
    </div>`;
    bindMessageEvents(host);
    host.scrollTop = 0;
    return;
  }

  const prevHeight = host.scrollHeight;
  const prevTop = host.scrollTop;
  const myKey = identityKey();
  let lastDay = '';
  const html = [];

  if (state.hasMoreOlder) {
    html.push('<button type="button" class="dm-load-more" id="dm-load-more">加载更早消息</button>');
  }
  const banner = blockBannerHtml();
  if (banner) html.push(banner);

  state.messages.forEach((m, i) => {
    const mine = senderKeyOf(m) === myKey;
    const prev = state.messages[i - 1];
    const next = state.messages[i + 1];
    const grouped = sameRun(prev, m);
    const showAvatar = !grouped;
    const showTime = !sameRun(m, next);
    const avatarAcc = mine
      ? identityAccount()
      : (state.activeUser || { type: m.senderType === 'org' ? 'org' : 'user', id: m.senderId, name: m.senderRef });
    const rawTime = String(m.createdAt || '');
    const status = m.status || 'visible';

    const day = dayLabel(m.createdAt);
    if (day && day !== lastDay) {
      html.push(`<div class="dm-day" role="separator">${escapeHtml(day)}</div>`);
      lastDay = day;
    }

    let bubbleHtml = '';
    if (status === 'recalled') {
      bubbleHtml = '<div class="dm-msg-bubble dm-msg-system">消息已撤回</div>';
    } else if (status === 'hidden') {
      bubbleHtml = '<div class="dm-msg-bubble dm-msg-system">该消息因违规已被隐藏</div>';
    } else if (m.msgType === 'image' && m.imageUrl) {
      bubbleHtml = `<div class="dm-msg-bubble dm-msg-image"><a href="${escapeHtml(m.imageUrl)}" target="_blank" rel="noopener" data-iv><img src="${escapeHtml(m.imageUrl)}" alt="图片消息" loading="lazy" decoding="async"></a></div>`;
    } else {
      bubbleHtml = `<div class="dm-msg-bubble">${renderStickerText(m.content || '')}</div>`;
    }

    const metaBits = [];
    if (showTime) {
      metaBits.push(`<time class="dm-msg-time" datetime="${escapeHtml(rawTime.replace(' ', 'T'))}">${escapeHtml(timeAgo(m.createdAt))}</time>`);
    }
    if (status === 'visible') {
      if (mine && m.recallable) {
        metaBits.push(`<button type="button" class="dm-msg-act dm-recall-btn" data-id="${m.id}">撤回</button>`);
      }
      if (!mine) {
        metaBits.push(`<button type="button" class="dm-msg-act dm-report-btn" data-id="${m.id}">举报</button>`);
      }
    }

    html.push(`<div class="dm-msg ${mine ? 'mine' : ''} ${grouped ? 'grouped' : ''}">
      <span class="dm-msg-avatar">${showAvatar ? accountAvatarLink(avatarAcc, { asSpan: true }) : ''}</span>
      <div class="dm-msg-body">
        ${bubbleHtml}
        ${metaBits.length ? `<div class="dm-msg-meta">${metaBits.join('')}</div>` : ''}
      </div>
    </div>`);
  });
  host.innerHTML = html.join('');
  bindMessageEvents(host);
  if (options.keepScroll) host.scrollTop = prevTop + (host.scrollHeight - prevHeight);
  else host.scrollTop = host.scrollHeight;
}

/* ============= 发送 / 撤回 / 拉黑 / 图片 ============= */

function syncComposerState() {
  if (!state.active) return;
  const input = $('#dm-input');
  const btn = $('#dm-send');
  const imgBtn = $('#dm-img-btn');
  const stickerBtn = $('#dm-sticker-btn');
  if (!input || !btn) return;
  const canSend = !state.blocked && !state.blockedByOther;
  input.disabled = !canSend;
  btn.disabled = !canSend || state.uploadingImage;
  if (imgBtn) {
    imgBtn.disabled = !canSend || state.uploadingImage;
    imgBtn.classList.toggle('is-loading', state.uploadingImage);
  }
  if (stickerBtn) stickerBtn.disabled = !canSend || state.uploadingImage;
  input.placeholder = canSend
    ? '输入消息…'
    : (state.blocked ? '你已拉黑对方，取消拉黑后才能继续发送消息' : '对方已拉黑你，无法发送消息');
}

/* ============= 私信正文加密（站点公钥，Web Crypto） =============
   发送前用站点公钥（RSA-OAEP SHA-1，与 PHP openssl 的 OAEP 默认值一致）包裹随机 AES-256 密钥，
   正文用 AES-256-GCM 加密，输出 enc:v1: 密文；服务端解密校验后重新加密入库。
   非安全上下文或加密失败时回退明文，由服务端加密后入库（数据库同样只存密文）。 */
const DM_ENC_PREFIX = 'enc:v1:';
let dmPubKeyPromise = null;

function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64ToBuf(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function loadDmPublicKey() {
  if (!dmPubKeyPromise) {
    dmPubKeyPromise = get('/api/dm/crypto').then((d) => {
      if (!d || !d.publicKey) throw new Error('缺少私信公钥');
      return crypto.subtle.importKey('spki', b64ToBuf(d.publicKey), { name: 'RSA-OAEP', hash: 'SHA-1' }, false, ['encrypt']);
    }).catch((e) => {
      dmPubKeyPromise = null;
      throw e;
    });
  }
  return dmPubKeyPromise;
}

async function encryptDmText(text) {
  if (!window.crypto || !window.crypto.subtle) return text;
  try {
    const pub = await loadDmPublicKey();
    const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, new TextEncoder().encode(text));
    const raw = await crypto.subtle.exportKey('raw', aes);
    const wrapped = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, pub, raw);
    const box = { k: bufToB64(wrapped), iv: bufToB64(iv), c: bufToB64(ct) };
    return DM_ENC_PREFIX + btoa(JSON.stringify(box));
  } catch (e) {
    return text;
  }
}

async function sendMessage() {
  if (!state.active) return;
  if (state.blocked || state.blockedByOther) {
    toast(state.blocked ? '你已拉黑对方，请先取消拉黑' : '对方已拉黑你，无法发送消息', 'error');
    return;
  }
  const ta = $('#dm-input');
  const text = ta.value.trim();
  if (!text) return;
  if (text.length > 500) { toast('内容不能超过 500 字', 'error'); return; }

  const btn = $('#dm-send');
  btn.disabled = true;

  try {
    const payload = await encryptDmText(ta.value);
    await post('/api/dm/send', withAsBody({ receiver: state.active, content: payload }));
    ta.value = '';
    updateCount();
    await reloadLatestMessages();
    loadConversations();
  } catch (e) {
    toast(e.message || '发送失败', 'error');
  } finally {
    syncComposerState();
    ta.focus();
  }
}

async function uploadDmImage(file) {
  // 上传前压缩：缩放长边并优先转 WebP
  file = await compressImage(file, { maxDim: 1600, quality: 0.82 }).catch(() => file);
  const sign = await post('/api/upload/sign', { filename: file.name, size: file.size, scope: 'image' });
  if (sign.driver !== 's3' || !sign.uploadUrl) throw new Error('当前存储模式暂不支持私信图片');
  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', sign.uploadUrl, true);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300)
      ? resolve()
      : reject(new Error('图片上传失败（HTTP ' + xhr.status + '）'));
    xhr.onerror = () => reject(new Error('无法连接对象存储，请检查网络或 CORS'));
    xhr.send(file);
  });
  return sign.objectKey;
}

async function sendImageMessage(file) {
  if (!state.active || !file) return;
  if (state.blocked || state.blockedByOther) { toast('当前无法发送消息', 'error'); return; }
  if (!/^image\/(png|jpeg|webp|gif|avif)$/i.test(file.type)) {
    toast('仅支持 PNG / JPG / WebP / GIF / AVIF 图片', 'error');
    return;
  }
  if (state.uploadingImage) return;
  state.uploadingImage = true;
  syncComposerState();
  try {
    const key = await uploadDmImage(file);
    await post('/api/dm/send', withAsBody({ receiver: state.active, type: 'image', image: key }));
    toast('图片已发送', 'success');
    await reloadLatestMessages();
    loadConversations();
  } catch (e) {
    toast(e.message || '图片发送失败', 'error');
  } finally {
    state.uploadingImage = false;
    syncComposerState();
    const input = $('#dm-img-input');
    if (input) input.value = '';
  }
}

async function recallMessage(id) {
  if (!id) return;
  try {
    await post('/api/dm/recall', withAsBody({ id }));
    const m = state.messages.find((x) => Number(x.id) === Number(id));
    if (m) {
      m.status = 'recalled';
      m.content = '';
      m.imageUrl = '';
      m.recallable = false;
    }
    renderMessages();
    loadConversations();
    toast('消息已撤回', 'success');
  } catch (e) {
    toast(e.message || '撤回失败', 'error');
  }
}

async function toggleBlock() {
  if (!state.active) return;
  const otherName = accountName(state.activeUser) || '对方';
  if (state.blocked) {
    try {
      await post('/api/dm/unblock', withAsBody({ with: state.active }));
      state.blocked = false;
      toast('已取消拉黑', 'success');
      renderChatHead();
      renderMessages();
      syncComposerState();
      loadConversations();
    } catch (e) { toast(e.message || '操作失败', 'error'); }
    return;
  }
  const ok = await confirmDialog({
    title: `拉黑 ${otherName}`,
    message: '拉黑后对方将无法再给你发送私信，你可以随时取消拉黑。',
    confirmText: '确认拉黑',
    danger: true,
  });
  if (!ok) return;
  try {
    await post('/api/dm/block', withAsBody({ with: state.active }));
    state.blocked = true;
    toast('已拉黑对方', 'success');
    renderChatHead();
    renderMessages();
    syncComposerState();
    loadConversations();
  } catch (e) { toast(e.message || '操作失败', 'error'); }
}

async function fetchLatestMessages() {
  const d = await get(withAs('/api/dm/history?with=' + encodeURIComponent(state.active)));
  return {
    list: d.messages || [],
    hasMore: !!d.hasMore,
    blocked: !!d.blocked,
    blockedByOther: !!d.blockedByOther,
  };
}

/** 合并最新一页与已加载的更早消息：保留早于最新页首条的历史，其余以最新数据为准 */
function mergeLatest(existing, latest) {
  if (!latest.length) return [];
  const minLatest = Number(latest[0].id || 0);
  const older = existing.filter((m) => Number(m.id || 0) < minLatest);
  const map = new Map();
  older.forEach((m) => map.set(m.id, m));
  latest.forEach((m) => map.set(m.id, m));
  return Array.from(map.values()).sort((a, b) => Number(a.id) - Number(b.id));
}

async function reloadLatestMessages() {
  if (!state.active) return;
  const activeAtRequest = state.active;
  const info = await fetchLatestMessages();
  if (state.active !== activeAtRequest) return;
  const oldBlocked = state.blocked;
  const oldBlockedByOther = state.blockedByOther;
  state.messages = mergeLatest(state.messages, info.list);
  if (!info.list.length) state.hasMoreOlder = false;
  state.blocked = info.blocked;
  state.blockedByOther = info.blockedByOther;
  if (oldBlocked !== state.blocked || oldBlockedByOther !== state.blockedByOther) {
    renderChatHead();
    syncComposerState();
  }
  renderMessages();
}

async function loadOlderMessages() {
  if (!state.active || state.loadingOlder || !state.messages.length) return;
  const firstId = Number(state.messages[0].id || 0);
  if (!firstId) return;
  const activeAtRequest = state.active;
  state.loadingOlder = true;
  const btn = $('#dm-load-more');
  if (btn) { btn.disabled = true; btn.textContent = '加载中…'; }
  try {
    const d = await get(withAs('/api/dm/history?with=' + encodeURIComponent(state.active) + '&before=' + firstId));
    if (state.active !== activeAtRequest) return;
    const older = (d.messages || []).filter((m) => !state.messages.some((x) => Number(x.id) === Number(m.id)));
    state.messages = older.concat(state.messages);
    state.hasMoreOlder = !!d.hasMore;
    state.loadingOlder = false;
    renderMessages({ keepScroll: true });
    syncComposerState();
  } catch (e) {
    state.loadingOlder = false;
    toast(e.message || '加载失败', 'error');
    if (btn) { btn.disabled = false; btn.textContent = '加载更早消息'; }
  }
}

/* ============= 轮询 ============= */

function startPolling() {
  stopPolling();
  state.pollTimer = setInterval(async () => {
    if (!state.active) return;
    const activeAtRequest = state.active;
    try {
      const info = await fetchLatestMessages();
      if (state.active !== activeAtRequest) return;
      const oldBlocked = state.blocked;
      const oldBlockedByOther = state.blockedByOther;
      const merged = mergeLatest(state.messages, info.list);
      let changed = merged.length !== state.messages.length;
      if (!changed) {
        for (let i = 0; i < merged.length; i++) {
          const a = merged[i];
          const b = state.messages[i];
          if (!b || a.id !== b.id || (a.status || 'visible') !== (b.status || 'visible') ||
              (a.content || '') !== (b.content || '') || (a.imageUrl || '') !== (b.imageUrl || '')) {
            changed = true;
            break;
          }
        }
      }
      const blockChanged = oldBlocked !== info.blocked || oldBlockedByOther !== info.blockedByOther;
      let needRead = false;
      if (changed || blockChanged) {
        state.messages = merged;
        if (!info.list.length) state.hasMoreOlder = false;
        state.blocked = info.blocked;
        state.blockedByOther = info.blockedByOther;
        if (blockChanged) {
          renderChatHead();
          syncComposerState();
        }
        renderMessages();
        if (info.list.length) needRead = true;
      }
      if (needRead && state.active === activeAtRequest) {
        try {
          await post('/api/dm/read', withAsBody({ with: state.active }));
        } catch (e) { /* 静默 */ }
      }
      await loadConversations();
      await refreshNavUnread();
    } catch (e) { /* 静默 */ }
  }, 15000);
}

function stopPolling() {
  if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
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
$('#dm-img-btn')?.addEventListener('click', () => $('#dm-img-input')?.click());
attachStickerPicker({ input: $('#dm-input'), button: $('#dm-sticker-btn') });
$('#dm-img-input')?.addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  if (f) sendImageMessage(f);
});

const identitySelect = $('#dm-identity-select');
identitySelect?.addEventListener('change', () => {
  const v = identitySelect.value;
  location.href = 'dm.html' + (v ? '?as=' + encodeURIComponent(v) : '');
});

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
await loadIdentities();
await loadConversations();
// URL ?with=username / ?with=org:slug 自动打开
const withRef = new URLSearchParams(location.search).get('with');
if (withRef) openConversation(withRef);

// 页面不可见时暂停轮询，节省请求
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopPolling();
  else if (state.active) startPolling();
});

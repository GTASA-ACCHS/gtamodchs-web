import { get, post, qs, escapeHtml, timeAgo, toast } from './api.js?v=613aa967';
import { initLayout, pagination, icon, userAvatarLink, siteName, refreshNavUnread } from './ui.js?v=613aa967';
import { loadStickers, renderStickerText } from './stickers.js?v=613aa967';

const $ = (s) => document.querySelector(s);
const me = await initLayout('');
if (!me) location.replace('login.html?next=' + encodeURIComponent('/messages.html'));

/* 每个箱子在消息行上的动词；老数据没有 actor 时直接用 title，不硬凑主谓 */
const ACTION = {
  reply: '回复了你',
  mention: '@ 了你',
  like: '赞了你',
  follow: '关注了你',
  system: '通知',
};
const ROW_ICON = {
  reply: 'chat', mention: 'at', like: 'heart', follow: 'userPlus', system: 'info', all: 'bell',
};

const state = {
  box: ['all', 'reply', 'mention', 'like', 'follow', 'system'].includes(qs('box')) ? qs('box') : 'all',
  unreadOnly: qs('unread') === '1',
  page: 1,
  items: [],
  unread: {},
};

/* ---------- 侧栏 ---------- */
function renderNav(boxes) {
  $('#msg-nav').innerHTML = boxes.map((b) => {
    const n = Number(state.unread[b.key] || 0);
    return `<button type="button" class="msg-nav-item ${b.key === state.box ? 'active' : ''}"
              data-box="${b.key}" aria-current="${b.key === state.box ? 'page' : 'false'}">
        <span class="msg-nav-ico">${icon(b.icon || ROW_ICON[b.key] || 'bell', 17)}</span>
        <span class="msg-nav-label">${escapeHtml(b.label)}</span>
        <span class="msg-nav-count ${n > 0 ? '' : 'zero'}" aria-label="${n} 条未读">${n > 99 ? '99+' : n}</span>
      </button>`;
  }).join('');
}

function applyUnread(counts) {
  if (!counts) return;
  state.unread = counts;
  const total = Number(counts.all || 0);
  $('#msg-desc').textContent = total
    ? `共 ${total} 条未读消息，点开后自动标为已读`
    : '所有消息都已读，清爽了';

  document.querySelectorAll('.msg-nav-item').forEach((b) => {
    const n = Number(counts[b.dataset.box] || 0);
    const badge = b.querySelector('.msg-nav-count');
    if (!badge) return;
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.classList.toggle('zero', n === 0);
    badge.setAttribute('aria-label', `${n} 条未读`);
  });
}

/* ---------- 日期分组 ---------- */
function dayLabel(value) {
  const d = new Date(String(value).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const yest = new Date(today); yest.setDate(today.getDate() - 1);
  if (d >= today) return '今天';
  if (d >= yest) return '昨天';
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

function rowHtml(n) {
  const withActor = !!n.actor && n.box !== 'system';
  const actorName = withActor ? String(n.actor.username || '') : '';
  const who = withActor ? escapeHtml(actorName) : escapeHtml(n.title);
  const action = withActor ? escapeHtml(ACTION[n.box] || '') : '';
  const avatar = withActor
    ? userAvatarLink(n.actor, '', { asSpan: true })
    : `<span class="msg-avatar-ico ${escapeHtml(n.box)}">${icon(ROW_ICON[n.box] || 'bell', 18)}</span>`;

  // 有触发者时，title 当作"对象描述"放第二行；没有时用正文补上，不重复同一个词
  let subtitle = withActor ? String(n.title || '') : String(n.content || n.title || '');
  if (withActor && subtitle) {
    // 兼容历史通知：标题里带了触发者用户名（如「xx 在内容里 @ 了你」），去掉重复的称呼
    if (actorName && subtitle.startsWith(actorName)) {
      subtitle = subtitle.slice(actorName.length).replace(/^\s+/, '');
    }
    // 与动作完全重复（如「关注了你」）就不再重复显示
    if (subtitle === (ACTION[n.box] || '')) subtitle = '';
  }

  let quote = withActor && n.content && n.content !== n.title ? String(n.content) : '';
  if (quote && actorName && quote.startsWith(actorName)) {
    const rest = quote.slice(actorName.length).trim();
    if (/^[：:]/.test(rest)) {
      quote = rest.replace(/^[：:]\s*/, '');
    } else if (/^(赞了你的回复|赞了你的帖子|赞了《)/.test(rest)) {
      // 历史「xx 赞了你的回复：内容」提取冒号后的正文
      const idx = rest.search(/[：:]/);
      if (idx >= 0) quote = rest.slice(idx + 1).trim();
    } else if (/^(回复了|评论了|在内容里)/.test(rest)) {
      quote = rest;
    }
  }
  // 正文里的 [sticker:xxx] 渲染成表情图片（renderStickerText 内部会先转义）
  const quoteHtml = quote ? renderStickerText(quote) : '';

  return `<button type="button" class="msg-row ${n.read ? '' : 'unread'}" data-id="${n.id}">
      <span class="msg-avatar">${avatar}</span>
      <span class="msg-body">
        <span class="msg-meta">
          <span class="msg-who">${who}</span>
          <span class="msg-action">${action}</span>
          <span class="msg-time">${escapeHtml(timeAgo(n.createdAt))}</span>
        </span>
        ${subtitle ? `<span class="msg-subtitle">${escapeHtml(subtitle)}</span>` : ''}
        ${quoteHtml ? `<span class="msg-quote">${quoteHtml}</span>` : ''}
      </span>
      ${n.read ? '' : '<span class="msg-unread-dot" aria-label="未读"></span>'}
    </button>`;
}

/* ---------- 列表 ---------- */
async function load() {
  try {
    const q = new URLSearchParams({
      box: state.box, page: String(state.page), pageSize: '20',
    });
    if (state.unreadOnly) q.set('unread', '1');

    await loadStickers();
    const d = await get('/api/users/me/messages?' + q.toString());
    state.items = d.items || [];
    state.unread = d.unread || {};

    const label = (d.boxes || []).find((b) => b.key === d.box)?.label || '我的消息';
    document.title = `${label} — 消息中心 — ${siteName()}`;
    $('#msg-box-title').textContent = label;
    $('#msg-box-count').textContent = `共 ${d.total} 条${state.unreadOnly ? '未读' : ''}消息`;
    applyUnread(d.unread);
    if (!state.navReady) { renderNav(d.boxes || []); state.navReady = true; }

    const list = $('#msg-list');
    if (!state.items.length) {
      list.innerHTML = `<div class="msg-empty">
        <div class="empty-ico">${icon(state.unreadOnly ? 'check' : (ROW_ICON[state.box] || 'bell'), 22)}</div>
        <b>${state.unreadOnly ? '这里没有未读消息' : '这个分类还是空的'}</b>
        <span>${state.unreadOnly ? '切到「我的消息」看看全部内容' : '有人回复、@ 你、点赞或关注时，消息会出现在这里'}</span>
      </div>`;
      $('#msg-pager').innerHTML = '';
      return;
    }

    // 按天分组，插到当天第一条消息前面
    let lastDay = '';
    list.innerHTML = state.items.map((n) => {
      const day = dayLabel(n.createdAt);
      const head = day && day !== lastDay ? `<div class="msg-day">${escapeHtml(day)}</div>` : '';
      lastDay = day;
      return head + rowHtml(n);
    }).join('');

    $('#msg-box-read').disabled = !Number(state.unread[state.box] || 0);
    pagination($('#msg-pager'), d, (p) => { state.page = p; load(); });
  } catch (e) {
    toast(e.message, 'error');
  }
}

/* ---------- 交互 ---------- */
$('#msg-nav').addEventListener('click', (e) => {
  const btn = e.target.closest('.msg-nav-item');
  if (!btn || btn.dataset.box === state.box) return;
  state.box = btn.dataset.box;
  state.page = 1;
  document.querySelectorAll('.msg-nav-item').forEach((b) => {
    const on = b.dataset.box === state.box;
    b.classList.toggle('active', on);
    b.setAttribute('aria-current', on ? 'page' : 'false');
  });
  const u = new URL(location.href);
  u.searchParams.set('box', state.box);
  history.replaceState(null, '', u);
  load();
});

// 消息行是动态替换的，事件挂在容器上
$('#msg-list').addEventListener('click', async (e) => {
  const row = e.target.closest('.msg-row');
  if (!row) return;
  const id = Number(row.dataset.id);
  const item = state.items.find((x) => x.id === id);

  if (item && !item.read) {
    row.classList.remove('unread');
    row.querySelector('.msg-unread-dot')?.remove();
    item.read = true;
    // 先等写入完成再跳转，避免页面切走把请求丢掉
    await post('/api/users/me/messages/read', { id }).then(async (d) => { applyUnread(d.unread); await refreshNavUnread(); }).catch(() => {});
  }
  if (item?.link) location.href = item.link;
});

$('#msg-unread-toggle').addEventListener('click', (e) => {
  state.unreadOnly = !state.unreadOnly;
  state.page = 1;
  e.currentTarget.setAttribute('aria-pressed', String(state.unreadOnly));
  e.currentTarget.classList.toggle('btn-primary', state.unreadOnly);
  e.currentTarget.textContent = state.unreadOnly ? '只看未读 ✓' : '只看未读';
  const u = new URL(location.href);
  if (state.unreadOnly) u.searchParams.set('unread', '1'); else u.searchParams.delete('unread');
  history.replaceState(null, '', u);
  load();
});

$('#msg-read-all').addEventListener('click', async () => {
  try {
    const d = await post('/api/users/me/messages/read', {});
    applyUnread(d.unread);
    await refreshNavUnread();
    toast('已全部标为已读', 'success');
    state.page = 1;
    load();
  } catch (e) { toast(e.message, 'error'); }
});

$('#msg-box-read').addEventListener('click', async () => {
  try {
    const d = await post('/api/users/me/messages/read', { box: state.box });
    applyUnread(d.unread);
    await refreshNavUnread();
    toast('本栏已全部标为已读', 'success');
    state.page = 1;
    load();
  } catch (e) { toast(e.message, 'error'); }
});

if (state.unreadOnly) {
  const btn = $('#msg-unread-toggle');
  btn.setAttribute('aria-pressed', 'true');
  btn.classList.add('btn-primary');
  btn.textContent = '只看未读 ✓';
}

load();

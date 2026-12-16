import { get, post, escapeHtml, timeAgo, toast } from './api.js?v=adea21b3';
import { initLayout, pagination, icon, refreshNavUnread } from './ui.js?v=adea21b3';

const $ = (s) => document.querySelector(s);
const me = await initLayout('');
if (!me) location.replace('login.html?next=' + encodeURIComponent('/notifications.html'));

let page = 1;
const ICONS = {
  like: 'heart', reply: 'chat', comment: 'write', system: 'bell', follow: 'user',
};

async function load() {
  try {
    const d = await get(`/api/users/me/notifications?page=${page}&pageSize=20`);
    $('#noti-desc').textContent = `共 ${d.total} 条消息`;
    if (!d.items.length) {
      $('#noti-list').innerHTML = `<div class="empty" style="border:none;background:none;padding:64px 20px"><div class="empty-ico">${icon('bell', 22)}</div><div class="empty-title">暂无消息</div><div>当有人点赞、回复或评论时，会出现在这里</div></div>`;
      return;
    }
    $('#noti-list').innerHTML = d.items.map((n) => `
      <div class="noti ${n.read ? '' : 'unread'}" data-id="${n.id}" style="cursor:pointer">
        <div class="noti-ico">${icon(ICONS[n.type] || 'bell', 17)}</div>
        <div style="flex:1;min-width:0">
          <div class="noti-title">${escapeHtml(n.title)}</div>
          ${n.content ? `<div class="noti-body">${escapeHtml(n.content)}</div>` : ''}
        </div>
        <span class="noti-time">${timeAgo(n.createdAt)}</span>
      </div>`).join('');

    document.querySelectorAll('.noti').forEach((el) => el.addEventListener('click', async () => {
      const id = Number(el.dataset.id);
      const item = d.items.find((x) => x.id === id);
      if (!item.read) {
        await post('/api/users/me/notifications/read', { id }).catch(() => {});
        el.classList.remove('unread');
        await refreshNavUnread();
      }
      if (item.link) location.href = item.link;
    }));

    pagination($('#noti-pager'), d, (p) => { page = p; load(); });
  } catch (e) {
    toast(e.message, 'error');
  }
}

$('#read-all').addEventListener('click', async () => {
  await post('/api/users/me/notifications/read', {}).catch(() => {});
  await refreshNavUnread();
  toast('已全部标为已读', 'success');
  load();
});

load();

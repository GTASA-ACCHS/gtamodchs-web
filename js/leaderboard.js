import { get, escapeHtml, fmtNum, toast, levelOf } from './api.js?v=7bfe993c';
import { initLayout, avatarHtml, icon } from './ui.js?v=7bfe993c';

const $ = (s) => document.querySelector(s);
await initLayout('leaderboard');

let type = 'users';

document.querySelectorAll('#lb-tabs .tab').forEach((b) => b.addEventListener('click', () => {
  type = b.dataset.type;
  document.querySelectorAll('#lb-tabs .tab').forEach((x) => x.classList.toggle('active', x === b));
  load();
}));

async function load() {
  $('#lb-content').innerHTML = `<div class="skeleton" style="height:260px"></div>`;
  try {
    const d = await get('/api/site/leaderboard?type=' + type);
    if (!d.items || !d.items.length) {
      $('#lb-content').innerHTML = `<div class="empty" style="padding:56px 20px">
        <div class="empty-ico">${icon('star', 22)}</div>
        <div class="empty-title">${type === 'users' ? '还没有上榜用户' : '还没有可排行的资源'}</div>
        <div>${type === 'users' ? '去发帖、分享资源赚取贡献值，登上榜单吧' : '发布资源并通过审核后，就会出现在这里'}</div>
        <div class="row gap-8 center mt-16"><a class="btn btn-ghost btn-sm" href="${type === 'users' ? 'forum.html' : 'creator.html?pane=publish-resource'}">${type === 'users' ? '去论坛逛逛' : '去发布资源'}</a></div>
      </div>`;
      return;
    }
    if (type === 'users') {
      const top3 = d.items.slice(0, 3);
      const rest = d.items.slice(3);
      $('#lb-content').innerHTML = `
        <div class="podium">
          ${[1, 0, 2].map((idx) => {
            const u = top3[idx];
            if (!u) return '';
            const medalColor = ['linear-gradient(135deg,#fbbf24,#f59e0b)', 'linear-gradient(135deg,#e2e8f0,#94a3b8)', 'linear-gradient(135deg,#f59e0b,#b45309)'][idx];
            const h = idx === 0 ? 150 : idx === 1 ? 122 : 104;
            return `<a class="podium-item ${idx === 0 ? 'first' : ''}" href="user.html?u=${encodeURIComponent(u.username)}">
              <div class="podium-avatar">${avatarHtml(u, idx === 0 ? 'xl' : 'lg')}</div>
              <div class="podium-rank" style="background:${medalColor}">${idx + 1}</div>
              <div style="font-weight:650;font-size:13.5px;margin-top:8px">${escapeHtml(u.username)}</div>
              <div class="text-3" style="font-size:11px;margin-bottom:2px">${fmtNum(u.points)} 积分</div>
              <div class="podium-block" style="height:${h}px">
                <div style="font-size:22px;font-weight:800;color:rgba(255,255,255,.5)">${idx + 1}</div>
              </div>
            </a>`;
          }).join('')}
        </div>
        <div class="table-wrap mt-24">
          <table class="table">
            <thead><tr><th style="width:60px">排名</th><th>用户</th><th>等级</th><th>资源</th><th>主题</th><th>回复</th><th>积分</th></tr></thead>
            <tbody>${rest.map((u, i) => `<tr>
              <td class="mono text-3">#${i + 4}</td>
              <td><a class="row gap-8" href="user.html?u=${encodeURIComponent(u.username)}">${avatarHtml(u, 'sm')}<span style="font-weight:560">${escapeHtml(u.username)}</span></a></td>
              <td><span class="tag" style="font-size:10px;color:${levelOf(u.points).color}">Lv${levelOf(u.points).lv} ${levelOf(u.points).name}</span></td>
              <td class="mono">${u.resource_count ?? u.resourceCount ?? 0}</td>
              <td class="mono">${u.topic_count ?? u.topicCount ?? 0}</td>
              <td class="mono">${u.reply_count ?? u.replyCount ?? 0}</td>
              <td class="mono" style="color:#fcd34d">${fmtNum(u.points)}</td>
            </tr>`).join('')}</tbody>
          </table>
        </div>`;
    } else {
      $('#lb-content').innerHTML = `<div class="table-wrap">
        <table class="table">
          <thead><tr><th style="width:56px">排名</th><th>资源</th><th>作者</th><th>下载</th><th>浏览</th><th>点赞</th></tr></thead>
          <tbody>${d.items.map((r, i) => `<tr>
            <td class="mono ${i < 3 ? 'text-2' : 'text-3'}" style="font-weight:700">#${i + 1}</td>
            <td><a href="resource.html?id=${r.id}" style="font-weight:560">${r.cat_icon} ${escapeHtml(r.title)}</a></td>
            <td class="text-3">${escapeHtml(r.username)}</td>
            <td class="mono" style="color:#c4b5fd">${fmtNum(r.download_count)}</td>
            <td class="mono text-3">${fmtNum(r.view_count)}</td>
            <td class="mono text-3">${fmtNum(r.like_count)}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>`;
    }
  } catch (e) {
    toast(e.message, 'error');
  }
}

load();

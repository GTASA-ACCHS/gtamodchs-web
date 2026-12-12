import { get, escapeHtml, fmtNum, timeAgo, debounce, toast } from './api.js';
import { initLayout, avatarHtml, pagination, icon, skeletonCards, getSiteMeta } from './ui.js';

const $ = (s) => document.querySelector(s);
await initLayout('forum');

const usp = new URLSearchParams(location.search);
const state = {
  board: usp.get('board') || '',
  q: usp.get('q') || '',
  sort: usp.get('sort') || 'latest',
  page: Number(usp.get('page')) || 1,
};

const boards = await get('/api/forum/boards').then((d) => d.items).catch(() => []);

$('#tq').value = state.q;
$('#forum-desc').textContent = `${boards.length} 个板块 · 共 ${boards.reduce((s, b) => s + b.topicCount, 0)} 个主题 · ${fmtNum(boards.reduce((s, b) => s + b.postCount, 0))} 条发言`;

/* chips */
const totalTopics = boards.reduce((s, b) => s + b.topicCount, 0);
$('#board-chips').innerHTML = [
  `<button class="chip ${!state.board ? 'active' : ''}" data-b="">全部 <span class="n">${totalTopics}</span></button>`,
  ...boards.map((b) => `<button class="chip ${state.board === b.slug ? 'active' : ''}" data-b="${b.slug}">${b.icon} ${escapeHtml(b.name)} <span class="n">${b.topicCount}</span></button>`),
].join('');

$('#board-chips').addEventListener('click', (e) => {
  const btn = e.target.closest('.chip');
  if (!btn) return;
  state.board = btn.dataset.b;
  state.page = 1;
  document.querySelectorAll('#board-chips .chip').forEach((c) => c.classList.toggle('active', c === btn));
  syncDesc();
  load();
});

/* 社区版规 / 求助卡片：后台可改，meta 里没给就保留 HTML 默认值 */
const forumCfg = (await getSiteMeta().catch(() => null))?.forum || {};
if (Array.isArray(forumCfg.rules) && forumCfg.rules.length) {
  $('#forum-rules').innerHTML = forumCfg.rules.map((r) => `<li>${escapeHtml(r)}</li>`).join('');
}
const rulesLink = $('#forum-rules-link');
if (forumCfg.rulesLink) {
  rulesLink.href = forumCfg.rulesLink;
  rulesLink.classList.remove('hidden');
}
if (forumCfg.helpTitle) $('#forum-help-title').textContent = forumCfg.helpTitle;
if (forumCfg.helpDesc) $('#forum-help-desc').textContent = forumCfg.helpDesc;
if (forumCfg.helpBoard) $('#forum-help-link').href = `forum.html?board=${encodeURIComponent(forumCfg.helpBoard)}`;

/* 侧栏板块 */
$('#board-side').innerHTML = boards.map((b) => `
  <a class="row gap-8" href="forum.html?board=${b.slug}" style="padding:6px 8px;border-radius:8px;transition:background .15s" onmouseover="this.style.background='rgba(255,255,255,.05)'" onmouseout="this.style.background='transparent'">
    <span style="width:26px;height:26px;border-radius:7px;display:grid;place-items:center;font-size:13px;background:${b.color}18;border:1px solid ${b.color}30">${b.icon}</span>
    <span class="grow" style="font-size:12.8px">${escapeHtml(b.name)}</span>
    <span class="mono" style="font-size:10.5px;color:var(--text-3)">${b.topicCount}</span>
  </a>`).join('');

/* 排序 */
function syncSort() {
  document.querySelectorAll('#tsort .sort-item').forEach((b) => b.classList.toggle('active', b.dataset.sort === state.sort));
}
$('#tsort').addEventListener('click', (e) => {
  const b = e.target.closest('.sort-item');
  if (!b) return;
  state.sort = b.dataset.sort;
  state.page = 1;
  syncSort();
  load();
});
syncSort();

$('#tq').addEventListener('input', debounce((e) => {
  state.q = e.target.value.trim();
  state.page = 1;
  load();
}, 320));

function syncDesc() {
  const b = boards.find((x) => x.slug === state.board);
  $('#forum-desc').textContent = b
    ? `${b.icon} ${b.name} · ${b.description}`
    : `${boards.length} 个板块 · 真实的技术讨论与人情味`;
  document.title = (b ? b.name : '社区论坛') + ' — Nebula Hub';
}

async function load() {
  const p = new URLSearchParams();
  if (state.board) p.set('board', state.board);
  if (state.q) p.set('q', state.q);
  p.set('sort', state.sort);
  p.set('page', state.page);
  p.set('pageSize', 15);
  history.replaceState(null, '', 'forum.html?' + p.toString());

  $('#topic-list').innerHTML = `<div style="padding:8px">${skeletonCards(1, 260)}</div>`;
  try {
    const d = await get('/api/forum/topics?' + p.toString());
    $('#t-total').innerHTML = `共 <b style="color:var(--text-2)">${d.total}</b> 个主题 · 第 ${d.page}/${d.pages} 页`;

    if (!d.items.length) {
      $('#topic-list').innerHTML = `<div class="empty" style="border:none;background:none;padding:60px 20px"><div class="empty-ico">🌌</div><div class="empty-title">这个板块还很安静</div><div>来发第一个主题吧</div><a class="btn btn-primary btn-sm mt-16" href="new-topic.html">发布主题</a></div>`;
      $('#tpager').innerHTML = '';
      return;
    }

    $('#topic-list').innerHTML = d.items.map((t) => `
      <div class="t-row" data-id="${t.id}" style="cursor:pointer">
        <span style="display:grid;place-items:center">${avatarHtml(t.author, '')}</span>
        <div class="t-main">
          <div class="t-title">
            ${t.pinned ? '<span class="tag badge-pin" style="font-size:10px;padding:1px 6px">置顶</span>' : ''}
            ${t.digest ? '<span class="tag badge-digest" style="font-size:10px;padding:1px 6px">精华</span>' : ''}
            <span>${escapeHtml(t.title)}</span>
          </div>
          <div class="t-meta">
            <span class="tag" style="font-size:10.5px;padding:1px 7px;color:${t.board.color};border-color:${t.board.color}33;background:${t.board.color}14">${t.board.icon} ${escapeHtml(t.board.name)}</span>
            <span>${escapeHtml(t.author.username)}</span>
            <span>·</span>
            <span>${timeAgo(t.createdAt)}</span>
          </div>
        </div>
        <div class="t-num"><b>${fmtNum(t.replies)}</b>回复</div>
        <div class="t-last">
          <div style="color:var(--text-2)">${timeAgo(t.lastReplyAt)}</div>
          <div style="opacity:.7">${fmtNum(t.views)} 浏览</div>
        </div>
      </div>`).join('');

    $('#topic-list').querySelectorAll('.t-row').forEach((row) => {
      row.addEventListener('click', () => (location.href = 'post.html?id=' + row.dataset.id));
    });

    pagination($('#tpager'), d, (pg) => { state.page = pg; load(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    syncDesc();
  } catch (e) {
    toast(e.message, 'error');
    $('#topic-list').innerHTML = `<div class="empty" style="border:none"><div class="empty-ico">⚠️</div><div class="empty-title">加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
  }
}

get('/api/site/leaderboard?type=users').then((d) => {
  $('#top-users').innerHTML = d.items.slice(0, 5).map((u, i) => `
    <a class="user-rank" href="user.html?u=${encodeURIComponent(u.username)}">
      <span class="rank-n">${i + 1}</span>
      ${avatarHtml(u, 'sm')}
      <span class="grow" style="min-width:0">
        <span class="user-rank-name" style="display:block">${escapeHtml(u.username)}</span>
        <span class="user-rank-meta">${u.topic_count ?? u.topicCount ?? 0} 主题 · ${u.reply_count ?? u.replyCount ?? 0} 回复</span>
      </span>
    </a>`).join('');
}).catch(() => {});

load();

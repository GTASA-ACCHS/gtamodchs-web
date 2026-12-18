import { get, escapeHtml, fmtNum, timeAgo, debounce, toast, sanitizeHtml, plainText } from './api.js?v=93e4b27b';
import { initLayout, avatarHtml, userAvatarLink, orgAvatarLink, pagination, icon, boardIcon, topicBadges, getSiteMeta, backgroundById, backgroundsByIds, siteName } from './ui.js?v=93e4b27b';
import { packCardLayers, packVars, packCarouselLayers, initPackCards, initPackCarousels } from './packcard.js?v=93e4b27b';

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
const totalTopics = boards.reduce((s, b) => s + b.topicCount, 0);
const totalPosts = boards.reduce((s, b) => s + b.postCount, 0);

$('#tq').value = state.q;
$('#board-count').textContent = boards.length;

/* ---------- 板块卡片 ---------- */
function boardCard(b) {
  const packs = b.background ? backgroundsByIds(b.background) : [];
  const pack = packs[0] || null;

  // 背景版：右侧让给人物，信息压成「名称 + 一句话 + 数字」，避免文字压到人身上
  const body = pack
    ? `
      <span class="rf-board-top">
        <span class="rf-board-ico">${boardIcon(b, 18)}</span>
        <span style="min-width:0">
          <span class="rf-board-name" style="display:block">${escapeHtml(b.name)}</span>
          <span class="rf-board-desc">${sanitizeHtml(b.description || '', { inline: true })}</span>
        </span>
      </span>
      <span class="rf-board-last">
        ${icon('chat', 12)}
        <span class="rf-board-last-t">${fmtNum(b.topicCount)} 主题 · ${fmtNum(b.postCount)} 发言</span>
        <span style="margin-left:auto;flex:none">${b.last ? timeAgo(b.last.at) : '还没有主题'}</span>
      </span>`
    : `
      <span class="rf-board-top">
        <span class="rf-board-ico">${boardIcon(b, 18)}</span>
        <span style="min-width:0">
          <span class="rf-board-name" style="display:block">${escapeHtml(b.name)}</span>
          <span class="rf-board-desc">${sanitizeHtml(b.description || '', { inline: true })}</span>
        </span>
        <span class="rf-board-nums">
          <span><b>${fmtNum(b.topicCount)}</b>主题</span>
          <span><b>${fmtNum(b.postCount)}</b>发言</span>
        </span>
      </span>
      ${b.last ? `
      <span class="rf-board-last">
        ${icon('chat', 12)}
        <span class="rf-board-last-t">${escapeHtml(b.last.title)}</span>
        <span style="margin-left:auto;flex:none">${escapeHtml(b.last.user)} · ${timeAgo(b.last.at)}</span>
      </span>` : `
      <span class="rf-board-last">${icon('chat', 12)}<span>还没有主题</span></span>`}`;

  const multi = packs.length > 1;
  const cls = `rf-board${pack ? ' pb-card' : ''}${state.board === b.slug ? ' is-active' : ''}`;
  // 卡片级变量用第一包兜底（文字宽度、底色）；多包时各场景自带各自参数
  const style = pack ? `${packVars(pack)};--c:${b.color}` : `--c:${b.color}`;
  const carousel = multi ? ' data-pack-carousel' : '';
  return `<button type="button" class="${cls}" data-b="${b.slug}" style="${style}"${carousel}>
    ${multi ? packCarouselLayers(packs) : (pack ? packCardLayers(pack) : '')}
    ${pack ? `<span class="pb-inner">${body}</span>` : body}
  </button>`;
}

function renderBoards() {
  $('#board-grid').innerHTML = boards.map(boardCard).join('');
}
renderBoards();
initPackCards();
initPackCarousels();

$('#board-grid').addEventListener('click', (e) => {
  const card = e.target.closest('.rf-board');
  if (!card) return;
  const slug = card.dataset.b;
  state.board = state.board === slug ? '' : slug;   // 再点一次取消筛选
  state.page = 1;
  renderBoards();
  syncFilter();
  load();
});

/* ---------- 社区版规 / 求助卡片 / 发帖提示 ---------- */
const forumCfg = (await getSiteMeta().catch(() => null))?.forum || {};
if (Array.isArray(forumCfg.rules) && forumCfg.rules.length) {
  $('#forum-rules').innerHTML = forumCfg.rules.map((r) => `<li><span>${escapeHtml(r)}</span></li>`).join('');
}
const rulesLink = $('#forum-rules-link');
if (forumCfg.rulesLink) {
  rulesLink.href = forumCfg.rulesLink;
  rulesLink.classList.remove('hidden');
}
if (forumCfg.helpTitle) $('#forum-help-title').textContent = forumCfg.helpTitle;
if (forumCfg.helpDesc) $('#forum-help-desc').textContent = forumCfg.helpDesc;
if (forumCfg.helpBoard) $('#forum-help-link').href = `forum.html?board=${encodeURIComponent(forumCfg.helpBoard)}`;

$('#forum-tips').innerHTML = [
  [icon('pen', 12), '标题至少 6 个字，一句话说清问题或观点'],
  [icon('list', 12), '正文至少 10 个字，补上背景和你已经试过的办法'],
  [icon('edit', 12), '发布后可在主题页编辑或删除自己的主题'],
].map(([ico, text]) => `
  <div class="rf-tip"><span class="rf-tip-ico">${ico}</span><span>${text}</span></div>`).join('');

/* ---------- 排序 / 搜索 ---------- */
function syncSort() {
  document.querySelectorAll('#tsort button').forEach((b) => b.classList.toggle('is-active', b.dataset.sort === state.sort));
}
$('#tsort').addEventListener('click', (e) => {
  const b = e.target.closest('button');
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

/* ---------- 当前筛选 ---------- */
function syncFilter() {
  const b = boards.find((x) => x.slug === state.board);
  const host = $('#t-filter');
  if (!b) {
    host.innerHTML = state.q ? `关键词「${escapeHtml(state.q)}」` : '';
    return;
  }
  host.innerHTML = `
    <span class="rf-chip" style="--c:${b.color}">${boardIcon(b, 11)}${escapeHtml(b.name)}</span>
    <button type="button" id="clear-board" style="background:none;border:none;color:var(--text-3);font-size:12px;padding:2px 4px">清除筛选</button>`;
  $('#clear-board').onclick = () => {
    state.board = '';
    state.page = 1;
    renderBoards();
    syncFilter();
    load();
  };
}

function syncDesc() {
  const b = boards.find((x) => x.slug === state.board);
  $('#forum-desc').textContent = b
    ? `${b.name} · ${plainText(b.description)}`
    : `${boards.length} 个板块 · ${fmtNum(totalTopics)} 个主题 · ${fmtNum(totalPosts)} 条发言`;
  document.title = (b ? b.name : '社区论坛') + ' — ' + siteName();
}

/* ---------- 列表 ---------- */
async function load() {
  const p = new URLSearchParams();
  if (state.board) p.set('board', state.board);
  if (state.q) p.set('q', state.q);
  p.set('sort', state.sort);
  p.set('page', state.page);
  p.set('pageSize', 15);
  history.replaceState(null, '', 'forum.html?' + p.toString());

  $('#topic-list').innerHTML = `<div style="padding:18px;display:flex;flex-direction:column;gap:14px">
    ${Array.from({ length: 5 }, () => `<div class="skeleton" style="height:54px"></div>`).join('')}
  </div>`;

  try {
    const d = await get('/api/forum/topics?' + p.toString());
    $('#t-total').innerHTML = `共 <b>${d.total}</b> 个主题 · 第 ${d.page}/${d.pages} 页`;
    syncFilter();

    if (!d.items.length) {
      $('#topic-list').innerHTML = `
        <div class="rf-empty">
          <span class="rf-empty-ico">${icon('chat', 18)}</span>
          <div class="rf-empty-t">${state.q ? '没有匹配的主题' : '这个板块还很安静'}</div>
          <div class="rf-empty-s">${state.q ? '换个关键词，或者直接发一个新主题' : '来发第一个主题吧'}</div>
          <a class="btn btn-primary btn-sm mt-8" href="creator.html?pane=publish-topic${state.board ? '&board=' + encodeURIComponent(state.board) : ''}">发布主题</a>
        </div>`;
      $('#tpager').innerHTML = '';
      return;
    }

    $('#topic-list').innerHTML = d.items.map((t) => `
      <article class="rf-topic ${t.pinned ? 'is-pinned' : ''}" data-id="${t.id}">
        <div class="rf-topic-avatar">${t.org ? orgAvatarLink(t.org, '') : userAvatarLink(t.author, '')}</div>
        <div class="rf-topic-main">
          <h2 class="rf-topic-title">
            ${topicBadges(t)}
            <a class="t" href="post.html?id=${t.id}">${escapeHtml(t.title)}</a>
          </h2>
          ${t.excerpt ? `<p class="rf-topic-excerpt">${escapeHtml(t.excerpt)}</p>` : ''}
          <div class="rf-topic-meta">
            <span class="rf-chip" style="--c:${t.board.color}">${boardIcon(t.board, 11)}${escapeHtml(t.board.name)}</span>
            <span class="rf-topic-author">${t.org ? escapeHtml(t.org.name) + `<span class="rf-topic-by">· 由 @${escapeHtml(t.author.username)} 发布</span>` : escapeHtml(t.author.username)}</span>
            <span class="dot">·</span>
            <span class="m">${icon('clock', 12)}${timeAgo(t.createdAt)}</span>
            <span class="dot">·</span>
            <span class="m">${icon('eye', 12)}${fmtNum(t.views)}</span>
          </div>
        </div>
        <div class="rf-topic-side">
          <span class="rf-replies ${t.replies > 0 ? 'has' : ''}"><b>${fmtNum(t.replies)}</b>回复</span>
          <span class="rf-topic-last">${icon('chat', 11)}${t.replies > 0 ? timeAgo(t.lastReplyAt) : '暂无回复'}</span>
        </div>
      </article>`).join('');

    $('#topic-list').querySelectorAll('.rf-topic').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;          // 标题链接走默认行为
        location.href = 'post.html?id=' + row.dataset.id;
      });
    });

    pagination($('#tpager'), d, (pg) => { state.page = pg; load(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    syncDesc();
  } catch (e) {
    toast(e.message, 'error');
    $('#topic-list').innerHTML = `
      <div class="rf-empty">
        <span class="rf-empty-ico">${icon('alert', 18)}</span>
        <div class="rf-empty-t">加载失败</div>
        <div class="rf-empty-s">${escapeHtml(e.message)}</div>
      </div>`;
  }
}

/* ---------- 今日之星 ---------- */
get('/api/site/leaderboard?type=users').then((d) => {
  $('#top-users').innerHTML = d.items.slice(0, 5).map((u, i) => `
    <a class="rf-rank" href="user.html?u=${encodeURIComponent(u.username)}">
      <span class="rf-rank-n">${i + 1}</span>
      ${avatarHtml(u, 'sm')}
      <span style="min-width:0">
        <span class="rf-rank-name" style="display:block">${escapeHtml(u.username)}</span>
        <span class="rf-rank-meta">${u.topic_count ?? u.topicCount ?? 0} 主题 · ${u.reply_count ?? u.replyCount ?? 0} 回复</span>
      </span>
    </a>`).join('');
}).catch(() => {});

syncFilter();
syncDesc();
load();

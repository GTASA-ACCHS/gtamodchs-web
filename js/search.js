import { get, escapeHtml, fmtNum, timeAgo, toast, qs } from './api.js?v=613aa967';
import { initLayout, resCard, icon, boardIcon } from './ui.js?v=613aa967';

const $ = (s) => document.querySelector(s);
await initLayout('');
const q = (qs('q') || '').trim();
$('#s-input').value = q;
$('#s-input').focus();

/* ---------- 搜索历史（localStorage，最多 10 条） ---------- */
const HIST_KEY = 'nebula.search.history';
function histList() {
  try {
    const arr = JSON.parse(localStorage.getItem(HIST_KEY) || '[]');
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x).slice(0, 10) : [];
  } catch (_) { return []; }
}
function histPush(v) {
  const arr = histList().filter((x) => x !== v);
  arr.unshift(v);
  try { localStorage.setItem(HIST_KEY, JSON.stringify(arr.slice(0, 10))); } catch (_) {}
}
function histRemove(v) {
  try { localStorage.setItem(HIST_KEY, JSON.stringify(histList().filter((x) => x !== v))); } catch (_) {}
}
function histClear() {
  try { localStorage.removeItem(HIST_KEY); } catch (_) {}
}

/* ---------- 热门搜索词 ---------- */
const HOT_WORDS = ['画质补丁', 'SA 汉化', '车辆模组', 'ENB', 'Mod Loader', 'VC 存档', '地图扩展', '人物模型'];

function go(kw) {
  location.href = 'search.html' + (kw ? '?q=' + encodeURIComponent(kw) : '');
}

function renderPanel() {
  const el = $('#s-panel');
  if (!el) return;
  const hist = histList();
  const histHtml = hist.length ? `
    <div class="search-panel-row">
      <span class="search-panel-title">${icon('clock', 13)} 最近搜索</span>
      <div class="search-tags">
        ${hist.map((w) => `
          <span class="search-tag-wrap">
            <button type="button" class="search-tag" data-kw="${escapeHtml(w)}">${escapeHtml(w)}</button>
            <button type="button" class="search-tag-x" data-rm="${escapeHtml(w)}" title="移除" aria-label="移除 ${escapeHtml(w)}">×</button>
          </span>`).join('')}
      </div>
      <button type="button" class="search-tag-clear" id="s-hist-clear">清空</button>
    </div>` : '';
  el.innerHTML = histHtml + `
    <div class="search-panel-row">
      <span class="search-panel-title">${icon('search', 13)} 热门搜索</span>
      <div class="search-tags">
        ${HOT_WORDS.map((w) => `<button type="button" class="search-tag" data-kw="${escapeHtml(w)}">${escapeHtml(w)}</button>`).join('')}
      </div>
    </div>`;
}

$('#s-panel').addEventListener('click', (e) => {
  const kwBtn = e.target.closest('[data-kw]');
  if (kwBtn) { histPush(kwBtn.dataset.kw); go(kwBtn.dataset.kw); return; }
  const rmBtn = e.target.closest('[data-rm]');
  if (rmBtn) { histRemove(rmBtn.dataset.rm); renderPanel(); return; }
  if (e.target.closest('#s-hist-clear')) { histClear(); renderPanel(); }
});

$('#s-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#s-input').value.trim();
  if (v) histPush(v);
  go(v);
});

/* ---------- 关键词高亮（只处理文本节点，不改结构） ---------- */
function highlightIn(root, kw) {
  if (!root || !kw) return;
  const ql = kw.toLowerCase();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach((node) => {
    const text = node.nodeValue || '';
    const lower = text.toLowerCase();
    if (!lower.includes(ql)) return;
    const frag = document.createDocumentFragment();
    let i = 0;
    while (i < text.length) {
      const idx = lower.indexOf(ql, i);
      if (idx === -1) { frag.appendChild(document.createTextNode(text.slice(i))); break; }
      if (idx > i) frag.appendChild(document.createTextNode(text.slice(i, idx)));
      const mark = document.createElement('mark');
      mark.className = 's-hl';
      mark.textContent = text.slice(idx, idx + kw.length);
      frag.appendChild(mark);
      i = idx + kw.length;
    }
    node.parentNode.replaceChild(frag, node);
  });
}

/* ---------- 结果渲染 ---------- */
const state = { data: null, tab: 'all' };

function renderResults() {
  const { resources, topics } = state.data;
  const tab = state.tab;
  const tabsHtml = `<div class="search-tabs" id="s-tabs">
    <button type="button" class="search-tab ${tab === 'all' ? 'active' : ''}" data-tab="all">全部 <span class="n">${resources.length + topics.length}</span></button>
    <button type="button" class="search-tab ${tab === 'resource' ? 'active' : ''}" data-tab="resource">资源 <span class="n">${resources.length}</span></button>
    <button type="button" class="search-tab ${tab === 'topic' ? 'active' : ''}" data-tab="topic">帖子 <span class="n">${topics.length}</span></button>
  </div>`;

  let body = '';
  if (tab !== 'topic' && resources.length) {
    body += `
      <div class="section-head" style="margin-bottom:12px"><div class="section-title" style="font-size:16px"><span class="bar"></span>资源 (${resources.length})</div><a class="more-link" href="resources.html?q=${encodeURIComponent(q)}">查看全部 →</a></div>
      <div class="res-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:32px">
        ${resources.slice(0, 4).map((r) => resCard({
          id: r.id, title: r.title, summary: r.summary, points: r.points, downloadCount: r.downloads,
          tags: [], category: { name: r.category.name, icon: r.category.icon, color: '#7c5cff' },
          author: { username: r.author },
        })).join('')}
      </div>`;
  }
  if (tab !== 'resource' && topics.length) {
    body += `
      <div class="section-head" style="margin-bottom:12px"><div class="section-title" style="font-size:16px"><span class="bar"></span>帖子 (${topics.length})</div></div>
      <div class="card" style="padding:4px 18px">
        <div class="topic-list">
          ${topics.map((t) => `
            <a class="topic-row" href="post.html?id=${t.id}">
              <div class="grow" style="min-width:0">
                <div class="topic-title">${boardIcon(t.board, 14)} ${escapeHtml(t.title)}</div>
                <div class="topic-meta"><span>${escapeHtml(t.author)}</span><span>·</span><span>${escapeHtml(t.board.name)}</span><span>·</span><span>${timeAgo(t.createdAt)}</span></div>
              </div>
              <div class="topic-stats"><b>${t.replies}</b><span>回复</span></div>
            </a>`).join('')}
        </div>
      </div>`;
  }
  if (!body) {
    body = `<div class="empty"><div class="empty-ico">${icon('search', 22)}</div><div class="empty-title">这个分类下没有结果</div><div>切换到「全部」看看，或换个关键词</div></div>`;
  }

  $('#s-results').innerHTML = tabsHtml + `<div id="s-body">${body}</div>`;
  highlightIn($('#s-body'), q);

  $('#s-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.search-tab');
    if (!btn || btn.dataset.tab === state.tab) return;
    state.tab = btn.dataset.tab;
    renderResults();
  });
}

async function run() {
  renderPanel();
  if (!q) {
    $('#s-results').innerHTML = `<div class="empty"><div class="empty-ico">${icon('search', 22)}</div><div class="empty-title">输入关键词开始搜索</div><div>可以搜索资源标题、简介、标签，以及论坛帖子</div></div>`;
    return;
  }
  $('#s-title').textContent = `“${q}” 的搜索结果`;
  $('#s-results').innerHTML = `<div class="skeleton" style="height:100px;margin-bottom:12px"></div><div class="skeleton" style="height:200px"></div>`;
  try {
    const d = await get('/api/site/search?q=' + encodeURIComponent(q));
    state.data = d;
    $('#s-desc').textContent = `共 ${d.total} 个结果 · ${d.resources.length} 个资源 / ${d.topics.length} 个帖子`;
    if (!d.total) {
      $('#s-results').innerHTML = `<div class="empty"><div class="empty-ico">${icon('search', 22)}</div><div class="empty-title">没有找到相关内容</div><div>试试更短的关键词，或换个说法</div><div class="row gap-8 center mt-16"><a class="btn btn-ghost btn-sm" href="resources.html">浏览资源库</a><a class="btn btn-ghost btn-sm" href="forum.html">进入论坛</a></div></div>`;
      return;
    }
    renderResults();
  } catch (e) {
    toast(e.message, 'error');
  }
}
run();

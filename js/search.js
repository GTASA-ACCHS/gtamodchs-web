import { get, escapeHtml, fmtNum, timeAgo, toast, qs } from './api.js?v=de3c6343';
import { initLayout, resCard, icon, boardIcon } from './ui.js?v=de3c6343';

const $ = (s) => document.querySelector(s);
await initLayout('');
const q = qs('q') || '';
$('#s-input').value = q;
$('#s-input').focus();

$('#s-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#s-input').value.trim();
  location.href = 'search.html' + (v ? '?q=' + encodeURIComponent(v) : '');
});

async function run() {
  if (!q) {
    $('#s-results').innerHTML = `<div class="empty"><div class="empty-ico">${icon('search', 22)}</div><div class="empty-title">输入关键词开始搜索</div><div>可以搜索资源标题、简介、标签，以及论坛帖子</div></div>`;
    return;
  }
  $('#s-title').textContent = `“${q}” 的搜索结果`;
  $('#s-results').innerHTML = `<div class="skeleton" style="height:100px;margin-bottom:12px"></div><div class="skeleton" style="height:200px"></div>`;
  try {
    const d = await get('/api/site/search?q=' + encodeURIComponent(q));
    $('#s-desc').textContent = `共 ${d.total} 个结果 · ${d.resources.length} 个资源 / ${d.topics.length} 个帖子`;
    if (!d.total) {
      $('#s-results').innerHTML = `<div class="empty"><div class="empty-ico">${icon('search', 22)}</div><div class="empty-title">没有找到相关内容</div><div>试试更短的关键词，或换个说法</div><div class="row gap-8 center mt-16"><a class="btn btn-ghost btn-sm" href="resources.html">浏览资源库</a><a class="btn btn-ghost btn-sm" href="forum.html">进入论坛</a></div></div>`;
      return;
    }
    $('#s-results').innerHTML = `
      ${d.resources.length ? `
        <div class="section-head" style="margin-bottom:12px"><div class="section-title" style="font-size:16px"><span class="bar"></span>资源 (${d.resources.length})</div><a class="more-link" href="resources.html?q=${encodeURIComponent(q)}">查看全部 →</a></div>
        <div class="res-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:32px">
          ${d.resources.slice(0, 4).map((r) => resCard({
            id: r.id, title: r.title, summary: r.summary, points: r.points, downloadCount: r.downloads,
            tags: [], category: { name: r.category.name, icon: r.category.icon, color: '#7c5cff' },
            author: { username: r.author },
          })).join('')}
        </div>` : ''}
      ${d.topics.length ? `
        <div class="section-head" style="margin-bottom:12px"><div class="section-title" style="font-size:16px"><span class="bar"></span>帖子 (${d.topics.length})</div></div>
        <div class="card" style="padding:4px 18px">
          <div class="topic-list">
            ${d.topics.map((t) => `
              <a class="topic-row" href="post.html?id=${t.id}">
                <div class="grow" style="min-width:0">
                  <div class="topic-title">${boardIcon(t.board, 14)} ${escapeHtml(t.title)}</div>
                  <div class="topic-meta"><span>${escapeHtml(t.author)}</span><span>·</span><span>${escapeHtml(t.board.name)}</span><span>·</span><span>${timeAgo(t.createdAt)}</span></div>
                </div>
                <div class="topic-stats"><b>${t.replies}</b><span>回复</span></div>
              </a>`).join('')}
          </div>
        </div>` : ''}`;
  } catch (e) {
    toast(e.message, 'error');
  }
}
run();

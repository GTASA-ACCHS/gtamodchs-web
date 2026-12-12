import { get, post, toast, escapeHtml, qs } from './api.js';
import { initLayout } from './ui.js';

const $ = (s) => document.querySelector(s);
const me = await initLayout('forum');
if (!me) location.replace('login.html?next=' + encodeURIComponent('/new-topic.html'));

const boards = await get('/api/forum/boards').then((d) => d.items).catch(() => []);
const preset = qs('board') || '';

$('#board-picker').innerHTML = boards.map((b) => `
  <label class="board-card" style="--c:${b.color};cursor:pointer;padding:12px 14px">
    <input type="radio" name="boardId" value="${b.id}" class="hidden" ${b.slug === preset ? 'checked' : ''} ${!preset && b.slug === 'general' ? 'checked' : ''}>
    <span class="board-ico" style="width:36px;height:36px;font-size:16px">${b.icon}</span>
    <span class="grow" style="min-width:0">
      <span class="board-name" style="display:block;font-size:13px">${escapeHtml(b.name)}</span>
      <span class="board-desc">${escapeHtml(b.description || '')}</span>
    </span>
    <span class="text-3 mono" style="font-size:10.5px">${b.topicCount}</span>
  </label>`).join('');

// 选中态
function syncPicker() {
  document.querySelectorAll('#board-picker .board-card').forEach((el) => {
    const checked = el.querySelector('input').checked;
    el.style.borderColor = checked ? 'rgba(124,92,255,.55)' : 'var(--border)';
    el.style.background = checked ? 'rgba(124,92,255,.09)' : 'var(--surface)';
  });
}
syncPicker();
document.querySelectorAll('#board-picker input').forEach((i) => i.addEventListener('change', syncPicker));
document.querySelectorAll('#board-picker .board-card').forEach((el) => el.addEventListener('click', () => setTimeout(syncPicker, 0)));

const ta = $('#content');
document.querySelectorAll('[data-md]').forEach((b) => b.addEventListener('click', () => {
  const s = ta.selectionStart, e = ta.selectionEnd;
  const map = { bold: ['**', '**', '加粗'], code: ['```\n', '\n```', '代码'], list: ['- ', '', '列表项'], quote: ['> ', '', '引用'] };
  const [before, after, ph] = map[b.dataset.md];
  const sel = ta.value.slice(s, e) || ph;
  ta.value = ta.value.slice(0, s) + before + sel + after + ta.value.slice(e);
  ta.focus();
  ta.selectionStart = s + before.length;
  ta.selectionEnd = s + before.length + sel.length;
}));

$('#topic-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const boardId = fd.get('boardId');
  const title = (fd.get('title') || '').toString().trim();
  const content = (fd.get('content') || '').toString().trim();

  if (!boardId) return toast('请选择板块', 'error');
  if (title.length < 6) return toast('标题至少 6 个字', 'error');
  if (content.length < 10) return toast('正文至少 10 个字', 'error');

  const btn = $('#submit-btn');
  btn.disabled = true;
  btn.textContent = '发布中…';
  try {
    const res = await post('/api/forum/topics', { boardId: Number(boardId), title, content });
    toast('发布成功，+5 积分', 'success');
    setTimeout(() => (location.href = 'post.html?id=' + res.id), 600);
  } catch (err) {
    toast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = '发布主题';
  }
});

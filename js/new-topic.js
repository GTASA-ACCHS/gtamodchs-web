import { get, post, patch, toast, escapeHtml, qs, md, sanitizeHtml, linkifyMentionsHtml, fieldError, clearFieldError } from './api.js?v=613aa967';
import { initLayout, icon, boardIcon, getSiteMeta } from './ui.js?v=613aa967';
import { attachMention } from './mention.js?v=613aa967';
import { loadStickers, renderStickersInHtml, attachStickerPicker } from './stickers.js?v=613aa967';

const $ = (s) => document.querySelector(s);
const me = await initLayout('forum');
if (!me) location.replace('login.html?next=' + encodeURIComponent('/new-topic.html'));
const editId = Number(qs('edit') || 0);

const boards = await get('/api/forum/boards').then((d) => d.items).catch(() => []);
const preset = qs('board') || '';

/* ---------- 板块单选 ---------- */
$('#board-picker').innerHTML = boards.map((b) => `
  <label class="rf-picker-item ${b.slug === preset || (!preset && b.slug === 'general') ? 'is-checked' : ''}" style="--c:${b.color}">
    <input type="radio" name="boardId" value="${b.id}" ${b.slug === preset || (!preset && b.slug === 'general') ? 'checked' : ''}>
    <span class="rf-picker-ico">${boardIcon(b, 16)}</span>
    <span style="min-width:0;flex:1">
      <span class="rf-picker-name" style="display:block">${escapeHtml(b.name)}</span>
      <span class="rf-picker-desc" style="display:block">${sanitizeHtml(b.description || '', { inline: true })}</span>
    </span>
    <span class="rf-picker-n">${b.topicCount}</span>
    <span class="rf-picker-check">${icon('check', 10)}</span>
  </label>`).join('');

function syncPicker() {
  document.querySelectorAll('#board-picker .rf-picker-item').forEach((el) => {
    el.classList.toggle('is-checked', el.querySelector('input').checked);
  });
}
document.querySelectorAll('#board-picker input').forEach((i) => i.addEventListener('change', syncPicker));

/* ---------- 字数反馈 ---------- */
const titleInput = $('#title');
const contentInput = $('#content');
const titleCount = $('#title-count');
const contentCount = $('#content-count');

function syncCounters() {
  const tl = titleInput.value.trim().length;
  titleCount.textContent = `${tl} / 100`;
  titleCount.className = 'rf-counter' + (tl >= 10 ? ' is-ok' : tl >= 6 ? '' : ' is-warn');
  contentCount.textContent = `${contentInput.value.trim().length} 字`;
}
titleInput.addEventListener('input', syncCounters);
contentInput.addEventListener('input', syncCounters);
syncCounters();

/* ---------- 编辑器 ---------- */
const map = {
  bold: ['**', '**', '加粗'],
  code: ['```\n', '\n```', '代码'],
  list: ['- ', '', '列表项'],
  quote: ['> ', '', '引用'],
};

document.querySelectorAll('[data-md]').forEach((b) => b.addEventListener('click', () => {
  const s = contentInput.selectionStart, e = contentInput.selectionEnd;
  const [before, after, ph] = map[b.dataset.md];
  const sel = contentInput.value.slice(s, e) || ph;
  contentInput.value = contentInput.value.slice(0, s) + before + sel + after + contentInput.value.slice(e);
  if ($('#preview').classList.contains('hidden') === false) renderPreview();
  syncCounters();
  scheduleDraftSave();
  contentInput.focus();
  contentInput.selectionStart = s + before.length;
  contentInput.selectionEnd = s + before.length + sel.length;
}));

function renderPreview() {
  $('#preview').innerHTML = renderStickersInHtml(linkifyMentionsHtml(md(contentInput.value.trim() || '')));
}
$('#tab-write').addEventListener('click', () => {
  $('#tab-write').classList.add('is-active');
  $('#tab-preview').classList.remove('is-active');
  $('#content').classList.remove('hidden');
  $('#preview').classList.add('hidden');
  contentInput.focus();
});
$('#tab-preview').addEventListener('click', () => {
  $('#tab-preview').classList.add('is-active');
  $('#tab-write').classList.remove('is-active');
  $('#preview').classList.remove('hidden');
  $('#content').classList.add('hidden');
  renderPreview();
});

/* ---------- 发布身份 ---------- */
try {
  const d = await get('/api/orgs/mine');
  const orgs = d.publishable || [];
  const preset = qs('org') || '';
  if (orgs.length) {
    const sel = $('#org-select');
    $('#identity-field')?.classList.remove('hidden');
    sel.innerHTML = '<option value="">个人名义</option>' + orgs.map((o) =>
      `<option value="${o.id}" ${o.slug === preset ? 'selected' : ''}>${escapeHtml(o.name)}（${escapeHtml(o.roleLabel)}）</option>`).join('');
  }
} catch (_) { /* 没组织就按个人发 */ }

/* ---------- @ 提及补全与表情包 ---------- */
attachMention(contentInput);
await loadStickers();
attachStickerPicker({ input: contentInput, button: $('#topic-sticker-btn') });

/* ---------- 编辑模式（?edit=ID） ---------- */
if (editId) {
  try {
    const d = await get('/api/forum/topics/' + editId);
    const t = d.topic || {};
    titleInput.value = t.title || '';
    contentInput.value = t.content || '';
    const bid = String(t.board?.id || '');
    if (bid) {
      const radio = document.querySelector(`#board-picker input[value="${bid}"]`);
      if (radio) { radio.checked = true; syncPicker(); }
    }
    // 编辑不支持更换板块 / 发布身份
    document.querySelectorAll('#board-picker input').forEach((i) => { i.disabled = true; });
    $('#identity-field')?.classList.add('hidden');
    syncCounters();
    const titleEl = document.querySelector('.page-title');
    if (titleEl) titleEl.textContent = '编辑主题';
    const descEl = document.querySelector('.page-desc');
    if (descEl) descEl.textContent = '修改标题或正文后保存。';
    const btn = $('#submit-btn');
    if (btn) btn.textContent = '保存修改';
  } catch (e) {
    toast('加载帖子失败：' + (e.message || e), 'error');
    setTimeout(() => (location.href = 'forum.html'), 1200);
  }
}

/* ---------- 草稿自动保存（按账号分键，保留 7 天） ---------- */
const DRAFT_KEY = `nebula.draft.topic.${me?.username || 'guest'}`;
const DRAFT_TTL = 7 * 86400 * 1000;
let draftTimer = 0;
let published = false;

function readDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return null;
    if (d.at && Date.now() - Number(d.at) > DRAFT_TTL) { localStorage.removeItem(DRAFT_KEY); return null; }
    return d;
  } catch (_) { return null; }
}
function clearDraft() {
  clearTimeout(draftTimer);
  try { localStorage.removeItem(DRAFT_KEY); } catch (_) {}
}
function saveDraft() {
  if (published || editId) return;
  const title = titleInput.value;
  const content = contentInput.value;
  if (!title.trim() && !content.trim()) { clearDraft(); return; }
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({
      title,
      content,
      boardId: document.querySelector('#board-picker input:checked')?.value || '',
      orgId: $('#org-select')?.value || '',
      at: Date.now(),
    }));
  } catch (_) {}
}
function scheduleDraftSave() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraft, 400);
}

const draft = editId ? null : readDraft();
if (draft) {
  if (draft.title) titleInput.value = String(draft.title);
  if (draft.content) contentInput.value = String(draft.content);
  if (draft.boardId) {
    const radio = document.querySelector(`#board-picker input[value="${String(draft.boardId).replace(/"/g, '')}"]`);
    if (radio) { radio.checked = true; syncPicker(); }
  }
  const orgSel = $('#org-select');
  if (draft.orgId && orgSel && [...orgSel.options].some((o) => o.value === String(draft.orgId))) {
    orgSel.value = String(draft.orgId);
  }
  if (draft.title || draft.content) {
    syncCounters();
    const note = document.createElement('div');
    note.className = 'draft-note';
    note.innerHTML = `<span>已恢复上次未发布的草稿</span><button type="button" id="discard-draft">清空草稿</button>`;
    $('#topic-form').prepend(note);
    $('#discard-draft').addEventListener('click', () => {
      titleInput.value = '';
      contentInput.value = '';
      clearDraft();
      note.remove();
      syncCounters();
      if (!$('#preview').classList.contains('hidden')) renderPreview();
      titleInput.focus();
    });
  }
}

titleInput.addEventListener('input', scheduleDraftSave);
contentInput.addEventListener('input', scheduleDraftSave);
document.querySelectorAll('#board-picker input').forEach((i) => i.addEventListener('change', scheduleDraftSave));
$('#org-select')?.addEventListener('change', scheduleDraftSave);
window.addEventListener('pagehide', () => {
  if (published) return;
  clearTimeout(draftTimer);
  saveDraft();
});

/* ---------- 发帖须知：用站点版规，不写空话 ---------- */
const rules = (await getSiteMeta().catch(() => null))?.forum?.rules || [];
$('#post-tips').innerHTML = (rules.length ? rules : ['标题清晰，正文给足上下文', '禁止侵权、破解与广告']).map((r, i) => `
  <div class="rf-tip"><span class="rf-tip-ico">${i + 1}</span><span>${escapeHtml(r)}</span></div>`).join('');

/* ---------- 提交 ---------- */
$('#topic-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const boardId = fd.get('boardId');
  const title = (fd.get('title') || '').toString().trim();
  const content = (fd.get('content') || '').toString().trim();

  if (!boardId && !editId) {
    fieldError($('#board-picker'), '请选择板块');
    return;
  }
  if (title.length < 6) {
    fieldError($('#title'), '标题至少 6 个字');
    return;
  }
  if (content.length < 10) {
    fieldError($('#content'), '正文至少 10 个字');
    return;
  }

  if (editId) {
    const btnEdit = $('#submit-btn');
    btnEdit.disabled = true;
    btnEdit.textContent = '保存中…';
    try {
      await patch('/api/forum/topics/' + editId, { title, content });
      published = true;
      clearDraft();
      toast('已保存修改', 'success');
      setTimeout(() => (location.href = 'post.html?id=' + editId), 600);
    } catch (err) {
      toast(err.message, 'error');
      btnEdit.disabled = false;
      btnEdit.textContent = '保存修改';
    }
    return;
  }

  const btn = $('#submit-btn');
  btn.disabled = true;
  btn.textContent = '发布中…';
  try {
    const res = await post('/api/forum/topics', { boardId: Number(boardId), title, content, orgId: Number(fd.get('orgId') || 0) });
    published = true;
    clearDraft();
    toast('发布成功，+5 积分', 'success');
    setTimeout(() => (location.href = 'post.html?id=' + res.id), 600);
  } catch (err) {
    toast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = '发布主题';
  }
});

/* 字段级错误提示：用户修改输入后自动清除 */
$('#topic-form').addEventListener('input', (e) => {
  if (e.target.classList && e.target.classList.contains('is-invalid')) clearFieldError(e.target);
});
$('#topic-form').addEventListener('change', () => {
  const picker = $('#board-picker');
  if (picker && picker.classList.contains('is-invalid')) clearFieldError(picker);
});

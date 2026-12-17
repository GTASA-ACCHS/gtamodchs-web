import { get, post, patch, toast, escapeHtml, qs, md, linkifyMentionsHtml, fmtDate, fmtNum } from './api.js?v=eaa94e04';
import { initLayout, icon, siteName } from './ui.js?v=eaa94e04';
import { attachMention } from './mention.js?v=eaa94e04';
import { loadStickers, renderStickersInHtml, attachStickerPicker } from './stickers.js?v=eaa94e04';

const $ = (s) => document.querySelector(s);
const me = await initLayout('creator');
if (!me) {
  location.replace('login.html?next=' + encodeURIComponent(location.pathname + location.search));
}

let workId = Number(qs('id')) || 0;
let work = null;
let status = 'draft';
let dirty = false;
let saving = false;
let categories = ['教程', '经验', '评测', '杂谈', '故事', '其他'];
let draftTimer = 0;
const LOCAL_KEY = `nebula.draft.creator.${me?.username || 'guest'}`;
const DRAFT_TTL = 7 * 86400 * 1000;

const titleInput = $('#work-title');
const summaryInput = $('#work-summary');
const contentInput = $('#work-content');
const categorySel = $('#work-category');
const tagsInput = $('#work-tags');

const MD_MAP = {
  heading: ['## ', '', '小标题'],
  bold: ['**', '**', '加粗文字'],
  code: ['```\n', '\n```', '代码'],
  list: ['- ', '', '列表项'],
  quote: ['> ', '', '引用'],
};

function countChars(text) {
  return String(text || '').replace(/\s+/g, '').length;
}

function syncCounters() {
  const tl = titleInput.value.trim().length;
  const sl = summaryInput.value.trim().length;
  const tCount = $('#title-count');
  const sCount = $('#summary-count');
  if (tCount) {
    tCount.textContent = `${tl} / 100`;
    tCount.className = 'rf-counter' + (tl > 0 ? ' is-ok' : '');
  }
  if (sCount) {
    sCount.textContent = `${sl} / 300`;
    sCount.className = 'rf-counter' + (sl > 0 ? ' is-ok' : '');
  }
  const cc = countChars(contentInput.value);
  const cCount = $('#content-count');
  if (cCount) cCount.textContent = `${cc} 字`;
  const metaWords = $('#meta-words');
  if (metaWords) metaWords.textContent = `${fmtNum(cc)} 字`;
}

function syncDirtyHint() {
  $('#dirty-hint')?.classList.toggle('hidden', !dirty);
}

function markDirty() {
  if (!dirty) {
    dirty = true;
    syncDirtyHint();
  }
}

function renderPreview() {
  $('#work-preview').innerHTML = renderStickersInHtml(linkifyMentionsHtml(md(contentInput.value.trim())));
}

function setupEditor() {
  [titleInput, summaryInput, tagsInput, contentInput].forEach((el) => {
    el.addEventListener('input', () => {
      syncCounters();
      markDirty();
      scheduleLocalDraft();
      if (el === contentInput && !$('#work-preview').classList.contains('hidden')) renderPreview();
    });
  });
  categorySel.addEventListener('change', () => {
    markDirty();
    scheduleLocalDraft();
  });

  document.querySelectorAll('[data-md]').forEach((btn) => btn.addEventListener('click', () => {
    const s = contentInput.selectionStart;
    const e = contentInput.selectionEnd;
    const [before, after, ph] = MD_MAP[btn.dataset.md] || ['', '', ''];
    const sel = contentInput.value.slice(s, e) || ph;
    contentInput.value = contentInput.value.slice(0, s) + before + sel + after + contentInput.value.slice(e);
    contentInput.focus();
    contentInput.selectionStart = s + before.length;
    contentInput.selectionEnd = s + before.length + sel.length;
    syncCounters();
    markDirty();
    scheduleLocalDraft();
    if (!$('#work-preview').classList.contains('hidden')) renderPreview();
  }));

  $('#tab-write').addEventListener('click', () => {
    $('#tab-write').classList.add('is-active');
    $('#tab-preview').classList.remove('is-active');
    contentInput.classList.remove('hidden');
    $('#work-preview').classList.add('hidden');
    contentInput.focus();
  });
  $('#tab-preview').addEventListener('click', () => {
    $('#tab-preview').classList.add('is-active');
    $('#tab-write').classList.remove('is-active');
    contentInput.classList.add('hidden');
    $('#work-preview').classList.remove('hidden');
    renderPreview();
  });

  $('#work-form').addEventListener('submit', (e) => {
    e.preventDefault();
    save('draft');
  });
  $('#btn-publish').addEventListener('click', () => save('published'));

  window.addEventListener('beforeunload', (e) => {
    if (!dirty) return;
    e.preventDefault();
    e.returnValue = '';
  });
  window.addEventListener('pagehide', () => {
    if (!workId) {
      clearTimeout(draftTimer);
      saveLocalDraft();
    }
  });
}

/* ---------- 本地草稿（仅新建作品） ---------- */
function readLocalDraft() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return null;
    if (d.at && Date.now() - Number(d.at) > DRAFT_TTL) {
      localStorage.removeItem(LOCAL_KEY);
      return null;
    }
    return d;
  } catch (_) { return null; }
}

function clearLocalDraft() {
  clearTimeout(draftTimer);
  try { localStorage.removeItem(LOCAL_KEY); } catch (_) {}
}

function saveLocalDraft() {
  if (workId) return;
  const empty = !titleInput.value.trim() && !summaryInput.value.trim()
    && !tagsInput.value.trim() && !contentInput.value.trim();
  try {
    if (empty) { localStorage.removeItem(LOCAL_KEY); return; }
    localStorage.setItem(LOCAL_KEY, JSON.stringify({
      title: titleInput.value,
      summary: summaryInput.value,
      category: categorySel.value,
      tags: tagsInput.value,
      content: contentInput.value,
      at: Date.now(),
    }));
  } catch (_) {}
}

function scheduleLocalDraft() {
  if (workId) return;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveLocalDraft, 500);
}

function restoreLocalDraft() {
  const d = readLocalDraft();
  if (!d) return;
  if (!d.title && !d.summary && !d.tags && !d.content) return;
  if (d.title) titleInput.value = String(d.title);
  if (d.summary) summaryInput.value = String(d.summary);
  if (d.tags) tagsInput.value = String(d.tags);
  if (d.content) contentInput.value = String(d.content);
  if (d.category && categories.includes(String(d.category))) categorySel.value = String(d.category);

  const note = document.createElement('div');
  note.className = 'draft-note';
  note.innerHTML = '<span>已恢复上次未保存的本地草稿</span><button type="button" id="discard-draft">清空草稿</button>';
  $('#work-form').prepend(note);
  $('#discard-draft').addEventListener('click', () => {
    titleInput.value = '';
    summaryInput.value = '';
    tagsInput.value = '';
    contentInput.value = '';
    categorySel.value = categories.includes('其他') ? '其他' : categories[0];
    clearLocalDraft();
    dirty = false;
    syncDirtyHint();
    syncCounters();
    note.remove();
    if (!$('#work-preview').classList.contains('hidden')) renderPreview();
    titleInput.focus();
  });
  syncCounters();
}

/* ---------- 表单与状态 ---------- */
function fillForm(w) {
  titleInput.value = w.title || '';
  summaryInput.value = w.summary || '';
  tagsInput.value = (w.tags || []).join(', ');
  contentInput.value = w.content || '';
  const cat = w.category || '其他';
  if (!categories.includes(cat)) {
    categories.push(cat);
    categorySel.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(cat)}">${escapeHtml(cat)}</option>`);
  }
  categorySel.value = cat;
  syncCounters();
}

function readForm() {
  return {
    title: titleInput.value.trim(),
    summary: summaryInput.value.trim(),
    category: categorySel.value,
    tags: tagsInput.value.trim(),
    content: contentInput.value,
  };
}

function updateUI() {
  const editing = workId > 0;
  const pub = status === 'published';
  const label = editing ? '编辑作品' : '新建作品';
  $('#edit-crumb').textContent = editing ? '编辑作品' : '新建作品';
  $('#edit-title').textContent = editing ? '编辑作品' : '新建作品';
  $('#edit-desc').textContent = editing
    ? '修改后记得保存；已发布的作品保存后会立即更新。'
    : '支持 Markdown 排版与表情包；可以先保存草稿，想好了再发布。';
  document.title = `${label} — 创作中心 — ${siteName()}`;

  $('#state-line').innerHTML = `<span class="cw-status ${pub ? 'published' : 'draft'}">${pub ? '已发布' : '草稿'}</span>`;
  $('#meta-updated').textContent = work?.updatedAt ? fmtDate(work.updatedAt, true) : '尚未保存';
  $('#meta-views').textContent = pub && work ? `${fmtNum(work.viewCount)} 次` : '—';
  $('#meta-words').textContent = `${fmtNum(countChars(contentInput.value))} 字`;
  $('#state-hint').textContent = pub
    ? '已发布到作品广场，其他人可以直接浏览。'
    : '草稿只有你自己和管理员可见；发布后会出现在作品广场。';

  const viewLink = $('#work-view-link');
  if (editing) {
    viewLink.href = 'work.html?id=' + workId;
    viewLink.innerHTML = `${icon('eye', 14)} ${pub ? '查看已发布作品' : '预览草稿'}`;
    viewLink.classList.remove('hidden');
  } else {
    viewLink.classList.add('hidden');
  }

  $('#btn-save').textContent = pub ? '转为草稿' : '保存草稿';
  $('#btn-publish').textContent = pub ? '保存修改' : '发布作品';
  syncDirtyHint();
}

function showFatal(message) {
  $('#editor-root').innerHTML = `<div class="empty">
    <div class="empty-ico">${icon('ban', 22)}</div>
    <div class="empty-title">${escapeHtml(message)}</div>
    <div class="cw-empty-desc">作品可能已被删除，或你没有编辑权限。</div>
    <div style="margin-top:14px"><a class="btn btn-soft btn-sm" href="creator.html">返回创作中心</a></div>
  </div>`;
  $('#edit-title').textContent = '无法打开作品';
  $('#edit-desc').textContent = '';
}

/* ---------- 保存 ---------- */
async function save(targetStatus) {
  if (saving) return;
  const data = readForm();
  if (targetStatus === 'published') {
    if (!data.title) return toast('发布前请填写作品标题', 'error');
    if (countChars(data.content) < 10) return toast('发布前正文至少 10 个字', 'error');
  } else if (!data.title && !data.content.trim()) {
    return toast('请先填写标题或正文', 'error');
  }

  saving = true;
  const wasPublished = status === 'published';
  const clicked = targetStatus === 'published' ? $('#btn-publish') : $('#btn-save');
  const oldText = clicked.textContent;
  clicked.textContent = '保存中…';
  $('#btn-save').disabled = true;
  $('#btn-publish').disabled = true;

  try {
    const payload = { ...data, status: targetStatus };
    const res = workId
      ? await patch('/api/creator/works/' + workId, payload)
      : await post('/api/creator/works', payload);
    const w = res.work || null;
    if (w) work = w;
    if (!workId && w && w.id) {
      workId = w.id;
      history.replaceState(null, '', 'creator-edit.html?id=' + workId);
    }
    status = (w?.status || targetStatus) === 'published' ? 'published' : 'draft';
    if (w) {
      if (w.title && w.title !== '未命名草稿' && titleInput.value.trim() !== w.title) titleInput.value = w.title;
      if ((w.summary || '') !== summaryInput.value.trim()) summaryInput.value = w.summary || '';
      if (Array.isArray(w.tags)) tagsInput.value = w.tags.join(', ');
      if (w.category) categorySel.value = w.category;
    }
    dirty = false;
    clearLocalDraft();
    document.querySelectorAll('.draft-note').forEach((n) => n.remove());
    syncCounters();
    if (targetStatus === 'published') {
      toast(wasPublished ? '修改已保存' : '作品已发布', 'success');
    } else {
      toast(wasPublished ? '已转为草稿' : '草稿已保存', 'success');
    }
  } catch (err) {
    clicked.textContent = oldText;
    toast(err.message || '保存失败，请稍后重试', 'error');
  } finally {
    saving = false;
    updateUI();
    $('#btn-save').disabled = false;
    $('#btn-publish').disabled = false;
  }
}

/* ---------- 入口 ---------- */
async function main() {
  try {
    const meta = await get('/api/creator/meta');
    if (Array.isArray(meta?.categories) && meta.categories.length) categories = meta.categories;
  } catch (_) { /* 用默认分类兜底 */ }
  categorySel.innerHTML = categories.map((c) =>
    `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');

  setupEditor();
  syncCounters();

  if (workId) {
    try {
      const d = await get('/api/creator/works/' + workId);
      const w = d.work;
      if (!w || !w.canEdit) { showFatal('没有权限编辑这篇作品'); return; }
      work = w;
      status = w.status === 'published' ? 'published' : 'draft';
      fillForm(w);
      dirty = false;
      updateUI();
    } catch (e) {
      showFatal(e.message || '作品不存在');
      return;
    }
  } else {
    status = 'draft';
    updateUI();
    restoreLocalDraft();
  }

  attachMention(contentInput);
  try {
    await loadStickers();
    attachStickerPicker({ input: contentInput, button: $('#work-sticker-btn') });
  } catch (_) { /* 表情包加载失败不影响写作 */ }
}

if (me) await main();

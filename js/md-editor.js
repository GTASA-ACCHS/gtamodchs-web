/* ==========================================================================
   统一 Markdown 编辑器 · md-editor
   --------------------------------------------------------------------------
   把创作页那套编辑器能力抽成公共模块，供全站所有 Markdown 输入点复用：
   · 工具栏：标题 / 加粗 / 列表 / 代码 / 引用 / 图片 / B站 / YouTube / 视频 / 折叠 / 提示
   · 实时预览（可选渲染表情）、@ 提及、字数统计
   · 正文插图：压缩后经 /api/upload/image 上传，自动插入 ![name](objectKey)
   · 本地草稿：按 key 自动保存 7 天，重开时提示恢复（编辑场景不静默覆盖）
   · 快捷键：Ctrl/⌘+S 触发 onSave
   只负责编辑器本身，业务字段收集与提交仍由调用方处理。
   ========================================================================== */
import { api, md, toast, escapeHtml, linkifyMentionsHtml } from './api.js?v=63375fd8';
import { attachMention } from './mention.js?v=63375fd8';
import { compressImage } from './image-compress.js?v=63375fd8';
import { renderStickersInHtml } from './stickers.js?v=63375fd8';

const DRAFT_TTL = 7 * 86400 * 1000;

/** 工具栏动作：[插入前缀, 插入后缀, 无选中时的占位文本] */
export const MD_ACTS = {
  h2: ['## ', '', ''],
  bold: ['**', '**', '加粗文字'],
  list: ['- ', '', '列表项'],
  code: ['```\n', '\n```', '代码'],
  quote: ['> ', '', ''],
  bilibili: ['\nbilibili:BV号或B站视频链接\n', '\n', 'bilibili:BV1xx411c7mD'],
  youtube: ['\n', '\n', 'https://www.youtube.com/watch?v=视频ID'],
  video: ['\nvideo: ', '\n', 'https://example.com/demo.mp4'],
  details: ['\n:::details 点击展开\n', '\n:::\n', '折叠内容'],
  tip: ['\n:::tip 提示标题\n', '\n:::\n', '提示内容'],
};

const ICONS = {
  h2: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 5v14M12 5v14M4 12h8"/><path d="M16 9h5m-2.5-2v6"/></svg>',
  bold: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M7 5h6a4 4 0 0 1 0 8H7zM7 13h7a4 4 0 0 1 0 8H7z"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/></svg>',
  code: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 8-4 4 4 4M15 8l4 4-4 4"/></svg>',
  quote: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 11H5V7h6v6c0 3-2 5-5 5"/><path d="M20 11h-5V7h6v6c0 3-2 5-5 5"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>',
  bilibili: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="15" rx="3"/><path d="m10 9 5 3-5 3z"/></svg>',
  youtube: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="15" rx="4"/><path d="m10 9 5 3-5 3z"/></svg>',
  video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="15" height="14" rx="2"/><path d="m17 10 5-3v10l-5-3z"/></svg>',
  details: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M8 18h8"/></svg>',
  tip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
  preview: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>',
};

const BUTTONS = [
  ['h2', '插入二级标题', '标题'],
  ['bold', '加粗', '加粗'],
  ['list', '无序列表', '列表'],
  ['code', '代码块', '代码'],
  ['quote', '引用', '引用'],
  ['sep'],
  ['image', '插入图片（上传）', '图片'],
  ['bilibili', '插入哔哩哔哩视频', 'B站'],
  ['youtube', '插入 YouTube 视频', 'YouTube'],
  ['video', '插入视频链接（MP4 / WebM 直链）', '视频'],
  ['details', '插入折叠块', '折叠'],
  ['tip', '插入提示框', '提示'],
];

/** 工具栏 HTML。id 前缀用于同页多实例时区分按钮 id。 */
export function mdToolbarHtml({ idPrefix = 'md', withImage = true, withPreview = true } = {}) {
  const btns = BUTTONS.filter(([k]) => withImage || k !== 'image').map(([k, title, label]) => {
    if (k === 'sep') return '<span class="sep" aria-hidden="true"></span>';
    const id = k === 'image' ? ` id="${idPrefix}-img-btn"` : '';
    return `<button type="button"${id} data-md="${k}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">${ICONS[k]}<span>${escapeHtml(label)}</span></button>`;
  }).join('');
  const preview = withPreview
    ? `<button type="button" id="${idPrefix}-preview-btn" class="md-preview-btn" data-md-preview aria-pressed="false" title="切换预览">${ICONS.preview}<span>预览</span></button>`
    : '';
  return btns + preview;
}

/**
 * 完整编辑器块 HTML（工具栏 + textarea + 预览 + 草稿提示 + 可选字数）。
 * @param {object} o
 *   - attr: textarea 的字段属性字符串，如 'data-f="content"' / 'name="content"' / 'data-edit="content"'
 *   - idPrefix: 按钮 id 前缀，同页多实例需唯一
 *   - draftTip: 是否输出草稿提示条
 *   - counter: 是否输出字数元素
 */
export function mdEditorHtml({ attr = '', value = '', rows = 12, placeholder = '', idPrefix = 'md', draftTip = true, counter = false, withImage = true, withPreview = true } = {}) {
  const tip = draftTip
    ? `<div class="md-draft-tip" data-md-draft-tip hidden><span data-md-draft-text></span><span class="md-draft-tip-acts"><button type="button" class="btn btn-soft btn-sm" data-md-draft-restore>恢复草稿</button><button type="button" class="btn btn-ghost btn-sm" data-md-draft-ignore>忽略</button></span></div>`
    : '';
  const counterHtml = counter ? `<span class="cd-counter" data-md-counter>${String(value || '').length} 字</span>` : '';
  return `<div class="md-editor" data-md-editor>
  <div class="editor-bar" role="group" aria-label="Markdown 编辑工具">${mdToolbarHtml({ idPrefix, withImage, withPreview })}</div>
  ${tip}
  <textarea class="textarea" ${attr} rows="${rows}" placeholder="${escapeHtml(placeholder)}">${escapeHtml(value)}</textarea>
  <div class="md-preview md-body" data-md-preview hidden></div>
</div>${counterHtml}`;
}

function readDraft(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d.value !== 'string') return null;
    const at = Number(d.savedAt || 0);
    if (at && Date.now() - at > DRAFT_TTL) { localStorage.removeItem(key); return null; }
    return d;
  } catch (_) { return null; }
}
function writeDraft(key, value) {
  try { localStorage.setItem(key, JSON.stringify({ v: 1, value, savedAt: Date.now() })); return true; }
  catch (_) { return false; }
}
function dropDraft(key) {
  try { localStorage.removeItem(key); } catch (_) {}
}

/**
 * 挂载编辑器行为。返回控制对象。
 * @param {object} o
 *   - root: 查询根（默认 document）
 *   - textarea / toolbar / preview / counter / draftTip: 元素或选择器
 *   - draftKey: 草稿 key，留空不启用
 *   - onChange: 每次内容变化后调用 (value) => {}
 *   - onSave: Ctrl+S 触发；返回 Promise 时自动在其后清草稿
 *   - onImageUploaded: 图片上传成功后 (out, insertedMarkdown) => {}
 *   - stickers: 预览是否渲染表情贴纸
 *   - mention: 是否启用 @ 提及（默认 true）
 *   - imageUpload: 是否启用图片上传（默认 true）
 *   - previewRender: 自定义预览渲染 (raw) => html
 */
export function mountMdEditor(o = {}) {
  const root = o.root || document;
  const pick = (sel) => (typeof sel === 'string' ? root.querySelector(sel) : (sel || null));
  const ta = pick(o.textarea || '[data-md-editor] textarea');
  if (!ta) return null;
  const editor = ta.closest('[data-md-editor]') || ta.parentElement;
  const bar = pick(o.toolbar || '[data-md-toolbar]') || editor?.querySelector('.editor-bar');
  // 预览面板用 .md-preview 定位：按钮也带 data-md-preview 属性，若用属性选择器会先命中按钮
  const pv = pick(o.preview || '.md-preview[data-md-preview]') || pick('.md-preview') || editor?.querySelector('.md-preview');
  const counter = pick(o.counter || '[data-md-counter]');
  const tip = pick(o.draftTip || '[data-md-draft-tip]') || editor?.querySelector('[data-md-draft-tip]');
  const tipText = tip?.querySelector('[data-md-draft-text]');
  const draftKey = o.draftKey || '';
  const useStickers = o.stickers !== false;
  const useMention = o.mention !== false;
  const useImage = o.imageUpload !== false;

  let previewOpen = false;
  let mention = null;
  let draftTimer = 0;
  let destroyed = false;

  const previewBtn = bar?.querySelector('[data-md-preview]') || null;
  const imageBtn = bar?.querySelector('[data-md="image"]') || editor?.querySelector('[data-md="image"]');
  const setPressed = (on) => {
    if (previewBtn) previewBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (previewBtn) {
      const sp = previewBtn.querySelector('span');
      if (sp) sp.textContent = on ? '编辑' : '预览';
    }
  };
  const renderPreview = () => {
    if (!pv) return;
    const raw = String(ta.value || '').trim();
    if (!raw) { pv.innerHTML = '<p class="text-3">暂无内容可预览</p>'; return; }
    let html = o.previewRender ? o.previewRender(raw) : md(raw);
    html = linkifyMentionsHtml(html);
    if (useStickers) html = renderStickersInHtml(html);
    pv.innerHTML = html;
  };
  const setPreview = (open) => {
    previewOpen = !!open;
    if (previewOpen) renderPreview();
    if (pv) pv.hidden = !previewOpen;
    ta.hidden = previewOpen;
    setPressed(previewOpen);
    if (!previewOpen) ta.focus();
  };
  const insertAtCursor = (before, after = '', placeholder = '') => {
    const s = ta.selectionStart ?? ta.value.length;
    const e = ta.selectionEnd ?? s;
    const sel = ta.value.slice(s, e) || placeholder;
    ta.value = ta.value.slice(0, s) + before + sel + after + ta.value.slice(e);
    ta.focus();
    ta.selectionStart = s + before.length;
    ta.selectionEnd = s + before.length + sel.length;
    changed();
  };
  const updateCounter = () => {
    if (counter) counter.textContent = `${String(ta.value || '').length} 字`;
  };
  const saveDraftNow = () => {
    if (!draftKey) return;
    clearTimeout(draftTimer);
    const v = ta.value;
    if (!String(v || '').trim()) { dropDraft(draftKey); if (tip) tip.hidden = true; return; }
    if (writeDraft(draftKey, v) && tipText) tipText.textContent = '草稿已自动保存';
  };
  const changed = () => {
    if (destroyed) return;
    updateCounter();
    if (previewOpen) renderPreview();
    if (draftKey) {
      clearTimeout(draftTimer);
      draftTimer = setTimeout(saveDraftNow, 500);
    }
    if (typeof o.onChange === 'function') { try { o.onChange(ta.value); } catch (_) {} }
  };
  const clearDraft = () => {
    if (draftKey) dropDraft(draftKey);
    clearTimeout(draftTimer);
    if (tip) tip.hidden = true;
  };

  // 工具栏
  if (bar) {
    bar.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-md], [data-md-preview]');
      if (!b || !bar.contains(b)) return;
      if (b.hasAttribute('data-md-preview')) { setPreview(!previewOpen); return; }
      const act = MD_ACTS[b.dataset.md];
      if (act) { insertAtCursor(act[0], act[1], act[2]); return; }
      if (b.dataset.md === 'image') {
        if (b.disabled) return;
        const canUpload = await ensureImageInput();
        if (canUpload) fileInput.click();
      }
    });
  }

  // 图片上传
  let fileInput = null;
  async function ensureImageInput() {
    if (!useImage) return false;
    if (fileInput) return true;
    fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif';
    fileInput.className = 'hidden';
    (root === document ? document.body : root).appendChild(fileInput);
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (!f) return;
      if (!/^image\/(png|jpe?g|webp|gif|avif)$/i.test(f.type || '')) return toast('请选择 PNG / JPG / WebP / GIF / AVIF 图片', 'error');
      if (f.size > 10 * 1024 * 1024) return toast('图片不能超过 10MB', 'error');
      const oldHtml = imageBtn ? imageBtn.innerHTML : '';
      if (imageBtn) { imageBtn.disabled = true; imageBtn.setAttribute('aria-busy', 'true'); const sp = imageBtn.querySelector('span'); if (sp) sp.textContent = '上传中…'; }
      try {
        const compressed = await compressImage(f, { maxDim: 1600, quality: 0.82 }).catch(() => f);
        const fd = new FormData();
        fd.append('file', compressed, compressed.name || f.name || 'image.png');
        const out = await api('/api/upload/image', { method: 'POST', form: fd });
        const safeName = String(f.name || 'image').replace(/[[\]()]/g, '').replace(/\.[^.]+$/, '');
        const markdown = `\n![${safeName}](${out.objectKey || ''})\n`;
        insertAtCursor(markdown, '', '');
        toast('图片已插入，可继续编辑', 'success');
        if (typeof o.onImageUploaded === 'function') { try { o.onImageUploaded(out, markdown); } catch (_) {} }
      } catch (e) {
        toast('图片上传失败：' + (e?.message || e), 'error', 4200);
      } finally {
        if (imageBtn) { imageBtn.disabled = false; imageBtn.removeAttribute('aria-busy'); imageBtn.innerHTML = oldHtml; }
      }
    });
    return true;
  }

  // 草稿提示：有草稿且与当前内容不同才提示，编辑场景不静默覆盖
  if (draftKey && tip) {
    const d = readDraft(draftKey);
    if (d && d.value && d.value !== ta.value) {
      tip.hidden = false;
      if (tipText) tipText.textContent = '检测到上次未保存的草稿';
      tip.querySelector('[data-md-draft-restore]')?.addEventListener('click', () => {
        ta.value = d.value;
        changed();
        tip.hidden = true;
        toast('已恢复草稿', 'success');
      });
      tip.querySelector('[data-md-draft-ignore]')?.addEventListener('click', () => { clearDraft(); ta.focus(); });
    }
  }

  // @ 提及
  if (useMention) mention = attachMention(ta);

  // 输入变化
  ta.addEventListener('input', changed);

  // Ctrl/⌘+S
  const onKey = (e) => {
    if (destroyed) return;
    if (!ta.isConnected) { destroyed = true; document.removeEventListener('keydown', onKey, true); return; }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && String(e.key).toLowerCase() === 's' && typeof o.onSave === 'function') {
      e.preventDefault();
      try {
        const r = o.onSave();
        if (r && typeof r.then === 'function') r.then(() => clearDraft()).catch(() => {});
        else clearDraft();
      } catch (_) {}
    }
  };
  document.addEventListener('keydown', onKey, true);
  updateCounter();

  return {
    destroy() {
      destroyed = true;
      clearTimeout(draftTimer);
      document.removeEventListener('keydown', onKey, true);
      if (mention && typeof mention.destroy === 'function') mention.destroy();
      if (fileInput && fileInput.parentNode) fileInput.parentNode.removeChild(fileInput);
    },
    insertAtCursor,
    renderPreview,
    setPreview,
    clearDraft,
    getValue: () => ta.value,
    setValue(v) { ta.value = v; changed(); },
    focus: () => ta.focus(),
    textarea: ta,
  };
}

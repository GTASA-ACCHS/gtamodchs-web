import { get, post, patch, api, apiUrl, toast, escapeHtml, fmtNum, fmtSize, md, sanitizeHtml, linkifyMentionsHtml, fieldError, clearFieldError } from './api.js?v=21edd0a7';
import { icon, boardIcon, getSiteMeta, confirmDialog } from './ui.js?v=21edd0a7';
import { attachMention } from './mention.js?v=21edd0a7';
import { loadStickers, renderStickersInHtml, attachStickerPicker } from './stickers.js?v=21edd0a7';
import { sha256File } from './sha256.js?v=21edd0a7';
import { compressImage } from './image-compress.js?v=21edd0a7';
import { uploadVideoFile } from './video-upload.js?v=21edd0a7';

const DRAFT_TTL = 7 * 86400 * 1000;
const LIB_SAVE_KEY = 'nebula.lib.saveOnUpload';

function fmtClock(ts) {
  const d = new Date(ts || Date.now());
  if (isNaN(d.getTime())) return '--:--';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}
function fmtDraftTime(ts) {
  const d = new Date(ts || Date.now());
  if (isNaN(d.getTime())) return '之前';
  return `${d.getMonth() + 1}/${d.getDate()} ${fmtClock(ts)}`;
}
function readDraft(storeKey) {
  try {
    const raw = localStorage.getItem(storeKey);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return null;
    const savedAt = Number(d.savedAt || d.at || 0);
    if (savedAt && Date.now() - savedAt > DRAFT_TTL) { localStorage.removeItem(storeKey); return null; }
    return { ...d, savedAt: savedAt || Date.now() };
  } catch (_) { return null; }
}
function writeDraft(storeKey, data) {
  try {
    localStorage.setItem(storeKey, JSON.stringify({ ...data, savedAt: Date.now() }));
    return true;
  } catch (_) { return false; }
}
function clearDraftKey(storeKey) {
  try { localStorage.removeItem(storeKey); } catch (_) {}
}

/* ---------- 图片：压缩后经服务端接口保存（本地/对象存储都可用） ---------- */
async function uploadImageToServer(file, maxDim) {
  const compressed = await compressImage(file, { maxDim, quality: 0.82 }).catch(() => file);
  const fd = new FormData();
  fd.append('file', compressed, compressed.name || file.name || 'image.png');
  const res = await api('/api/upload/image', { method: 'POST', form: fd });
  return { ...res, name: compressed.name || file.name || 'image', size: compressed.size || file.size || 0 };
}

/* ---------- 资源文件直传 ---------- */
async function uploadToStorage(file, onProgress) {
  const sign = await post('/api/upload/sign', { filename: file.name, size: file.size });
  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', sign.uploadUrl, true);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) onProgress(Math.round((ev.loaded / ev.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      reject(new Error('上传到对象存储失败（HTTP ' + xhr.status + '）—— 通常是存储桶 CORS 未放行本站域名'));
    };
    xhr.onerror = () => reject(new Error('无法连接对象存储，请检查 CORS 配置与端点地址'));
    xhr.send(file);
  });
  return { objectKey: sign.objectKey, objectName: file.name, objectSize: file.size };
}
function uploadWithProgress(url, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) onProgress(Math.round((ev.loaded / ev.total) * 100));
    };
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch (_) {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(data || {});
      else reject(new Error(data?.error || `上传失败 (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('网络错误，上传失败，请检查网络后重试'));
    xhr.send(formData);
  });
}

function addRetryBox(fieldEl, msg, onRetry) {
  if (!fieldEl) return;
  let box = fieldEl.querySelector('.cd-retry');
  if (!box) {
    box = document.createElement('div');
    box.className = 'cd-retry';
    fieldEl.appendChild(box);
  }
  box.innerHTML = `<span class="cd-retry-msg">${escapeHtml(msg)}</span><button type="button" class="btn btn-ghost btn-sm">重试</button>`;
  box.querySelector('button')?.addEventListener('click', () => { box.remove(); onRetry(); }, { once: true });
}

/* ================================================================
   发布资源
   ================================================================ */
export function initPublishResource({ root, me, editId = 0, orgPreset = '', onCancel, onEditSaved, onPublished, onHeadingChange }) {
  if (!root) return { resetToNew() {}, isDirty: () => false, flush() {} };
  const $ = (s, r = root) => r.querySelector(s);
  const $$ = (s, r = root) => Array.from(r.querySelectorAll(s));
  const originalEditId = editId > 0 ? editId : 0;
  let isEditing = originalEditId > 0;

  const form = $('#pr-form');
  const layout = $('[data-pr-layout]');
  const successPanel = $('#pr-success');
  const loadError = $('#pr-load-error');
  const headingEl = $('[data-pr-heading]');
  const descEl = $('[data-pr-desc]');
  const submitBtn = $('#pr-submit-btn');
  const cancelBtns = $$('[data-pr-cancel]');
  const titleInput = $('#pr-title-input');
  const summaryInput = $('#pr-summary');
  const contentInput = $('#pr-content-input');
  const pointsInput = $('#pr-points');
  const catSel = $('#pr-cat-select');
  const orgField = $('#pr-identity-field');
  const orgSel = $('#pr-org-select');
  const tagsInput = $('#pr-tags');
  const tagSuggest = $('#pr-tag-suggest');
  const versionInput = $('#pr-version');
  const licenseInput = $('#pr-license');
  const changelogInput = $('#pr-changelog');
  const mirrorsInput = $('#pr-mirrors');
  const externalUrlInput = $('#pr-external-url');
  const previewBtn = $('#pr-md-preview-btn');
  const previewPane = $('#pr-md-preview');
  const mdImgBtn = $('#pr-md-img-btn');
  const demoVideoInput = $('#pr-demo-video');
  const videoUploadBtn = $('#pr-video-upload-btn');
  const videoStatus = $('#pr-video-status');
  const videoStatusDefault = videoStatus ? videoStatus.textContent : '';
  const fileInput = $('#pr-file-input');
  const dropzone = $('#pr-dropzone');
  const uploadArea = $('[data-pr-file-upload]');
  const fileNote = $('[data-pr-file-note]');
  const fileHint = $('#pr-file-hint');
  const fileStatus = $('#pr-file-status');
  const saveLib = $('#pr-save-to-library');
  const storageTip = $('#pr-storage-tip');
  const dzTitle = $('#pr-dz-title');
  const dzSub = $('#pr-dz-sub');
  const uploadProgress = $('#pr-upload-progress');
  const uploadBar = $('#pr-upload-bar');
  const uploadText = $('#pr-upload-text');
  const draftNote = $('[data-pr-draft-note]');
  const draftStateEl = $('[data-pr-draft-state]');
  const titleCount = $('#pr-title-count');
  const summaryCount = $('#pr-summary-count');
  const contentCount = $('#pr-content-count');

  const draftKey = 'nebula.draft.resource.' + (me?.username || 'guest');
  let storageMode = { remote: false, ready: false, driver: 'local', ext: [], maxMb: 50 };
  let selectedFile = null;
  let fileSha256 = '';
  let fileHashPromise = null;
  let fileHashSeq = 0;
  let busy = false;
  let dirty = false;
  let published = false;
  let applyingDraft = false;
  let draftTimer = 0;
  let popularTagsLoaded = false;
  const pickers = {};

  /* ---------- 草稿偏好 ---------- */
  try { if (saveLib) saveLib.checked = localStorage.getItem(LIB_SAVE_KEY) !== '0'; } catch (_) {}
  function libSaveEnabled() { return saveLib ? saveLib.checked : true; }
  async function collectToLibrary(objectKey, originalName, size, kind) {
    if (!libSaveEnabled() || !objectKey) return;
    try {
      const ext = (String(objectKey).split('?')[0].split('.').pop() || '').toLowerCase();
      const filename = ext && !String(originalName).toLowerCase().endsWith('.' + ext)
        ? String(originalName).replace(/\.[^.]+$/, '') + '.' + ext
        : String(originalName);
      await post('/api/library/collect', {
        objectKey, filename, size: size || 0, kind, source: 'resource', sourceId: String(originalEditId || ''),
      });
    } catch (_) { /* 收录失败不影响发布 */ }
  }

  /* ---------- 字数与草稿状态 ---------- */
  function updateCounters() {
    const tl = titleInput.value.trim().length;
    if (titleCount) {
      titleCount.textContent = `${titleInput.value.length} / 100`;
      titleCount.classList.toggle('is-warn', tl > 0 && tl < 4);
      titleCount.classList.toggle('is-ok', tl >= 4);
    }
    const sl = summaryInput.value.trim().length;
    if (summaryCount) {
      summaryCount.textContent = `${summaryInput.value.length} / 300`;
      summaryCount.classList.toggle('is-warn', sl > 0 && sl < 10);
      summaryCount.classList.toggle('is-ok', sl >= 10);
    }
    if (contentCount) contentCount.textContent = `${contentInput.value.trim().length} 字`;
  }
  function setDraftState(text) { if (draftStateEl) draftStateEl.textContent = text || ''; }

  /* ---------- 模式 UI ---------- */
  function applyModeUI() {
    if (isEditing) {
      headingEl.textContent = '编辑资源';
      descEl.textContent = `编辑资源 #${originalEditId}：修改信息后保存，资源文件保持不变。`;
      submitBtn.textContent = '保存修改';
      cancelBtns.forEach((b) => { b.textContent = '取消修改'; });
      fileNote.hidden = false;
      uploadArea.hidden = true;
      if (fileHint) fileHint.hidden = true;
      const libLabel = saveLib?.closest('.lib-save-opt');
      if (libLabel) libLabel.hidden = true;
      orgSel.disabled = true;
    } else {
      headingEl.textContent = '发布资源';
      descEl.textContent = '填写完整的资源信息并上传文件。审核通过后上线展示，奖励 50 积分，下载分成 80% 归你。';
      submitBtn.textContent = '提交审核';
      cancelBtns.forEach((b) => { b.textContent = '取消'; });
      fileNote.hidden = true;
      uploadArea.hidden = false;
      if (fileHint) fileHint.hidden = false;
      const libLabel = saveLib?.closest('.lib-save-opt');
      if (libLabel) libLabel.hidden = false;
      orgSel.disabled = false;
    }
    onHeadingChange?.();
  }

  function installLeaveGuard() {
    root.__cdLeaveGuard = async () => {
      if (published) return true;
      if (busy) { toast('正在处理，请稍候…', 'info', 1800); return false; }
      if (isEditing) {
        if (!dirty) return true;
        return await confirmDialog({
          title: '放弃未保存的修改？',
          message: '当前编辑内容尚未保存，离开后将丢失。',
          confirmText: '放弃修改',
          danger: true,
        });
      }
      saveDraftNow();
      return true;
    };
  }

  /* ---------- 草稿 ---------- */
  function previewUrlOf(kind) {
    const img = $(`.cd-img-picker[data-kind="${kind}"] [data-img-preview]`);
    return img && !img.hidden ? img.getAttribute('src') || '' : '';
  }
  function collectDraft() {
    return {
      title: titleInput.value, summary: summaryInput.value, content: contentInput.value,
      categoryId: catSel.value, points: pointsInput.value, tags: tagsInput.value,
      version: versionInput.value, license: licenseInput.value,
      changelog: changelogInput.value, mirrorUrls: mirrorsInput.value,
      externalUrl: externalUrlInput.value, orgId: orgSel.value,
      demoVideo: demoVideoInput ? demoVideoInput.value.trim() : '',
      coverImage: $('#pr-cover-key').value, coverImageUrl: previewUrlOf('cover'),
      bannerImage: $('#pr-banner-key').value, bannerImageUrl: previewUrlOf('banner'),
    };
  }
  function hasDraftData(d) {
    if (!d) return false;
    return !!(
      String(d.title || '').trim() || String(d.summary || '').trim() || String(d.content || '').trim()
      || String(d.tags || '').trim() || String(d.changelog || '').trim() || String(d.mirrorUrls || '').trim()
      || String(d.demoVideo || '').trim() || d.coverImage || d.bannerImage
    );
  }
  function scheduleDraft() {
    if (isEditing || published) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraftNow, 500);
  }
  function saveDraftNow() {
    if (isEditing || published) return;
    clearTimeout(draftTimer);
    const d = collectDraft();
    if (!hasDraftData(d)) {
      clearDraftKey(draftKey);
      setDraftState('');
      return;
    }
    if (writeDraft(draftKey, d)) setDraftState(`草稿已自动保存 ${fmtClock(Date.now())}`);
  }
  function flushDraft() { if (!isEditing) saveDraftNow(); }

  function showDraftNote(savedAt) {
    if (!draftNote) return;
    draftNote.hidden = false;
    draftNote.innerHTML = `<span class="cd-draft-text">${icon('clock', 14)} 已恢复 ${escapeHtml(fmtDraftTime(savedAt))} 保存的本地草稿（资源文件需重新选择）</span><button type="button" class="btn btn-ghost btn-sm" data-discard-draft>清空草稿</button>`;
    draftNote.querySelector('[data-discard-draft]')?.addEventListener('click', clearFormFromDraft);
  }
  function restoreDraft() {
    const d = readDraft(draftKey);
    if (!hasDraftData(d)) return;
    applyingDraft = true;
    try {
      titleInput.value = d.title || '';
      summaryInput.value = d.summary || '';
      contentInput.value = d.content || '';
      pointsInput.value = d.points ?? '0';
      tagsInput.value = d.tags || '';
      versionInput.value = d.version || '';
      licenseInput.value = d.license || '';
      changelogInput.value = d.changelog || '';
      mirrorsInput.value = d.mirrorUrls || '';
      externalUrlInput.value = d.externalUrl || '';
      if (d.categoryId && [...catSel.options].some((o) => o.value === String(d.categoryId))) catSel.value = String(d.categoryId);
      if (d.orgId && [...orgSel.options].some((o) => o.value === String(d.orgId))) orgSel.value = String(d.orgId);
      if (d.coverImage) pickers.cover?.set(d.coverImage || '', d.coverImageUrl || '');
      if (d.bannerImage) pickers.banner?.set(d.bannerImage || '', d.bannerImageUrl || '');
      if (demoVideoInput && d.demoVideo) {
        demoVideoInput.value = d.demoVideo;
        if (videoStatus) { videoStatus.textContent = `已从草稿恢复视频地址：${d.demoVideo}`; videoStatus.classList.add('is-ok'); }
      }
    } finally { applyingDraft = false; }
    updateCounters();
    renderTagChips();
    if (!previewPane.hidden) renderPreview();
    showDraftNote(d.savedAt);
    setDraftState(`已恢复本地草稿（${fmtDraftTime(d.savedAt)}）`);
  }
  function clearFormFromDraft() {
    clearDraftKey(draftKey);
    clearTimeout(draftTimer);
    if (draftNote) draftNote.hidden = true;
    setDraftState('');
    titleInput.value = '';
    summaryInput.value = '';
    contentInput.value = '';
    pointsInput.value = '0';
    tagsInput.value = '';
    versionInput.value = '';
    licenseInput.value = '';
    changelogInput.value = '';
    mirrorsInput.value = '';
    externalUrlInput.value = '';
    if (demoVideoInput) demoVideoInput.value = '';
    if (videoStatus) { videoStatus.textContent = videoStatusDefault; videoStatus.classList.remove('is-ok', 'is-error'); }
    catSel.value = '';
    if (orgSel && [...orgSel.options].some((o) => o.value === '')) orgSel.value = '';
    pickers.cover?.set('', '');
    pickers.banner?.set('', '');
    previewPane.hidden = true;
    contentInput.hidden = false;
    setPreviewPressed(false);
    clearFormErrors();
    updateCounters();
    renderTagChips();
    titleInput.focus();
  }

  /* ---------- 字段错误 ---------- */
  function clearFormErrors() {
    $$('.is-invalid', form).forEach((el) => clearFieldError(el));
    $$('.cs-control[aria-invalid="true"]', form).forEach((c) => c.removeAttribute('aria-invalid'));
    $$('.img-picker.is-invalid', form).forEach((c) => c.classList.remove('is-invalid'));
    $$('.dropzone.is-invalid', form).forEach((c) => c.classList.remove('is-invalid'));
  }
  function failField(el, msg) {
    fieldError(el, msg);
    return false;
  }
  function failSelect(sel, msg) {
    fieldError(sel, msg);
    const ctrl = sel.closest('.cs')?.querySelector('.cs-control');
    if (ctrl) {
      ctrl.setAttribute('aria-invalid', 'true');
      try { ctrl.focus(); } catch (_) {}
    }
    return false;
  }

  /* ---------- 图片选择器 ---------- */
  function setupPicker(kind) {
    const wrapEl = $(`.cd-img-picker[data-kind="${kind}"]`);
    if (!wrapEl) return;
    const input = wrapEl.querySelector('input[type="file"]');
    const drop = wrapEl.querySelector('[data-img-drop]');
    const ph = wrapEl.querySelector('[data-img-ph]');
    const img = wrapEl.querySelector('[data-img-preview]');
    const clearBtn = wrapEl.querySelector('[data-img-clear]');
    const status = wrapEl.querySelector('[data-img-status]');
    const keyInput = wrapEl.querySelector('input[type="hidden"]');
    const defaultStatus = status ? status.textContent : '';
    let uploading = false;

    function setVal(key, url) {
      if (keyInput) keyInput.value = key || '';
      if (url) {
        img.src = url;
        img.hidden = false;
        ph.hidden = true;
        clearBtn.hidden = false;
        drop.classList.add('has-img');
      } else {
        img.hidden = true;
        img.removeAttribute('src');
        ph.hidden = false;
        clearBtn.hidden = true;
        drop.classList.remove('has-img');
        if (status) {
          status.textContent = defaultStatus;
          status.classList.remove('is-ok', 'is-error');
        }
      }
    }
    async function handleFile(file) {
      if (!file || uploading) return;
      if (!/^image\/(png|jpe?g|webp|gif|avif)$/i.test(file.type || '')) {
        if (status) { status.textContent = '仅支持 PNG / JPG / WebP / GIF / AVIF 图片'; status.classList.add('is-error'); }
        toast('仅支持 PNG / JPG / WebP / GIF / AVIF 图片', 'error');
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        if (status) { status.textContent = '图片不能超过 10MB'; status.classList.add('is-error'); }
        toast('图片不能超过 10MB', 'error');
        return;
      }
      uploading = true;
      drop.classList.add('is-busy');
      input.setAttribute('aria-busy', 'true');
      if (status) { status.textContent = '正在压缩并上传…'; status.classList.remove('is-ok', 'is-error'); }
      try {
        const out = await uploadImageToServer(file, kind === 'cover' ? 1200 : 1920);
        setVal(out.objectKey || '', out.url || URL.createObjectURL(file));
        if (status) { status.textContent = '已上传，可继续填写'; status.classList.add('is-ok'); }
        collectToLibrary(out.objectKey || '', out.name || file.name, out.size || file.size, 'image');
        markEdited();
      } catch (e) {
        if (status) { status.textContent = '上传失败：' + (e.message || e); status.classList.add('is-error'); }
        toast('图片上传失败：' + (e.message || e), 'error', 4200);
      } finally {
        uploading = false;
        drop.classList.remove('is-busy');
        input.removeAttribute('aria-busy');
      }
    }

    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      input.value = '';
      if (f) handleFile(f);
    });
    ['dragenter', 'dragover'].forEach((evt) => drop.addEventListener(evt, (e) => {
      e.preventDefault();
      if (!uploading) drop.classList.add('drag');
    }));
    drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      drop.classList.remove('drag');
      const f = e.dataTransfer?.files?.[0];
      if (f) handleFile(f);
    });
    clearBtn.addEventListener('click', () => {
      setVal('', '');
      markEdited();
      input.focus();
    });
    pickers[kind] = { set: setVal, uploading: () => uploading };
  }

  /* ---------- Markdown 编辑 ---------- */
  function setPreviewPressed(on) {
    if (!previewBtn) return;
    previewBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    const sp = previewBtn.querySelector('span');
    if (sp) sp.textContent = on ? '编辑' : '预览';
  }
  function renderPreview() {
    const raw = contentInput.value.trim();
    previewPane.innerHTML = raw ? linkifyMentionsHtml(md(raw)) : '<p class="text-3">暂无内容可预览</p>';
  }
  function insertAtCursor(before, after = '', placeholder = '') {
    const s = contentInput.selectionStart;
    const e = contentInput.selectionEnd;
    const text = contentInput.value;
    const sel = text.slice(s, e) || placeholder;
    contentInput.value = text.slice(0, s) + before + sel + after + text.slice(e);
    contentInput.focus();
    contentInput.selectionStart = s + before.length;
    contentInput.selectionEnd = s + before.length + sel.length;
    updateCounters();
    if (!previewPane.hidden) renderPreview();
    markEdited();
  }
  const mdActs = {
    video: ['\nvideo: ', '\n', 'https://example.com/demo.mp4'],
    h2: ['## ', '', ''],
    bold: ['**', '**', '加粗文字'],
    list: ['- ', '', '列表项'],
    code: ['```\n', '\n```', '代码'],
    quote: ['> ', '', ''],
    bilibili: ['\nbilibili:BV号或B站视频链接\n', '\n', 'bilibili:BV1xx411c7mD'],
    youtube: ['\n', '\n', 'https://www.youtube.com/watch?v=视频ID'],
    details: ['\n:::details 点击展开\n', '\n:::\n', '折叠内容'],
    tip: ['\n:::tip 提示标题\n', '\n:::\n', '提示内容'],
  };
  $$('[data-md]', form).forEach((b) => b.addEventListener('click', () => {
    const act = mdActs[b.dataset.md];
    if (act) insertAtCursor(act[0], act[1], act[2]);
  }));
  previewBtn.addEventListener('click', () => {
    const opening = previewPane.hidden;
    if (opening) {
      renderPreview();
      previewPane.hidden = false;
      contentInput.hidden = true;
    } else {
      previewPane.hidden = true;
      contentInput.hidden = false;
    }
    setPreviewPressed(opening);
    if (!opening) contentInput.focus();
  });
  attachMention(contentInput);

  /* 正文插图 */
  const mdImgInput = document.createElement('input');
  mdImgInput.type = 'file';
  mdImgInput.accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif';
  mdImgInput.className = 'hidden';
  root.appendChild(mdImgInput);
  mdImgBtn.addEventListener('click', () => {
    if (mdImgBtn.disabled) return;
    mdImgInput.click();
  });
  mdImgInput.addEventListener('change', async () => {
    const f = mdImgInput.files && mdImgInput.files[0];
    mdImgInput.value = '';
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp|gif|avif)$/i.test(f.type || '')) return toast('请选择 PNG / JPG / WebP / GIF / AVIF 图片', 'error');
    if (f.size > 10 * 1024 * 1024) return toast('图片不能超过 10MB', 'error');
    const oldHtml = mdImgBtn.innerHTML;
    mdImgBtn.disabled = true;
    mdImgBtn.setAttribute('aria-busy', 'true');
    mdImgBtn.innerHTML = '<span>上传中…</span>';
    try {
      const out = await uploadImageToServer(f, 1600);
      collectToLibrary(out.objectKey || '', out.name || f.name, out.size || f.size, 'image');
      const safeName = String(f.name || 'image').replace(/[[\]]/g, '');
      insertAtCursor(`\n![${safeName}](${out.objectKey})\n`, '', '');
      toast('图片已插入，可继续编辑说明文字', 'success');
    } catch (e) {
      toast(e.message || '图片上传失败', 'error', 4200);
    } finally {
      mdImgBtn.disabled = false;
      mdImgBtn.removeAttribute('aria-busy');
      mdImgBtn.innerHTML = oldHtml;
    }
  });

  /* ---------- 标签建议 ---------- */
  function parseTags() {
    return tagsInput.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
  }
  function renderTagChips() {
    if (!tagSuggest || tagSuggest.hidden) return;
    const cur = new Set(parseTags().map((t) => t.toLowerCase()));
    tagSuggest.querySelectorAll('[data-tag]').forEach((b) => {
      const name = b.dataset.tag || '';
      const on = cur.has(name.toLowerCase());
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (!b.dataset.baseText) b.dataset.baseText = b.textContent;
      b.textContent = (on ? '✓ ' : '') + b.dataset.baseText;
    });
  }
  function toggleTag(name) {
    const list = parseTags();
    const i = list.findIndex((t) => t.toLowerCase() === name.toLowerCase());
    if (i >= 0) list.splice(i, 1); else list.push(name);
    tagsInput.value = list.join(',');
    renderTagChips();
    updateCounters();
    markEdited();
  }
  async function loadTagSuggestions() {
    if (popularTagsLoaded || !tagSuggest) return;
    popularTagsLoaded = true;
    try {
      const d = await get('/api/resources/tags');
      const names = (d.items || []).map((x) => String(x.name || '').trim()).filter(Boolean).slice(0, 12);
      if (!names.length) return;
      tagSuggest.innerHTML = '<span class="cd-tag-label">常用标签</span>' + names.map((n) =>
        `<button type="button" class="cd-tag-chip" data-tag="${escapeHtml(n)}" aria-pressed="false">${escapeHtml(n)}</button>`
      ).join('');
      tagSuggest.hidden = false;
      tagSuggest.onclick = (e) => {
        const b = e.target.closest('[data-tag]');
        if (b) toggleTag(b.dataset.tag);
      };
      renderTagChips();
    } catch (_) { popularTagsLoaded = false; }
  }

  /* ---------- 文件选择 ---------- */
  function resetFileState() {
    selectedFile = null;
    fileSha256 = '';
    fileHashPromise = null;
    fileHashSeq++;
    dropzone.classList.remove('has-file', 'over-limit', 'need-attention');
    dzTitle.textContent = '点击选择文件，或拖拽到此处';
    const exts = Array.isArray(storageMode.ext) && storageMode.ext.length ? storageMode.ext.join(' / ') : '常见格式';
    dzSub.textContent = `支持 ${exts}，点击选择或拖入`;
    if (fileStatus) {
      fileStatus.classList.add('hidden');
      fileStatus.textContent = '';
    }
  }
  function setFile(f) {
    if (!f) return;
    clearFieldError(fileInput);
    const limitMb = Number(storageMode.maxMb) || 500;
    const limit = limitMb * 1024 * 1024;
    if (f.size > limit) {
      resetFileState();
      dropzone.classList.add('over-limit');
      dzTitle.textContent = '文件太大，未被选中';
      dzSub.textContent = `${f.name} · ${fmtSize(f.size)}，上限 ${limitMb}MB`;
      if (fileStatus) {
        fileStatus.className = 'file-status error';
        fileStatus.textContent = `文件 ${f.name}（${fmtSize(f.size)}）超过上限 ${limitMb}MB，请压缩后再传`;
      }
      toast(`文件 ${fmtSize(f.size)} 超过上限 ${limitMb}MB`, 'error', 5200);
      return;
    }
    const allowedExt = Array.isArray(storageMode.ext) && storageMode.ext.length
      ? storageMode.ext.map((x) => String(x).toLowerCase())
      : null;
    if (allowedExt) {
      const ext = (String(f.name).split('.').pop() || '').toLowerCase();
      if (!allowedExt.includes(ext)) {
        resetFileState();
        if (fileStatus) {
          fileStatus.className = 'file-status error';
          fileStatus.textContent = `不支持的文件类型：${f.name}（仅支持 ${allowedExt.join(' / ')}）`;
        }
        toast(`仅支持 ${allowedExt.join(' / ')} 格式的文件`, 'error');
        return;
      }
    }
    selectedFile = f;
    dropzone.classList.remove('over-limit');
    dropzone.classList.add('has-file');
    dzTitle.textContent = f.name;
    dzSub.textContent = `${fmtSize(f.size)} · 点击可更换`;
    if (fileStatus) {
      fileStatus.className = 'file-status ok';
      fileStatus.textContent = `已选择：${f.name} · ${fmtSize(f.size)} · 正在计算校验和…`;
    }
    const seq = ++fileHashSeq;
    fileSha256 = '';
    fileHashPromise = sha256File(f).then((hash) => {
      if (seq !== fileHashSeq) return '';
      fileSha256 = hash;
      if (fileStatus && fileStatus.classList.contains('ok')) {
        fileStatus.textContent = `已选择：${f.name} · ${fmtSize(f.size)} · 校验和已就绪`;
      }
      return hash;
    }).catch(() => {
      if (seq === fileHashSeq && fileStatus && fileStatus.classList.contains('ok')) {
        fileStatus.textContent = `已选择：${f.name} · ${fmtSize(f.size)}`;
      }
      return '';
    });
    markEdited();
  }
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('drag'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag');
    const f = e.dataTransfer?.files?.[0];
    if (f) setFile(f);
  });
  fileInput.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    if (f) setFile(f);
  });

  /* ---------- 数据加载 ---------- */
  async function loadStorageMode() {
    try {
      const d = await get('/api/upload/storage');
      storageMode = { ...storageMode, ...(d || {}) };
      if (Array.isArray(storageMode.ext) && storageMode.ext.length) {
        fileInput.accept = storageMode.ext.map((e) => '.' + e).join(',');
        dzSub.textContent = `支持 ${storageMode.ext.join(' / ')}，点击选择或拖入`;
        if (fileHint) fileHint.textContent = `支持 ${storageMode.ext.join(' / ')}；也可以填写下方外链地址。`;
      }
      if (storageMode.remote && storageMode.ready) {
        storageTip.textContent = '文件将直接上传到对象存储，不经过本站';
        storageTip.classList.remove('hidden');
      }
    } catch (_) {}
  }
  async function loadCategories() {
    const field = catSel.closest('.field');
    try {
      const d = await get('/api/resources/categories');
      const cats = d.items || [];
      const keep = catSel.value;
      catSel.innerHTML = '<option value="">请选择分类</option>' + cats.map((c) =>
        `<option value="${Number(c.id)}">${escapeHtml(c.name || '')}</option>`
      ).join('');
      if (keep && cats.some((c) => String(c.id) === String(keep))) catSel.value = keep;
      field?.querySelector('.cd-retry')?.remove();
    } catch (e) {
      catSel.innerHTML = '<option value="">分类加载失败</option>';
      addRetryBox(field, '分类加载失败：' + (e.message || e), loadCategories);
    }
  }
  async function loadOrgs() {
    try {
      const d = await get('/api/orgs/mine');
      const orgs = d.publishable || [];
      if (!orgs.length) {
        orgField.hidden = true;
        return;
      }
      const keep = orgSel.value;
      orgSel.innerHTML = '<option value="">个人名义</option>' + orgs.map((o) =>
        `<option value="${Number(o.id)}"${o.slug === orgPreset ? ' selected' : ''}>${escapeHtml(o.name || '')}（${escapeHtml(o.roleLabel || '成员')}）</option>`
      ).join('');
      if (keep && [...orgSel.options].some((o) => o.value === keep)) orgSel.value = keep;
      orgField.hidden = false;
    } catch (_) {
      orgField.hidden = true;
    }
  }
  async function loadEditData() {
    try {
      const d = await get('/api/resources/' + originalEditId);
      const r = d.resource || {};
      titleInput.value = r.title || '';
      summaryInput.value = r.summary || '';
      contentInput.value = r.content || '';
      pointsInput.value = r.points ?? 0;
      const catId = Number(r.category?.id || 0);
      if (catId > 0) {
        if (![...catSel.options].some((o) => o.value === String(catId))) {
          const opt = document.createElement('option');
          opt.value = String(catId);
          opt.textContent = r.category?.name || `分类 #${catId}`;
          catSel.appendChild(opt);
        }
        catSel.value = String(catId);
      }
      tagsInput.value = Array.isArray(r.tags) ? r.tags.join(',') : (r.tags || '');
      versionInput.value = r.version || '';
      licenseInput.value = r.license || '';
      changelogInput.value = r.changelog || '';
      mirrorsInput.value = Array.isArray(r.mirrorUrls) ? r.mirrorUrls.join('\n') : (r.mirrorUrls || '');
      externalUrlInput.value = r.externalUrl || '';
      if (demoVideoInput) demoVideoInput.value = r.demoVideo || '';
      if (videoStatus && r.demoVideo) { videoStatus.textContent = '已设置视频；可留空后保存以移除'; videoStatus.classList.add('is-ok'); }
      pickers.cover?.set(r.coverImageKey || '', r.coverImage || '');
      pickers.banner?.set(r.bannerImageKey || '', r.bannerImage || '');
      if (r.org && r.org.id) {
        const oid = String(Number(r.org.id));
        if (![...orgSel.options].some((o) => o.value === oid)) {
          const opt = document.createElement('option');
          opt.value = oid;
          opt.textContent = `${r.org.name || '组织'}（当前署名）`;
          orgSel.appendChild(opt);
        }
        orgSel.value = oid;
        orgField.hidden = false;
      }
      orgSel.disabled = true;
      updateCounters();
      renderTagChips();
      dirty = false;
      root.classList.add('is-editing');
    } catch (e) {
      loadError.hidden = false;
      loadError.innerHTML = `<span>加载资源 #${originalEditId} 失败：${escapeHtml(e.message || e)}</span><button type="button" class="btn btn-ghost btn-sm" data-goto="content">返回内容管理</button>`;
      layout.hidden = true;
    }
  }

  /* ---------- 提交状态 ---------- */
  function setBusy(on, label) {
    busy = on;
    submitBtn.disabled = on;
    if (on) {
      if (label) submitBtn.textContent = label;
    } else {
      submitBtn.textContent = isEditing ? '保存修改' : '提交审核';
    }
    cancelBtns.forEach((b) => { b.disabled = on; });
  }
  function setProgress(pct, text) {
    uploadProgress.hidden = false;
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    uploadBar.style.width = p + '%';
    uploadProgress.setAttribute('aria-valuenow', String(p));
    if (text) uploadText.textContent = text;
  }

  function resetToNew() {
    isEditing = false;
    published = false;
    busy = false;
    dirty = false;
    applyingDraft = false;
    root.classList.remove('is-editing');
    root.__cdLeaveGuard = null;
    if (form) form.reset();
    titleInput.value = '';
    summaryInput.value = '';
    contentInput.value = '';
    pointsInput.value = '0';
    tagsInput.value = '';
    versionInput.value = '';
    licenseInput.value = '';
    changelogInput.value = '';
    mirrorsInput.value = '';
    externalUrlInput.value = '';
    if (demoVideoInput) demoVideoInput.value = '';
    if (videoStatus) { videoStatus.textContent = videoStatusDefault; videoStatus.classList.remove('is-ok', 'is-error'); }
    if (catSel && [...catSel.options].some((o) => o.value === '')) catSel.value = '';
    if (orgSel && [...orgSel.options].some((o) => o.value === '')) orgSel.value = '';
    pickers.cover?.set('', '');
    pickers.banner?.set('', '');
    if (saveLib) { try { saveLib.checked = localStorage.getItem(LIB_SAVE_KEY) !== '0'; } catch (_) {} }
    resetFileState();
    uploadProgress.hidden = true;
    uploadBar.style.width = '0';
    uploadProgress.setAttribute('aria-valuenow', '0');
    previewPane.hidden = true;
    contentInput.hidden = false;
    setPreviewPressed(false);
    if (draftNote) draftNote.hidden = true;
    setDraftState('');
    clearTimeout(draftTimer);
    clearFormErrors();
    clearDraftKey(draftKey);
    applyModeUI();
    updateCounters();
    renderTagChips();
    setBusy(false);
    installLeaveGuard();
  }

  function showSuccess(res) {
    const id = Number(res.id) || 0;
    const approved = res.status === 'approved' || res.status === 'published';
    layout.hidden = true;
    successPanel.hidden = false;
    successPanel.innerHTML = `
      <div class="cd-success-ico" aria-hidden="true">${icon('check', 24)}</div>
      <div class="cd-success-body">
        <h3 class="cd-success-title">${approved ? '资源已发布上线' : '资源已提交审核'}</h3>
        <p class="cd-success-desc">${approved ? '你的资源已公开展示，可随时在「内容管理」中修改。' : '审核通常在 24 小时内完成；通过后会通知你，并获得积分奖励。'}</p>
        <div class="cd-success-actions">
          ${id ? `<a class="btn btn-primary btn-sm" href="resource.html?id=${id}">查看资源页</a>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" data-goto="content" data-content-type="resource">管理我的内容</button>
          <button type="button" class="btn btn-ghost btn-sm" data-pr-again>继续发布资源</button>
        </div>
      </div>`;
    successPanel.querySelector('[data-pr-again]')?.addEventListener('click', () => {
      resetToNew();
      successPanel.hidden = true;
      layout.hidden = false;
      titleInput.focus();
    });
    try { root.scrollIntoView({ block: 'start' }); } catch (_) {}
  }

  /* ---------- 事件 ---------- */
  function markEdited() {
    if (applyingDraft) return;
    dirty = true;
    scheduleDraft();
  }
  form.addEventListener('input', (e) => {
    const t = e.target;
    if (t.classList?.contains('is-invalid')) clearFieldError(t);
    updateCounters();
    if (t === tagsInput) renderTagChips();
    if (t === contentInput && !previewPane.hidden) renderPreview();
    markEdited();
  });
  form.addEventListener('change', (e) => {
    const t = e.target;
    if (t === catSel) {
      clearFieldError(catSel);
      catSel.closest('.cs')?.querySelector('.cs-control')?.removeAttribute('aria-invalid');
    }
    if (t === orgSel) {
      clearFieldError(orgSel);
      orgSel.closest('.cs')?.querySelector('.cs-control')?.removeAttribute('aria-invalid');
    }
    if (t.classList?.contains('is-invalid')) clearFieldError(t);
    markEdited();
  });
  saveLib?.addEventListener('change', () => {
    try { localStorage.setItem(LIB_SAVE_KEY, saveLib.checked ? '1' : '0'); } catch (_) {}
    markEdited();
  });
  cancelBtns.forEach((b) => b.addEventListener('click', () => onCancel?.(isEditing)));

  tagsInput.addEventListener('focus', loadTagSuggestions);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy || published) return;
    clearFormErrors();
    const title = titleInput.value.trim();
    const summary = summaryInput.value.trim();
    const content = contentInput.value.trim();
    const categoryId = Number(catSel.value || 0);
    const pointsRaw = String(pointsInput.value || '').trim();
    const points = Number(pointsRaw || 0);
    const externalUrl = externalUrlInput.value.trim();

    if (title.length < 4) return failField(titleInput, '标题至少 4 个字');
    if (!categoryId) return failSelect(catSel, '请选择分类');
    if (summary.length < 10) return failField(summaryInput, '简介至少 10 个字');
    if (content.length < 20) return failField(contentInput, '详细说明至少 20 个字');
    if (pointsRaw !== '' && (!Number.isFinite(points) || points < 0 || points > 999)) return failField(pointsInput, '下载积分需为 0–999 之间的整数');
    if (externalUrl && !/^https?:\/\//i.test(externalUrl)) return failField(externalUrlInput, '外链地址需以 http:// 或 https:// 开头');
    if (!isEditing && !selectedFile && !externalUrl) {
      const overLimit = dropzone.classList.contains('over-limit');
      dropzone.classList.add('need-attention');
      setTimeout(() => dropzone.classList.remove('need-attention'), 2200);
      if (!overLimit) return failField(fileInput, '请选择资源文件，或填写外链地址');
      fileInput.focus();
      toast('文件超出大小上限，未被选中。请压缩后重新选择，或改用外链地址', 'error', 5000);
      return;
    }

    if (isEditing) {
      setBusy(true, '保存中…');
      try {
        const saveRes = await patch('/api/resources/' + originalEditId, {
          title, summary, content, categoryId, points,
          tags: tagsInput.value.trim(),
          version: versionInput.value.trim(),
          license: licenseInput.value.trim(),
          changelog: changelogInput.value.trim(),
          mirrorUrls: mirrorsInput.value.trim(),
          externalUrl,
          demoVideo: demoVideoInput ? demoVideoInput.value.trim() : '',
          coverImage: $('#pr-cover-key').value,
          bannerImage: $('#pr-banner-key').value,
        });
        published = true;
        dirty = false;
        root.__cdLeaveGuard = null;
        toast(saveRes && saveRes.notified > 0 ? `资源已保存，已通知 ${saveRes.notified} 位订阅者` : '资源已保存', 'success');
        onEditSaved?.({ id: originalEditId });
      } catch (err) {
        toast(err.message || '保存失败，请稍后重试', 'error', 4500);
        setBusy(false);
      }
      return;
    }

    const fd = new FormData();
    fd.append('title', title);
    fd.append('summary', summary);
    fd.append('content', content);
    fd.append('categoryId', String(categoryId));
    fd.append('orgId', orgSel.value || '');
    fd.append('points', String(Number.isFinite(points) ? points : 0));
    fd.append('tags', tagsInput.value.trim());
    fd.append('version', versionInput.value.trim());
    fd.append('license', licenseInput.value.trim());
    fd.append('externalUrl', externalUrl);
    fd.append('demoVideo', demoVideoInput ? demoVideoInput.value.trim() : '');
    fd.append('coverImage', $('#pr-cover-key').value || '');
    fd.append('bannerImage', $('#pr-banner-key').value || '');
    fd.append('changelog', changelogInput.value.trim());
    fd.append('mirrorUrls', mirrorsInput.value.trim());

    setBusy(true, '提交中…');
    setProgress(0, '准备上传…');
    try {
      const useRemote = !!selectedFile && storageMode.remote && storageMode.ready;
      if (selectedFile) {
        setProgress(0, '正在计算文件校验和…');
        if (fileHashPromise) { try { await fileHashPromise; } catch (_) {} }
        fd.append('fileSha256', fileSha256 || '');
      }
      if (useRemote) {
        const obj = await uploadToStorage(selectedFile, (pct) => {
          setProgress(pct, pct < 100 ? `直传中… ${pct}%` : '文件已上传，正在提交审核…');
        });
        fd.append('objectKey', obj.objectKey);
        fd.append('objectName', obj.objectName);
        fd.append('objectSize', String(obj.objectSize));
        collectToLibrary(obj.objectKey, obj.objectName, obj.objectSize, 'archive');
      } else if (selectedFile) {
        fd.append('file', selectedFile);
      }
      const res = await uploadWithProgress(apiUrl('/api/resources'), fd, (pct) => {
        if (!useRemote) setProgress(pct, pct < 100 ? `上传中… ${pct}%` : '上传完成，正在提交审核…');
      });
      published = true;
      dirty = false;
      clearTimeout(draftTimer);
      clearDraftKey(draftKey);
      root.__cdLeaveGuard = null;
      setBusy(false);
      uploadProgress.hidden = true;
      onPublished?.({ id: res.id, status: res.status });
      showSuccess(res);
      toast(res.message || '提交成功', 'success', 4200);
    } catch (err) {
      toast(err.message || '提交失败，请稍后重试', 'error', 5200);
      setBusy(false);
      uploadProgress.hidden = true;
    }
  });

  window.addEventListener('beforeunload', (e) => {
    if (!published && isEditing && dirty) { e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('pagehide', () => { if (!isEditing && !published) flushDraft(); });

  /* ---------- 演示视频上传 ---------- */
  const demoVideoFile = document.createElement('input');
  demoVideoFile.type = 'file';
  demoVideoFile.accept = 'video/mp4,video/webm,.mp4,.webm';
  demoVideoFile.className = 'hidden';
  root.appendChild(demoVideoFile);
  videoUploadBtn?.addEventListener('click', () => {
    if (videoUploadBtn.disabled) return;
    demoVideoFile.click();
  });
  demoVideoFile.addEventListener('change', async () => {
    const f = demoVideoFile.files && demoVideoFile.files[0];
    demoVideoFile.value = '';
    if (!f) return;
    if (!/\.(mp4|webm)$/i.test(f.name || '')) return toast('仅支持 MP4 / WebM 视频', 'error');
    const oldLabel = videoUploadBtn.textContent;
    videoUploadBtn.disabled = true;
    videoUploadBtn.textContent = '上传中…';
    if (videoStatus) { videoStatus.textContent = '正在上传视频…'; videoStatus.classList.remove('is-ok', 'is-error'); }
    try {
      const out = await uploadVideoFile(f, (pct) => {
        videoUploadBtn.textContent = `上传中 ${pct}%`;
        if (videoStatus) videoStatus.textContent = `正在上传 ${f.name}：${pct}%`;
      });
      if (!out.key) throw new Error('上传成功但未返回视频地址');
      demoVideoInput.value = out.key;
      if (videoStatus) { videoStatus.textContent = `已上传：${f.name}（${fmtSize(f.size)}），保存后生效`; videoStatus.classList.add('is-ok'); }
      toast('视频已上传，保存后详情页会显示播放器', 'success', 3600);
      markEdited();
    } catch (e) {
      if (videoStatus) { videoStatus.textContent = '上传失败：' + (e.message || e); videoStatus.classList.add('is-error'); }
      toast(e.message || '视频上传失败', 'error', 4200);
    } finally {
      videoUploadBtn.disabled = false;
      videoUploadBtn.textContent = oldLabel;
    }
  });

  /* ---------- 初始 ---------- */
  setupPicker('cover');
  setupPicker('banner');
  applyModeUI();
  installLeaveGuard();
  updateCounters();
  loadTagSuggestions();

  (async () => {
    await Promise.all([loadStorageMode(), loadCategories(), loadOrgs()]);
    if (isEditing) await loadEditData();
    else restoreDraft();
    updateCounters();
    renderTagChips();
    if (!previewPane.hidden) renderPreview();
  })();

  return {
    resetToNew,
    isDirty: () => dirty,
    flush: flushDraft,
  };
}

/* ================================================================
   发布主题
   ================================================================ */
export function initPublishTopic({ root, me, editId = 0, boardPreset = '', orgPreset = '', onCancel, onEditSaved, onPublished, onHeadingChange }) {
  if (!root) return { resetToNew() {}, isDirty: () => false, flush() {} };
  const $ = (s, r = root) => r.querySelector(s);
  const $$ = (s, r = root) => Array.from(r.querySelectorAll(s));
  const originalEditId = editId > 0 ? editId : 0;
  let isEditing = originalEditId > 0;

  const form = $('#tp-form');
  const layout = $('[data-tp-layout]');
  const successPanel = $('#tp-success');
  const loadError = $('#tp-load-error');
  const headingEl = $('[data-tp-heading]');
  const descEl = $('[data-tp-desc]');
  const submitBtn = $('#tp-submit-btn');
  const cancelBtns = $$('[data-tp-cancel]');
  const boardPicker = $('#tp-board-picker');
  const orgField = $('#tp-identity-field');
  const orgSel = $('#tp-org-select');
  const titleInput = $('#tp-title-input');
  const contentInput = $('#tp-content-input');
  const titleCount = $('#tp-title-count');
  const contentCount = $('#tp-content-count');
  const previewPane = $('#tp-preview');
  const tabWrite = $('#tp-tab-write');
  const tabPreview = $('#tp-tab-preview');
  const stickerBtn = $('#tp-sticker-btn');
  const draftNote = $('[data-tp-draft-note]');
  const draftStateEl = $('[data-tp-draft-state]');
  const tipsHost = $('#tp-post-tips');

  const draftKey = 'nebula.draft.topic.' + (me?.username || 'guest');
  let boards = [];
  let busy = false;
  let dirty = false;
  let published = false;
  let applyingDraft = false;
  let draftTimer = 0;

  /* ---------- 模式 UI ---------- */
  function applyModeUI() {
    if (isEditing) {
      headingEl.textContent = '编辑主题';
      descEl.textContent = `编辑主题 #${originalEditId}：修改标题或正文后保存，板块保持不变。`;
      submitBtn.textContent = '保存修改';
      cancelBtns.forEach((b) => { b.textContent = '取消修改'; });
      orgField.hidden = true;
    } else {
      headingEl.textContent = '发布主题';
      descEl.textContent = '在社区论坛发起新主题。标题至少 6 个字，正文至少 10 个字，发布奖励 +5 积分。';
      submitBtn.textContent = '发布主题';
      cancelBtns.forEach((b) => { b.textContent = '取消'; });
    }
    onHeadingChange?.();
  }

  function installLeaveGuard() {
    root.__cdLeaveGuard = async () => {
      if (published) return true;
      if (busy) { toast('正在处理，请稍候…', 'info', 1800); return false; }
      if (isEditing) {
        if (!dirty) return true;
        return await confirmDialog({
          title: '放弃未保存的修改？',
          message: '当前编辑内容尚未保存，离开后将丢失。',
          confirmText: '放弃修改',
          danger: true,
        });
      }
      saveDraftNow();
      return true;
    };
  }

  /* ---------- 板块 ---------- */
  function syncPicker() {
    $$('.rf-picker-item', boardPicker).forEach((el) => {
      const input = el.querySelector('input');
      el.classList.toggle('is-checked', !!(input && input.checked));
    });
  }
  function selectedBoardInput() {
    return boardPicker.querySelector('input[name="boardId"]:checked');
  }
  async function loadBoards() {
    try {
      const d = await get('/api/forum/boards');
      boards = d.items || [];
      const desired = String(boardPreset || '').trim();
      const presetBoard = boards.find((b) => b.slug === desired) || null;
      const fallback = presetBoard || boards.find((b) => b.slug === 'general') || boards[0] || null;
      const selectedId = fallback ? Number(fallback.id) : 0;
      boardPicker.innerHTML = boards.length ? boards.map((b) => {
        const on = Number(b.id) === selectedId;
        return `
          <label class="rf-picker-item${on ? ' is-checked' : ''}" style="--c:${escapeHtml(b.color || '#7c5cff')}">
            <input type="radio" name="boardId" value="${Number(b.id)}"${on ? ' checked' : ''}>
            <span class="rf-picker-ico" aria-hidden="true">${boardIcon(b, 16)}</span>
            <span style="min-width:0;flex:1">
              <span class="rf-picker-name" style="display:block">${escapeHtml(b.name || '')}</span>
              <span class="rf-picker-desc" style="display:block">${sanitizeHtml(b.description || '', { inline: true })}</span>
            </span>
            <span class="rf-picker-n" aria-hidden="true">${fmtNum(b.topicCount)}</span>
            <span class="rf-picker-check" aria-hidden="true">${icon('check', 10)}</span>
          </label>`;
      }).join('') : '<p class="text-3" style="font-size:13px;margin:0">暂无可用板块</p>';
      if (isEditing) $$('input[name="boardId"]', boardPicker).forEach((i) => { i.disabled = true; });
      syncPicker();
    } catch (e) {
      boardPicker.innerHTML = `<div class="cd-retry"><span class="cd-retry-msg">板块加载失败：${escapeHtml(e.message || e)}</span><button type="button" class="btn btn-ghost btn-sm" data-retry-boards>重试</button></div>`;
      boardPicker.querySelector('[data-retry-boards]')?.addEventListener('click', () => {
        boardPicker.innerHTML = '<p class="text-3" style="font-size:13px;margin:0">板块加载中…</p>';
        loadBoards();
      }, { once: true });
    }
  }
  async function loadOrgs() {
    try {
      const d = await get('/api/orgs/mine');
      const orgs = d.publishable || [];
      if (!orgs.length) { orgField.hidden = true; return; }
      orgSel.innerHTML = '<option value="">个人名义</option>' + orgs.map((o) =>
        `<option value="${Number(o.id)}"${o.slug === orgPreset ? ' selected' : ''}>${escapeHtml(o.name || '')}（${escapeHtml(o.roleLabel || '成员')}）</option>`
      ).join('');
      orgField.hidden = isEditing;
    } catch (_) { orgField.hidden = true; }
  }

  /* ---------- 字数 ---------- */
  function updateCounters() {
    const tl = titleInput.value.trim().length;
    const cl = contentInput.value.trim().length;
    if (titleCount) {
      titleCount.textContent = `${titleInput.value.length} / 100`;
      titleCount.className = 'rf-counter' + (tl >= 6 ? ' is-ok' : tl > 0 ? ' is-warn' : '');
    }
    if (contentCount) contentCount.textContent = `${contentInput.value.length} 字`;
  }

  /* ---------- 预览与工具栏 ---------- */
  function renderPreview() {
    const raw = contentInput.value.trim();
    previewPane.innerHTML = raw ? renderStickersInHtml(linkifyMentionsHtml(md(raw))) : '';
  }
  let previewOpen = false;
  function setPreview(open) {
    previewOpen = !!open;
    if (previewOpen) renderPreview();
    previewPane.hidden = !previewOpen;
    contentInput.hidden = previewOpen;
    tabWrite.classList.toggle('is-active', !previewOpen);
    tabPreview.classList.toggle('is-active', previewOpen);
    tabWrite.setAttribute('aria-pressed', previewOpen ? 'false' : 'true');
    tabPreview.setAttribute('aria-pressed', previewOpen ? 'true' : 'false');
    if (!previewOpen) contentInput.focus();
  }
  tabWrite.addEventListener('click', () => { if (previewOpen) setPreview(false); else contentInput.focus(); });
  tabPreview.addEventListener('click', () => { if (!previewOpen) setPreview(true); });

  const tpActs = {
    bold: ['**', '**', '加粗'],
    code: ['```\n', '\n```', '代码'],
    list: ['- ', '', '列表项'],
    quote: ['> ', '', '引用'],
  };
  $$('[data-md]', form).forEach((b) => b.addEventListener('click', () => {
    const act = tpActs[b.dataset.md];
    if (!act) return;
    const s = contentInput.selectionStart;
    const e = contentInput.selectionEnd;
    const text = contentInput.value;
    const sel = text.slice(s, e) || act[2];
    contentInput.value = text.slice(0, s) + act[0] + sel + act[1] + text.slice(e);
    contentInput.focus();
    contentInput.selectionStart = s + act[0].length;
    contentInput.selectionEnd = s + act[0].length + sel.length;
    updateCounters();
    if (previewOpen) renderPreview();
    markEdited();
  }));
  attachMention(contentInput);

  /* ---------- 草稿 ---------- */
  function collectDraft() {
    return {
      title: titleInput.value,
      content: contentInput.value,
      boardId: selectedBoardInput()?.value || '',
      orgId: orgSel?.value || '',
    };
  }
  function hasDraftData(d) {
    return !!(d && (String(d.title || '').trim() || String(d.content || '').trim()));
  }
  function saveDraftNow() {
    if (isEditing || published) return;
    clearTimeout(draftTimer);
    const d = collectDraft();
    if (!hasDraftData(d)) {
      clearDraftKey(draftKey);
      if (draftStateEl) draftStateEl.textContent = '';
      return;
    }
    if (writeDraft(draftKey, d) && draftStateEl) draftStateEl.textContent = `草稿已自动保存 ${fmtClock(Date.now())}`;
  }
  function scheduleDraft() {
    if (isEditing || published) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraftNow, 400);
  }
  function clearFormFromDraft() {
    clearDraftKey(draftKey);
    clearTimeout(draftTimer);
    if (draftNote) draftNote.hidden = true;
    if (draftStateEl) draftStateEl.textContent = '';
    titleInput.value = '';
    contentInput.value = '';
    if (previewOpen) renderPreview();
    clearFieldError(titleInput);
    clearFieldError(contentInput);
    updateCounters();
    titleInput.focus();
  }
  function restoreDraft() {
    const d = readDraft(draftKey);
    if (!hasDraftData(d)) return;
    applyingDraft = true;
    try {
      titleInput.value = d.title || '';
      contentInput.value = d.content || '';
      if (d.boardId) {
        const radio = boardPicker.querySelector(`input[name="boardId"][value="${String(d.boardId).replace(/"/g, '')}"]`);
        if (radio) { radio.checked = true; syncPicker(); }
      }
      if (d.orgId && orgSel && [...orgSel.options].some((o) => o.value === String(d.orgId))) {
        orgSel.value = String(d.orgId);
      }
    } finally { applyingDraft = false; }
    updateCounters();
    if (previewOpen) renderPreview();
    if (draftNote) {
      draftNote.hidden = false;
      draftNote.innerHTML = `<span class="cd-draft-text">${icon('clock', 14)} 已恢复 ${escapeHtml(fmtDraftTime(d.savedAt))} 保存的本地草稿</span><button type="button" class="btn btn-ghost btn-sm" data-discard-tp-draft>清空草稿</button>`;
      draftNote.querySelector('[data-discard-tp-draft]')?.addEventListener('click', clearFormFromDraft);
    }
    if (draftStateEl) draftStateEl.textContent = `已恢复本地草稿（${fmtDraftTime(d.savedAt)}）`;
  }

  /* ---------- 编辑数据 ---------- */
  async function loadEditData() {
    try {
      const d = await get('/api/forum/topics/' + originalEditId);
      const t = d.topic || {};
      titleInput.value = t.title || '';
      contentInput.value = t.content || '';
      const bid = String(Number(t.board?.id || 0));
      if (bid && bid !== '0') {
        const radio = boardPicker.querySelector(`input[name="boardId"][value="${bid}"]`);
        if (radio) { radio.checked = true; syncPicker(); }
      }
      $$('input[name="boardId"]', boardPicker).forEach((i) => { i.disabled = true; });
      orgField.hidden = true;
      updateCounters();
      if (previewOpen) renderPreview();
      dirty = false;
    } catch (e) {
      loadError.hidden = false;
      loadError.innerHTML = `<span>加载主题 #${originalEditId} 失败：${escapeHtml(e.message || e)}</span><button type="button" class="btn btn-ghost btn-sm" data-goto="content">返回内容管理</button>`;
      layout.hidden = true;
    }
  }

  /* ---------- 提交状态 ---------- */
  function setBusy(on, label) {
    busy = on;
    submitBtn.disabled = on;
    if (on) {
      if (label) submitBtn.textContent = label;
    } else {
      submitBtn.textContent = isEditing ? '保存修改' : '发布主题';
    }
    cancelBtns.forEach((b) => { b.disabled = on; });
  }

  function resetToNew() {
    isEditing = false;
    published = false;
    busy = false;
    dirty = false;
    applyingDraft = false;
    root.__cdLeaveGuard = null;
    if (form) form.reset();
    titleInput.value = '';
    contentInput.value = '';
    $$('input[name="boardId"]', boardPicker).forEach((i) => { i.disabled = false; });
    const first = boardPicker.querySelector('input[name="boardId"]');
    if (first) { first.checked = true; syncPicker(); }
    if (orgSel) orgSel.value = '';
    setPreview(false);
    if (draftNote) draftNote.hidden = true;
    if (draftStateEl) draftStateEl.textContent = '';
    clearTimeout(draftTimer);
    clearDraftKey(draftKey);
    clearFieldError(titleInput);
    clearFieldError(contentInput);
    clearFieldError(boardPicker);
    $$('.cs-control[aria-invalid="true"]', form).forEach((c) => c.removeAttribute('aria-invalid'));
    orgField.hidden = !(orgSel && orgSel.options.length > 1);
    applyModeUI();
    updateCounters();
    setBusy(false);
    installLeaveGuard();
  }

  function showSuccess(res, boardName) {
    layout.hidden = true;
    successPanel.hidden = false;
    const points = Number(res.points) || 5;
    successPanel.innerHTML = `
      <div class="cd-success-ico" aria-hidden="true">${icon('check', 24)}</div>
      <div class="cd-success-body">
        <h3 class="cd-success-title">主题发布成功</h3>
        <p class="cd-success-desc">已发布到「${escapeHtml(boardName || '所选')}」板块，获得 +${points} 积分。</p>
        <div class="cd-success-actions">
          <a class="btn btn-primary btn-sm" href="post.html?id=${Number(res.id)}">查看主题</a>
          <button type="button" class="btn btn-ghost btn-sm" data-goto="content" data-content-type="topic">管理我的内容</button>
          <button type="button" class="btn btn-ghost btn-sm" data-tp-again>继续发帖</button>
        </div>
      </div>`;
    successPanel.querySelector('[data-tp-again]')?.addEventListener('click', () => {
      resetToNew();
      successPanel.hidden = true;
      layout.hidden = false;
      titleInput.focus();
    });
    try { root.scrollIntoView({ block: 'start' }); } catch (_) {}
  }

  /* ---------- 事件 ---------- */
  function markEdited() {
    if (applyingDraft) return;
    dirty = true;
    if (!isEditing) scheduleDraft();
  }
  titleInput.addEventListener('input', () => {
    if (titleInput.classList.contains('is-invalid')) clearFieldError(titleInput);
    updateCounters();
    markEdited();
  });
  contentInput.addEventListener('input', () => {
    if (contentInput.classList.contains('is-invalid')) clearFieldError(contentInput);
    updateCounters();
    if (previewOpen) renderPreview();
    markEdited();
  });
  boardPicker.addEventListener('change', () => {
    clearFieldError(boardPicker);
    syncPicker();
    markEdited();
  });
  orgSel?.addEventListener('change', () => markEdited());
  cancelBtns.forEach((b) => b.addEventListener('click', () => onCancel?.(isEditing)));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy || published) return;
    clearFieldError(titleInput);
    clearFieldError(contentInput);
    clearFieldError(boardPicker);
    const boardInput = selectedBoardInput();
    const boardId = boardInput ? Number(boardInput.value) : 0;
    const title = titleInput.value.trim();
    const content = contentInput.value.trim();

    if (!isEditing && !boardId) {
      fieldError(boardPicker, '请选择板块');
      const target = boardPicker.querySelector('input[name="boardId"]') || boardPicker.querySelector('button');
      if (target) target.focus();
      return;
    }
    if (title.length < 6) { fieldError(titleInput, '标题至少 6 个字'); return; }
    if (content.length < 10) { fieldError(contentInput, '正文至少 10 个字'); return; }

    if (isEditing) {
      setBusy(true, '保存中…');
      try {
        await patch('/api/forum/topics/' + originalEditId, { title, content });
        published = true;
        dirty = false;
        root.__cdLeaveGuard = null;
        toast('主题已保存', 'success');
        onEditSaved?.({ id: originalEditId });
      } catch (err) {
        toast(err.message || '保存失败，请稍后重试', 'error', 4200);
        setBusy(false);
      }
      return;
    }

    setBusy(true, '发布中…');
    try {
      const res = await post('/api/forum/topics', {
        boardId, title, content,
        orgId: Number(orgSel?.value || 0),
      });
      published = true;
      dirty = false;
      clearTimeout(draftTimer);
      clearDraftKey(draftKey);
      root.__cdLeaveGuard = null;
      setBusy(false);
      onPublished?.({ id: res.id });
      const boardName = boardInput?.closest('.rf-picker-item')?.querySelector('.rf-picker-name')?.textContent?.trim() || '所选';
      showSuccess(res, boardName);
      toast(`发布成功，+${Number(res.points) || 5} 积分`, 'success', 3600);
    } catch (err) {
      toast(err.message || '发布失败，请稍后重试', 'error', 4500);
      setBusy(false);
    }
  });

  window.addEventListener('beforeunload', (e) => {
    if (!published && isEditing && dirty) { e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('pagehide', () => { if (!isEditing && !published) saveDraftNow(); });

  /* ---------- 初始 ---------- */
  applyModeUI();
  installLeaveGuard();
  updateCounters();

  (async () => {
    await loadBoards();
    await loadOrgs();
    if (isEditing) await loadEditData();
    else restoreDraft();
    updateCounters();
    try {
      const rules = (await getSiteMeta().catch(() => null))?.forum?.rules || [];
      if (tipsHost) {
        tipsHost.innerHTML = (rules.length ? rules : ['标题清晰，正文给足上下文', '禁止侵权、破解与广告']).map((r, i) =>
          `<div class="rf-tip"><span class="rf-tip-ico" aria-hidden="true">${i + 1}</span><span>${escapeHtml(r)}</span></div>`
        ).join('');
      }
    } catch (_) {}
    try {
      await loadStickers();
      attachStickerPicker({ input: contentInput, button: stickerBtn });
    } catch (_) {
      if (stickerBtn) stickerBtn.disabled = true;
    }
  })();

  return {
    resetToNew,
    isDirty: () => dirty,
    flush: () => { if (!isEditing) saveDraftNow(); },
  };
}

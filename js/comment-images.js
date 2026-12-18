/**
 * 评论图片上传：按钮选图、Ctrl+V 粘贴、拖拽到输入框。
 * 限制：单条最多 9 张、单张 ≤10MB，格式 PNG / JPG / WebP / GIF / AVIF。
 * 对象存储模式走 /api/upload/sign 预签名直传；本地存储走 /api/upload/image。
 */
import { post, api, escapeHtml, toast } from './api.js?v=8d38382f';
import { compressImage } from './image-compress.js?v=8d38382f';

/* ---- 同时存入我的资源库（可选，勾选框由调用方放置 data-lib-save） ---- */
const LIB_SAVE_KEY = 'nebula.lib.saveOnUpload';
function libSaveEnabled() {
  const el = document.querySelector('input[data-lib-save]');
  if (!el) return false; // 没放勾选框的入口（如资源评论）默认不存
  ensureLibSaveOpt(el);
  return el.checked;
}
export function refreshLibSaveOpt() {
  ensureLibSaveOpt(document.querySelector('input[data-lib-save]'));
}
function ensureLibSaveOpt(el) {
  if (!el || el.dataset.libInit === '1') return;
  el.dataset.libInit = '1';
  try { el.checked = localStorage.getItem(LIB_SAVE_KEY) !== '0'; } catch (_) {}
  el.addEventListener('change', () => { try { localStorage.setItem(LIB_SAVE_KEY, el.checked ? '1' : '0'); } catch (_) {} });
}
/** 图片上传成功后收录；失败静默，不影响发帖/回复 */
async function collectImage(key, filename, size) {
  if (!libSaveEnabled() || !key) return;
  try {
    const ext = (String(key).split('?')[0].split('.').pop() || '').toLowerCase();
    const name = ext && !String(filename).toLowerCase().endsWith('.' + ext)
      ? String(filename).replace(/\.[^.]+$/, '') + '.' + ext : String(filename);
    await post('/api/library/collect', { objectKey: key, filename: name, size: size || 0, kind: 'image', source: 'reply', sourceId: '' });
  } catch (_) {}
}

const MAX_COUNT = 9;
const MAX_BYTES = 60 * 1024 * 1024;
const MIME_RE = /^image\/(png|jpeg|webp|gif|avif)$/i;
const EXT_RE = /\.(png|jpe?g|webp|gif|avif)$/i;
const EXT_BY_MIME = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };

async function uploadOne(file) {
  if (!file) throw new Error('没有选择图片');
  if (!MIME_RE.test(file.type || '') && !EXT_RE.test(file.name || '')) {
    throw new Error('仅支持 PNG / JPG / WebP / GIF / AVIF 图片');
  }
  if (file.size > MAX_BYTES) throw new Error('单张图片不能超过 60MB');
  // 上传前压缩：缩放长边并优先转 WebP，减小流量与加载体积
  file = await compressImage(file, { maxDim: 1600, quality: 0.82 }).catch(() => file);

  const ext = EXT_BY_MIME[(file.type || '').toLowerCase()] || 'png';
  const filename = file.name && EXT_RE.test(file.name) ? file.name : `image.${ext}`;
  const sign = await post('/api/upload/sign', { filename, size: file.size, scope: 'image' });

  if (sign && sign.driver === 's3' && sign.uploadUrl) {
    await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', sign.uploadUrl, true);
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300)
        ? resolve()
        : reject(new Error('图片上传失败（HTTP ' + xhr.status + '）'));
      xhr.onerror = () => reject(new Error('无法连接对象存储，请检查网络或 CORS'));
      xhr.send(file);
    });
    collectImage(sign.objectKey, filename, file.size);
    return { key: sign.objectKey, url: sign.publicUrl || '' };
  }

  // 本地存储模式：multipart 上传到本站 uploads/images/
  const fd = new FormData();
  fd.append('file', file, filename);
  const r = await api('/api/upload/image', { method: 'POST', form: fd });
  if (!r || !r.objectKey || !r.url) throw new Error('图片上传失败');
  collectImage(r.objectKey, filename, file.size);
  return { key: r.objectKey, url: r.url };
}

/**
 * 给某个评论输入框接上图片上传。
 * @param {object} opts
 * @param {HTMLTextAreaElement} opts.textarea 输入框
 * @param {HTMLButtonElement} [opts.button] 选图按钮
 * @param {HTMLElement} [opts.preview] 预览容器
 * @param {Function} [opts.onChange] 图片列表变化回调
 */
export function attachCommentImages({ textarea, button, preview, onChange } = {}) {
  if (!textarea) return null;

  const items = []; // [{ key, url }]
  let uploading = 0;
  let destroyed = false;

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif';
  input.multiple = true;
  input.className = 'hidden';
  (button?.parentNode || document.body).appendChild(input);

  function paint() {
    if (!preview) return;
    if (!items.length && !uploading) {
      preview.innerHTML = '';
      preview.classList.add('hidden');
      return;
    }
    preview.classList.remove('hidden');
    preview.innerHTML = items.map((it, i) => `
      <span class="ci-item">
        <a href="${escapeHtml(it.url)}" target="_blank" rel="noopener"><img src="${escapeHtml(it.url)}" alt="待发送图片" loading="lazy" decoding="async"></a>
        <button type="button" class="ci-remove" data-ci-remove="${i}" title="移除" aria-label="移除图片">×</button>
      </span>`).join('') + (uploading ? '<span class="ci-item ci-uploading">上传中…</span>' : '');
  }

  function emit() {
    if (destroyed) return;
    paint();
    if (typeof onChange === 'function') onChange(items.slice());
  }

  async function addFiles(fileList) {
    if (destroyed) return;
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;
    const room = MAX_COUNT - items.length - uploading;
    if (room <= 0) {
      toast(`单条最多上传 ${MAX_COUNT} 张图片`, 'error');
      return;
    }
    const list = files.slice(0, room);
    if (files.length > room) toast(`单条最多上传 ${MAX_COUNT} 张图片，已保留前 ${room} 张`, 'info');
    for (const f of list) {
      if (destroyed) return;
      uploading++;
      paint();
      try {
        const res = await uploadOne(f);
        if (destroyed) return;
        if (items.length >= MAX_COUNT) toast(`单条最多上传 ${MAX_COUNT} 张图片`, 'error');
        else items.push(res);
      } catch (e) {
        toast(e.message || '图片上传失败', 'error');
      } finally {
        uploading = Math.max(0, uploading - 1);
        emit();
      }
    }
  }

  function onPaste(e) {
    const cd = e.clipboardData;
    if (!cd) return;
    const files = [];
    if (cd.items && cd.items.length) {
      for (let i = 0; i < cd.items.length; i++) {
        const it = cd.items[i];
        if (it.kind === 'file' && /^image\//i.test(it.type || '')) {
          const f = it.getAsFile();
          if (f) files.push(f);
        }
      }
    } else if (cd.files && cd.files.length) {
      for (let i = 0; i < cd.files.length; i++) {
        const f = cd.files[i];
        if (/^image\//i.test(f.type || '')) files.push(f);
      }
    }
    if (!files.length) return;
    e.preventDefault();
    addFiles(files);
  }

  function hasFiles(e) {
    const dt = e.dataTransfer;
    if (!dt) return false;
    if (dt.files && dt.files.length) return true;
    return Array.from(dt.types || []).includes('Files');
  }

  function onDragOver(e) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    textarea.classList.add('is-dragover');
  }
  function onDragLeave() {
    textarea.classList.remove('is-dragover');
  }
  function onDrop(e) {
    textarea.classList.remove('is-dragover');
    const dt = e.dataTransfer;
    if (!dt) return;
    const files = Array.from(dt.files || []).filter((f) => /^image\//i.test(f.type || '') || EXT_RE.test(f.name || ''));
    if (!files.length) return;
    e.preventDefault();
    addFiles(files);
  }

  function onButtonClick(e) {
    e.preventDefault();
    input.value = '';
    input.click();
  }
  function onInputChange() {
    addFiles(input.files);
    input.value = '';
  }
  function onPreviewClick(e) {
    const b = e.target.closest('[data-ci-remove]');
    if (!b) return;
    const i = Number(b.dataset.ciRemove);
    if (!Number.isInteger(i) || i < 0 || i >= items.length) return;
    items.splice(i, 1);
    emit();
  }

  textarea.addEventListener('paste', onPaste);
  textarea.addEventListener('dragover', onDragOver);
  textarea.addEventListener('dragleave', onDragLeave);
  textarea.addEventListener('drop', onDrop);
  input.addEventListener('change', onInputChange);
  button?.addEventListener('click', onButtonClick);
  preview?.addEventListener('click', onPreviewClick);

  return {
    getImages: () => items.slice(),
    setImages: (list) => {
      items.length = 0;
      if (Array.isArray(list)) {
        for (const it of list) {
          if (it && typeof it.key === 'string' && typeof it.url === 'string' && items.length < MAX_COUNT) {
            items.push({ key: it.key, url: it.url });
          }
        }
      }
      emit();
    },
    clear: () => {
      items.length = 0;
      emit();
    },
    isUploading: () => uploading > 0,
    destroy: () => {
      destroyed = true;
      textarea.removeEventListener('paste', onPaste);
      textarea.removeEventListener('dragover', onDragOver);
      textarea.removeEventListener('dragleave', onDragLeave);
      textarea.removeEventListener('drop', onDrop);
      input.removeEventListener('change', onInputChange);
      button?.removeEventListener('click', onButtonClick);
      preview?.removeEventListener('click', onPreviewClick);
      textarea.classList.remove('is-dragover');
      input.remove();
      if (preview) preview.innerHTML = '';
    },
  };
}

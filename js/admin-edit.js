/* ==========================================================================
   后台编辑增强 · admin-edit
   --------------------------------------------------------------------------
   为后台复杂编辑器提供可复用细节能力：
   · 图片字段：点击 / 拖拽 / 粘贴上传、预览、移除、进度与错误状态
     （默认走 /api/upload/image；头像/组织图走 /api/admin/upload + kind）
   · 弹窗快捷键：Esc 关闭、Ctrl/⌘+S 保存（仅最上层弹窗生效）
   · 草稿存取：localStorage 轻量封装（异常降级不报错）
   只做交互增强，不改变业务接口约定。
   ========================================================================== */
import { apiUrl, escapeHtml, toast } from './api.js?v=ba4556ba';
import { icon } from './ui.js?v=ba4556ba';

/* ---------------- 图片字段 ---------------- */

export function admImageField(o = {}) {
  const name = o.name || '';
  const attr = o.attr || 'data-f';
  const value = String(o.value || '');
  const url = String(o.url || '');
  const uploadUrl = o.uploadUrl || '/api/upload/image';
  const pathKey = o.pathKey || (uploadUrl.indexOf('admin/upload') > -1 ? 'path' : 'objectKey');
  const urlKey = o.urlKey || 'url';
  const kind = o.kind || '';
  const maxMb = Number(o.maxMb) || 10;
  const shape = o.shape || 'wide';
  const label = o.label || '图片';

  return `
    <div class="adm-img-field${url ? ' has-image' : ''}" data-adm-img-field
         data-upload-url="${escapeHtml(uploadUrl)}" data-path-key="${escapeHtml(pathKey)}"
         data-url-key="${escapeHtml(urlKey)}" data-kind="${escapeHtml(kind)}" data-max-mb="${maxMb}">
      <input type="hidden" ${attr}="${escapeHtml(name)}" value="${escapeHtml(value)}" data-adm-img-value>
      <div class="adm-img-drop" data-adm-img-drop tabindex="0" role="button"
           aria-label="上传${escapeHtml(label)}：点击选择、拖入或将剪贴板图片粘贴到此处">
        <div class="adm-img-preview adm-img-preview--${escapeHtml(shape)}" data-adm-img-preview>
          <img alt="${escapeHtml(label)}预览"${url ? ` src="${escapeHtml(url)}"` : ' hidden'}>
          <span class="adm-img-empty" data-adm-img-empty${url ? ' hidden' : ''}>
            ${icon('upload', 20)}
            <b>点击 / 拖入 / 粘贴图片</b>
            <small>PNG / JPG / WEBP / GIF / AVIF，≤${maxMb}MB</small>
          </span>
        </div>
      </div>
      <div class="adm-img-bar">
        <button type="button" class="btn btn-soft btn-sm" data-adm-img-pick>${icon('upload', 13)} 选择图片</button>
        <button type="button" class="btn btn-ghost btn-sm" data-adm-img-clear${url ? '' : ' hidden'}>移除</button>
        <span class="adm-img-status" data-adm-img-status aria-live="polite">${url ? '已设置' : '未设置'}</span>
        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" data-adm-img-file hidden aria-hidden="true" tabindex="-1">
      </div>
    </div>`;
}

function paintImageField(box, value, url, statusText) {
  const hidden = box.querySelector('[data-adm-img-value]');
  const img = box.querySelector('[data-adm-img-preview] img');
  const empty = box.querySelector('[data-adm-img-empty]');
  const clear = box.querySelector('[data-adm-img-clear]');
  const status = box.querySelector('[data-adm-img-status]');
  if (!hidden || !img || !empty || !clear || !status) return;
  hidden.value = value || '';
  if (url) {
    img.src = url;
    img.hidden = false;
    empty.hidden = true;
    clear.hidden = false;
    box.classList.add('has-image');
  } else {
    img.hidden = true;
    img.removeAttribute('src');
    empty.hidden = false;
    clear.hidden = true;
    box.classList.remove('has-image');
  }
  if (statusText != null) status.textContent = statusText;
}

export function setAdmImageField(boxOrRoot, value, url) {
  const box = boxOrRoot?.matches?.('[data-adm-img-field]')
    ? boxOrRoot
    : boxOrRoot?.querySelector?.('[data-adm-img-field]');
  if (!box) return;
  paintImageField(box, value, url);
}

export function mountAdmImageFields(root, hooks = {}) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('[data-adm-img-field]').forEach((box) => {
    if (box.dataset.admBound === '1') return;
    box.dataset.admBound = '1';
    const hidden = box.querySelector('[data-adm-img-value]');
    const drop = box.querySelector('[data-adm-img-drop]');
    const pick = box.querySelector('[data-adm-img-pick]');
    const clear = box.querySelector('[data-adm-img-clear]');
    const status = box.querySelector('[data-adm-img-status]');
    const fileInput = box.querySelector('[data-adm-img-file]');
    if (!hidden || !drop || !pick || !clear || !status || !fileInput) return;
    const fieldName = hidden.dataset.f || '';
    const uploadUrl = box.dataset.uploadUrl || '/api/upload/image';
    const pathKey = box.dataset.pathKey || 'objectKey';
    const urlKey = box.dataset.urlKey || 'url';
    const kind = box.dataset.kind || '';
    const maxMb = Number(box.dataset.maxMb) || 10;
    const label = drop.getAttribute('aria-label') || '图片';
    let uploading = false;

    const emit = (val, url) => {
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new CustomEvent('adm:img-change', {
        bubbles: true,
        detail: { name: fieldName, value: val, url },
      }));
      if (hooks.onChange) hooks.onChange({ box, name: fieldName, value: val, url });
    };

    const validate = (file) => {
      if (!file) return '没有选择图片';
      if (!/^image\//i.test(file.type || '') && !/\.(png|jpe?g|webp|gif|avif)$/i.test(file.name || '')) {
        return '请选择图片文件（PNG / JPG / WEBP / GIF / AVIF）';
      }
      if (file.size > maxMb * 1024 * 1024) return `图片不能超过 ${maxMb}MB`;
      return '';
    };

    const upload = async (file) => {
      if (uploading) return;
      const err = validate(file);
      if (err) { status.textContent = err; toast(err, 'error'); return; }
      uploading = true;
      box.classList.add('is-uploading');
      box.classList.remove('is-error');
      box.setAttribute('aria-busy', 'true');
      pick.disabled = true;
      status.textContent = '上传中…';
      try {
        const fd = new FormData();
        fd.append('file', file);
        if (kind) fd.append('kind', kind);
        const res = await fetch(apiUrl(uploadUrl), {
          method: 'POST',
          body: fd,
          credentials: 'same-origin',
          headers: { 'X-Requested-With': 'fetch' },
        });
        let data = null;
        try { data = await res.json(); } catch (_) {}
        if (!res.ok || !data || data.ok === false) {
          throw new Error((data && data.error) || `上传失败（HTTP ${res.status}）`);
        }
        const val = data[pathKey] || data.objectKey || data.path || '';
        const imgUrl = data[urlKey] || data.url || '';
        if (!val || !imgUrl) throw new Error('上传接口返回不完整，请刷新后重试');
        paintImageField(box, val, imgUrl, '✓ 已上传，保存后生效');
        emit(val, imgUrl);
        toast('图片已上传，记得保存', 'success', 1600);
      } catch (e) {
        box.classList.add('is-error');
        status.textContent = '✗ ' + (e.message || '上传失败');
        toast(e.message || '图片上传失败', 'error');
      } finally {
        uploading = false;
        box.classList.remove('is-uploading');
        box.removeAttribute('aria-busy');
        pick.disabled = false;
        fileInput.value = '';
      }
    };

    pick.addEventListener('click', (e) => { e.stopPropagation(); fileInput.click(); });
    clear.addEventListener('click', (e) => {
      e.stopPropagation();
      if (uploading) return;
      paintImageField(box, '', '', '已移除，保存后生效');
      emit('', '');
      pick.focus();
    });
    drop.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      if (uploading) return;
      fileInput.click();
    });
    drop.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!uploading) fileInput.click(); }
    });
    fileInput.addEventListener('change', () => {
      const f = fileInput.files && fileInput.files[0];
      if (f) upload(f);
    });
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => {
      e.preventDefault();
      if (!uploading) drop.classList.add('is-drag');
    }));
    ['dragleave', 'dragend'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('is-drag')));
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      drop.classList.remove('is-drag');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) upload(f);
    });
    drop.addEventListener('paste', (e) => {
      const items = (e.clipboardData && e.clipboardData.files) || [];
      const f = items[0];
      if (f) { e.preventDefault(); upload(f); }
    });
    drop.title = label;
  });
}

/* ---------------- 弹窗快捷键 ---------------- */

export function bindModalKeys(mask, { onSave, onClose } = {}) {
  const onKey = (e) => {
    if (!mask.isConnected) { document.removeEventListener('keydown', onKey, true); return; }
    const masks = document.querySelectorAll('.modal-mask');
    if (masks[masks.length - 1] !== mask) return; // 只响应最上层弹窗
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (onClose) onClose();
    } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && String(e.key).toLowerCase() === 's') {
      e.preventDefault();
      if (onSave) onSave();
    }
  };
  document.addEventListener('keydown', onKey, true);
  return () => document.removeEventListener('keydown', onKey, true);
}

/* ---------------- 草稿存取（本地） ---------------- */

export function loadDraft(key) {
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw);
    return d && typeof d === 'object' && d.data && typeof d.data === 'object' ? d : null;
  } catch (_) { return null; }
}

export function saveDraft(key, data) {
  if (!key) return false;
  try {
    localStorage.setItem(key, JSON.stringify({ v: 1, savedAt: Date.now(), data }));
    return true;
  } catch (_) { return false; }
}

export function clearDraft(key) {
  if (!key) return;
  try { localStorage.removeItem(key); } catch (_) {}
}

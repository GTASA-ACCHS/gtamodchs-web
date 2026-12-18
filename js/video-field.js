/**
 * 多视频字段公共交互：上传按钮（可多选）+ 可编辑列表（每行 标题$视频地址）
 *
 * · 点上传按钮选一个或多个 MP4 / WebM，逐个上传后自动以「标题$videos/…」追加到列表；
 * · 列表本身就是普通 textarea，用户可自由粘贴视频直链 / 对象键，或删除、改名；
 * · 只操作 DOM 值，不负责保存；保存时由页面把 textarea 的值作为 demoVideo 提交。
 */
import { toast } from './api.js?v=2134240c';
import { uploadVideoFile } from './video-upload.js?v=2134240c';

const MAX_VIDEOS = 20;

function titleFromFile(name) {
  const base = String(name || '').replace(/\.(mp4|webm)$/i, '').trim();
  const clean = base.replace(/[$＄\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (clean || '演示视频').slice(0, 60);
}

function lineCount(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).length;
}

export function initVideoUploader({ textarea, button, status = null, mount = null } = {}) {
  if (!textarea || !button) return null;
  const host = mount || button.closest('.field, .adm-field') || document.body;
  const defaultStatus = status ? status.textContent : '';
  const originalLabel = button.textContent;
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'video/mp4,video/webm,.mp4,.webm';
  fileInput.multiple = true;
  fileInput.hidden = true;
  fileInput.setAttribute('data-video-file-input', '');
  host.appendChild(fileInput);
  let busy = false;

  function setStatus(text, kind = '') {
    if (!status) return;
    status.textContent = text;
    status.classList.remove('is-ok', 'is-error');
    if (kind) status.classList.add(kind);
  }

  function appendVideo(title, key) {
    const line = title ? `${title}$${key}` : key;
    const cur = textarea.value.trim();
    const lines = cur ? cur.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
    if (lines.includes(line)) return 'exists';
    if (lines.length >= MAX_VIDEOS) return 'limit';
    textarea.value = lines.concat(line).join('\n');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    return 'added';
  }

  button.addEventListener('click', () => {
    if (busy) return;
    fileInput.value = '';
    fileInput.click();
  });

  fileInput.addEventListener('change', async () => {
    const picked = [...(fileInput.files || [])];
    fileInput.value = '';
    if (!picked.length || busy) return;
    const files = [];
    let skipped = 0;
    for (const f of picked) {
      if (!/\.(mp4|webm)$/i.test(f.name || '')) { skipped++; continue; }
      files.push(f);
    }
    if (!files.length) {
      setStatus('仅支持 MP4 / WebM 视频', 'is-error');
      toast('仅支持 MP4 / WebM 视频', 'error');
      return;
    }
    busy = true;
    button.disabled = true;
    const total = files.length;
    let ok = 0, exists = 0, failed = 0, limitHit = false;
    try {
      for (let i = 0; i < total; i++) {
        if (busy === false) break;
        const f = files[i];
        const prefix = total > 1 ? `(${i + 1}/${total}) ` : '';
        button.textContent = `上传中 ${i + 1}/${total}…`;
        setStatus(`${prefix}正在上传 ${f.name}…`);
        try {
          const out = await uploadVideoFile(f, (pct) => {
            button.textContent = `上传中 ${i + 1}/${total} · ${pct}%`;
            setStatus(`${prefix}正在上传 ${f.name}（${pct}%）`);
          });
          if (!out || !out.key) throw new Error('上传成功但未返回视频地址');
          const r = appendVideo(titleFromFile(f.name), out.key);
          if (r === 'added') ok++;
          else if (r === 'exists') exists++;
          else if (r === 'limit') { limitHit = true; break; }
        } catch (e) {
          failed++;
          setStatus(`${prefix}${f.name} 上传失败：${(e && e.message) || e}`, 'is-error');
        }
      }
      const parts = [];
      if (ok) parts.push(`已上传 ${ok} 个视频并追加到列表`);
      if (exists) parts.push(`${exists} 个已存在`);
      if (skipped) parts.push(`跳过 ${skipped} 个非 MP4 / WebM 文件`);
      if (failed) parts.push(`${failed} 个失败`);
      if (limitHit) parts.push(`最多添加 ${MAX_VIDEOS} 个视频`);
      if (ok || exists) {
        const msg = `${parts.join('，')}，保存后生效`;
        setStatus(msg, failed || limitHit ? 'is-error' : 'is-ok');
        toast(ok ? `已上传 ${ok} 个视频，保存后详情页会显示播放器` : msg, ok ? 'success' : 'info', 3600);
      } else {
        const msg = parts.join('，') || '没有可上传的视频';
        setStatus(msg, 'is-error');
        toast(msg, 'error', 4200);
      }
    } finally {
      busy = false;
      button.disabled = false;
      button.textContent = originalLabel;
    }
  });

  // 用户手动编辑列表时，把状态恢复为默认提示，避免残留「已上传」误导
  textarea.addEventListener('input', () => {
    if (busy || !status) return;
    if (status.classList.contains('is-ok') || status.classList.contains('is-error')) {
      status.textContent = defaultStatus;
      status.classList.remove('is-ok', 'is-error');
    }
  });

  return {
    fileInput,
    appendVideo,
    get count() { return lineCount(textarea.value); },
    resetStatus() { setStatus(defaultStatus); },
  };
}

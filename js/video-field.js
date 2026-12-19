/**
 * 多视频字段公共交互：上传按钮（可多选）+ 可编辑列表（每行 标题$视频地址）+ 已添加视频列表
 *
 * · 点上传按钮选一个或多个 MP4 / WebM，逐个上传后自动以「标题$videos/…」追加到列表；
 * · 列表本身就是普通 textarea，用户可自由粘贴视频直链 / 对象键，或删除、改名；
 * · 同时把列表解析成可视化条目（序号 + 标题 + 地址 + 预览 / 移除），上传或手动编辑后即时刷新；
 * · 只操作 DOM 值，不负责保存；保存时由页面把 textarea 的值作为 demoVideo 提交。
 */
import { apiUrl, toast } from './api.js?v=61685e33';
import { uploadVideoFile } from './video-upload.js?v=61685e33';

const MAX_VIDEOS = 20;

function titleFromFile(name) {
  const base = String(name || '').replace(/\.(mp4|webm)$/i, '').trim();
  const clean = base.replace(/[$＄\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (clean || '演示视频').slice(0, 60);
}

function lineCount(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).length;
}

/** 视频地址是否可播放：http(s) 直链或 videos/ 下 mp4/webm 对象键（与后端校验保持一致） */
export function videoPlayHref(url) {
  const v = String(url || '').trim();
  if (!v || v.includes('..') || v.includes('\0')) return '';
  if (/^https?:\/\//i.test(v)) return v;
  if (/^videos\/.+\.(mp4|webm)([?#].*)?$/i.test(v)) return apiUrl('/api/video?key=' + v);
  return '';
}

function titleFromUrl(url) {
  const clean = String(url || '').split(/[?#]/)[0];
  const seg = clean.split('/').filter(Boolean).pop() || '';
  let name = seg;
  try { name = decodeURIComponent(seg); } catch (_) {}
  return name.replace(/\.(mp4|webm)$/i, '').replace(/[$＄]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/** 把多行文本解析为已添加视频条目；标题为空时用文件名兜底（仅用于展示，不改写原文） */
export function parseVideoLines(raw) {
  const out = [];
  String(raw == null ? '' : raw).replace(/\r\n?/g, '\n').split('\n').forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line) return;
    const p1 = line.indexOf('$');
    const p2 = line.indexOf('＄');
    let pos = -1;
    if (p1 >= 0 && p2 >= 0) pos = Math.min(p1, p2);
    else if (p1 >= 0) pos = p1;
    else if (p2 >= 0) pos = p2;
    let title = '';
    let url = line;
    if (pos >= 0) {
      title = line.slice(0, pos).trim();
      url = line.slice(pos + 1).trim();
    }
    out.push({
      raw: line,
      title: title || titleFromUrl(url) || '演示视频',
      hasTitle: !!title,
      url,
      playUrl: videoPlayHref(url),
    });
  });
  return out;
}

export function initVideoUploader({ textarea, button, status = null, preview = null, count = null, mount = null } = {}) {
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

  function renderList() {
    const items = parseVideoLines(textarea.value);
    if (count) {
      count.textContent = `共 ${items.length} / ${MAX_VIDEOS} 个`;
      count.classList.toggle('is-bad', items.length > MAX_VIDEOS);
    }
    if (!preview) return;
    preview.textContent = '';
    if (!items.length) { preview.hidden = true; return; }
    const list = document.createElement('ul');
    list.className = 'vlp-list';
    items.forEach((item, idx) => {
      const li = document.createElement('li');
      li.className = 'vlp-item';
      const num = document.createElement('span');
      num.className = 'vlp-num';
      num.textContent = String(idx + 1);
      const main = document.createElement('span');
      main.className = 'vlp-main';
      const title = document.createElement('span');
      title.className = 'vlp-title';
      title.textContent = item.title;
      const url = document.createElement('code');
      url.className = 'vlp-url';
      url.textContent = item.url || '（缺少视频地址）';
      main.append(title, url);
      li.append(num, main);
      if (item.playUrl) {
        const open = document.createElement('a');
        open.className = 'vlp-btn';
        open.href = item.playUrl;
        open.target = '_blank';
        open.rel = 'noopener';
        open.textContent = '预览';
        open.title = '在新窗口打开播放';
        li.append(open);
      }
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'vlp-btn vlp-btn-danger';
      rm.dataset.videoRemove = String(idx);
      rm.textContent = '移除';
      rm.title = '从列表移除这个视频';
      li.append(rm);
      list.append(li);
    });
    preview.append(list);
    preview.hidden = false;
  }

  function removeVideoAt(index) {
    const rawLines = String(textarea.value || '').replace(/\r\n?/g, '\n').split('\n');
    let seen = -1;
    const kept = [];
    rawLines.forEach((l) => {
      const t = l.trim();
      if (!t) return;
      seen++;
      if (seen !== index) kept.push(t);
    });
    textarea.value = kept.join('\n');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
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

  // 列表内容变化时同步刷新可视化条目（程序追加 / 手动编辑 / 移除都走 input 事件）
  textarea.addEventListener('input', renderList);

  // 预览列表里的「移除」按钮
  preview?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-video-remove]');
    if (!btn) return;
    removeVideoAt(Number(btn.dataset.videoRemove));
  });

  // 用户手动编辑列表时，把状态恢复为默认提示，避免残留「已上传」误导
  textarea.addEventListener('input', () => {
    if (busy || !status) return;
    if (status.classList.contains('is-ok') || status.classList.contains('is-error')) {
      status.textContent = defaultStatus;
      status.classList.remove('is-ok', 'is-error');
    }
  });

  renderList();

  return {
    fileInput,
    appendVideo,
    refresh: renderList,
    get count() { return lineCount(textarea.value); },
    resetStatus() { setStatus(defaultStatus); },
  };
}

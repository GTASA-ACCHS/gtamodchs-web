import { get, post, api, apiUrl, toast, escapeHtml, fmtSize, md, fmtDate, qs, linkifyMentionsHtml, fieldError, clearFieldError } from './api.js?v=b772bfdb';
import { initLayout, isStaff, icon } from './ui.js?v=b772bfdb';
import { attachMention } from './mention.js?v=b772bfdb';
import { sha256File } from './sha256.js?v=b772bfdb';
import { compressImage } from './image-compress.js?v=b772bfdb';

const $ = (s) => document.querySelector(s);
const me = await initLayout('resources');

if (!me) {
  location.replace('login.html?next=' + encodeURIComponent('/publish.html'));
}
const editId = Number(qs('edit') || 0);

/* ---------- 同时存入我的资源库 ---------- */
const LIB_SAVE_KEY = 'nebula.lib.saveOnUpload';
(function initLibSaveOpt() {
  const el = $('#save-to-library');
  if (!el) return;
  try { el.checked = localStorage.getItem(LIB_SAVE_KEY) !== '0'; } catch (_) {}
  el.addEventListener('change', () => { try { localStorage.setItem(LIB_SAVE_KEY, el.checked ? '1' : '0'); } catch (_) {} });
})();
function libSaveEnabled() {
  const el = $('#save-to-library');
  return el ? el.checked : true;
}
/** 上传成功后收录到资源库；失败静默，不影响发布主流程 */
async function collectToLibrary(objectKey, originalName, size, kind) {
  if (!libSaveEnabled() || !objectKey) return;
  try {
    const ext = (String(objectKey).split('?')[0].split('.').pop() || '').toLowerCase();
    const filename = ext && !String(originalName).toLowerCase().endsWith('.' + ext)
      ? String(originalName).replace(/\.[^.]+$/, '') + '.' + ext
      : String(originalName);
    await post('/api/library/collect', {
      objectKey, filename, size: size || 0, kind, source: 'resource', sourceId: String(editId || ''),
    });
  } catch (_) { /* 收录失败不影响上传/发布 */ }
}

/* 分类 */
let cats = [];
try {
  cats = (await get('/api/resources/categories')).items;
  $('#cat-select').innerHTML = cats.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
} catch (e) { toast(e.message, 'error'); }

/* 发布身份：我所属且已认证的组织 */
try {
  const d = await get('/api/orgs/mine');
  const orgs = d.publishable || [];
  const preset = qs('org') || '';
  if (orgs.length) {
    const sel = $('#org-select');
    sel.innerHTML = '<option value="">个人名义</option>' + orgs.map((o) =>
      `<option value="${o.id}" ${o.slug === preset ? 'selected' : ''}>${escapeHtml(o.name)}（${escapeHtml(o.roleLabel)}）</option>`).join('');
    $('#identity-field').classList.remove('hidden');
    if (preset && orgs.some((o) => o.slug === preset)) {
      const tip = document.createElement('span');
      tip.className = 'hint';
      tip.textContent = '已按组织主页的入口预选，可切回个人名义';
      $('#identity-field').appendChild(tip);
    }
  }
} catch (_) { /* 没有组织就保持个人名义 */ }

/* Markdown 工具栏 */
const input = $('#md-input');
const preview = $('#md-preview');
attachMention(input);

function insert(before, after = '', placeholder = '') {
  const s = input.selectionStart;
  const e = input.selectionEnd;
  const text = input.value;
  const sel = text.slice(s, e) || placeholder;
  input.value = text.slice(0, s) + before + sel + after + text.slice(e);
  input.focus();
  input.selectionStart = s + before.length;
  input.selectionEnd = s + before.length + sel.length;
}

document.querySelectorAll('[data-md]').forEach((b) => {
  b.addEventListener('click', () => {
    const k = b.dataset.md;
    if (k === 'h2') insert('## ', '');
    if (k === 'bold') insert('**', '**', '加粗文字');
    if (k === 'list') insert('- ', '', '列表项');
    if (k === 'code') insert('```\n', '\n```', '代码');
    if (k === 'quote') insert('> ', '');
    if (k === 'bilibili') insert('\nbilibili:BV号或B站视频链接\n', '\n', 'bilibili:BV1xx411c7mD');
    if (k === 'youtube') insert('\n', '\n', 'https://www.youtube.com/watch?v=视频ID');
    if (k === 'details') insert('\n:::details 点击展开\n', '\n:::\n', '折叠内容');
    if (k === 'tip') insert('\n:::tip 提示标题\n', '\n:::\n', '提示内容');
    input.focus();
  });
});

/* 正文图片上传：复用对象存储直传的 images/ 前缀 */
const imgInput = document.createElement('input');
imgInput.type = 'file';
imgInput.accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif';
imgInput.className = 'hidden';
document.body.appendChild(imgInput);

async function uploadImage(file, maxDim = 1600) {
  // 上传前压缩：缩放长边并优先转 WebP
  file = await compressImage(file, { maxDim, quality: 0.82 }).catch(() => file);
  const sign = await post('/api/upload/sign', { filename: file.name, size: file.size, scope: 'image' });
  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', sign.uploadUrl, true);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300) ? resolve() : reject(new Error('图片上传失败（HTTP ' + xhr.status + '）'));
    xhr.onerror = () => reject(new Error('无法连接对象存储，请检查 CORS'));
    xhr.send(file);
  });
  // 图片上传成功后收录到资源库（正文配图 / 封面 / 横幅共用此函数）
  collectToLibrary(sign.objectKey, file.name, file.size, 'image');
  return sign;
}

$('#md-img-btn')?.addEventListener('click', () => imgInput.click());
imgInput.addEventListener('change', async () => {
  const f = imgInput.files[0];
  if (!f) return;
  const btn = $('#md-img-btn');
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span>上传中…</span>';
  try {
    const sign = await uploadImage(f);
    insert(`\n![${f.name.replace(/[[\]]/g, '')}](${sign.objectKey})\n`, '\n', '');
    toast('图片已插入，可继续编辑说明文字', 'success');
  } catch (e) {
    toast(e.message, 'error', 5000);
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
    imgInput.value = '';
  }
});

const EYE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
const PENCIL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m4 20 4-1L19 8l-3-3L5 16z"/><path d="M14 6l3 3"/></svg>';

$('#md-preview-btn').addEventListener('click', () => {
  const btn = $('#md-preview-btn');
  const show = preview.classList.contains('hidden');
  if (show) {
    preview.innerHTML = linkifyMentionsHtml(md(input.value)) || '<p class="text-3">暂无内容</p>';
    preview.classList.remove('hidden');
    input.classList.add('hidden');
    btn.innerHTML = `${PENCIL_ICON}<span>编辑</span>`;
  } else {
    preview.classList.add('hidden');
    input.classList.remove('hidden');
    btn.innerHTML = `${EYE_ICON}<span>预览</span>`;
  }
});

/* 文件选择 */
const dropzone = $('#dropzone');
const fileInput = $('#file-input');
let selectedFile = null;
let fileSha256 = '';
let fileHashPromise = null;
let fileHashSeq = 0;

/* 存储模式：local = 随表单上传到本站；s3 = 浏览器直传对象存储 */
let storageMode = { remote: false, ready: false, driver: 'local' };
get('/api/upload/storage').then((d) => {
  storageMode = d || storageMode;
  if (Array.isArray(storageMode.ext) && storageMode.ext.length) {
    const fi = document.getElementById('file-input');
    if (fi) fi.accept = storageMode.ext.map((e) => '.' + e).join(',');
    const sub = document.getElementById('dz-sub');
    if (sub && !selectedFile) sub.textContent = `支持 ${storageMode.ext.join(' / ')}，点击选择或拖入`;
  }
  if (storageMode.remote && storageMode.ready) {
    const tip = document.getElementById('storage-tip');
    if (tip) {
      tip.textContent = '文件将直接上传到对象存储，不经过本站';
      tip.classList.remove('hidden');
    }
  }
}).catch(() => {});

/** 直传：先要签名，再 PUT 到存储，返回对象信息 */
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
      reject(new Error('上传到对象存储失败（HTTP ' + xhr.status + '）—— 通常是桶的 CORS 没放行本站域名'));
    };
    xhr.onerror = () => reject(new Error('无法连接对象存储：请检查 CORS 配置与端点地址'));
    xhr.send(file);
  });

  return { objectKey: sign.objectKey, objectName: file.name, objectSize: file.size };
}

// 上传区现在是 <label for="file-input">，点击由浏览器原生触发文件选择，
// 不需要也不应该再用 JS 调 input.click()（会和 label 的默认行为叠加成两次弹窗）。
dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('drag'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('drag');
  if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', () => { if (fileInput.files[0]) setFile(fileInput.files[0]); });

function setFile(f) {
  const status = document.getElementById('file-status');
  const limitMb = Number(storageMode.maxMb) || 500;
  const limit = limitMb * 1024 * 1024;

  if (f.size > limit) {
    selectedFile = null;
    fileHashSeq++;
    fileSha256 = '';
    fileHashPromise = null;
    dropzone.classList.remove('has-file');
    dropzone.classList.add('over-limit');
    $('#dz-title').textContent = '文件太大，未被选中';
    $('#dz-sub').textContent = `${f.name} · ${fmtSize(f.size)}，上限 ${limitMb}MB`;
    if (status) {
      status.className = 'file-status error';
      status.innerHTML = `${icon('close', 13)} ${escapeHtml(f.name)}（${fmtSize(f.size)}）超过上限 ${limitMb}MB，请压缩后再传`;
    }
    toast(`文件 ${fmtSize(f.size)} 超过上限 ${limitMb}MB`, 'error', 6000);
    return;
  }

  const allowedExt = Array.isArray(storageMode.ext) && storageMode.ext.length ? storageMode.ext : null;
  if (allowedExt) {
    const ext = (String(f.name).split('.').pop() || '').toLowerCase();
    if (!allowedExt.includes(ext)) {
      selectedFile = null;
      fileHashSeq++;
      fileSha256 = '';
      fileHashPromise = null;
      dropzone.classList.remove('has-file');
      $('#dz-title').textContent = '点击选择文件，或拖拽到此处';
      $('#dz-sub').textContent = `支持 ${allowedExt.join(' / ')}，点击选择或拖入`;
      if (status) {
        status.className = 'file-status error';
        status.innerHTML = `${icon('close', 13)} 不支持的文件类型：${escapeHtml(f.name)}（仅支持 ${escapeHtml(allowedExt.join(' / '))}）`;
      }
      toast(`仅支持 ${allowedExt.join(' / ')} 格式的文件`, 'error');
      return;
    }
  }

  selectedFile = f;
  dropzone.classList.remove('over-limit');
  dropzone.classList.add('has-file');
  $('#dz-title').textContent = f.name;
  $('#dz-sub').textContent = `${fmtSize(f.size)} · 点击可更换`;
  if (status) {
    status.className = 'file-status ok';
    status.innerHTML = `${icon('check', 13)} 已选择：${escapeHtml(f.name)} · ${fmtSize(f.size)} · 正在计算 SHA-256…`;
  }
  // 异步计算 SHA-256（大文件分块，不阻塞页面）
  const seq = ++fileHashSeq;
  fileSha256 = '';
  fileHashPromise = sha256File(f).then((hash) => {
    if (seq !== fileHashSeq) return '';
    fileSha256 = hash;
    if (status) {
      status.className = 'file-status ok';
      status.innerHTML = `${icon('check', 13)} 已选择：${escapeHtml(f.name)} · ${fmtSize(f.size)} · SHA-256 ${hash.slice(0, 16)}…`;
      status.title = 'SHA-256: ' + hash;
    }
    return hash;
  }).catch(() => {
    if (seq === fileHashSeq && status) {
      status.innerHTML = `${icon('check', 13)} 已选择：${escapeHtml(f.name)} · ${fmtSize(f.size)} · 点击「发布资源」即可提交`;
    }
    return '';
  });
  const tip = document.getElementById('storage-tip');
  if (tip && storageMode.remote && storageMode.ready) {
    tip.textContent = `文件将直接上传到对象存储，不经过本站 · 上限 ${limitMb}MB`;
    tip.classList.remove('hidden');
  }
}

/* 封面图 / 横幅图上传（两种图都独立走 images/ 前缀直传） */
const imgSetters = {};
function bindImagePicker(kind) {
  const wrap = document.querySelector(`.img-picker[data-kind="${kind}"]`);
  if (!wrap) return;
  const fileInput = wrap.querySelector('input[type=file]');
  const preview = wrap.querySelector('.img-preview');
  const ph = wrap.querySelector('.img-ph');
  const clearBtn = wrap.querySelector('.img-clear');
  const status = wrap.querySelector('.img-status');
  const keyInput = document.getElementById(kind + '-key');

  function show(key, url) {
    keyInput.value = key;
    if (url) {
      preview.src = url;
      preview.classList.remove('hidden');
      ph.classList.add('hidden');
      clearBtn.classList.remove('hidden');
    } else {
      preview.classList.add('hidden');
      preview.removeAttribute('src');
      ph.classList.remove('hidden');
      clearBtn.classList.add('hidden');
      keyInput.value = '';
    }
  }

  imgSetters[kind] = show;

  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type)) return toast('请选择图片文件', 'error');
    const maxMb = Number(storageMode.maxMb) || 20;
    if (f.size > maxMb * 1024 * 1024) return toast(`图片不能超过 ${maxMb}MB`, 'error');

    if (!(storageMode.remote && storageMode.ready)) {
      return toast('封面/横幅图需要启用对象存储（COS）后才能上传', 'error', 5000);
    }
    status.textContent = '上传中…';
    try {
      const sign = await uploadImage(f, kind === 'cover' ? 1200 : 1920);
      show(sign.objectKey, sign.publicUrl || URL.createObjectURL(f));
      status.textContent = '✓ 已上传';
    } catch (e) {
      status.textContent = '✗ ' + e.message;
      toast(e.message, 'error');
    }
  });

  clearBtn.addEventListener('click', () => {
    fileInput.value = '';
    show('', '');
    status.textContent = '';
  });
}
bindImagePicker('cover');
bindImagePicker('banner');

/* ---------- 编辑模式（?edit=ID） ---------- */
if (editId) {
  try {
    const d = await get('/api/resources/' + editId);
    const r = d.resource || {};
    document.querySelector('[name="title"]').value = r.title || '';
    document.querySelector('[name="summary"]').value = r.summary || '';
    input.value = r.content || '';
    const catSel = $('#cat-select');
    if (catSel && r.category?.id) catSel.value = String(r.category.id);
    document.querySelector('[name="points"]').value = r.points ?? 0;
    const tagsVal = Array.isArray(r.tags) ? r.tags.join(',') : (r.tags || '');
    document.querySelector('[name="tags"]').value = tagsVal;
    document.querySelector('[name="version"]').value = r.version || '';
    document.querySelector('[name="license"]').value = r.license || '';
    document.querySelector('[name="changelog"]').value = r.changelog || '';
    const mirrorVal = Array.isArray(r.mirrorUrls) ? r.mirrorUrls.join('\n') : (r.mirrorUrls || '');
    document.querySelector('[name="mirrorUrls"]').value = mirrorVal;
    const extEl = document.querySelector('[name="externalUrl"]');
    if (extEl) extEl.value = r.externalUrl || '';
    if (imgSetters.cover) imgSetters.cover(r.coverImageKey || '', r.coverImage || '');
    if (imgSetters.banner) imgSetters.banner(r.bannerImageKey || '', r.bannerImage || '');

    // 编辑模式不支持替换文件：隐藏上传区并提示
    const dz = $('#dropzone');
    if (dz) {
      const note = document.createElement('div');
      note.className = 'hint';
      note.style.marginBottom = '8px';
      note.textContent = '编辑模式下保留原有资源文件（如需更换文件请删除后重新发布）。';
      dz.parentNode.insertBefore(note, dz);
      dz.classList.add('hidden');
    }
    $('#file-status')?.classList.add('hidden');
    $('#org-select') && ($('#org-select').disabled = true);

    const titleEl = document.querySelector('.page-title');
    if (titleEl) titleEl.textContent = '编辑资源';
    const descEl = document.querySelector('.page-desc');
    if (descEl) descEl.textContent = '修改资源信息后保存。';
    const btn = $('#submit-btn');
    if (btn) btn.textContent = '保存修改';
  } catch (e) {
    toast('加载资源失败：' + (e.message || e), 'error');
    setTimeout(() => (location.href = 'user.html#resources'), 1200);
  }
}

/* 提交 */
$('#publish-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const title = (fd.get('title') || '').toString().trim();
  const summary = (fd.get('summary') || '').toString().trim();
  const content = (fd.get('content') || '').toString().trim();
  const externalUrl = (fd.get('externalUrl') || '').toString().trim();

  if (title.length < 4) {
    fieldError($('#publish-form [name="title"]'), '标题至少 4 个字');
    return;
  }
  if (summary.length < 10) {
    fieldError($('#publish-form [name="summary"]'), '简介至少 10 个字');
    return;
  }
  if (content.length < 20) {
    fieldError($('#publish-form [name="content"]'), '详细说明至少 20 个字');
    return;
  }
  if (!editId && !selectedFile && !externalUrl) {
    const overLimit = dropzone.classList.contains('over-limit');
    dropzone.scrollIntoView({ behavior: 'smooth', block: 'center' });
    dropzone.classList.add('need-attention');
    setTimeout(() => dropzone.classList.remove('need-attention'), 2200);
    const status = document.getElementById('file-status');
    if (status && !overLimit) {
      status.className = 'file-status error';
      status.innerHTML = `${icon('close', 13)} 还没有选中文件 —— 请点击上面这块虚线区域选择文件`;
    }
    return toast(overLimit
      ? '文件超出大小上限，没有被选中。请压缩后重新选择'
      : '还没有选中文件，请看上方虚线上传区', 'error', 5000);
  }

  const btnEdit = $('#submit-btn');
  if (editId) {
    btnEdit.disabled = true;
    btnEdit.textContent = '保存中…';
    try {
      await api('/api/resources/' + editId, {
        method: 'PATCH',
        body: {
          title, summary, content,
          categoryId: Number(fd.get('categoryId') || 0),
          points: Number(fd.get('points') || 0),
          tags: fd.get('tags') || '',
          version: fd.get('version') || '',
          license: fd.get('license') || '',
          changelog: fd.get('changelog') || '',
          mirrorUrls: fd.get('mirrorUrls') || '',
          externalUrl,
          coverImage: fd.get('coverImage') || '',
          bannerImage: fd.get('bannerImage') || '',
        },
      });
      toast('已保存修改', 'success');
      setTimeout(() => (location.href = 'resource.html?id=' + editId), 800);
    } catch (err) {
      toast(err.message, 'error', 4000);
      btnEdit.disabled = false;
      btnEdit.textContent = '保存修改';
    }
    return;
  }

  const payload = new FormData();
  payload.append('title', title);
  payload.append('summary', summary);
  payload.append('content', content);
  payload.append('categoryId', fd.get('categoryId'));
  payload.append('orgId', fd.get('orgId') || '');
  payload.append('points', fd.get('points') || 0);
  payload.append('tags', fd.get('tags') || '');
  payload.append('version', fd.get('version') || '');
  payload.append('license', fd.get('license') || '');
  payload.append('externalUrl', externalUrl);
  payload.append('coverImage', fd.get('coverImage') || '');
  payload.append('bannerImage', fd.get('bannerImage') || '');
  payload.append('changelog', fd.get('changelog') || '');
  payload.append('mirrorUrls', fd.get('mirrorUrls') || '');

  const btn = $('#submit-btn');
  const useRemote = selectedFile && storageMode.remote && storageMode.ready;

  btn.disabled = true;
  $('#upload-progress').classList.remove('hidden');

  try {
    if (selectedFile) {
      $('#upload-text').textContent = fileSha256 ? '文件校验和已就绪，准备上传…' : '正在计算文件校验和（SHA-256）…';
      if (fileHashPromise) { try { await fileHashPromise; } catch (_) {} }
      payload.append('fileSha256', fileSha256 || '');
    }
    if (useRemote) {
      // 第一步：文件直传对象存储
      const obj = await uploadToStorage(selectedFile, (pct) => {
        $('#upload-bar').style.width = pct + '%';
        $('#upload-text').textContent = pct < 100 ? `直传中… ${pct}%` : '文件已上传，正在提交…';
      });
      payload.append('objectKey', obj.objectKey);
      payload.append('objectName', obj.objectName);
      payload.append('objectSize', String(obj.objectSize));
      // 资源文件直传成功后收录到资源库（仅 zip/rar/7z 会被资源库白名单接受）
      collectToLibrary(obj.objectKey, obj.objectName, obj.objectSize, 'archive');
    } else if (selectedFile) {
      payload.append('file', selectedFile);
    }

    // 第二步：提交表单（远程模式下这一步不含文件，很快）
    const res = await uploadWithProgress(apiUrl('/api/resources'), payload, (pct) => {
      if (!useRemote) {
        $('#upload-bar').style.width = pct + '%';
        $('#upload-text').textContent = pct < 100 ? `上传中… ${pct}%` : '上传完成，正在提交审核…';
      }
    });
    toast(res.message || '提交成功', 'success', 4200);
    setTimeout(() => (location.href = 'user.html#resources'), 1200);
  } catch (err) {
    toast(err.message, 'error', 4000);
    btn.disabled = false;
    $('#upload-progress').classList.add('hidden');
  }
});

/* 字段级错误提示：用户修改输入后自动清除 */
$('#publish-form').addEventListener('input', (e) => {
  if (e.target.classList && e.target.classList.contains('is-invalid')) clearFieldError(e.target);
});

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
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data?.error || `上传失败 (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('网络错误，上传失败'));
    xhr.send(formData);
  });
}

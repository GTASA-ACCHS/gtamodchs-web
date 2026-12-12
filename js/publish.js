import { get, post, api, apiUrl, toast, escapeHtml, fmtSize, md, fmtDate } from './api.js';
import { initLayout, isStaff } from './ui.js';

const $ = (s) => document.querySelector(s);
const me = await initLayout('resources');

if (!me) {
  location.replace('login.html?next=' + encodeURIComponent('/publish.html'));
}

/* 分类 */
let cats = [];
try {
  cats = (await get('/api/resources/categories')).items;
  $('#cat-select').innerHTML = cats.map((c) => `<option value="${c.id}">${c.icon} ${escapeHtml(c.name)}</option>`).join('');
} catch (e) { toast(e.message, 'error'); }

/* Markdown 工具栏 */
const input = $('#md-input');
const preview = $('#md-preview');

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
  });
});

$('#md-preview-btn').addEventListener('click', () => {
  const show = preview.classList.contains('hidden');
  if (show) {
    preview.innerHTML = md(input.value) || '<p class="text-3">暂无内容</p>';
    preview.classList.remove('hidden');
    input.classList.add('hidden');
    $('#md-preview-btn').textContent = '编辑';
  } else {
    preview.classList.add('hidden');
    input.classList.remove('hidden');
    $('#md-preview-btn').textContent = '预览';
  }
});

/* 文件选择 */
const dropzone = $('#dropzone');
const fileInput = $('#file-input');
let selectedFile = null;

/* 存储模式：local = 随表单上传到本站；s3 = 浏览器直传对象存储 */
let storageMode = { remote: false, ready: false, driver: 'local' };
get('/api/upload/storage').then((d) => {
  storageMode = d || storageMode;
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
    dropzone.classList.remove('has-file');
    dropzone.classList.add('over-limit');
    $('#dz-title').textContent = '文件太大，未被选中';
    $('#dz-sub').textContent = `${f.name} · ${fmtSize(f.size)}，上限 ${limitMb}MB`;
    if (status) {
      status.className = 'file-status error';
      status.textContent = `✗ ${f.name}（${fmtSize(f.size)}）超过上限 ${limitMb}MB，请压缩后再传`;
    }
    toast(`文件 ${fmtSize(f.size)} 超过上限 ${limitMb}MB`, 'error', 6000);
    return;
  }

  selectedFile = f;
  dropzone.classList.remove('over-limit');
  dropzone.classList.add('has-file');
  $('#dz-title').textContent = f.name;
  $('#dz-sub').textContent = `${fmtSize(f.size)} · 点击可更换`;
  if (status) {
    status.className = 'file-status ok';
    status.textContent = `✓ 已选择：${f.name} · ${fmtSize(f.size)} · 点击「发布资源」即可提交`;
  }
  const tip = document.getElementById('storage-tip');
  if (tip && storageMode.remote && storageMode.ready) {
    tip.textContent = `文件将直接上传到对象存储，不经过本站 · 上限 ${limitMb}MB`;
    tip.classList.remove('hidden');
  }
}


/* 我的投稿 */
get('/api/users/me/resources?pageSize=4').then((d) => {
  const host = $('#my-res');
  if (!d.items.length) {
    host.innerHTML = `<span class="text-3" style="font-size:12px">还没有投稿记录</span>`;
    return;
  }
  host.innerHTML = d.items.map((r) => {
    const badge = r.status === 'approved' ? 'tag-green' : r.status === 'pending' ? 'tag-amber' : 'tag-red';
    const label = r.status === 'approved' ? '已上线' : r.status === 'pending' ? '审核中' : '未通过';
    return `<a class="res-row" href="resource.html?id=${r.id}" style="padding:9px 11px">
      <span class="grow" style="min-width:0">
        <span class="res-row-title" style="font-size:12.5px;display:block">${escapeHtml(r.title)}</span>
        <span class="res-row-meta">${fmtDate(r.createdAt)} · ${r.downloads} 次下载</span>
      </span>
      <span class="tag ${badge}" style="font-size:10px;padding:1px 6px">${label}</span>
    </a>`;
  }).join('');
}).catch(() => { $('#my-res').innerHTML = '<span class="text-3" style="font-size:12px">加载失败</span>'; });

/* 提交 */
$('#publish-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const title = (fd.get('title') || '').toString().trim();
  const summary = (fd.get('summary') || '').toString().trim();
  const content = (fd.get('content') || '').toString().trim();
  const externalUrl = (fd.get('externalUrl') || '').toString().trim();

  if (title.length < 4) return toast('标题至少 4 个字', 'error');
  if (summary.length < 10) return toast('简介至少 10 个字', 'error');
  if (content.length < 20) return toast('详细说明至少 20 个字', 'error');
  if (!selectedFile && !externalUrl) {
    const overLimit = dropzone.classList.contains('over-limit');
    dropzone.scrollIntoView({ behavior: 'smooth', block: 'center' });
    dropzone.classList.add('need-attention');
    setTimeout(() => dropzone.classList.remove('need-attention'), 2200);
    const status = document.getElementById('file-status');
    if (status && !overLimit) {
      status.className = 'file-status error';
      status.textContent = '✗ 还没有选中文件 —— 请点击上面这块虚线区域选择文件';
    }
    return toast(overLimit
      ? '文件超出大小上限，没有被选中。请压缩后重新选择'
      : '还没有选中文件，请看上方虚线上传区', 'error', 5000);
  }

  const payload = new FormData();
  payload.append('title', title);
  payload.append('summary', summary);
  payload.append('content', content);
  payload.append('categoryId', fd.get('categoryId'));
  payload.append('points', fd.get('points') || 0);
  payload.append('tags', fd.get('tags') || '');
  payload.append('version', fd.get('version') || '');
  payload.append('license', fd.get('license') || '');
  payload.append('externalUrl', externalUrl);

  const btn = $('#submit-btn');
  const useRemote = selectedFile && storageMode.remote && storageMode.ready;

  btn.disabled = true;
  $('#upload-progress').classList.remove('hidden');

  try {
    if (useRemote) {
      // 第一步：文件直传对象存储
      const obj = await uploadToStorage(selectedFile, (pct) => {
        $('#upload-bar').style.width = pct + '%';
        $('#upload-text').textContent = pct < 100 ? `直传中… ${pct}%` : '文件已上传，正在提交…';
      });
      payload.append('objectKey', obj.objectKey);
      payload.append('objectName', obj.objectName);
      payload.append('objectSize', String(obj.objectSize));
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

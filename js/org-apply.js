/**
 * 申请创建组织
 * 已提交过申请的用户直接看到进度卡片，避免重复提交
 */
import { get, post, patch, api, escapeHtml, fmtDate, toast } from './api.js?v=993ab589';
import { initLayout, icon } from './ui.js?v=993ab589';

const me = await initLayout('orgs');
if (!me) location.replace('login.html?next=' + encodeURIComponent('/org-apply.html'));

const $ = (s) => document.querySelector(s);

let mine = null;
try { mine = await get('/api/orgs/mine'); } catch (_) {}
const app = mine?.application;

if (app && ['pending', 'active', 'suspended'].includes(app.status)) {
  const tone = app.status === 'active' ? 'is-ok' : app.status === 'suspended' ? 'is-danger' : '';
  $('#apply-status').innerHTML = `
    <div class="org-state ${tone}" style="margin-bottom:18px;align-items:center">
      ${icon('info', 15)}
      <div class="grow">
        <b>「${escapeHtml(app.name)}」${escapeHtml(app.statusLabel)}</b>
        ${app.status === 'pending' ? '：资料已提交，管理员审核通过后会发站内通知。' : ''}
        ${app.status === 'active' ? '：组织已认证，可以去主页邀请成员了。' : ''}
        ${app.status === 'suspended' ? '：组织被暂停使用，请联系管理员。' : ''}
      </div>
      <a class="btn btn-soft btn-sm" href="org.html?o=${encodeURIComponent(app.slug)}">进入组织主页</a>
    </div>`;
  if (app.status !== 'active') $('#apply-wrap')?.classList.add('hidden');
} else if (app && app.status === 'rejected') {
  $('#apply-status').innerHTML = `
    <div class="org-state is-danger" style="margin-bottom:18px">
      ${icon('alert', 15)}
      <div><b>上次申请未通过</b>：${escapeHtml(app.rejectReason || '资料不完整')}<br>
      可以修改下面的资料重新提交，或联系管理员了解原因。</div>
    </div>`;
}

/* 组织标识自动建议：中文名转成拼音不现实，这里给一个可用的占位，用户可改 */
$('input[name="name"]')?.addEventListener('input', (e) => {
  const slugEl = $('input[name="slug"]');
  if (!slugEl || slugEl.dataset.touched) return;
  const v = e.target.value.trim().toLowerCase();
  if (!v) { slugEl.value = ''; return; }
  const ascii = v.replace(/[^a-z0-9-]/g, '');
  slugEl.value = ascii.length >= 3 ? ascii : '';
});
$('input[name="slug"]')?.addEventListener('input', (e) => { e.target.dataset.touched = '1'; });

/* 头图（可选）：本地预览，提交申请成功后再一并保存 */
const coverState = { file: null, url: '', pos: 'center' };
const cPrev = $('#apply-cover-prev');
const cFile = $('#apply-cover-file');
const cUrl = $('#apply-cover-url');
const cRm = $('#apply-cover-rm');
const cColor = $('#apply-form input[name="color"]');

function revokeCoverBlob() {
  if (coverState.url.startsWith('blob:')) URL.revokeObjectURL(coverState.url);
}
function drawCover() {
  if (!cPrev) return;
  cPrev.style.setProperty('--oc-pos', coverState.pos);
  cPrev.classList.toggle('is-empty', !coverState.url);
  cPrev.innerHTML = coverState.url
    ? `<img src="${escapeHtml(coverState.url)}" alt="头图预览" style="object-position:center ${coverState.pos}">`
    : `<span class="org-cover-prev-empty">${icon('image', 18)} 暂未选择头图，使用主色渐变底</span>`;
  if (cRm) cRm.disabled = !coverState.url;
}

if (cPrev) {
  drawCover();
  cColor?.addEventListener('input', () => cPrev.style.setProperty('--oc', cColor.value));
  $('#apply-cover-pick')?.addEventListener('click', () => cFile.click());
  cPrev.addEventListener('click', () => cFile.click());
  cFile?.addEventListener('change', () => {
    const f = cFile.files?.[0];
    if (!f) return;
    if (!/^image\//.test(f.type)) { cFile.value = ''; return toast('请选择图片文件', 'error'); }
    if (f.size > 60 * 1024 * 1024) { cFile.value = ''; return toast('头图不能超过 60MB', 'error'); }
    revokeCoverBlob();
    coverState.file = f;
    coverState.url = URL.createObjectURL(f);
    cUrl.value = '';
    drawCover();
  });
  cUrl?.addEventListener('input', () => {
    const v = cUrl.value.trim();
    if (coverState.file) { revokeCoverBlob(); coverState.file = null; cFile.value = ''; }
    coverState.url = v;
    drawCover();
  });
  cRm?.addEventListener('click', () => {
    revokeCoverBlob();
    coverState.file = null;
    coverState.url = '';
    cFile.value = '';
    cUrl.value = '';
    drawCover();
  });
  document.querySelectorAll('#apply-cover-pos [data-pos]').forEach((b) => b.addEventListener('click', () => {
    coverState.pos = b.dataset.pos;
    document.querySelectorAll('#apply-cover-pos [data-pos]').forEach((x) => x.classList.toggle('is-on', x === b));
    drawCover();
  }));
}

$('#apply-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const v = {};
  fd.forEach((val, k) => { v[k] = String(val).trim(); });
  if (v.slug && !/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(v.slug)) {
    return toast('组织标识需 3-40 位小写字母、数字或连字符', 'error');
  }
  const btn = $('#apply-btn');
  btn.disabled = true;
  try {
    const r = await post('/api/orgs/apply', v);
    // 申请已创建，组织负责人就是当前用户，顺手把刚选的头图保存上去
    const slug = r.org?.slug || v.slug;
    const coverUrl = cUrl?.value.trim() || '';
    let coverErrMsg = '';
    try {
      if (coverState.file) {
        const coverFd = new FormData();
        coverFd.append('cover', coverState.file);
        coverFd.append('pos', coverState.pos);
        await api(`/api/orgs/${encodeURIComponent(slug)}/cover`, { method: 'POST', form: coverFd });
      } else if (coverUrl) {
        await patch(`/api/orgs/${encodeURIComponent(slug)}`, { cover: coverUrl, coverPos: coverState.pos });
      }
    } catch (coverErr) {
      coverErrMsg = coverErr.message;
    }
    toast(coverErrMsg ? `申请已提交，但头图设置失败：${coverErrMsg}` : '申请已提交，等待管理员审核',
      coverErrMsg ? 'error' : 'success', 4200);
    setTimeout(() => { location.href = `org.html?o=${encodeURIComponent(slug)}`; }, 900);
  } catch (err) {
    toast(err.message, 'error');
    btn.disabled = false;
  }
});

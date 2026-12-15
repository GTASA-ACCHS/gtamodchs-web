/**
 * 申请创建组织
 * 已提交过申请的用户直接看到进度卡片，避免重复提交
 */
import { get, post, escapeHtml, fmtDate, toast } from './api.js?v=4f9c2a7e';
import { initLayout, icon } from './ui.js?v=4f9c2a7e';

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
    toast('申请已提交，等待管理员审核', 'success', 3000);
    setTimeout(() => { location.href = `org.html?o=${encodeURIComponent(r.org.slug)}`; }, 900);
  } catch (err) {
    toast(err.message, 'error');
    btn.disabled = false;
  }
});

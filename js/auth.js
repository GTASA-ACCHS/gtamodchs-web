import { post, get, toast, qs } from './api.js?v=450755ec';
import { getMe, setMe, bootTheme, getSiteMeta } from './ui.js?v=450755ec';
import { slideVerify } from './slide-verify.js?v=450755ec';

const page = document.body.dataset.page;
const form = document.getElementById('auth-form');
const btn = document.getElementById('submit-btn');
const next = qs('next') || 'index.html';
const previewMode = new URLSearchParams(location.search).has('preview');
const UNAME_RE = /^[a-zA-Z0-9_\u4e00-\u9fa5]{3,20}$/;
// 注册页是否需要邮箱验证码；meta 取回后再按后端开关修正
let verifyEmail = page === 'register';

/* ---------- 提交（必须放在任何 await 之前注册：防止脚本未加载完时原生提交到静态页导致 405） ---------- */
form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (previewMode) return;
  const fd = new FormData(form);
  const data = Object.fromEntries(fd.entries());

  if (page === 'register') {
    const u = (data.username || '').trim();
    if (u.length < 3) return toast('用户名至少 3 位', 'error');
    if (!UNAME_RE.test(u)) return toast('用户名需 3-20 位，仅限中英文、数字、下划线', 'error');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((data.email || '').trim())) return toast('请填写正确的邮箱', 'error');
    if (verifyEmail && !/^\d{6}$/.test((data.code || '').trim())) return toast('请输入邮箱收到的 6 位验证码', 'error');
    if ((data.password || '').length < 8) return toast('密码至少 8 位', 'error');
    if (data.password !== data.password2) return toast('两次输入的密码不一致', 'error');
    if (!document.getElementById('agree').checked) return toast('请先同意社区规则', 'error');
  } else {
    if (!data.login || !data.password) return toast('请输入账号与密码', 'error');
  }

  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = page === 'register' ? '注册中…' : '登录中…';

  try {
    const payload = page === 'register'
      ? {
          username: data.username.trim(),
          email: data.email.trim(),
          password: data.password,
          remember: true,
          ...(verifyEmail ? { code: (data.code || '').trim() } : {}),
        }
      : {
          login: data.login.trim(),
          password: data.password,
          remember: !!form.querySelector('input[name="remember"]')?.checked,
        };

    const res = await post(`/api/auth/${page === 'register' ? 'register' : 'login'}`, payload);
    setMe(res.user);
    toast(page === 'register' ? `欢迎加入，${res.user.username}！已获得 100 积分` : `欢迎回来，${res.user.username}`, 'success', 1800);
    setTimeout(() => location.replace(next.startsWith('/') ? next : '/'), 500);
  } catch (err) {
    toast(err.message, 'error', 3600);
    btn.disabled = false;
    btn.textContent = label;
  }
});

await bootTheme();

// 已登录直接跳走（后台预览页不跳，否则登录状态下会看不到登录页预览）
if (!previewMode) {
  const exist = await getMe();
  if (exist) location.replace(next);
}

/* ---------- 注册页：关闭注册提示 / 是否需要邮箱验证 ---------- */
let meta = null;
if (page === 'register' && !previewMode) {
  try { meta = await getSiteMeta(); } catch (_) {}
  if (meta && meta.flags && meta.flags.register === false) {
    const closed = document.getElementById('auth-closed');
    const sub = document.querySelector('.auth-sub');
    if (closed) {
      closed.textContent = meta.flags.regHint || '暂时关闭注册，请稍后再来';
      closed.hidden = false;
    }
    if (sub) sub.hidden = true;
    if (form) form.hidden = true;
  }
}
// 后端「注册邮箱验证」关闭时隐藏验证码行；meta 取不到时按开启处理（后端默认开）
verifyEmail = page === 'register' && (!meta || !meta.flags || meta.flags.verifyEmail !== false);
if (page === 'register' && !verifyEmail) {
  const cf = document.getElementById('code-field');
  if (cf) cf.hidden = true;
}

/* ---------- 密码强度与规则提示 ---------- */
const pwd = document.getElementById('f-pwd');
const pwdHint = document.getElementById('pwd-hint');
if (page === 'register' && pwd) {
  pwd.addEventListener('input', () => {
    const v = pwd.value;
    let score = 0;
    if (v.length >= 8) score++;
    if (/[a-zA-Z]/.test(v) && /\d/.test(v)) score++;
    if (/[^a-zA-Z0-9]/.test(v)) score++;
    if (v.length >= 12) score++;
    const bar = document.getElementById('pwd-bar');
    const colors = ['#fb7185', '#fb7185', '#fbbf24', '#34d399', '#22d3ee'];
    if (bar) {
      bar.style.width = (score / 4) * 100 + '%';
      bar.style.background = colors[score];
    }
    if (pwdHint) {
      const okLen = v.length >= 8 && v.length <= 64;
      const okMix = /[a-zA-Z]/.test(v) && /\d/.test(v);
      if (!v) {
        pwdHint.textContent = '至少 8 位，需同时包含字母与数字';
        pwdHint.style.color = '';
      } else if (okLen && okMix) {
        pwdHint.textContent = '密码符合要求';
        pwdHint.style.color = 'var(--green, #34d399)';
      } else {
        pwdHint.textContent = !okLen ? '密码需 8-64 位' : '密码需同时包含字母与数字';
        pwdHint.style.color = 'var(--danger, #e74c3c)';
      }
    }
  });
}

/* ---------- 用户名失焦查重 ---------- */
const uname = document.getElementById('f-username');
const unameHint = document.getElementById('username-hint');
if (page === 'register' && uname && unameHint) {
  const showUname = (text, state) => {
    unameHint.hidden = !text;
    unameHint.textContent = text || '';
    unameHint.style.color = state === 'ok' ? 'var(--green, #34d399)' : state === 'err' ? 'var(--danger, #e74c3c)' : '';
  };
  uname.addEventListener('blur', async () => {
    if (previewMode) return;
    const v = uname.value.trim();
    if (!v) return showUname('', '');
    if (!UNAME_RE.test(v)) return showUname('用户名需 3-20 位，仅限中英文、数字、下划线', 'err');
    try {
      const r = await get('/api/auth/check-username?username=' + encodeURIComponent(v));
      if (uname.value.trim() !== v) return;
      showUname(r.available ? '用户名可用' : (r.message || '该用户名已被占用'), r.available ? 'ok' : 'err');
    } catch (_) { showUname('', ''); }
  });
  uname.addEventListener('input', () => showUname('', ''));
}

/* ---------- 获取邮箱验证码（先过滑块人机验证） ---------- */
const emailInput = document.getElementById('f-email');
const codeInput = document.getElementById('f-code');
const sendBtn = document.getElementById('send-code');
let codeTimer = null;

function resetSendBtn() {
  if (codeTimer) { clearInterval(codeTimer); codeTimer = null; }
  if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = sendBtn.dataset.codeLabel || '获取验证码'; }
}
function startCountdown(sec) {
  if (!sendBtn) return;
  let left = Math.max(1, sec | 0);
  if (codeTimer) clearInterval(codeTimer);
  sendBtn.disabled = true;
  sendBtn.textContent = `${left}s 后重发`;
  codeTimer = setInterval(() => {
    left -= 1;
    if (left <= 0) { resetSendBtn(); return; }
    sendBtn.textContent = `${left}s 后重发`;
  }, 1000);
}

sendBtn?.addEventListener('click', async () => {
  if (previewMode) return;
  const email = (emailInput?.value || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    toast('请先填写正确的邮箱', 'error');
    emailInput?.focus();
    return;
  }
  sendBtn.disabled = true;
  sendBtn.textContent = '验证中…';
  try {
    const passed = await slideVerify({
      challengePath: '/api/auth/code-challenge',
      checkPath: '/api/auth/code-check',
    });
    if (!passed) { resetSendBtn(); return; }
    sendBtn.textContent = '发送中…';
    const res = await post('/api/auth/send-code', { email });
    toast(res.message || '验证码已发送，请查收邮箱', 'success', 3400);
    startCountdown(res.resendIn || 60);
    codeInput?.focus();
  } catch (err) {
    toast(err.message || '发送失败，请稍后再试', 'error', 3600);
    resetSendBtn();
  }
});

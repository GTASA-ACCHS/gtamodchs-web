import { post, toast, qs, escapeHtml } from './api.js';
import { getMe, setMe, bootTheme } from './ui.js';

const page = document.body.dataset.page;
const form = document.getElementById('auth-form');
const btn = document.getElementById('submit-btn');
const next = qs('next') || 'index.html';

await bootTheme();

// 已登录直接跳走
const exist = await getMe();
if (exist) location.replace(next);

/* 演示账号 */
document.querySelectorAll('[data-demo]').forEach((b) => {
  b.addEventListener('click', () => {
    const [u, p] = b.dataset.demo.split('|');
    document.getElementById('f-login').value = u;
    document.getElementById('f-pwd').value = p;
    document.getElementById('f-pwd').focus();
  });
});

/* 密码强度 */
const pwd = document.getElementById('f-pwd');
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
    bar.style.width = (score / 4) * 100 + '%';
    bar.style.background = colors[score];
  });
}

form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(form);
  const data = Object.fromEntries(fd.entries());

  if (page === 'register') {
    if (!data.username || data.username.trim().length < 3) return toast('用户名至少 3 位', 'error');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email || '')) return toast('请填写正确的邮箱', 'error');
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
      ? { username: data.username.trim(), email: data.email.trim(), password: data.password }
      : { login: data.login.trim(), password: data.password };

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

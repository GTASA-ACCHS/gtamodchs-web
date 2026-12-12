/* API 客户端 + 通用工具 */

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/**
 * 把 /api/xxx 转换为 PHP 入口地址 api.php?p=xxx
 * （不依赖 URL 重写，任何虚拟主机 / 子目录部署都可用）
 */
export function apiUrl(path) {
  const raw = String(path);
  const qi = raw.indexOf('?');
  let route = qi >= 0 ? raw.slice(0, qi) : raw;
  const query = qi >= 0 ? raw.slice(qi + 1) : '';
  route = route.replace(/^\/api\//, '').replace(/^\/+/, '');
  const params = new URLSearchParams(query);
  params.set('p', route);
  return 'api.php?' + params.toString();
}

export async function api(path, options = {}) {
  const { method = 'GET', body, form, headers = {} } = options;
  const cfg = { method, credentials: 'same-origin', headers: { ...headers } };

  if (form) {
    cfg.body = form;
  } else if (body !== undefined) {
    cfg.headers['Content-Type'] = 'application/json';
    cfg.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(apiUrl(path), cfg);
  } catch (e) {
    throw new ApiError('网络连接失败，请检查服务是否运行', 0);
  }

  const ct = res.headers.get('content-type') || '';
  let data = null;
  if (ct.includes('application/json')) {
    data = await res.json().catch(() => null);
  }

  if (!res.ok) {
    const msg = data?.error || `请求失败 (${res.status})`;
    const err = new ApiError(msg, res.status);
    err.data = data;                     // 保留后端附带的 needInstall / maintenance
    throw err;
  }
  return data;
}

export const get = (p) => api(p);
export const post = (p, body) => api(p, { method: 'POST', body });
export const patch = (p, body) => api(p, { method: 'PATCH', body });
export const del = (p) => api(p, { method: 'DELETE' });

export function toast(message, type = 'info', ms = 3200) {
  let box = document.querySelector('.toasts');
  if (!box) {
    box = document.createElement('div');
    box.className = 'toasts';
    document.body.appendChild(box);
  }
  const icons = {
    success: '<svg viewBox="0 0 24 24" fill="none" stroke="#34d399" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    error: '<svg viewBox="0 0 24 24" fill="none" stroke="#fb7185" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="#a78bfa" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v4h1"/></svg>',
  };
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="ico">${icons[type] || icons.info}</span><div>${escapeHtml(message)}</div>`;
  box.appendChild(el);
  const kill = () => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
  };
  setTimeout(kill, ms);
  el.addEventListener('click', kill);
}

export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function qs(name, url = location.href) {
  return new URL(url).searchParams.get(name);
}

export function fmtNum(n) {
  n = Number(n) || 0;
  if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
  if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + 'w';
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(n);
}

export function fmtSize(bytes) {
  const b = Number(bytes) || 0;
  if (!b) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = b;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')} ${u[i]}`;
}

export function timeAgo(input) {
  if (!input) return '';
  const d = new Date(String(input).replace(' ', 'T'));
  if (isNaN(d)) return String(input);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天前`;
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function fmtDate(input, withTime = false) {
  if (!input) return '';
  const d = new Date(String(input).replace(' ', 'T'));
  if (isNaN(d)) return String(input);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` + (withTime ? ` ${p(d.getHours())}:${p(d.getMinutes())}` : '');
}

export function debounce(fn, ms = 300) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

/* ---------------- Markdown（安全渲染） ---------------- */
const inlineMd = (t) => t
  .replace(/`([^`\n]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
  .replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
  .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer nofollow">$1</a>');

export function md(src) {
  if (!src) return '';
  let s = String(src).replace(/\r\n/g, '\n');
  const codes = [];

  // 提取代码块
  s = s.replace(/```([\w+-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const L = lang ? `<span class="code-lang">${escapeHtml(lang)}</span>` : '';
    codes.push(`<pre class="code-block">${L}<code>${escapeHtml(code.replace(/\n$/, ''))}</code></pre>`);
    return `\n\u0000CODE${codes.length - 1}\u0000\n`;
  });

  s = escapeHtml(s);

  const lines = s.split('\n');
  const out = [];
  let listType = null;
  let inQuote = false;

  const closeList = () => {
    if (listType) { out.push(`</${listType}>`); listType = null; }
  };
  const closeQuote = () => {
    if (inQuote) { out.push('</blockquote>'); inQuote = false; }
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();

    if (!line) { closeList(); closeQuote(); continue; }
    if (/^\u0000CODE\d+\u0000$/.test(line)) { closeList(); closeQuote(); out.push(line); continue; }

    // 表格
    if (line.includes('|') && /^\|?.+\|.+\|?$/.test(line) && lines[i + 1] && /^\s*\|?[\s:-]+\|[\s:|-]*$/.test(lines[i + 1])) {
      closeList(); closeQuote();
      const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
        i++;
      }
      i--;
      out.push('<div class="md-table"><table><thead><tr>' + cells.map((c) => `<th>${inlineMd(c)}</th>`).join('') + '</tr></thead><tbody>' +
        rows.map((r) => '<tr>' + r.map((c) => `<td>${inlineMd(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>');
      continue;
    }

    if (/^(---|\*\*\*|___)$/.test(line)) { closeList(); closeQuote(); out.push('<hr>'); continue; }

    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      closeList(); closeQuote();
      const lv = Math.min(h[1].length + 1, 6);
      out.push(`<h${lv}>${inlineMd(h[2])}</h${lv}>`);
      continue;
    }

    if (/^&gt;\s?/.test(line)) {
      closeList();
      if (!inQuote) { out.push('<blockquote>'); inQuote = true; }
      out.push(`<p>${inlineMd(line.replace(/^&gt;\s?/, ''))}</p>`);
      continue;
    }
    closeQuote();

    const ul = line.match(/^[-*+]\s+(.*)$/);
    if (ul) {
      if (listType !== 'ul') { closeList(); out.push('<ul>'); listType = 'ul'; }
      out.push(`<li>${inlineMd(ul[1])}</li>`);
      continue;
    }
    const ol = line.match(/^\d+[.)]\s+(.*)$/);
    if (ol) {
      if (listType !== 'ol') { closeList(); out.push('<ol>'); listType = 'ol'; }
      out.push(`<li>${inlineMd(ol[1])}</li>`);
      continue;
    }
    closeList();

    out.push(`<p>${inlineMd(line)}</p>`);
  }
  closeList(); closeQuote();

  return out.join('\n').replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codes[Number(i)]);
}

export const LEVELS = [
  { lv: 1, name: '新星', min: 0, color: '#94a3b8' },
  { lv: 2, name: '探索者', min: 300, color: '#38bdf8' },
  { lv: 3, name: '贡献者', min: 1000, color: '#a78bfa' },
  { lv: 4, name: '专家', min: 3000, color: '#fbbf24' },
  { lv: 5, name: '传奇', min: 8000, color: '#f472b6' },
];

export function levelOf(points) {
  let cur = LEVELS[0];
  for (const l of LEVELS) if ((Number(points) || 0) >= l.min) cur = l;
  return cur;
}

export function excerpt(mdText, len = 120) {
  const t = String(mdText || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~|\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > len ? t.slice(0, len) + '…' : t;
}

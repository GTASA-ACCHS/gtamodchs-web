/* API 客户端 + 通用工具 */
import './video-player.js?v=4183215c';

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
  // 调用方通常已对路径参数 encodeURIComponent（如中文用户名），先解码再交给 URLSearchParams 统一编码一次，
  // 否则会被二次编码导致后端按 "%E6%..." 当字面用户名查不到、返回 404
  try { route = decodeURIComponent(route); } catch (_) {}
  const params = new URLSearchParams(query);
  params.set('p', route);
  return 'api.php?' + params.toString();
}

const API_TIMEOUT_MS = 20000;
const UPLOAD_TIMEOUT_MS = 5 * 60 * 1000;   // 文件上传给 5 分钟
const API_RETRY_DELAY_MS = 450;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function api(path, options = {}) {
  // 等级规则先加载：页面拿到业务数据时，levelOf 已经能用后台配置
  await ensureLevelConfig();
  const { method = 'GET', body, form, headers = {}, timeout } = options;
  const cfg = { method, credentials: 'same-origin', headers: { ...headers } };

  // FormData 直接交给浏览器自动设置 multipart 边界（post(path, fd) 也能正常上传）
  const isForm = !!form || (typeof FormData !== 'undefined' && body instanceof FormData);
  if (form) {
    cfg.body = form;
  } else if (isForm) {
    cfg.body = body;
  } else if (body !== undefined) {
    cfg.headers['Content-Type'] = 'application/json';
    cfg.body = JSON.stringify(body);
  }

  // 默认超时：上传（有 FormData）5 分钟，普通请求 20 秒；可由调用方显式覆盖
  const effectiveTimeout = timeout !== undefined
    ? timeout
    : (isForm ? UPLOAD_TIMEOUT_MS : API_TIMEOUT_MS);

  const url = apiUrl(path);
  const canRetry = method === 'GET' && !isForm;  // 上传请求不自动重试，避免重复提交
  let attempt = 0;

  while (true) {
    attempt++;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), effectiveTimeout);
    let res;
    try {
      res = await fetch(url, { ...cfg, signal: ctrl.signal });
    } catch (e) {
      clearTimeout(timer);
      const timedOut = e && e.name === 'AbortError';
      // 查询类接口遇网络抖动/超时自动重试一次，避免整页白屏
      if (canRetry && attempt === 1) {
        await sleep(API_RETRY_DELAY_MS);
        continue;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new ApiError('当前网络已断开，请检查网络后重试', 0);
      }
      throw new ApiError(timedOut ? '请求超时，请稍后重试' : '网络连接失败，请检查网络后重试', 0);
    }
    clearTimeout(timer);

    const ct = res.headers.get('content-type') || '';
    let data = null;
    if (ct.includes('application/json')) {
      data = await res.json().catch(() => null);
    }

    if (!res.ok) {
      // 网关临时错误的 GET 自动重试一次；维护模式 503 不重试
      if (canRetry && attempt === 1 && [502, 503, 504].includes(res.status) && !data?.maintenance) {
        await sleep(API_RETRY_DELAY_MS);
        continue;
      }
      let msg = data?.error;
      if (!msg) {
        if (res.status >= 500) msg = '服务器暂时不可用，请稍后重试';
        else if (res.status === 429) msg = '操作太频繁，请稍后再试';
        else msg = `请求失败 (${res.status})`;
      }
      const err = new ApiError(msg, res.status);
      err.data = data;                     // 保留后端附带的 needInstall / maintenance
      throw err;
    }
    return data;
  }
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
    // 屏幕阅读器播报容器：普通提示用 polite，错误用 assertive
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    box.setAttribute('aria-atomic', 'false');
    document.body.appendChild(box);
  }
  const icons = {
    success: '<svg viewBox="0 0 24 24" fill="none" stroke="#34d399" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    error: '<svg viewBox="0 0 24 24" fill="none" stroke="#fb7185" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="#a78bfa" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v4h1"/></svg>',
  };
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `<span class="ico" aria-hidden="true">${icons[type] || icons.info}</span><div>${escapeHtml(message)}</div>`;
  box.appendChild(el);
  const kill = () => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
  };
  setTimeout(kill, ms);
  el.addEventListener('click', kill);
}

const MENTION_RE = /@([A-Za-z0-9_\u4e00-\u9fa5]{3,20})/g;
function isMentionBoundary(text, start, end) {
  const prev = start > 0 ? text[start - 1] : '';
  if (prev && /[A-Za-z0-9_.]/.test(prev)) return false;   // 邮箱等不当作提及
  const next = end < text.length ? text[end] : '';
  if (next && /[A-Za-z0-9_]/.test(next)) return false;
  return true;
}
function mentionAnchor(name) {
  return `<a class="mention-link" href="user.html?u=${encodeURIComponent(name)}">@${escapeHtml(name)}</a>`;
}

/** 纯文本里的 @用户名 → 可点击主页链接（已转义，防 XSS） */
export function linkifyMentions(text) {
  const s = String(text ?? '');
  let out = '';
  let last = 0;
  let m;
  MENTION_RE.lastIndex = 0;
  while ((m = MENTION_RE.exec(s))) {
    const start = m.index;
    const end = start + m[0].length;
    if (!isMentionBoundary(s, start, end)) continue;
    out += escapeHtml(s.slice(last, start)) + mentionAnchor(m[1]);
    last = end;
  }
  return out + escapeHtml(s.slice(last));
}

/** 已渲染 HTML（如 Markdown 正文）里的文本节点 @用户名 → 可点击主页链接，跳过链接/代码块 */
export function linkifyMentionsHtml(html) {
  const src = String(html ?? '');
  if (!src.includes('@') || typeof document === 'undefined') return src;
  const tpl = document.createElement('template');
  tpl.innerHTML = src;
  const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const p = node.parentElement;
      if (!p || p.closest('a, code, pre, script, style, textarea')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.nodeValue || '';
    if (!text.includes('@')) continue;
    const frag = document.createDocumentFragment();
    let last = 0;
    let m;
    let changed = false;
    MENTION_RE.lastIndex = 0;
    while ((m = MENTION_RE.exec(text))) {
      const start = m.index;
      const end = start + m[0].length;
      if (!isMentionBoundary(text, start, end)) continue;
      if (start > last) frag.appendChild(document.createTextNode(text.slice(last, start)));
      const a = document.createElement('a');
      a.className = 'mention-link';
      a.href = 'user.html?u=' + encodeURIComponent(m[1]);
      a.textContent = '@' + m[1];
      frag.appendChild(a);
      last = end;
      changed = true;
    }
    if (changed) {
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      node.parentNode.replaceChild(frag, node);
    }
  }
  return tpl.innerHTML;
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

/* ---------------- HTML 白名单净化 ---------------- */

// 正文里的 HTML 只保留白名单内的标签与属性：未收录的标签会被拆掉（保留文字），
// 脚本 / 样式 / 表单 / 内嵌框架等危险标签连同内容整段丢弃。
const HTML_ALLOWED_TAGS = new Set([
  'a', 'abbr', 'article', 'aside', 'audio', 'b', 'blockquote', 'br', 'caption', 'code', 'col', 'colgroup',
  'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4',
  'h5', 'h6', 'header', 'hr', 'i', 'iframe', 'img', 'ins', 'kbd', 'li', 'main', 'mark', 'nav', 'ol', 'p', 'picture',
  'pre', 's', 'section', 'small', 'source', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody',
  'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul', 'video',
]);

const HTML_INLINE_TAGS = new Set([
  'a', 'abbr', 'b', 'br', 'code', 'del', 'em', 'i', 'ins', 'kbd', 'mark', 's', 'small', 'span', 'strong',
  'sub', 'sup', 'u',
]);

const HTML_DROP_TAGS = new Set([
  'applet', 'base', 'button', 'embed', 'form', 'frame', 'frameset', 'input', 'link', 'math', 'meta',
  'noscript', 'object', 'option', 'script', 'select', 'style', 'svg', 'template', 'textarea',
]);

const HTML_GLOBAL_ATTRS = new Set(['class', 'title', 'align', 'lang', 'dir']);

const HTML_TAG_ATTRS = {
  a: ['href', 'target', 'rel'],
  img: ['src', 'alt', 'width', 'height', 'loading'],
  iframe: ['src', 'frameborder', 'allow', 'allowfullscreen', 'scrolling', 'referrerpolicy'],
  video: ['src', 'poster', 'controls', 'width', 'height', 'playsinline', 'preload', 'muted'],
  audio: ['src', 'controls'],
  source: ['src', 'type'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan', 'scope'],
  ol: ['start', 'type'],
  table: ['border', 'cellpadding', 'cellspacing'],
};

const HTML_STYLE_PROPS = new Set([
  'color', 'background-color', 'font-weight', 'font-style', 'font-size', 'font-family', 'line-height',
  'text-align', 'text-decoration', 'text-indent', 'letter-spacing', 'margin', 'margin-top', 'margin-bottom',
  'margin-left', 'margin-right', 'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
  'border', 'border-color', 'border-width', 'border-style', 'border-radius', 'width', 'height', 'max-width',
  'vertical-align', 'float', 'list-style-type',
]);

/** 只接受 http(s) / 相对地址，挡掉 javascript:、data: 等可执行协议 */
function safeUrl(value) {
  const v = String(value ?? '').replace(/[\u0000-\u0020\u00a0]+/g, '').toLowerCase();
  if (!v) return false;
  return !/^(javascript|vbscript|data|file|blob):/.test(v);
}

/** 过滤 style：只保留白名单属性，并拒绝 url()/expression 等可执行写法 */
function cleanStyle(raw) {
  const kept = [];
  String(raw ?? '').split(';').forEach((decl) => {
    const i = decl.indexOf(':');
    if (i < 0) return;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const val = decl.slice(i + 1).trim();
    if (!HTML_STYLE_PROPS.has(prop) || !val) return;
    if (/[;"'<>\\]|url\s*\(|expression\s*\(|javascript:|@import/i.test(val)) return;
    kept.push(`${prop}:${val}`);
  });
  return kept.join(';');
}

function cleanHtmlAttributes(el, tag) {
  [...el.attributes].forEach((attr) => {
    const name = attr.name.toLowerCase();
    if (name === 'style') {
      const style = cleanStyle(attr.value);
      if (style) el.setAttribute('style', style);
      else el.removeAttribute('style');
      return;
    }
    if (name.startsWith('on')) { el.removeAttribute(name); return; }
    if (name === 'href' || name === 'src' || name === 'poster') {
      if (!safeUrl(attr.value)) { el.removeAttribute(name); return; }
      // iframe 只允许媒体播放器白名单域名，杜绝用户手写 iframe 嵌入任意站点
      if (tag === 'iframe' && name === 'src') {
        let host = '';
        try { host = new URL(attr.value, location.href).hostname.toLowerCase(); } catch { host = ''; }
        const okHosts = ['player.bilibili.com', 'www.youtube-nocookie.com', 'youtube-nocookie.com'];
        if (!okHosts.includes(host)) { el.removeAttribute(name); }
      }
      return;
    }
    // 自研视频播放器占位属性（仅 div；src 仍走 safeUrl 校验）
    if (tag === 'div' && (name === 'data-video-player' || name === 'data-video-src' || name === 'data-video-poster')) {
      if ((name === 'data-video-src' || name === 'data-video-poster') && !safeUrl(attr.value)) {
        el.removeAttribute(name);
        return;
      }
      return;
    }
    if (HTML_GLOBAL_ATTRS.has(name)) return;
    if ((HTML_TAG_ATTRS[tag] || []).includes(name)) return;
    el.removeAttribute(name);
  });
}

/**
 * 白名单净化 HTML。
 * inline=true 时只保留行内标签（用于板块介绍这类嵌在 <span> 里的文本）。
 */
export function sanitizeHtml(html, { inline = false } = {}) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html ?? '');
  const allowed = inline ? HTML_INLINE_TAGS : HTML_ALLOWED_TAGS;

  const walk = (parent) => {
    [...parent.childNodes].forEach((node) => {
      if (node.nodeType === 8) { node.remove(); return; }   // 注释
      if (node.nodeType !== 1) return;
      const tag = node.tagName.toLowerCase();
      if (HTML_DROP_TAGS.has(tag)) { node.remove(); return; }
      if (!allowed.has(tag)) { walk(node); node.replaceWith(...node.childNodes); return; }
      cleanHtmlAttributes(node, tag);
      if (tag === 'a') {
        node.setAttribute('rel', 'noopener noreferrer nofollow');
        if (node.getAttribute('target')) node.setAttribute('target', '_blank');
      }
      walk(node);
    });
  };
  walk(tpl.content);
  return tpl.innerHTML;
}

/** 取纯文本（用于 title / meta description 这类不能放标签的位置） */
export function plainText(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html ?? '');
  return (tpl.content.textContent || '').replace(/\s+/g, ' ').trim();
}

/* ---------------- Markdown（安全渲染，支持内嵌 HTML） ---------------- */

// 以这些标签开头的行按“块级 HTML”原样输出，不参与 Markdown 分段
const MD_BLOCK_HTML_TAGS = new Set([
  'article', 'aside', 'audio', 'blockquote', 'caption', 'colgroup', 'dd', 'details', 'div', 'dl', 'dt',
  'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'iframe', 'li',
  'main', 'nav', 'ol', 'p', 'picture', 'pre', 'script', 'section', 'style', 'summary', 'table', 'tbody',
  'td', 'tfoot', 'th', 'thead', 'tr', 'ul', 'video',
]);

/** 把图片地址规整为可访问 URL：对象键走签名接口，外链原样，其余拒绝 */
function safeImageUrl(raw) {
  const u = String(raw || '').trim();
  if (/^https?:\/\/[^\s)]+$/i.test(u)) return u;
  if (u.startsWith('images/') || u.startsWith('files/')) return apiUrl('/api/image?key=' + encodeURIComponent(u));
  if (/^uploads\/[\w\-./]+\.(png|jpe?g|webp|gif|avif|svg)$/i.test(u)) return u;
  return '';
}

/** 把视频地址规整为可播放 URL：http(s) 直链原样；videos/ 对象键走 /api/video 签名播放 */
function safeVideoUrl(raw) {
  const u = String(raw || '').trim();
  if (!u) return '';
  if (/^https?:\/\/[^\s)]+$/i.test(u)) return u;
  if (/^videos\/[A-Za-z0-9._\-/]+\.(mp4|webm)$/i.test(u) && !u.includes('..')) return apiUrl('/api/video?key=' + u);
  if (/^uploads\/videos\/[A-Za-z0-9._\-/]+\.(mp4|webm)$/i.test(u) && !u.includes('..')) return u;
  return '';
}

function isCrossOriginHttpUrl(url) {
  if (typeof location === 'undefined') return false;
  try {
    const u = new URL(String(url || ''), location.href);
    return /^https?:$/i.test(u.protocol) && u.origin !== location.origin;
  } catch (_) {
    return false;
  }
}

function videoTagHtml(url) {
  const safe = escapeHtml(url);
  // 跨域视频不在占位 <video> 写 src：由 js/video-player.js 换成同源 video-frame.html（no-referrer）播放，
  // 避免增强前浏览器先用页面 Referer 预加载一次（部分网盘/防盗链会因此拒绝并缓存失败）。
  const media = isCrossOriginHttpUrl(url)
    ? '<video controls playsinline preload="none"></video>'
    : `<video controls playsinline preload="metadata" src="${safe}"></video>`;
  return `<div class="md-video video-player" data-video-player data-video-src="${safe}">${media}</div>`;
}

const VIDEO_URL_EXT_RE = /\.(?:mp4|webm)(?=$|[?#&/;])/i;
const NON_VIDEO_URL_EXT_RE = /\.(?:zip|rar|7z|tar|gz|bz2|xz|pdf|docx?|xlsx?|pptx?|txt|md|csv|apk|exe|msi|iso|img|dmg|jpg|jpeg|png|gif|webp|bmp|svg|ico|mp3|wav|flac|aac|ogg|m4a)(?=$|[?#&])/i;
const VIDEO_DOWNLOAD_PATH_RE = /(?:^|\/)(?:openapi\/download|file\/download|api\/download|download|downloads|dl|down)(?:\/|$)/i;

/**
 * 整行裸链接是否应自动识别为视频：
 * 1) 路径或参数里含 .mp4/.webm（含 URL 编码，如 %2Emp4）；
 * 2) 常见下载路径（/download、/openapi/download、/dl 等），且不是明确的非视频文件（.zip/.pdf/.jpg 等）。
 * 普通网页、图文/压缩包下载仍按普通文本/链接处理；也可用 `video: 链接` 强制嵌入。
 */
export function looksLikeVideoUrl(line) {
  const u = String(line || '').trim();
  if (!u || /\s/.test(u)) return false;
  if (/^videos\//i.test(u) || /^uploads\/videos\//i.test(u)) return /\.(?:mp4|webm)$/i.test(u);
  if (!/^https?:\/\/[^\s)]+$/i.test(u)) return false;
  let decoded = u;
  try { decoded = decodeURIComponent(u); } catch (_) {}
  const low = decoded.toLowerCase();
  const tail = low.replace(/^https?:\/\/[^/?#]+/, '');
  if (VIDEO_URL_EXT_RE.test(tail)) return true;
  let pathname = tail.split(/[?#]/)[0];
  if (!VIDEO_DOWNLOAD_PATH_RE.test(pathname)) return false;
  if (NON_VIDEO_URL_EXT_RE.test(tail)) return false;
  return true;
}

/** 识别整行视频链接，返回播放器/ iframe HTML；不是视频返回空串 */
function videoEmbed(line) {
  // 直链视频：video: <地址/对象键>（任意 http(s) 或 videos/ 对象键，强制作为播放器），或整行视频链接自动识别
  const vm = line.match(/^video[:：]\s*(.+)$/i);
  if (vm) {
    const url = safeVideoUrl(vm[1].trim());
    if (url) return videoTagHtml(url);
  }
  if (looksLikeVideoUrl(line)) {
    const url = safeVideoUrl(line);
    if (url) return videoTagHtml(url);
  }

  // 哔哩哔哩：bilibili:BV号 或完整/短链接
  const bili =
    line.match(/^bilibili[:：]\s*(BV[0-9A-Za-z]{10})/i) ||
    line.match(/bilibili\.com\/video\/(BV[0-9A-Za-z]{10})/i) ||
    line.match(/b23\.tv\/(BV[0-9A-Za-z]{10})/i);
  if (bili) {
    const bv = bili[1];
    return `<div class="md-video"><iframe src="https://player.bilibili.com/player.html?bvid=${bv}&page=1&high_quality=1" scrolling="no" frameborder="0" allowfullscreen="true" referrerpolicy="no-referrer"></iframe></div>`;
  }
  // YouTube：watch?v= / youtu.be/ / embed/
  const yt =
    line.match(/(?:youtube\.com\/watch\?(?:[^#\s]*&)?v=|youtu\.be\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{11})/i);
  if (yt) {
    return `<div class="md-video"><iframe src="https://www.youtube-nocookie.com/embed/${yt[1]}" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
  }
  return '';
}

const inlineMd = (t) => t
  .replace(/`([^`\n]+)`/g, '<code>$1</code>')
  // 图片必须在链接之前处理，否则 ![alt](url) 里的 [alt](url) 会先被当成普通链接
  .replace(/!\[([^\]\n]*)\]\(([^\s)]+)\)/g, (whole, alt, url) => {
    const safe = safeImageUrl(url);
    if (!safe) return escapeHtml(whole);
    return `<img class="md-img" src="${escapeHtml(safe)}" alt="${escapeHtml(alt)}" loading="lazy">`;
  })
  .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
  .replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
  .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer nofollow">$1</a>');

export function md(src) {
  if (!src) return '';
  let s = String(src).replace(/\r\n?/g, '\n');

  // HTML 注释整段丢弃
  s = s.replace(/<!--[\s\S]*?-->/g, '');

  const codes = [];

  // 代码块先抽离，避免内部内容被 Markdown / HTML 处理
  s = s.replace(/```([\w+-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const L = lang ? `<span class="code-lang">${escapeHtml(lang)}</span>` : '';
    codes.push(`<pre class="code-block">${L}<code>${escapeHtml(code.replace(/\n$/, ''))}</code></pre>`);
    return `\n\u0000CODE${codes.length - 1}\u0000\n`;
  });

  // 行内代码同样抽离，保证代码里的 <b> 之类写法原样显示
  s = s.replace(/`([^`\n]+)`/g, (_, code) => {
    codes.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000CODE${codes.length - 1}\u0000`;
  });

  // 块级 HTML 整体保留，不参与 Markdown 分段
  const blocks = [];
  const input = s.split('\n');
  const kept = [];
  for (let i = 0; i < input.length; i++) {
    const m = /^\s*<([a-zA-Z][\w-]*)(?=[\s/>])/.exec(input[i]);
    const tag = m ? m[1].toLowerCase() : '';
    if (!m || !MD_BLOCK_HTML_TAGS.has(tag)) { kept.push(input[i]); continue; }

    const closing = new RegExp(`</${tag}\\s*>`, 'i');
    const chunk = [input[i]];
    const complete = /^(hr|col)$/.test(tag) || /\/>\s*$/.test(input[i]) || closing.test(input[i]);
    if (!complete) {
      let closed = false;
      while (i + 1 < input.length && chunk.length < 200) {
        chunk.push(input[i + 1]);
        i++;
        if (closing.test(input[i])) { closed = true; break; }
      }
      // 未闭合的标签不做块级处理，按普通文本继续解析
      if (!closed) { kept.push(...chunk); continue; }
    }
    blocks.push(chunk.join('\n'));
    kept.push(`\u0000RAW${blocks.length - 1}\u0000`);
  }

  // 行内 HTML 标签抽离，剩余文本再走 Markdown
  const tags = [];
  s = kept.join('\n').replace(/<\/?[a-zA-Z][\w-]*(?:\s+[^<>]*?)?\s*\/?>/g, (tagStr) => {
    tags.push(tagStr);
    return `\u0000TAG${tags.length - 1}\u0000`;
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
    if (/^\u0000(CODE|RAW)\d+\u0000$/.test(line)) { closeList(); closeQuote(); out.push(line); continue; }

    // 整行视频（B站 / YouTube）—— escapeHtml 后 & 变 &amp;，先把实体还原再识别
    const videoLine = line.replace(/&amp;/g, '&').replace(/&quot;/g, '"');
    const vf = videoEmbed(videoLine);
    if (vf) { closeList(); closeQuote(); out.push(vf); continue; }

    // 折叠块 / 提示框：:::details|tip|warn|danger 标题  ... :::
    const fence = line.match(/^:::(details|tip|info|warn|warning|danger|success)\s*(.*)$/i);
    if (fence) {
      closeList(); closeQuote();
      const kind = fence[1].toLowerCase();
      const title = fence[2].trim();
      const inner = [];
      i++;
      while (i < lines.length && !/^:::\s*$/.test(lines[i].trim())) {
        inner.push(lines[i]);
        i++;
      }
      // 递归前保护外层三种占位符，避免递归 md() 用自身映射错误还原
      const guarded = inner.join('\n')
        .replace(/\u0000CODE(\d+)\u0000/g, '\u0001code$1\u0001')
        .replace(/\u0000RAW(\d+)\u0000/g, '\u0001raw$1\u0001')
        .replace(/\u0000TAG(\d+)\u0000/g, '\u0001tag$1\u0001');
      const innerHtml = md(guarded)
        .replace(/\u0001code(\d+)\u0001/g, (_, n) => codes[Number(n)] ?? '')
        .replace(/\u0001raw(\d+)\u0001/g, (_, n) => blocks[Number(n)] ?? '')
        .replace(/\u0001tag(\d+)\u0001/g, (_, n) => tags[Number(n)] ?? '');
      if (kind === 'details') {
        out.push(`<details class="md-details"><summary>${inlineMd(title || '展开查看')}</summary><div class="md-details-body">${innerHtml}</div></details>`);
      } else {
        const cls = kind === 'warning' ? 'warn' : kind;
        out.push(`<div class="md-callout md-callout-${cls}">${title ? `<div class="md-callout-title">${inlineMd(title)}</div>` : ''}<div class="md-callout-body">${innerHtml}</div></div>`);
      }
      continue;
    }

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

  const html = out.join('\n')
    .replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codes[Number(i)])
    .replace(/\u0000RAW(\d+)\u0000/g, (_, i) => blocks[Number(i)])
    .replace(/\u0000TAG(\d+)\u0000/g, (_, i) => tags[Number(i)]);

  // 所有输出统一过一遍白名单净化，Markdown 内嵌 HTML 与用户原文都走同一套策略
  return sanitizeHtml(html);
}

/** 内置默认等级：后端配置不可用时的兜底，也是后台「恢复默认」的数据源 */
export const DEFAULT_LEVELS = [
  { lv: 1, name: '新星', min: 0, color: '#94a3b8', desc: '' },
  { lv: 2, name: '探索者', min: 300, color: '#38bdf8', desc: '' },
  { lv: 3, name: '贡献者', min: 1000, color: '#a78bfa', desc: '' },
  { lv: 4, name: '专家', min: 3000, color: '#fbbf24', desc: '' },
  { lv: 5, name: '传奇', min: 8000, color: '#f472b6', desc: '' },
];

/** 当前等级规则与手动指定映射（模块实时绑定，保存后可整体替换） */
export let LEVELS = DEFAULT_LEVELS.map((l) => ({ ...l }));
export let LEVEL_OVERRIDES = {};

let levelsReady = null;

function applyLevelConfig(levels, overrides) {
  if (Array.isArray(levels) && levels.length) {
    LEVELS = levels.map((l, i) => ({
      lv: Number(l.lv) || i + 1,
      name: String(l.name || `等级 ${i + 1}`),
      min: Math.max(0, Number(l.min) || 0),
      color: /^#[0-9a-fA-F]{6}$/.test(l.color || '') ? l.color : '#94a3b8',
      desc: String(l.desc || ''),
    }));
  }
  const map = {};
  if (overrides && typeof overrides === 'object') {
    Object.keys(overrides).forEach((k) => {
      const uid = Number(k);
      const lv = Number(overrides[k]);
      if (uid > 0 && lv > 0) map[uid] = lv;
    });
  }
  LEVEL_OVERRIDES = map;
}

/** 纯按积分算等级（用户主页的升级进度条用它，不受手动指定影响） */
export function levelByPoints(points) {
  const p = Number(points) || 0;
  let cur = LEVELS[0] || DEFAULT_LEVELS[0];
  for (const l of LEVELS) if (p >= l.min) cur = l;
  return cur;
}

/**
 * 取用户等级。input 可传积分数字，也可传用户对象（会读取 levelOverride / level_override / id）。
 * 手动指定优先；指定的等级若已被后台删除，自动回退到按积分计算。
 */
export function levelOf(input, overrideLv) {
  const user = input && typeof input === 'object' ? input : null;
  const points = user ? (user.points ?? 0) : Number(input) || 0;
  let ov = overrideLv;
  if (ov === undefined || ov === null || ov === '') {
    ov = user
      ? (user.levelOverride ?? user.level_override ?? LEVEL_OVERRIDES[user.id] ?? 0)
      : 0;
  }
  const lv = Number(ov) || 0;
  if (lv > 0) {
    const found = LEVELS.find((l) => l.lv === lv);
    if (found) return found;
  }
  return levelByPoints(points);
}

/** 首次任意 API 请求前加载等级配置，避免首屏用内置规则闪一下 */
export function ensureLevelConfig() {
  if (levelsReady) return levelsReady;
  levelsReady = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      // 时间戳绕开 CDN 缓存：后台改完等级，前台刷新必须立刻看到新规则
      const res = await fetch(apiUrl('/api/site/levels?_=' + Date.now()), {
        credentials: 'same-origin', cache: 'no-store', signal: ctrl.signal,
      });
      if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
        const d = await res.json();
        applyLevelConfig(d?.levels, d?.overrides);
      }
    } catch (_) {
      // 网络异常/接口未部署：保留内置默认等级，不影响其他接口
    } finally {
      clearTimeout(timer);
    }
  })();
  return levelsReady;
}

/** 后台保存等级后调用，立即丢掉旧配置重新拉取 */
export function refreshLevelConfig() {
  levelsReady = null;
  return ensureLevelConfig();
}

export function excerpt(mdText, len = 120) {
  const t = String(mdText || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~|\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > len ? t.slice(0, len) + '…' : t;
}

/* ---------------- 字段级表单错误提示 ---------------- */
export function fieldError(el, msg) {
  if (!el) return;
  el.classList.add('is-invalid');
  el.setAttribute('aria-invalid', 'true');
  const box = el.closest('.field') || el.parentElement;
  if (box) {
    let tip = box.querySelector('.field-error');
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'field-error';
      tip.id = 'err-' + (el.id || Math.random().toString(36).slice(2, 9));
      // 错误信息实时播报，并把输入框与本提示关联，读屏可读出
      tip.setAttribute('role', 'alert');
      box.appendChild(tip);
    }
    tip.textContent = msg;
    // 合并已有的 aria-describedby，避免覆盖 hint 等描述
    const prev = el.getAttribute('aria-describedby');
    const ids = prev ? prev.split(/\s+/).filter(Boolean) : [];
    if (!ids.includes(tip.id)) ids.push(tip.id);
    el.setAttribute('aria-describedby', ids.join(' '));
  }
  try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
  try { el.focus({ preventScroll: true }); } catch (_) {}
}

export function clearFieldError(el) {
  if (!el) return;
  el.classList.remove('is-invalid');
  el.removeAttribute('aria-invalid');
  const box = el.closest('.field') || el.parentElement;
  if (box) {
    box.querySelectorAll('.field-error').forEach((n) => n.remove());
    // 仅移除错误提示 id，保留 hint 等其他 describedby
    const prev = el.getAttribute('aria-describedby');
    if (prev) {
      const ids = prev.split(/\s+/).filter((id) => id && !/^err-/.test(id));
      if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
      else el.removeAttribute('aria-describedby');
    }
  }
}

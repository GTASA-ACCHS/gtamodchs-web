/**
 * 全站视频播放：把带 [data-video-player] 的占位升级为 ArtPlayer（自托管、懒加载）。
 *
 * · 只有页面里真的出现视频时才加载 js/vendor/artplayer.js，普通页面零额外开销；
 * · 初始化失败或脚本不可用时保留占位里的原生 <video controls>，不影响播放；
 * · 通过 MutationObserver 自动接管稍后渲染（Markdown 正文、资源详情、资源库弹窗）出来的视频；
 * · 跨域 http(s) 视频改由同源 video-frame.html 承载（该页 <meta name="referrer" content="no-referrer">），
 *   只让播放器发出的请求不带 Referer（部分网盘/防盗链校验会拒绝带 Referer 的请求），详情页自身请求不受影响。
 */
const ART_URL = 'js/vendor/artplayer.js?v=7a6272d0';
let artPromise = null;
const artInstances = new WeakMap();

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/** 生成 B 站官方播放器地址（只接受 BV/av 号与 1–999 分 P，避免把普通网页当视频源） */
function biliPlayerUrl(id, page = 1) {
  let key = '';
  let value = '';
  if (/^BV[0-9A-Za-z]{10}$/i.test(id)) {
    key = 'bvid'; value = id;
  } else if (/^av\d+$/i.test(id)) {
    key = 'aid'; value = id.slice(2);
  } else if (/^\d+$/.test(id)) {
    key = 'aid'; value = id;
  }
  if (!key) return '';
  const q = new URLSearchParams();
  q.set(key, value);
  const p = parseInt(page, 10);
  q.set('page', String(Number.isFinite(p) && p > 0 ? Math.min(999, p) : 1));
  q.set('high_quality', '1');
  q.set('autoplay', '0');
  return 'https://player.bilibili.com/player.html?' + q.toString();
}

/**
 * 把已知平台视频页转成官方 iframe 嵌入地址；不是嵌入平台返回空串。
 * 资源详情的「演示视频」字段和 Markdown 正文共用，避免把 B 站网页地址直接塞进 <video> 导致 400。
 */
export function embedVideoUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';

  // bilibili:BV1xx411c7mD / bilibili:av170001（编辑器工具按钮生成的格式）
  const plain = s.match(/^bilibili[:：]\s*(BV[0-9A-Za-z]{10}|av\d+)(?:[?#&].*)?$/i);
  if (plain) return biliPlayerUrl(plain[1], 1);

  let u;
  try {
    u = new URL(s, typeof location !== 'undefined' ? location.href : 'http://localhost/');
  } catch (_) {
    return '';
  }
  const host = u.hostname.toLowerCase();

  if (host === 'bilibili.com' || host.endsWith('.bilibili.com') || host === 'b23.tv' || host.endsWith('.b23.tv')) {
    let id = '';
    if (host === 'player.bilibili.com' || host.endsWith('.player.bilibili.com')) {
      const bv = u.searchParams.get('bvid');
      const aid = u.searchParams.get('aid');
      id = bv || (aid ? 'av' + aid : '');
    } else {
      let m = u.pathname.match(/(?:^|\/)(BV[0-9A-Za-z]{10})(?:\/?|$)/i);
      if (m) id = m[1];
      else {
        m = u.pathname.match(/(?:^|\/)av(\d+)(?:\/?|$)/i);
        if (m) id = 'av' + m[1];
      }
      if (!id) {
        const bv = u.searchParams.get('bvid');
        const aid = u.searchParams.get('aid');
        id = bv || (aid ? 'av' + aid : '');
      }
    }
    const page = u.searchParams.get('p') || u.searchParams.get('page') || 1;
    return biliPlayerUrl(id, page);
  }

  if (host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com')
    || host === 'youtube-nocookie.com' || host.endsWith('.youtube-nocookie.com')) {
    let vid = '';
    if (host === 'youtu.be') vid = u.pathname.slice(1).split('/')[0];
    else {
      const m = u.pathname.match(/^\/(?:embed|shorts)\/([A-Za-z0-9_-]{11})/);
      vid = m ? m[1] : (u.searchParams.get('v') || '');
    }
    if (/^[A-Za-z0-9_-]{11}$/.test(vid)) return `https://www.youtube-nocookie.com/embed/${vid}`;
  }
  return '';
}

/** 在已有尺寸的容器里放入平台官方播放器 iframe */
function mountEmbedFrame(el, src, { autoplay = false, title = '视频播放器' } = {}) {
  el.innerHTML = '';
  const frame = document.createElement('iframe');
  frame.className = 'video-frame';
  frame.title = title;
  let embed = src;
  if (autoplay) {
    try {
      const u = new URL(embed, location.href);
      if (u.hostname.endsWith('bilibili.com')) u.searchParams.set('autoplay', '1');
      embed = u.toString();
    } catch (_) {}
  }
  frame.src = embed;
  frame.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture; encrypted-media');
  frame.setAttribute('allowfullscreen', '');
  frame.setAttribute('referrerpolicy', embed.includes('youtube') ? 'strict-origin-when-cross-origin' : 'no-referrer');
  frame.setAttribute('loading', 'eager');
  el.appendChild(frame);
  return frame;
}

function loadArtplayer() {
  if (window.Artplayer) return Promise.resolve(window.Artplayer);
  if (!artPromise) {
    artPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = ART_URL;
      s.async = true;
      s.onload = () => (window.Artplayer ? resolve(window.Artplayer) : reject(new Error('ArtPlayer 未就绪')));
      s.onerror = () => reject(new Error('ArtPlayer 加载失败'));
      document.head.appendChild(s);
    }).catch((e) => {
      artPromise = null;
      throw e;
    });
  }
  return artPromise;
}

function brandColor() {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim();
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) return v;
    if (/^\d+\s+\d+\s+\d+$/.test(v)) return `rgb(${v})`;
  } catch (_) {}
  return '#7c5cff';
}

/** 在已有尺寸的容器里创建 ArtPlayer 实例（失败抛错，由调用方决定降级） */
export async function mountArtPlayer(container, { url, poster = '', autoplay = false, theme = '' } = {}) {
  if (!container || !url) throw new Error('缺少视频地址');
  const Artplayer = await loadArtplayer();
  return new Artplayer({
    container,
    url,
    poster: poster || '',
    autoplay: !!autoplay,
    volume: 0.8,
    pip: true,
    fullscreen: true,
    fullscreenWeb: true,
    setting: true,
    playbackRate: true,
    aspectRatio: true,
    hotkey: true,
    miniProgressBar: true,
    autoSize: false,
    theme: theme || brandColor(),
  });
}

function isExternalVideoUrl(url) {
  try {
    const u = new URL(String(url || ''), location.href);
    return /^https?:$/i.test(u.protocol) && u.origin !== location.origin;
  } catch (_) {
    return false;
  }
}

/** 跨域视频统一交给同源 video-frame.html（内部 no-referrer）承载，避免播放器请求携带 Referer 被防盗链拒绝 */
function videoFrameUrl(url, { poster = '', autoplay = false } = {}) {
  const params = new URLSearchParams();
  params.set('src', url);
  if (poster) params.set('poster', poster);
  if (autoplay) params.set('autoplay', '1');
  const theme = brandColor();
  if (theme) params.set('theme', theme);
  return 'video-frame.html?' + params.toString();
}

function mountVideoFrame(el, { url, poster = '', autoplay = false } = {}) {
  el.innerHTML = '';
  const frame = document.createElement('iframe');
  frame.className = 'video-frame';
  frame.title = '视频播放器';
  frame.src = videoFrameUrl(url, { poster, autoplay });
  frame.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture; encrypted-media');
  frame.setAttribute('allowfullscreen', '');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('loading', 'eager');
  el.appendChild(frame);
  return frame;
}

async function enhanceOne(el) {
  if (!(el instanceof HTMLElement)) return;
  const state = el.dataset.videoReady;
  if (state === '1' || state === 'loading' || state === 'fallback') return;
  const native = el.querySelector('video');
  const src = el.dataset.videoSrc || (native && native.getAttribute('src')) || '';
  if (!src) return;
  const poster = el.dataset.videoPoster || (native && native.getAttribute('poster')) || '';
  const autoplay = el.dataset.videoAutoplay === '1';
  const embed = embedVideoUrl(src);
  if (embed) {
    mountEmbedFrame(el, embed, { autoplay });
    el.classList.add('is-artplayer', 'is-frame-player');
    el.dataset.videoReady = '1';
    return;
  }
  if (isExternalVideoUrl(src)) {
    mountVideoFrame(el, { url: src, poster, autoplay });
    el.classList.add('is-artplayer', 'is-frame-player');
    el.dataset.videoReady = '1';
    return;
  }
  el.dataset.videoReady = 'loading';
  const holder = document.createElement('div');
  holder.className = 'artplayer-app';
  holder.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  try {
    el.appendChild(holder);
    const art = await mountArtPlayer(holder, { url: src, poster, autoplay });
    if (!art) throw new Error('init failed');
    artInstances.set(el, art);
    if (native) native.remove();
    el.classList.add('is-artplayer');
    el.dataset.videoReady = '1';
  } catch (_) {
    holder.remove();
    // 保留原生 video 兜底，避免重复尝试
    el.dataset.videoReady = 'fallback';
  }
}

/**
 * 切换同一个视频容器里的播放源（资源详情页多视频列表用）：
 * 销毁旧 ArtPlayer 实例、恢复占位 <video> 再重新增强；失败时保留原生 video 兜底。
 */
export function switchVideoPlayer(el, { url, poster = '', autoplay = true } = {}) {
  if (!el || !url) return;
  const old = artInstances.get(el);
  if (old) {
    try { old.destroy(false); } catch (_) {}
    artInstances.delete(el);
  }
  el.classList.remove('is-artplayer', 'is-frame-player');
  el.dataset.videoReady = '';
  el.dataset.videoSrc = url;
  el.dataset.videoAutoplay = autoplay ? '1' : '';
  if (poster) el.dataset.videoPoster = poster;
  else delete el.dataset.videoPoster;
  // B 站 / YouTube 走官方 iframe，不能当媒体地址交给 ArtPlayer（会直接拿到网页并报 400）
  const embed = embedVideoUrl(url);
  if (embed) {
    mountEmbedFrame(el, embed, { autoplay });
    el.classList.add('is-artplayer', 'is-frame-player');
    el.dataset.videoReady = '1';
    return;
  }
  // 跨域地址直接走 iframe 播放页，不要先塞原生 <video src>（否则会立刻带 Referer 发一次请求）
  if (isExternalVideoUrl(url)) {
    el.innerHTML = '';
    enhanceOne(el);
    return;
  }
  el.innerHTML = `<video controls playsinline preload="metadata" src="${esc(url)}"${poster ? ` poster="${esc(poster)}"` : ''}></video>`;
  enhanceOne(el);
}

/** 扫描并升级容器内所有视频占位 */
export function enhanceVideoPlayers(root = document) {
  if (!root || !root.querySelectorAll) return;
  if (root.matches && root.matches('[data-video-player]')) enhanceOne(root);
  root.querySelectorAll('[data-video-player]').forEach(enhanceOne);
}

/** 视频弹窗播放（资源库预览用）：懒加载 ArtPlayer，失败回退原生 video */
export function openVideoModal({ src, title = '视频播放', poster = '' } = {}) {
  if (!src) return;
  const overlay = document.createElement('div');
  overlay.className = 'video-modal-overlay';
  overlay.innerHTML = `
    <div class="video-modal-card" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="video-modal-head">
        <b class="video-modal-title">${esc(title)}</b>
        <button type="button" class="video-modal-x" aria-label="关闭视频">×</button>
      </div>
      <div class="video-modal-body" data-video-modal-body>
        <div class="artplayer-app" style="position:absolute;inset:0;width:100%;height:100%"></div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const body = overlay.querySelector('[data-video-modal-body]');
  const holder = body.querySelector('.artplayer-app');
  let closed = false;
  let art = null;

  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  function close() {
    if (closed) return;
    closed = true;
    try { art && art.destroy(false); } catch (_) {}
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  }
  overlay.addEventListener('pointerdown', (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelector('.video-modal-x').addEventListener('click', close);
  document.addEventListener('keydown', onKey);

  const embed = embedVideoUrl(src);
  if (embed) {
    body.innerHTML = '';
    mountEmbedFrame(body, embed, { autoplay: true });
    return;
  }
  if (isExternalVideoUrl(src)) {
    body.innerHTML = '';
    mountVideoFrame(body, { url: src, poster, autoplay: true });
    return;
  }
  mountArtPlayer(holder, { url: src, poster, autoplay: true })
    .then((instance) => {
      art = instance;
      if (closed) { try { art.destroy(false); } catch (_) {} }
    })
    .catch(() => {
      if (closed) return;
      body.innerHTML = `<video controls playsinline autoplay preload="metadata" src="${esc(src)}"${poster ? ` poster="${esc(poster)}"` : ''}></video>`;
    });
}

/* 页面里有视频占位时自动接管（含后续动态渲染的内容） */
if (typeof document !== 'undefined') {
  const boot = () => {
    enhanceVideoPlayers(document);
    try {
      const mo = new MutationObserver((muts) => {
        for (const m of muts) {
          for (const n of m.addedNodes) {
            if (!(n instanceof HTMLElement)) continue;
            if (n.matches('[data-video-player]')) enhanceOne(n);
            else if (n.querySelectorAll) n.querySelectorAll('[data-video-player]').forEach(enhanceOne);
          }
        }
      });
      mo.observe(document.documentElement, { childList: true, subtree: true });
    } catch (_) {}
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}

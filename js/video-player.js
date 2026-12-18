/**
 * 全站视频播放：把带 [data-video-player] 的占位升级为 ArtPlayer（自托管、懒加载）。
 *
 * · 只有页面里真的出现视频时才加载 js/vendor/artplayer.js，普通页面零额外开销；
 * · 初始化失败或脚本不可用时保留占位里的原生 <video controls>，不影响播放；
 * · 通过 MutationObserver 自动接管稍后渲染（Markdown 正文、资源详情、资源库弹窗）出来的视频。
 */
const ART_URL = 'js/vendor/artplayer.js?v=a881c052';
let artPromise = null;
const artInstances = new WeakMap();

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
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
export async function mountArtPlayer(container, { url, poster = '', autoplay = false } = {}) {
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
    theme: brandColor(),
  });
}

async function enhanceOne(el) {
  if (!(el instanceof HTMLElement)) return;
  const state = el.dataset.videoReady;
  if (state === '1' || state === 'loading' || state === 'fallback') return;
  const native = el.querySelector('video');
  const src = el.dataset.videoSrc || (native && native.getAttribute('src')) || '';
  if (!src) return;
  el.dataset.videoReady = 'loading';
  const poster = el.dataset.videoPoster || (native && native.getAttribute('poster')) || '';
  const holder = document.createElement('div');
  holder.className = 'artplayer-app';
  holder.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  try {
    el.appendChild(holder);
    const art = await mountArtPlayer(holder, { url: src, poster, autoplay: el.dataset.videoAutoplay === '1' });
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
  el.classList.remove('is-artplayer');
  el.dataset.videoReady = '';
  el.dataset.videoSrc = url;
  el.dataset.videoAutoplay = autoplay ? '1' : '';
  if (poster) el.dataset.videoPoster = poster;
  else delete el.dataset.videoPoster;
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

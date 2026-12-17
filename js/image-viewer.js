/**
 * 图片预览弹窗（灯箱）
 * 用法：
 *   1) 图片链接加 data-iv 属性（保留 href 原图地址，中键 / 右键仍可新标签打开原图）；
 *   2) 需要多图切换时，给同组容器加 data-iv-group（不加则只预览当前一张）；
 *   3) 页面脚本里调用一次 bindImageViewer()。
 * 交互：点遮罩 / × / Esc 关闭；← → 切换；点图片在「适应屏幕 / 原始大小」间切换；触屏左右滑动切换。
 * 不依赖任何库，DOM 全部用 textContent / setAttribute 赋值避免注入。
 */

const ICONS = {
  close: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  prev: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
};

let bound = false;

/** 全局只绑定一次：接管所有 a[data-iv] 的普通左键点击 */
export function bindImageViewer() {
  if (bound) return;
  bound = true;
  document.addEventListener('click', (e) => {
    // 只接管普通左键；中键 / 右键 / 带修饰键保留浏览器原生「新标签打开」
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = e.target instanceof Element ? e.target : (e.target && e.target.parentElement);
    const a = target && target.closest('a[data-iv]');
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (!href || href === '#' || /^javascript:/i.test(href)) return;
    e.preventDefault();
    const group = a.closest('[data-iv-group]');
    const anchors = group ? Array.from(group.querySelectorAll('a[data-iv]')) : [a];
    const items = anchors.map((x) => {
      const img = x.querySelector('img');
      return { src: x.getAttribute('href') || '', alt: img ? (img.getAttribute('alt') || '') : '' };
    });
    openImageViewer(items, Math.max(0, anchors.indexOf(a)), { trigger: a });
  });
}

/**
 * 打开图片预览弹窗
 * @param {Array<string|{src:string,alt?:string}>} items
 * @param {number} [startIndex]
 * @param {{trigger?: Element}} [opts]
 */
export function openImageViewer(items, startIndex = 0, opts = {}) {
  if (document.querySelector('.iv-mask')) return;
  const list = (Array.isArray(items) ? items : [])
    .map((it) => (typeof it === 'string'
      ? { src: it, alt: '' }
      : { src: String((it && it.src) || ''), alt: String((it && it.alt) || '') }))
    .filter((it) => it.src);
  if (!list.length) return;

  let cur = Math.min(Math.max(0, Number(startIndex) || 0), list.length - 1);
  let zoomed = false;
  let touchX = 0;
  let touchY = 0;
  let touching = false;
  let lastSwipe = 0;
  const prevFocus = opts.trigger || document.activeElement;

  const mask = document.createElement('div');
  mask.className = 'iv-mask';
  mask.setAttribute('role', 'dialog');
  mask.setAttribute('aria-modal', 'true');
  mask.setAttribute('aria-label', '图片预览');
  mask.innerHTML = `
    <span class="iv-count" aria-live="polite"></span>
    <button type="button" class="iv-btn iv-close" aria-label="关闭预览（Esc）">${ICONS.close}</button>
    <div class="iv-stage"><div class="iv-canvas"><img class="iv-img" alt="" draggable="false"></div></div>
    <button type="button" class="iv-btn iv-prev" aria-label="上一张">${ICONS.prev}</button>
    <button type="button" class="iv-btn iv-next" aria-label="下一张">${ICONS.next}</button>
    <div class="iv-hint">点击图片切换原始大小 · ← → 切换 · Esc 关闭</div>`;
  document.body.appendChild(mask);
  document.documentElement.classList.add('iv-lock');

  const stage = mask.querySelector('.iv-stage');
  const canvas = mask.querySelector('.iv-canvas');
  const img = mask.querySelector('.iv-img');
  const count = mask.querySelector('.iv-count');
  const btnClose = mask.querySelector('.iv-close');
  const btnPrev = mask.querySelector('.iv-prev');
  const btnNext = mask.querySelector('.iv-next');

  const preload = (i) => {
    const it = list[(i + list.length) % list.length];
    if (!it) return;
    const im = new Image();
    im.src = it.src;
  };

  const setZoom = (on) => {
    const next = !!on;
    if (zoomed === next) return;
    zoomed = next;
    img.classList.toggle('is-zoomed', zoomed);
    if (zoomed) {
      // 放大后把滚动位置放到图片中间，方便直接看细节
      requestAnimationFrame(() => {
        stage.scrollLeft = Math.max(0, (stage.scrollWidth - stage.clientWidth) / 2);
        stage.scrollTop = Math.max(0, (stage.scrollHeight - stage.clientHeight) / 2);
      });
    } else {
      stage.scrollLeft = 0;
      stage.scrollTop = 0;
    }
  };

  const paint = () => {
    const it = list[cur];
    zoomed = false;
    img.classList.remove('is-zoomed');
    canvas.classList.remove('is-error');
    stage.scrollLeft = 0;
    stage.scrollTop = 0;
    img.alt = it.alt || '图片预览';
    img.src = it.src;
    mask.classList.toggle('is-single', list.length < 2);
    count.textContent = list.length > 1 ? `${cur + 1} / ${list.length}` : '';
    preload(cur + 1);
    preload(cur - 1);
  };

  const go = (delta) => {
    if (list.length < 2) return;
    cur = (cur + delta + list.length) % list.length;
    paint();
  };

  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); return; }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); setZoom(true); return; }
    if (e.key === '-' || e.key === '0') { e.preventDefault(); setZoom(false); return; }
    if (e.key === 'Tab') {
      const btns = Array.from(mask.querySelectorAll('.iv-btn')).filter((b) => b.getClientRects().length > 0);
      if (!btns.length) return;
      const first = btns[0];
      const last = btns[btns.length - 1];
      const act = document.activeElement;
      if (e.shiftKey && (act === first || !mask.contains(act))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (act === last || !mask.contains(act))) { e.preventDefault(); first.focus(); }
    }
  };

  function close() {
    document.removeEventListener('keydown', onKey);
    document.documentElement.classList.remove('iv-lock');
    mask.remove();
    if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) {
      try { prevFocus.focus({ preventScroll: true }); } catch (_) { prevFocus.focus(); }
    }
  }

  btnClose.addEventListener('click', close);
  btnPrev.addEventListener('click', () => go(-1));
  btnNext.addEventListener('click', () => go(1));
  mask.addEventListener('click', (e) => {
    if (e.target === mask || e.target === stage || e.target === canvas) close();
  });
  img.addEventListener('click', () => {
    if (Date.now() - lastSwipe < 350) return;
    setZoom(!zoomed);
  });
  img.addEventListener('error', () => {
    if (img.getAttribute('src')) canvas.classList.add('is-error');
  });
  img.addEventListener('load', () => canvas.classList.remove('is-error'));

  // 触屏左右滑动切换（放大时不拦截，留给原生滚动看细节）
  stage.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) { touching = false; return; }
    touching = true;
    touchX = e.touches[0].clientX;
    touchY = e.touches[0].clientY;
  }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (!touching || zoomed) { touching = false; return; }
    touching = false;
    const t = e.changedTouches && e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - touchX;
    const dy = t.clientY - touchY;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      lastSwipe = Date.now();
      go(dx < 0 ? 1 : -1);
    }
  }, { passive: true });

  document.addEventListener('keydown', onKey);
  paint();
  btnClose.focus({ preventScroll: true });
}

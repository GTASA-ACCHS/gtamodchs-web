/**
 * 图片预览弹窗（灯箱）
 * 用法：
 *   1) 图片链接加 data-iv 属性（保留 href 原图地址，中键 / 右键仍可新标签打开原图）；
 *   2) 需要多图切换时，给同组容器加 data-iv-group（不加则只预览当前一张）；
 *   3) 页面脚本里调用一次 bindImageViewer()。
 * 交互：
 *   - 关闭：× / 点遮罩空白 / Esc
 *   - 切换：← → 键、左右按钮、触屏左右滑动（适应窗口状态）
 *   - 缩放：滚轮以光标为中心、工具栏缩小/放大、双击在「适应窗口 / 实际大小」间切换、手机上双指捏合
 *   - 平移：放大或旋转后拖拽图片 / 单指拖动
 *   - 旋转：工具栏左旋 / 右旋（键盘 R / Shift+R）、重置
 * 不依赖任何库，DOM 全部用 textContent / setAttribute 赋值避免注入。
 */

const ICONS = {
  close: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  prev: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  // 工具栏 7 个图标：方案 A「站点线性放大镜系」——1.9 描边、圆角端点，与 ui.js 内置图标同款；
  // 缩小/放大复用素材库 search 的放大镜造型（+ 减/加号），适应=四角框+内画框，实际大小=画框内 1:1
  zoomIn: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.4 15.4 4.1 4.1"/><path d="M10.5 7.5v6M7.5 10.5h6"/></svg>',
  zoomOut: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.4 15.4 4.1 4.1"/><path d="M7.5 10.5h6"/></svg>',
  fit: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 8.5V5.5A1.5 1.5 0 0 1 5.5 4H8.5M15.5 4h3A1.5 1.5 0 0 1 20 5.5V8.5M20 15.5v3a1.5 1.5 0 0 1-1.5 1.5h-3M8.5 20h-3A1.5 1.5 0 0 1 4 18.5v-3"/><rect x="8.5" y="8.5" width="7" height="7" rx="1.3"/></svg>',
  actual: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="2.2"/><path d="m7.5 10.2 1.6-1.2v6"/><path d="M12 10.4h.01M12 13.6h.01"/><path d="m14.9 10.2 1.6-1.2v6"/></svg>',
  rotateLeft: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 4 5 8l4 4M5 8h7a7 7 0 1 1-6.4 10"/></svg>',
  rotateRight: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m15 4 4 4-4 4M19 8h-7a7 7 0 1 0 6.4 10"/></svg>',
  // 重置：逆时针圆环（缺口在左上）+ 顶部向左的箭头，箭头与圆环留出缺口、不压到圆弧
  reset: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 4a8 8 0 1 1-8 8"/><path d="M15.2 1 11.2 4 15.2 7"/></svg>',
};

const MIN_SCALE = 0.05;
const MAX_SCALE = 20;
const WHEEL_SPEED = 0.0015;
const WHEEL_SPEED_PINCH = 0.01;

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
      const im = x.querySelector('img');
      return { src: x.getAttribute('href') || '', alt: im ? (im.getAttribute('alt') || '') : '' };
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
  // 变换状态：scale 为相对原图尺寸的倍率（1 = 100%），rotation 为角度，tx/ty 为平移像素
  let scale = 1;
  let rotation = 0;
  let tx = 0;
  let ty = 0;
  let dragging = false;
  let dragId = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let startTx = 0;
  let startTy = 0;
  let dragMoved = false;
  let suppressDblAt = 0;
  let interacted = false;
  let atFit = true;

  // 触屏手势状态
  let touchMode = null; // 'swipe' | 'pan' | 'pinch'
  let touchStartX = 0;
  let touchStartY = 0;
  let touchStartTx = 0;
  let touchStartTy = 0;
  let lastPinchDist = 0;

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
    <div class="iv-toolbar" role="toolbar" aria-label="图片缩放与旋转">
      <button type="button" class="iv-tbtn" data-action="zoom-out" title="缩小（-）" aria-label="缩小">${ICONS.zoomOut}</button>
      <button type="button" class="iv-tbtn" data-action="fit" title="适应窗口（0）" aria-label="适应窗口">${ICONS.fit}</button>
      <button type="button" class="iv-tbtn" data-action="actual" title="实际大小（1）" aria-label="实际大小">${ICONS.actual}</button>
      <button type="button" class="iv-tbtn" data-action="zoom-in" title="放大（+）" aria-label="放大">${ICONS.zoomIn}</button>
      <span class="iv-divider" aria-hidden="true"></span>
      <button type="button" class="iv-tbtn" data-action="rotate-left" title="向左旋转（Shift+R）" aria-label="向左旋转">${ICONS.rotateLeft}</button>
      <button type="button" class="iv-tbtn" data-action="rotate-right" title="向右旋转（R）" aria-label="向右旋转">${ICONS.rotateRight}</button>
      <button type="button" class="iv-tbtn" data-action="reset" title="重置" aria-label="重置">${ICONS.reset}</button>
      <span class="iv-zoom" aria-label="当前缩放比例">100%</span>
    </div>
    <div class="iv-hint">滚轮缩放 · 拖拽移动 · 双击切换大小 · ← → 切换</div>`;
  document.body.appendChild(mask);
  document.documentElement.classList.add('iv-lock');

  const stage = mask.querySelector('.iv-stage');
  const canvas = mask.querySelector('.iv-canvas');
  const img = mask.querySelector('.iv-img');
  const count = mask.querySelector('.iv-count');
  const zoomLabel = mask.querySelector('.iv-zoom');
  const toolbar = mask.querySelector('.iv-toolbar');
  const btnClose = mask.querySelector('.iv-close');

  const isMobile = () => window.matchMedia('(max-width: 640px)').matches;

  const preload = (i) => {
    const it = list[(i + list.length) % list.length];
    if (!it) return;
    const im = new Image();
    im.src = it.src;
  };

  /** 计算「适应窗口」倍率：画布可用区域（已避开顶栏与底部工具栏）内等比缩放，不放大超过 100% */
  const calcFit = () => {
    const nw = img.naturalWidth;
    const nh = img.naturalHeight;
    if (!nw || !nh) return 1;
    const rect = canvas.getBoundingClientRect();
    const side = isMobile() ? 40 : 68;
    const aw = Math.max(60, rect.width - side * 2);
    const ah = Math.max(60, rect.height);
    return Math.min(aw / nw, ah / nh, 1);
  };

  const updateTransform = (animate = true) => {
    img.classList.toggle('no-anim', !animate);
    img.style.transform = `translate3d(${tx}px, ${ty}px, 0) rotate(${rotation}deg) scale(${scale})`;
    zoomLabel.textContent = Math.round(scale * 100) + '%';
  };

  const fitImage = (animate = true, mark = true) => {
    if (mark) interacted = true;
    atFit = true;
    scale = calcFit();
    rotation = 0;
    tx = 0;
    ty = 0;
    updateTransform(animate);
  };

  const actualSize = (animate = true) => {
    interacted = true;
    atFit = false;
    scale = 1;
    rotation = 0;
    tx = 0;
    ty = 0;
    updateTransform(animate);
  };

  /** 以屏幕坐标 (clientX, clientY) 为中心缩放：factor > 1 放大，< 1 缩小 */
  const zoomAt = (factor, clientX, clientY, animate = false) => {
    interacted = true;
    const oldScale = scale;
    const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale * factor));
    if (Math.abs(next - oldScale) < 1e-4) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - (rect.left + rect.width / 2);
    const y = clientY - (rect.top + rect.height / 2);
    const ratio = next / oldScale;
    tx = x - (x - tx) * ratio;
    ty = y - (y - ty) * ratio;
    scale = next;
    atFit = false;
    updateTransform(animate);
  };

  const zoomFromCenter = (factor) => {
    const rect = canvas.getBoundingClientRect();
    zoomAt(factor, rect.left + rect.width / 2, rect.top + rect.height / 2, true);
  };

  const rotateBy = (deg) => {
    interacted = true;
    atFit = false;
    rotation += deg;
    updateTransform(true);
  };

  const paint = () => {
    const it = list[cur];
    interacted = false;
    atFit = true;
    scale = 1;
    rotation = 0;
    tx = 0;
    ty = 0;
    img.classList.remove('is-ready');
    canvas.classList.remove('is-error');
    updateTransform(false);
    zoomLabel.textContent = '100%';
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
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomFromCenter(1.25); return; }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomFromCenter(1 / 1.25); return; }
    if (e.key === '0') { e.preventDefault(); fitImage(); return; }
    if (e.key === '1') { e.preventDefault(); actualSize(); return; }
    if (e.key === 'r' || e.key === 'R') { e.preventDefault(); rotateBy(e.shiftKey ? -90 : 90); return; }
    if (e.key === 'Tab') {
      const btns = Array.from(mask.querySelectorAll('.iv-btn, .iv-tbtn')).filter((b) => b.getClientRects().length > 0);
      if (!btns.length) return;
      const first = btns[0];
      const last = btns[btns.length - 1];
      const act = document.activeElement;
      if (e.shiftKey && (act === first || !mask.contains(act))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (act === last || !mask.contains(act))) { e.preventDefault(); first.focus(); }
    }
  };

  const onResize = () => {
    if (!document.contains(mask)) return;
    // 仅在「适应窗口」状态下随视口重新适配；用户已放大/旋转/拖动时保留其操作
    if (atFit) fitImage(false, false);
  };

  function close() {
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    document.documentElement.classList.remove('iv-lock');
    mask.remove();
    if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) {
      try { prevFocus.focus({ preventScroll: true }); } catch (_) { prevFocus.focus(); }
    }
  }

  btnClose.addEventListener('click', close);
  mask.querySelector('.iv-prev').addEventListener('click', () => go(-1));
  mask.querySelector('.iv-next').addEventListener('click', () => go(1));

  toolbar.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-action]') : null;
    if (!btn) return;
    switch (btn.dataset.action) {
      case 'zoom-in': zoomFromCenter(1.25); break;
      case 'zoom-out': zoomFromCenter(1 / 1.25); break;
      case 'fit': fitImage(); break;
      case 'actual': actualSize(); break;
      case 'rotate-left': rotateBy(-90); break;
      case 'rotate-right': rotateBy(90); break;
      case 'reset': fitImage(); break;
      default: break;
    }
  });

  // 点空白处（遮罩 / 舞台 / 画布）关闭；点图片本身不关闭
  mask.addEventListener('click', (e) => {
    if (e.target === mask || e.target === stage || e.target === canvas) close();
  });

  // 双击图片：适应窗口 ↔ 实际大小（已 100% 的小图则放大到 200%）
  img.addEventListener('dblclick', (e) => {
    e.preventDefault();
    if (Date.now() - suppressDblAt < 300) return;
    const fs = calcFit();
    const atFit = Math.abs(scale - fs) < 0.02 && ((rotation % 360) + 360) % 360 === 0;
    if (atFit) {
      if (fs < 0.99) actualSize(true);
      else {
        interacted = true;
        atFit = false;
        scale = 2;
        tx = 0;
        ty = 0;
        updateTransform(true);
      }
    } else {
      fitImage(true);
    }
  });

  // 鼠标：按住拖动平移（触屏在下方单独处理）
  img.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    dragging = true;
    dragId = e.pointerId;
    dragMoved = false;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    startTx = tx;
    startTy = ty;
    img.classList.add('is-dragging', 'no-anim');
    try { img.setPointerCapture(e.pointerId); } catch (_) {}
  });
  img.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== dragId) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
    interacted = true;
    atFit = false;
    tx = startTx + dx;
    ty = startTy + dy;
    updateTransform(false);
  });
  const endDrag = (e) => {
    if (!dragging || e.pointerId !== dragId) return;
    dragging = false;
    dragId = null;
    if (dragMoved) suppressDblAt = Date.now();
    img.classList.remove('is-dragging');
    try { img.releasePointerCapture(e.pointerId); } catch (_) {}
  };
  img.addEventListener('pointerup', endDrag);
  img.addEventListener('pointercancel', endDrag);

  // 滚轮：以光标位置为中心缩放（触控板捏合时 ctrlKey 为 true，步进调大）
  const onWheel = (e) => {
    if (e.target instanceof Element && e.target.closest('.iv-toolbar')) return;
    e.preventDefault();
    const speed = e.ctrlKey ? WHEEL_SPEED_PINCH : WHEEL_SPEED;
    const factor = Math.exp(-e.deltaY * speed);
    zoomAt(factor, e.clientX, e.clientY, false);
  };
  mask.addEventListener('wheel', onWheel, { passive: false });

  // 触屏：适应窗口时单指左右滑动切图；放大/旋转后单指拖动平移；双指捏合缩放
  const touchDist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  stage.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      touchMode = 'pinch';
      lastPinchDist = touchDist(e.touches[0], e.touches[1]);
      return;
    }
    if (e.touches.length !== 1) { touchMode = null; return; }
    const t = e.touches[0];
    touchStartX = t.clientX;
    touchStartY = t.clientY;
    touchStartTx = tx;
    touchStartTy = ty;
    const fs = calcFit();
    touchMode = (Math.abs(scale - fs) > 0.02 || ((rotation % 360) + 360) % 360 !== 0) ? 'pan' : 'swipe';
  }, { passive: true });

  stage.addEventListener('touchmove', (e) => {
    if (touchMode === 'pinch' && e.touches.length === 2) {
      const d = touchDist(e.touches[0], e.touches[1]);
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      if (lastPinchDist > 0 && d > 0) zoomAt(d / lastPinchDist, midX, midY, false);
      lastPinchDist = d;
      e.preventDefault();
      return;
    }
    if (e.touches.length !== 1) return;
    if (touchMode === 'pan') {
      const t = e.touches[0];
      interacted = true;
      atFit = false;
      tx = touchStartTx + (t.clientX - touchStartX);
      ty = touchStartTy + (t.clientY - touchStartY);
      updateTransform(false);
      e.preventDefault();
    } else if (touchMode === 'swipe') {
      if (e.cancelable) e.preventDefault();
    }
  }, { passive: false });

  stage.addEventListener('touchend', (e) => {
    if (touchMode === 'pinch') {
      if (e.touches.length < 2) { touchMode = null; lastPinchDist = 0; }
      return;
    }
    if (touchMode === 'swipe') {
      const t = e.changedTouches && e.changedTouches[0];
      if (t) {
        const dx = t.clientX - touchStartX;
        const dy = t.clientY - touchStartY;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          touchMode = null;
          go(dx < 0 ? 1 : -1);
          return;
        }
      }
    }
    if (!e.touches.length) touchMode = null;
  }, { passive: true });
  stage.addEventListener('touchcancel', () => { touchMode = null; lastPinchDist = 0; }, { passive: true });

  img.addEventListener('load', () => {
    canvas.classList.remove('is-error');
    img.classList.add('is-ready');
    // 用户在图片加载完成前已经缩放/拖动/旋转过，就不要再重置他的操作
    if (!interacted) fitImage(false, false);
  });
  img.addEventListener('error', () => {
    if (!img.getAttribute('src')) return;
    img.classList.remove('is-ready');
    canvas.classList.add('is-error');
  });

  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  paint();
  btnClose.focus({ preventScroll: true });
}

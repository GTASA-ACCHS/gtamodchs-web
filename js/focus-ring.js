/* ==========================================================================
   焦点选中框描边动画 · focus ring draw
   --------------------------------------------------------------------------
   键盘焦点（:focus-visible）出现时，不再瞬间显示整圈红框，而是：
     · 左上角出发 → 沿上边向右 → 沿右边向下；
     · 右下角出发 → 沿下边向左 → 沿左边向上；
     两条边同时绘制，最终合拢成完整框线。
   实现：读取元素实际 outline 的宽度/颜色/偏移与圆角，用固定层 SVG 两条
   路径（pathLength=1 归一化）做 stroke-dashoffset 动画，视觉上等同原生
   outline，但不改动元素自身伪元素与布局。
   降级：无 JS 时原生 outline 照常显示；prefers-reduced-motion 时不接管。
   ========================================================================== */
(function () {
  'use strict';
  if (window.__mxFocusRing) return;
  window.__mxFocusRing = true;

  var mq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  var root = document.documentElement;
  var overlay = null, pathA = null, pathB = null;
  var current = null, info = null;
  var rafId = 0, trackRaf = 0, trackUntil = 0;

  function px(v) {
    var n = parseFloat(v);
    return isFinite(n) ? n : 0;
  }

  /* 解析 border-radius（支持 px 与 %） */
  function radiusOf(el, w, h) {
    var cs = getComputedStyle(el);
    var raw = cs.borderTopLeftRadius || '0px';
    var r;
    if (raw.indexOf('%') > -1) r = (parseFloat(raw) / 100) * Math.min(w, h);
    else r = px(raw);
    if (!isFinite(r)) r = 0;
    return Math.max(0, r);
  }

  function isTransparent(color) {
    if (!color) return true;
    if (color === 'transparent') return true;
    var m = color.match(/rgba?\(([^)]+)\)/);
    if (!m) return false;
    var parts = m[1].split(',');
    if (parts.length < 4) return false;
    return parseFloat(parts[3]) === 0;
  }

  /* 读取元素当前轮廓样式；无可见 outline 则不接管（保留它自己的焦点样式） */
  function measure(el) {
    var cs;
    try { cs = getComputedStyle(el); } catch (e) { return null; }
    var width = px(cs.outlineWidth);
    var style = cs.outlineStyle;
    if (!width || style === 'none' || style === 'hidden') return null;
    if (isTransparent(cs.outlineColor)) return null;
    return {
      stroke: width,
      color: cs.outlineColor,
      offset: px(cs.outlineOffset)
    };
  }

  function ensureOverlay() {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.className = 'mx-focus-ring';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg">' +
        '<path class="mx-ring-a" pathLength="1"/>' +
        '<path class="mx-ring-b" pathLength="1"/>' +
      '</svg>';
    (document.body || root).appendChild(overlay);
    pathA = overlay.querySelector('.mx-ring-a');
    pathB = overlay.querySelector('.mx-ring-b');
  }

  function buildPaths(x, y, w, h, r) {
    var x1 = x, y1 = y, x2 = x + w, y2 = y + h;
    var rr = Math.max(0, Math.min(r, w / 2, h / 2));
    var a, b;
    if (rr > 0.01) {
      /* A：左上角起 → 上边向右 → 左上角圆弧 → 右边向下（含右下圆角收尾） */
      a = 'M ' + (x1 + rr) + ' ' + y1 +
          ' H ' + (x2 - rr) +
          ' A ' + rr + ' ' + rr + ' 0 0 1 ' + x2 + ' ' + (y1 + rr) +
          ' V ' + (y2 - rr) +
          ' A ' + rr + ' ' + rr + ' 0 0 1 ' + (x2 - rr) + ' ' + y2;
      /* B：右下角起 → 下边向左 → 左下圆角 → 左边向上（含左上圆角） */
      b = 'M ' + (x2 - rr) + ' ' + y2 +
          ' H ' + (x1 + rr) +
          ' A ' + rr + ' ' + rr + ' 0 0 1 ' + x1 + ' ' + (y2 - rr) +
          ' V ' + (y1 + rr) +
          ' A ' + rr + ' ' + rr + ' 0 0 1 ' + (x1 + rr) + ' ' + y1;
    } else {
      a = 'M ' + x1 + ' ' + y1 + ' H ' + x2 + ' V ' + y2;
      b = 'M ' + x2 + ' ' + y2 + ' H ' + x1 + ' V ' + y1;
    }
    return [a, b];
  }

  function updateGeometry(el, meta) {
    if (!pathA || !pathB) return;
    var rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      overlay.style.display = 'none';
      return;
    }
    overlay.style.display = '';
    var pad = meta.offset + meta.stroke / 2;
    var x = rect.left - pad;
    var y = rect.top - pad;
    var w = rect.width + pad * 2;
    var h = rect.height + pad * 2;
    var r = radiusOf(el, rect.width, rect.height) + pad;
    var d = buildPaths(x, y, w, h, r);
    pathA.setAttribute('d', d[0]);
    pathB.setAttribute('d', d[1]);
    pathA.style.strokeWidth = meta.stroke + 'px';
    pathB.style.strokeWidth = meta.stroke + 'px';
    overlay.style.setProperty('--mx-ring-color', meta.color);
  }

  function hide() {
    if (current) {
      try { current.removeAttribute('data-mx-focus'); } catch (e) {}
    }
    current = null;
    info = null;
    if (trackRaf) { cancelAnimationFrame(trackRaf); trackRaf = 0; }
    trackUntil = 0;
    if (overlay) {
      overlay.remove();
    }
    overlay = null; pathA = null; pathB = null;
  }

  /* 元素自身有位移过渡时（如 skip-link 滑入），短暂逐帧跟随，避免框线错位 */
  function trackFrame() {
    trackRaf = 0;
    if (!current || !info) return;
    if (!current.isConnected) { hide(); return; }
    updateGeometry(current, info);
    if (performance.now() < trackUntil) trackRaf = requestAnimationFrame(trackFrame);
  }

  function show(el) {
    hide();
    var meta = measure(el);
    if (!meta) return;
    el.setAttribute('data-mx-focus', '1');
    ensureOverlay();
    current = el;
    info = meta;
    updateGeometry(el, meta);
    trackUntil = performance.now() + 500;
    if (!trackRaf) trackRaf = requestAnimationFrame(trackFrame);
  }

  function onFocusIn(e) {
    var el = e.target;
    if (!el || el.nodeType !== 1) return;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(function () {
      rafId = 0;
      if (mq && mq.matches) { hide(); return; }
      if (!el.isConnected || document.activeElement !== el) return;
      var fv = false;
      try { fv = el.matches(':focus-visible'); } catch (err) { fv = true; }
      if (!fv) { hide(); return; }
      show(el);
    });
  }

  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', function (e) {
    if (current && (!e.relatedTarget || e.relatedTarget !== current)) {
      /* 等一个事件循环：若焦点立即落到新元素，则由 focusin 接管重画 */
      var target = current;
      setTimeout(function () {
        if (current === target && document.activeElement !== target) hide();
      }, 0);
    }
  });

  function refresh() {
    if (!current) return;
    if (!current.isConnected) { hide(); return; }
    updateGeometry(current, info);
  }
  window.addEventListener('scroll', refresh, true);
  window.addEventListener('resize', refresh, { passive: true });

  function syncReduce() {
    if (mq && mq.matches) {
      root.classList.remove('mx-focus-ring-ready');
      hide();
    } else {
      root.classList.add('mx-focus-ring-ready');
    }
  }
  syncReduce();
  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', syncReduce);
    else if (mq.addListener) mq.addListener(syncReduce);
  }
})();

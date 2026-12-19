/**
 * 自定义下拉组件（渐进增强）
 *
 * 目标：原生 <select> 的展开弹层由浏览器/OS 绘制，CSS 无法统一「圆角/阴影/间距/过渡/选中禁用态」。
 * 本模块保留原生 select 作为「数据与表单载体」（value / name / required / change 事件全部不动），
 * 在其之上叠加一套符合 WAI-ARIA APG「Select-Only Combobox」模式的自定义 UI。
 *
 * 无障碍依据（已核对 W3C 官方）：
 *  - https://www.w3.org/WAI/ARIA/apg/patterns/combobox/
 *  - https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-select-only/
 * 要点：
 *  - combobox 元素 role=combobox / aria-expanded / aria-controls / aria-haspopup=listbox
 *  - DOM 焦点始终留在 combobox，用 aria-activedescendant 指向当前 option
 *  - 键盘浏览只移动「视觉焦点」，不改值；Enter/Space/Tab/Alt+ArrowUp 才提交；Escape 关闭但保留原值
 *  - 浏览器不会自动滚动 aria-activedescendant 目标，需手动 scrollIntoView({block:'nearest'})
 *  - option 文本即其可访问名称；选中态用 aria-selected
 *
 * 用法：本模块由 ui.js 自动 import 并调用 initCustomSelects()；页面 JS 无需改动。
 * 需保留原生弹层的 select：加 data-native-select 或 class="native-select"。
 */

let uidSeq = 0;
const uid = () => `cs${Date.now().toString(36)}${(uidSeq++).toString(36)}`;

/** 不应被增强的 select */
function shouldSkip(sel) {
  if (sel.hasAttribute('data-native-select') || sel.hasAttribute('data-cs-skip')) return true;
  if (sel.classList.contains('native-select') || sel.classList.contains('dm-identity-select')) return true;
  if (sel.classList.contains('mini-select')) return true; // 组织成员角色：28px 内联，保留原样
  if (sel.getAttribute('role') === 'combobox') return true;
  if (sel.multiple || sel.closest('.cs')) return true;
  return false;
}

/** combobox 的可访问名来源 */
function labelSource(sel) {
  const lab = sel.labels && sel.labels[0];
  if (lab) {
    if (!lab.id) lab.id = `cs-label-${uid()}`;
    return { kind: 'id', value: lab.id };
  }
  const lb = sel.getAttribute('aria-labelledby');
  if (lb) return { kind: 'id', value: lb };
  const al = sel.getAttribute('aria-label');
  if (al) return { kind: 'label', value: al };
  const nm = sel.getAttribute('name');
  if (nm) return { kind: 'label', value: nm };
  return null;
}

const CARET = '<svg class="cs-caret" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

/**
 * 把一个原生 select 增强为自定义下拉。返回 .cs 容器，跳过/失败返回 null。
 */
export function enhanceSelect(sel) {
  if (!sel || shouldSkip(sel)) return null;
  if (sel.dataset.csEnhanced === '1') return sel.closest('.cs') || null;

  const parent = sel.parentNode;
  if (!parent) return null;

  const listId = `cs-list-${uid()}`;
  const cs = document.createElement('div');
  cs.className = 'cs';
  if (sel.classList.contains('input-lg')) cs.classList.add('cs-lg');
  if (sel.style.width) cs.style.width = sel.style.width;

  const control = document.createElement('div');
  control.className = 'cs-control';
  control.setAttribute('role', 'combobox');
  control.setAttribute('aria-haspopup', 'listbox');
  control.setAttribute('aria-expanded', 'false');
  control.setAttribute('aria-controls', listId);
  control.tabIndex = sel.disabled ? -1 : 0;
  if (sel.style.height) control.style.minHeight = sel.style.height;
  if (sel.style.fontSize) control.style.fontSize = sel.style.fontSize;
  if (sel.required) control.setAttribute('aria-required', 'true');
  if (sel.disabled) control.setAttribute('aria-disabled', 'true');
  const src = labelSource(sel);
  if (src) {
    if (src.kind === 'id') control.setAttribute('aria-labelledby', src.value);
    else control.setAttribute('aria-label', src.value);
  }
  control.innerHTML = `<span class="cs-value"></span>${CARET}`;

  const list = document.createElement('div');
  list.className = 'cs-list';
  list.id = listId;
  list.setAttribute('role', 'listbox');
  if (src && src.kind === 'id') list.setAttribute('aria-labelledby', src.value);
  else if (src && src.kind === 'label') list.setAttribute('aria-label', src.value);
  list.tabIndex = -1;
  list.hidden = true;

  // 先在原位置插入 .cs，再把 select 移入其中（避免 parentNode 变化导致插错位置）
  parent.insertBefore(cs, sel);
  cs.appendChild(control);
  cs.appendChild(list);
  cs.insertBefore(sel, control);

  // 原生 select 视觉隐藏、移出 Tab 与可访问性树；但保留在 DOM 中承载 value/form
  sel.classList.add('cs-native');
  sel.setAttribute('aria-hidden', 'true');
  sel.tabIndex = -1;
  sel.dataset.csEnhanced = '1';

  const state = { sel, cs, control, list, listId, opts: [], active: 0, open: false, typeBuf: '', typeTimer: 0, lastWheel: 0, wheelAcc: 0, buildOptions, syncValue, destroyed: false };

  function buildOptions() {
    const frag = document.createDocumentFragment();
    state.opts = [];
    let idx = 0;
    const addOption = (opt, groupLabel) => {
      const text = opt.textContent.trim() || opt.value;
      if (!opt.value && !text) return;
      const id = `${listId}-o${idx++}`;
      const o = document.createElement('div');
      o.className = 'cs-opt';
      o.id = id;
      o.setAttribute('role', 'option');
      o.dataset.value = opt.value;
      o.textContent = text;
      if (opt.disabled) {
        o.classList.add('is-disabled');
        o.setAttribute('aria-disabled', 'true');
      }
      if (groupLabel) o.dataset.group = groupLabel;
      frag.appendChild(o);
      state.opts.push({ el: o, native: opt });
    };
    for (const node of Array.from(sel.children)) {
      if (node.tagName === 'OPTION') {
        addOption(node, '');
      } else if (node.tagName === 'OPTGROUP') {
        const gl = node.label || '';
        const g = document.createElement('div');
        g.className = 'cs-group';
        g.setAttribute('role', 'presentation');
        if (gl) {
          const t = document.createElement('span');
          t.className = 'cs-group-label';
          t.textContent = gl;
          g.appendChild(t);
        }
        frag.appendChild(g);
        for (const opt of Array.from(node.children)) if (opt.tagName === 'OPTION') addOption(opt, gl);
      }
    }
    if (!state.opts.length) {
      const empty = document.createElement('div');
      empty.className = 'cs-empty';
      empty.setAttribute('role', 'presentation');
      empty.textContent = '无可选项';
      frag.appendChild(empty);
    }
    list.replaceChildren(frag);
    syncValue();
  }

  function syncValue() {
    if (state.destroyed) return;
    const cur = sel.value;
    const val = control.querySelector('.cs-value');
    const match = state.opts.find((o) => o.native.value === cur);
    const text = match ? (match.native.textContent.trim() || match.native.value) : (sel.selectedIndex >= 0 && sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : '请选择');
    val.textContent = text;
    val.classList.toggle('cs-placeholder', !match);
    for (const o of state.opts) {
      const isSel = o.native.value === cur;
      o.el.setAttribute('aria-selected', isSel ? 'true' : 'false');
      o.el.classList.toggle('is-selected', isSel);
    }
    const idx = state.opts.findIndex((o) => o.native.value === cur);
    state.active = idx >= 0 ? idx : Math.max(0, state.opts.findIndex((o) => !o.native.disabled));
  }

  let syncScheduled = false;
  let rebuildScheduled = false;
  const scheduleSync = () => {
    if (syncScheduled || state.destroyed) return;
    syncScheduled = true;
    requestAnimationFrame(() => {
      syncScheduled = false;
      if (document.contains(sel)) syncValue();
    });
  };
  // 选项结构变化（异步填充分类/板块等）必须重建列表，否则自定义 UI 一直为空
  const scheduleRebuild = () => {
    if (rebuildScheduled || state.destroyed) return;
    rebuildScheduled = true;
    requestAnimationFrame(() => {
      rebuildScheduled = false;
      if (document.contains(sel)) buildOptions();
    });
  };
  sel.addEventListener('change', scheduleSync);
  sel.addEventListener('input', scheduleSync);
  const selObserver = new MutationObserver((muts) => {
    if (muts.some((m) => m.type === 'childList')) scheduleRebuild();
    else scheduleSync();
  });
  selObserver.observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['selected', 'disabled', 'value'] });
  state.selObserver = selObserver;

  /* 弹层挂到 body，避免被 .modal / 表格等 overflow 容器裁切；关闭时放回原位 */
  function portList() {
    if (list.parentNode !== document.body) {
      document.body.appendChild(list);
      list.classList.add('cs-portal');
    }
  }
  function restoreList() {
    if (list.parentNode !== cs) cs.appendChild(list);
    list.classList.remove('cs-portal', 'is-flipped', 'is-open');
    ['left', 'top', 'bottom', 'min-width', 'max-height'].forEach((p) => list.style.removeProperty(p));
  }
  function positionList() {
    if (state.destroyed || !state.open) return;
    const margin = 6;
    const vh = window.innerHeight || document.documentElement.clientHeight;
    const vw = window.innerWidth || document.documentElement.clientWidth;
    const r = control.getBoundingClientRect();
    list.style.minWidth = Math.round(r.width) + 'px';
    const probeH = list.offsetHeight || 240;
    const flip = (r.bottom + margin + probeH > vh) && (r.top - margin - probeH > 0);
    list.classList.toggle('is-flipped', flip);
    const avail = flip ? (r.top - margin * 2) : (vh - r.bottom - margin * 2);
    list.style.maxHeight = Math.max(120, Math.min(320, Math.round(avail))) + 'px';
    const lw = list.offsetWidth || r.width;
    const left = Math.max(margin, Math.min(vw - lw - margin, r.right - lw));
    list.style.left = Math.round(left) + 'px';
    if (flip) {
      list.style.top = 'auto';
      list.style.bottom = Math.round(vh - r.top + margin) + 'px';
    } else {
      list.style.bottom = 'auto';
      list.style.top = Math.round(r.bottom + margin) + 'px';
    }
  }
  function onViewportChange() { positionList(); }
  function step(dir) {
    if (sel.disabled || state.opts.length < 2) return;
    setActive(state.active + dir);
    commitActive();
  }
  function onWheel(e) {
    if (sel.disabled || state.opts.length < 2) return;
    e.preventDefault();
    const raw = e.deltaY || 0;
    if (!raw) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? (window.innerHeight || 800) : 1;
    const d = raw * unit;
    const now = Date.now();
    if (now - state.lastWheel < 60) return;
    if (Math.sign(d) !== Math.sign(state.wheelAcc)) state.wheelAcc = 0;
    state.wheelAcc += d;
    if (Math.abs(state.wheelAcc) < 12) return;
    const dir = state.wheelAcc > 0 ? 1 : -1;
    state.wheelAcc = 0;
    state.lastWheel = now;
    step(dir);
  }

  function openList() {
    if (state.open || sel.disabled || !state.opts.length) return;
    state.open = true;
    state.wheelAcc = 0;
    list.hidden = false;
    portList();
    list.classList.add('is-open');
    control.setAttribute('aria-expanded', 'true');
    cs.classList.add('is-open');
    syncValue();
    setActive(state.active, false);
    requestAnimationFrame(() => {
      if (!state.open) return;
      positionList();
      state.opts[state.active]?.el.scrollIntoView({ block: 'nearest' });
    });
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
  }

  function closeList({ focus = true, commitOnClose = false } = {}) {
    if (!state.open) return;
    if (commitOnClose) commitActive();
    state.open = false;
    state.wheelAcc = 0;
    window.removeEventListener('scroll', onViewportChange, true);
    window.removeEventListener('resize', onViewportChange);
    list.hidden = true;
    control.setAttribute('aria-expanded', 'false');
    control.removeAttribute('aria-activedescendant');
    cs.classList.remove('is-open');
    restoreList();
    state.opts.forEach((o) => o.el.classList.remove('is-active'));
    if (focus) control.focus({ preventScroll: true });
  }

  function setActive(i, scroll = true) {
    if (!state.opts.length) return;
    let target = Math.max(0, Math.min(state.opts.length - 1, i));
    const first = state.opts.findIndex((o) => !o.native.disabled);
    if (first < 0) return;
    if (!state.opts[target] || state.opts[target].native.disabled) {
      const dir = target <= state.active ? -1 : 1;
      let found = -1;
      for (let k = 1; k <= state.opts.length; k++) {
        const n = (target + dir * k + state.opts.length * 2) % state.opts.length;
        if (!state.opts[n].native.disabled) { found = n; break; }
      }
      target = found >= 0 ? found : first;
    }
    state.active = target;
    const opt = state.opts[target];
    control.setAttribute('aria-activedescendant', opt.el.id);
    for (const o of state.opts) o.el.classList.toggle('is-active', o === opt);
    if (scroll) opt.el.scrollIntoView({ block: 'nearest' });
  }

  function commitActive() {
    const opt = state.opts[state.active];
    if (!opt || opt.native.disabled) return;
    if (sel.value !== opt.native.value) {
      sel.value = opt.native.value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    syncValue();
  }

  function typeAhead(ch) {
    if (!state.opts.length) return;
    const sameAsLast = state.typeBuf && state.typeBuf[state.typeBuf.length - 1] === ch.toLowerCase();
    state.typeBuf = (sameAsLast && state.typeBuf.length <= 3 ? state.typeBuf : '') + ch.toLowerCase();
    clearTimeout(state.typeTimer);
    state.typeTimer = setTimeout(() => { state.typeBuf = ''; }, 700);
    const single = state.typeBuf.length === 1 ? state.typeBuf : ch.toLowerCase();
    for (let k = 1; k <= state.opts.length; k++) {
      const n = (state.active + k) % state.opts.length;
      const o = state.opts[n];
      if (o.native.disabled) continue;
      const txt = (o.native.textContent.trim() || o.native.value).toLowerCase();
      if (txt.startsWith(single)) {
        if (!state.open) openList();
        setActive(n);
        return;
      }
    }
  }

  control.addEventListener('pointerdown', (e) => {
    if (sel.disabled) return;
    e.preventDefault();
    control.focus({ preventScroll: true });
    state.open ? closeList() : openList();
  });

  // 滚轮像原生 select 一样直接切换选项；展开时保持弹层打开并同步高亮
  control.addEventListener('wheel', onWheel, { passive: false });
  list.addEventListener('wheel', onWheel, { passive: false });

  list.addEventListener('pointermove', (e) => {
    const o = e.target.closest?.('.cs-opt');
    if (!o || o.classList.contains('is-disabled')) return;
    const i = state.opts.findIndex((x) => x.el === o);
    if (i >= 0) setActive(i, false);
  });
  list.addEventListener('pointerdown', (e) => {
    const o = e.target.closest?.('.cs-opt');
    if (!o || o.classList.contains('is-disabled')) return;
    e.preventDefault();
    const i = state.opts.findIndex((x) => x.el === o);
    if (i >= 0) { setActive(i, false); commitActive(); closeList(); }
  });

  control.addEventListener('keydown', (e) => {
    if (sel.disabled) return;
    const k = e.key;
    const open = state.open;
    if (k === 'ArrowDown') {
      e.preventDefault();
      if (!open) openList(); else setActive(state.active + 1);
    } else if (k === 'ArrowUp') {
      e.preventDefault();
      if (e.altKey && open) { commitActive(); closeList(); }
      else if (!open) { openList(); setActive(0); }
      else setActive(state.active - 1);
    } else if (k === 'Home') {
      e.preventDefault();
      if (!open) openList();
      setActive(0);
    } else if (k === 'End') {
      e.preventDefault();
      if (!open) openList();
      setActive(state.opts.length - 1);
    } else if (k === 'PageUp') {
      if (!open) return;
      e.preventDefault();
      setActive(state.active - 10);
    } else if (k === 'PageDown') {
      if (!open) return;
      e.preventDefault();
      setActive(state.active + 10);
    } else if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      if (!open) openList(); else { commitActive(); closeList(); }
    } else if (k === 'Escape') {
      if (open) { e.preventDefault(); closeList(); }
    } else if (k === 'Tab') {
      if (open) { commitActive(); closeList({ focus: false }); }
    } else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      typeAhead(k);
    }
  });

  control.addEventListener('blur', () => {
    setTimeout(() => {
      if (!state.destroyed && !cs.contains(document.activeElement) && state.open) {
        commitActive();
        closeList({ focus: false });
      }
    }, 0);
  });
  control.addEventListener('focus', scheduleSync);

  cs._csState = state;
  buildOptions();
  return cs;
}

/** 扫描并增强文档里的 select；可重复调用 */
export function initCustomSelects(root = document) {
  const scan = (scope) => {
    const sels = [];
    if (scope.matches && scope.matches('select')) sels.push(scope);
    scope.querySelectorAll && scope.querySelectorAll('select').forEach((s) => sels.push(s));
    for (const s of sels) enhanceSelect(s);
  };
  scan(root);

  if (initCustomSelects._observed) return;
  initCustomSelects._observed = true;
  new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches?.('select')) enhanceSelect(n);
        n.querySelectorAll?.('select').forEach((s) => enhanceSelect(s));
      }
    }
  }).observe(document.body || document.documentElement, { childList: true, subtree: true });
}

/** 供外部在动态改完 options 后强制重建（一般无需，observer 已自动处理） */
export function refreshSelect(sel) {
  const cs = sel?.closest?.('.cs');
  if (cs && cs._csState) {
    cs._csState.buildOptions?.();
    return;
  }
  enhanceSelect(sel);
}

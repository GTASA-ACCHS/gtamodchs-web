/* ============================================================
   背景包卡片组件
   ------------------------------------------------------------
   pack     = /api/site/backgrounds 返回的一项
   packCardLayers(pack)  生成卡片内部的图层结构（绝对定位，不占布局）
   initPackCards(root)   绑定磁吸指针交互，可重复调用（幂等）
   ============================================================ */

const prefersReduced = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false;

const isCoarse = () =>
  window.matchMedia?.('(hover: none)').matches || false;

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/**
 * 抠像的定位参数。
 *
 * 接口（api.php?p=site/backgrounds）给的形状是**平级**的：
 *   { cut: 'uploads/backs/xx.webp', left: 57, top: 8, height: 100, origin: '50% 28%' }
 * 其中 cut 是图片地址；位置是外层四个字段。
 * 兼容一下早期写成嵌套 { cut: { url, left, top… } } 的写法，免得旧缓存或手写数据失效。
 */
function cutBox(pack) {
  const c = pack && pack.cut;
  const nested = c && typeof c === 'object' ? c : null;
  const pick = (...vals) => {
    for (const v of vals) {
      const n = Number(v);
      if (v !== null && v !== undefined && v !== '' && Number.isFinite(n)) return n;
    }
    return null;
  };
  const left = pick(nested?.left, pack?.left);
  const top = pick(nested?.top, pack?.top);
  const height = pick(nested?.height, pack?.height);
  const origin = String(nested?.origin || pack?.origin || '50% 60%').trim() || '50% 60%';
  return {
    left: left === null ? 50 : left,
    top: top === null ? 0 : top,
    height: height === null ? 100 : height,
    origin,
  };
}

/** 抠像图片地址（没有人物图时是空串） */
function cutSrc(pack) {
  const c = pack && pack.cut;
  if (!c) return '';
  if (typeof c === 'string') return c;
  return String(c.url || c.src || '');
}

/** 卡片内联样式：把背景包的位置参数写成 CSS 变量 */
export function packVars(pack) {
  if (!pack) return '';
  const box = cutBox(pack);
  // 文字层只占人物左侧。两种抠像要分开算：
  //  · 同画布（left 0 / height 100）：left 是画布左边缘，不是人物左边缘，
  //    按它算会得出「文字铺满整张卡」，直接压在人物身上 —— 这类海报人物都在右半张，固定 45%。
  //  · 紧裁人物：left 就是人物左边缘，留 2% 间隔；再夹在 38%~66% 之间，避免文字被挤没或压人。
  const sameCanvas = box.left <= 1 && box.height >= 99;
  const safe = sameCanvas ? 45 : Math.min(66, Math.max(38, 100 - box.left + 2));
  return [
    `--pb-ar:${Number(pack.ratio) || 1.7778}`,
    `--pb-top:${Number(pack.stageTop) || 0}%`,
    `--pb-cut-left:${box.left}%`,
    `--pb-cut-top:${box.top}%`,
    `--pb-cut-h:${box.height}%`,
    `--pb-origin:${box.origin}`,
    `--pb-safe:${safe}%`,
    `--pb-tone:${/^#[0-9a-f]{6}$/i.test(String(pack.tone || '')) ? pack.tone : '#0d0f14'}`,
    `--pb-veil:${(Number(pack.veil) >= 0 ? Number(pack.veil) : 66) / 100}`,
    `--pb-rest:${Number(pack.restScale) || 1.008}`,
    `--pb-hover:${Number(pack.hoverScale) || 1.12}`,
  ].join(';');
}

/** 图层 HTML：舞台（整图 + 抠像）、暗角、淡白雾 */
export function packCardLayers(pack) {
  if (!pack || !pack.bg) return '';
  const bgSet = pack.bg640 && pack.bg640 !== pack.bg
    ? ` srcset="${esc(pack.bg640)} 640w, ${esc(pack.bg)} 1280w" sizes="(max-width: 640px) 92vw, (max-width: 980px) 46vw, 33vw"`
    : '';
  const cut = cutSrc(pack);
  // 没传人物图（纯背景卡片）就别输出空 src 的 img，否则浏览器会去请求当前页面
  const cutSet = cut && pack.cut560 && pack.cut560 !== cut
    ? ` srcset="${esc(pack.cut560)} 560w, ${esc(cut)} 900w" sizes="(max-width: 640px) 54vw, 26vw"`
    : '';
  // 缩放原点决定「头不动、身体撑开」还是「全身一起长」：磁吸的纵向余量也要按它算
  const oy = parseFloat(cutBox(pack).origin.split(/\s+/)[1] || '60') || 60;
  return `<span class="pb-stage" aria-hidden="true">
      <img class="pb-bg" src="${esc(pack.bg)}"${bgSet} alt="" loading="lazy" decoding="async">
      ${cut ? `<img class="pb-cut" src="${esc(cut)}"${cutSet} data-oy="${oy}" alt="" loading="lazy" decoding="async">` : ''}
    </span>
    <span class="pb-scrim" aria-hidden="true"></span>
    <span class="pb-veil" aria-hidden="true"></span>`;
}

/* ---------------- 多背景包轮播 ----------------
   一个板块 / 分类可绑定多个背景包：每个包渲染成独立的 .pb-scene（自带 packVars 参数），
   叠放在一起，定时淡入淡出随机切换。单包时退化为原来的单层结构，完全向后兼容。 */
export function packCarouselLayers(packs) {
  const list = (Array.isArray(packs) ? packs : []).filter((p) => p && p.bg);
  if (list.length === 1) return packCardLayers(list[0]);
  if (list.length === 0) return '';
  return list.map((pack, i) => {
    const bgSet = pack.bg640 && pack.bg640 !== pack.bg
      ? ` srcset="${esc(pack.bg640)} 640w, ${esc(pack.bg)} 1280w" sizes="(max-width: 640px) 92vw, (max-width: 980px) 46vw, 33vw"`
      : '';
    const cutSet = pack.cut560 && pack.cut560 !== pack.cut
      ? ` srcset="${esc(pack.cut560)} 560w, ${esc(pack.cut)} 900w" sizes="(max-width: 640px) 54vw, 26vw"`
      : '';
    const origin = (pack.cut && pack.cut.origin) || '50% 60%';
    const oy = parseFloat(String(origin).trim().split(/\s+/)[1] || '60') || 60;
    return `<span class="pb-scene${i === 0 ? ' is-active' : ''}" style="${packVars(pack)}" aria-hidden="true">
      <span class="pb-stage">
        <img class="pb-bg" src="${esc(pack.bg)}"${bgSet} alt="" loading="lazy" decoding="async">
        <img class="pb-cut" src="${esc(pack.cut)}"${cutSet} data-oy="${oy}" alt="" loading="lazy" decoding="async">
      </span>
      <span class="pb-scrim"></span>
      <span class="pb-veil"></span>
    </span>`;
  }).join('');
}

const CAROUSEL_MS = 2600;   // 2~3 秒切换
const carousels = new WeakMap();

/** 幂等：给所有带 data-pack-carousel 的卡片挂随机轮播；hover 时暂停，离页签时暂停。 */
export function initPackCarousels() {
  // 减少动效的用户不自动轮播，保持第一张安静展示
  if (prefersReduced()) return;
  document.querySelectorAll('[data-pack-carousel]').forEach((card) => {
    if (carousels.has(card)) return;
    const scenes = Array.from(card.querySelectorAll('.pb-scene'));
    if (scenes.length < 2) return;
    let idx = 0;
    const tick = () => {
      if (card.dataset.packPause === '1' || document.hidden) return;
      let next = idx;
      while (next === idx) next = Math.floor(Math.random() * scenes.length);
      scenes[idx].classList.remove('is-active');
      scenes[next].classList.add('is-active');
      idx = next;
    };
    const timer = window.setInterval(tick, CAROUSEL_MS);
    carousels.set(card, timer);
    // 鼠标停在卡片上时暂停切换，让人物浮现效果能看完整；移开恢复
    card.addEventListener('pointerenter', () => { card.dataset.packPause = '1'; });
    card.addEventListener('pointerleave', () => { delete card.dataset.packPause; });
  });
}

/* ---------------- 磁吸 ----------------
   位移上限由「放大出来的半径增量」决定：
   抠像放大 k 倍后，原点两侧各向外扩出 (k-1)×半径，位移只要不超过这个增量，
   放大后的形状就一定还包住原来的形状 —— 整图里的人物不会从边上露出来。
   横向两侧对称，纵向原点不在中央，所以取上下两侧更小的那一侧。 */
const SAFE_K = 0.72;          // 只用掉余量的七成，圆角与抗锯齿也占地方
const LIMITS = new WeakMap();

function limitsOf(card) {
  const w = card.offsetWidth;
  const hit = LIMITS.get(card);
  if (hit && hit.w === w) return hit;

  // 轮播卡片有多层抠像，磁吸行程以当前可见那一层为准
  const cut = card.querySelector('.pb-scene.is-active .pb-cut') || card.querySelector('.pb-cut');
  const cs = cut ? getComputedStyle(cut) : null;
  const rest = parseFloat(cs?.getPropertyValue('--pb-rest')) || 1.008;
  const hover = parseFloat(cs?.getPropertyValue('--pb-hover')) || 1.12;
  const oy = (parseFloat(cut?.dataset.oy || '35') / 100) || 0.35;
  const k = Math.max(0, hover / rest - 1);

  const v = {
    w,
    x: 0.5 * (cut?.offsetWidth || 0) * k * SAFE_K,
    y: Math.min(oy, 1 - oy) * (cut?.offsetHeight || 0) * k * SAFE_K,
  };
  LIMITS.set(card, v);
  return v;
}

let bound = false;
let active = null;
let frame = 0;
let lastEvent = null;

function reset(card) {
  if (!card) return;
  card.style.setProperty('--mx', '0px');
  card.style.setProperty('--my', '0px');
}

function paint() {
  frame = 0;
  const card = active;
  const e = lastEvent;
  if (!card || !e) return;
  const r = card.getBoundingClientRect();
  if (!r.width || !r.height) return;
  // 指针相对卡片中心的归一化偏移（-0.5 ~ 0.5），乘二让边缘也能吃满行程
  const nx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
  const ny = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
  // 人物朝指针方向轻微靠拢：像被磁铁吸住，但位移被放大余量封死，永远不会露边
  const lim = limitsOf(card);
  card.style.setProperty('--mx', (nx * lim.x).toFixed(2) + 'px');
  card.style.setProperty('--my', (ny * lim.y).toFixed(2) + 'px');
}

function onMove(e) {
  if (e.pointerType && e.pointerType !== 'mouse') return;
  if (prefersReduced() || isCoarse()) return;
  const card = e.target?.closest?.('.pb-card');
  if (card !== active) {
    reset(active);
    active = card;
  }
  if (!card) return;
  lastEvent = e;
  if (!frame) frame = requestAnimationFrame(paint);
}

/** 幂等：整个文档只绑一次 pointermove，靠事件委托找到当前卡片 */
export function initPackCards() {
  if (bound) return;
  bound = true;
  document.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerleave', () => { reset(active); active = null; lastEvent = null; });
  document.addEventListener('scroll', () => { reset(active); active = null; }, { passive: true });
}

/** 按 id 索引背景包，方便页面把分类 / 板块的 background 字段翻成图层 */
export function packIndex(list) {
  const map = new Map();
  (list || []).forEach((p) => map.set(p.id, p));
  return map;
}

/**
 * 樱色日常 · 主题脚本
 *
 * 负责替换纯 CSS 改不了的三处：
 *   1. 分类图标（数据库里存的是 emoji，这里换成同一套线性图标）
 *   2. 品牌标记（logo 换成五瓣樱花）
 *   3. 资源卡封面图标（同上，按分类映射）
 *
 * 页面本身不需要任何改动 —— 主题通过 ui.js 暴露的 setRenderer 接管渲染。
 */
import { setRenderer, defaultResCard } from '../../js/ui.js';

/* ---------------- 线性图标 ---------------- */
const P = {
  palette:
    '<path d="M12 3a9 9 0 1 0 0 18c1.2 0 2-.8 2-1.8 0-.5-.2-.9-.6-1.3-.3-.4-.4-.8-.4-1.2 0-1 .8-1.7 1.8-1.7h1.7A4.5 4.5 0 0 0 21 10.5C21 6.4 17 3 12 3z"/><circle cx="8.2" cy="9.2" r=".9"/><circle cx="12" cy="7.4" r=".9"/><circle cx="15.6" cy="9.4" r=".9"/>',
  terminal:
    '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 10 2.6 2.4L7 14.8"/><path d="M12.6 15H17"/>',
  book:
    '<path d="M5 4.6A1.6 1.6 0 0 1 6.6 3H18a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19"/><path d="M9 7.5h6"/>',
  film:
    '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M8.2 5v14M15.8 5v14"/><path d="M3 9.6h5.2M3 14.4h5.2M15.8 9.6H21M15.8 14.4H21"/>',
  cube:
    '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5"/><path d="M12 12v9"/>',
  spark:
    '<path d="M12 3.2 14.2 9l5.8.4-4.5 3.8 1.4 5.6L12 15.6 7.1 18.8l1.4-5.6L4 9.4 9.8 9z"/>',
  sheet:
    '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9.2h18M9.4 9.2V20"/>',
  pad:
    '<path d="M7.5 8h9a4 4 0 0 1 4 4v2.2a2.8 2.8 0 0 1-5 1.7L14 14.4h-4l-1.5 1.5a2.8 2.8 0 0 1-5-1.7V12a4 4 0 0 1 4-4z"/><path d="M8 11v2.4M6.8 12.2h2.4"/><circle cx="15.6" cy="11.4" r=".7"/><circle cx="17.2" cy="13" r=".7"/>',
  star:
    '<path d="M12 3.6l2.3 5.3 5.7.5-4.3 3.7 1.3 5.6L12 15.8 7 18.7l1.3-5.6L4 9.4l5.7-.5z"/>',
};

const BY_SLUG = {
  'ui-kits': P.palette,
  'dev-tools': P.terminal,
  'ebooks': P.book,
  'media': P.film,
  'models-3d': P.cube,
  'ai-assets': P.spark,
  'office': P.sheet,
  'games': P.pad,
};

const BY_EMOJI = {
  '🎨': P.palette,
  '💻': P.terminal,
  '📚': P.book,
  '🎬': P.film,
  '🧊': P.cube,
  '🤖': P.spark,
  '📊': P.sheet,
  '🎮': P.pad,
  '📦': P.star,
};

function svg(path, size) {
  const s = size ? ` width="${size}" height="${size}"` : '';
  return `<svg${s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
}

function pathFor(cat) {
  if (!cat) return P.star;
  return BY_SLUG[cat.slug] || BY_EMOJI[String(cat.icon || '').trim()] || P.star;
}

/* ---------------- 樱花标记 ---------------- */
const PETAL = '<ellipse cx="12" cy="7.1" rx="2.5" ry="3.3"/>';
const SAKURA = `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.35" stroke-linecap="round">
${PETAL}
<g transform="rotate(72 12 12)">${PETAL}</g>
<g transform="rotate(144 12 12)">${PETAL}</g>
<g transform="rotate(216 12 12)">${PETAL}</g>
<g transform="rotate(288 12 12)">${PETAL}</g>
<circle cx="12" cy="12" r="1.1" fill="#fff" stroke="none"/>
</svg>`;

/* ---------------- 挂载 ---------------- */
export function apply() {
  // 分类图标
  setRenderer('catIcon', (cat) => svg(pathFor(cat)));

  // 资源卡封面：核心已输出 SVG 时保留，只有旧数据仍是 emoji 才替换
  setRenderer('resCard', (r) => {
    const html = defaultResCard(r);
    return html.replace(
      /<span class="res-emoji">([^<]+)<\/span>/,
      (_m, emoji) => `<span class="res-emoji is-svg">${svg(pathFor({ icon: emoji }), 44)}</span>`
    );
  });

  // logo
  setRenderer('brandMark', () => SAKURA);

  // 页面里的 emoji 图标（分类卡之外的零散位置）留一处兜底替换
  const patchEmoji = () => {
    document.querySelectorAll('.cat-ico, .feat-ico').forEach((el) => {
      const e = (el.textContent || '').trim();
      if (e && BY_EMOJI[e] && !el.querySelector('svg')) {
        el.innerHTML = svg(BY_EMOJI[e]);
      }
    });
  };
  document.addEventListener('theme:applied', patchEmoji);
  if (document.readyState !== 'loading') patchEmoji();
  else document.addEventListener('DOMContentLoaded', patchEmoji);
}

import { api, escapeHtml, timeAgo, fmtNum, levelOf, toast, sanitizeHtml, plainText } from './api.js?v=63375fd8';
// custom select (progressive enhancement): keep native select as data carrier, overlay an APG-compliant combobox
import { initCustomSelects } from './select.js?v=63375fd8';
// 主题模块按需加载：小站点覆盖升级时若漏传 js/theme.js，
// 用静态 import 会让整个 ui.js 加载失败 → 全站空白。
// 改成动态 import + 降级，最差情况只是"主题不生效"，站点照常可用。
let themeModPromise = null;

function themeModule() {
  if (!themeModPromise) {
    themeModPromise = import('./theme.js?v=63375fd8').catch((e) => {
      console.warn('[theme] js/theme.js 未加载（可能未上传），已回退到默认样式', e);
      return {
        applyTheme: async () => {},
        markReady: () => document.documentElement.setAttribute('data-ready', '1'),
        armReadyFallback: () => {},
        resolveMode: () => 'light',
        currentTheme: () => ({ theme: 'aurora', mode: 'light' }),
      };
    });
  }
  return themeModPromise;
}

// 顶层兜底：不依赖 theme.js，2.5 秒后一定解除隐藏
setTimeout(() => document.documentElement.setAttribute('data-ready', '1'), 2500);

export { escapeHtml, timeAgo, fmtNum };

/* ---------------- 图标 ---------------- */
const ICON_PATHS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  bell: '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  at: '<circle cx="12" cy="12" r="4"/><path d="M16 12v1.4a2.6 2.6 0 0 0 5.2 0V12a9.2 9.2 0 1 0-3.6 7.3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5M12 3v12"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2-6.2 3.2L7 14.2 2 9.3l6.9-1z"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  chat: '<path d="M21 11.5a8.4 8.4 0 0 1-8.4 8.4 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.8a8.4 8.4 0 0 1-.9-3.8A8.4 8.4 0 0 1 12.4 3h.4a8.4 8.4 0 0 1 8.2 8.2z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>',
  userPlus: '<circle cx="9" cy="8" r="3.5"/><path d="M2.8 20c0-3.5 2.8-5.4 6.2-5.4s6.2 1.9 6.2 5.4"/><path d="M19 8v7M15.5 11.5h7"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 7.5 19l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H3a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.7 7.5l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1.3z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  fire: '<path d="M12 2s4 4 4 8a4 4 0 0 1-8 0c0-1 .5-2 1-2.5C8 10 6 12 6 15a6 6 0 0 0 12 0c0-6-6-8-6-13z"/>',
  layers: '<path d="m12 2 9 5-9 5-9-5 9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
  sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.8 2.8M14.9 14.9l2.8 2.8M17.7 6.3l-2.8 2.8M9.1 14.9l-2.8 2.8"/>',

  /* ---- 状态与操作 ---- */
  pin: '<path d="M9 3h6l-.8 5.6 2.8 2.9V14H7v-2.5l2.8-2.9z"/><path d="M12 14v7"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="9.5" rx="2.2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 6.2A9.9 9.9 0 0 1 12 6c6.5 0 10 6 10 6a17.4 17.4 0 0 1-3.3 3.9M6.4 6.7C4 8.3 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 4.5-1.1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  award: '<circle cx="12" cy="9" r="5.5"/><path d="M8.6 13.8 7.2 21l4.8-2.4L16.8 21l-1.4-7.2"/>',
  reply: '<path d="M9 7 4 12l5 5"/><path d="M4 12h10a5 5 0 0 1 5 5v2"/>',
  quote: '<path d="M9.5 7H6.8A2.3 2.3 0 0 0 4.5 9.3v1.9a2.3 2.3 0 0 0 2.3 2.3h2.7v-1.2a2.8 2.8 0 0 0-2.8-2.8"/><path d="M19.5 7h-2.7a2.3 2.3 0 0 0-2.3 2.3v1.9a2.3 2.3 0 0 0 2.3 2.3h2.7v-1.2a2.8 2.8 0 0 0-2.8-2.8"/>',
  edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M14.5 6.5l3 3"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2V7"/><path d="M6.5 7l.9 11.4a2 2 0 0 0 2 1.6h5.2a2 2 0 0 0 2-1.6L17.5 7"/>',
  link: '<path d="M10.5 13.5a4.5 4.5 0 0 0 6.4.4l2.4-2.4a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2"/><path d="M13.5 10.5a4.5 4.5 0 0 0-6.4-.4l-2.4 2.4a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.2"/><path d="M5.5 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v.5"/>',
  trend: '<path d="M3 17l6-6 4 4 7-7"/><path d="M15 8h5v5"/>',
  grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  users: '<circle cx="9" cy="8" r="3.4"/><path d="M2.8 20c0-3.5 2.8-5.4 6.2-5.4s6.2 1.9 6.2 5.4"/><path d="M16.2 4.8a3.4 3.4 0 0 1 0 6.4M21.2 20c0-2.9-1.8-4.7-4.4-5.2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16.5v-5M12 7.8h.01"/>',
  alert: '<path d="M12 4.5 3 19.5h18z"/><path d="M12 10v4M12 17h.01"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.7.4-1.2 1-1.2 1.8M12 17h.01"/>',
  megaphone: '<path d="M4 10.2v3.6a1.2 1.2 0 0 0 1.2 1.2H7l4.5 3.8V5.2L7 9H5.2A1.2 1.2 0 0 0 4 10.2z"/><path d="M15 9.2a4 4 0 0 1 0 5.6M17.8 6.6a7.6 7.6 0 0 1 0 10.8"/>',
  server: '<rect x="3" y="4" width="18" height="6.5" rx="2"/><rect x="3" y="13.5" width="18" height="6.5" rx="2"/><path d="M7 7.2h.01M7 16.8h.01"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.2 0 2-.8 2-1.8 0-.5-.2-.9-.6-1.3-.3-.4-.4-.8-.4-1.2 0-1 .8-1.7 1.8-1.7h1.7A4.5 4.5 0 0 0 21 10.5C21 6.4 17 3 12 3z"/><circle cx="8.2" cy="9.2" r=".9"/><circle cx="12" cy="7.4" r=".9"/><circle cx="15.6" cy="9.4" r=".9"/>',
  bold: '<path d="M7 5h5.8a3.4 3.4 0 0 1 0 6.8H7z"/><path d="M7 11.8h6.6a3.6 3.6 0 0 1 0 7.2H7z"/>',
  code: '<path d="M9 7 4 12l5 5M15 7l5 5-5 5"/>',
  list: '<path d="M8.5 6.5H21M8.5 12H21M8.5 17.5H21M3.5 6.5h.01M3.5 12h.01M3.5 17.5h.01"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  pen: '<path d="M4 20h4L19.2 8.8a2.6 2.6 0 0 0-3.7-3.7L4.3 16.3z"/><path d="M14.6 6.4l3.7 3.7"/>',
  bookmark: '<path d="M6.5 4h11a1 1 0 0 1 1 1v15.5l-6.5-4-6.5 4V5a1 1 0 0 1 1-1z"/>',

  /* ---- 分类封面 ---- */
  book: '<path d="M5 4.6A1.6 1.6 0 0 1 6.6 3H18a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19"/><path d="M9 7.5h6"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M8.2 5v14M15.8 5v14"/><path d="M3 9.6h5.2M3 14.4h5.2M15.8 9.6H21M15.8 14.4H21"/>',
  cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5"/><path d="M12 12v9"/>',
  sheet: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9.2h18M9.4 9.2V20"/>',
  pad: '<path d="M7.5 8h9a4 4 0 0 1 4 4v2.2a2.8 2.8 0 0 1-5 1.7L14 14.4h-4l-1.5 1.5a2.8 2.8 0 0 1-5-1.7V12a4 4 0 0 1 4-4z"/><path d="M8 11v2.4M6.8 12.2h2.4"/><circle cx="15.6" cy="11.4" r=".7"/><circle cx="17.2" cy="13" r=".7"/>',

  /* ---- 空状态 / 提示 / 通知 ---- */
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8z"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  inbox: '<path d="M4 13h4l2 3h4l2-3h4"/><path d="M4 13V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7l-2 5H6z"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  gift: '<rect x="3" y="9" width="18" height="11" rx="2"/><path d="M3 13h18M12 9v11"/><path d="M12 9S9.5 4.5 7 5.3C5.2 5.9 6.1 9 12 9zM12 9s2.5-4.5 5-3.7c1.8.6.9 3.7-5 3.7z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.4 4 5.5 4 9s-1.4 6.6-4 9c-2.6-2.4-4-5.5-4-9s1.4-6.6 4-9z"/>',
  lockOpen: '<rect x="4.5" y="10.5" width="15" height="9.5" rx="2.2"/><path d="M8 10.5V8a4 4 0 0 1 7.8-1.2"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m4 17 5-5 4 4 2-2 5 5"/>',
  write: '<path d="M12 20h8"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/>',
  envelope: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>',
};

/* ---------------- 图片图标（GTA 系列彩色 Logo） ----------------
   这八个是彩色位图标识，和上面的线性 SVG 图标体系不同：
   · 保留原图配色，不用 currentColor 描边；
   · 与线性图标共用同一个「标识字符串」，因此能直接存进分类/板块的 icon 字段；
   · 需要通过站点根目录访问，故用相对根路径 /assets/icons/。 */
const BITMAP_ICONS = {
  'gta-iii': { file: 'gta-iii.png', label: 'GTA III' },
  'gta-iv':  { file: 'gta-iv.png',  label: 'GTA IV' },
  'gta-sa':  { file: 'gta-sa.png',  label: '圣安地列斯' },
  'gta-v':   { file: 'gta-v.png',   label: 'GTA V' },
  'gta-vi':  { file: 'gta-vi.png',  label: 'GTA VI' },
  'gta-vc':  { file: 'gta-vc.png',  label: '罪恶都市' },
  'gta-vcs': { file: 'gta-vcs.png', label: '罪恶都市传奇' },
  'gta-lcs': { file: 'gta-lcs.png', label: '自由城故事' },
};

/** 是否为图片图标（供图标选择器、分类/板块渲染共用） */
export function isBitmapIcon(name) {
  return Object.prototype.hasOwnProperty.call(BITMAP_ICONS, String(name || ''));
}
export function bitmapIconLabel(name) {
  return BITMAP_ICONS[name]?.label || String(name || '');
}
function bitmapIconHtml(name, size) {
  const meta = BITMAP_ICONS[name];
  if (!meta) return '';
  return `<img class="ui-bitmap-icon" src="assets/icons/${meta.file}" alt="${escapeHtml(meta.label)}" width="${size}" height="${size}" style="width:${size}px;height:${size}px;object-fit:contain;vertical-align:middle">`;
}

/* ---------------- 自定义图标（后台「图标库」维护） ----------------
   后台可以加三种图标：SVG 线条、上传图片、单个 Emoji。
   它们和内置图标共用同一个标识字符串，因此分类 / 板块 / 图标选择器
   只要先拿到清单，就能像用内置图标一样用它们。
   这里用顶层 await：ui.js 是所有页面模块的依赖，等清单就绪再渲染，
   避免首屏先画默认图标、稍后又跳一下。 */
const CUSTOM_ICON_CACHE = 'nebula.icons';
const CUSTOM_ICON_TTL = 120 * 1000;
let customIcons = {};
let customIconList = [];

function applyCustomIcons(list) {
  const map = {};
  const arr = [];
  (Array.isArray(list) ? list : []).forEach((it) => {
    const name = String(it?.name || '').trim();
    if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) return;
    const kind = ['svg', 'image', 'emoji'].includes(it.kind) ? it.kind : 'svg';
    if (kind === 'image' && !it.url) return;
    if (kind === 'svg' && !it.svg) return;
    if (kind === 'emoji' && !it.text) return;
    const item = {
      name,
      label: String(it.label || name),
      keywords: String(it.keywords || ''),
      kind,
      svg: it.svg || '',
      url: it.url || '',
      text: it.text || '',
    };
    map[name] = item;
    arr.push(item);
  });
  customIcons = map;
  customIconList = arr;
}

async function loadCustomIcons() {
  // 会话内缓存两分钟：翻页不再重复等接口，站长改完图标刷新即可看到
  try {
    const cached = JSON.parse(sessionStorage.getItem(CUSTOM_ICON_CACHE) || 'null');
    if (cached && Array.isArray(cached.list) && Date.now() - Number(cached.ts || 0) < CUSTOM_ICON_TTL) {
      applyCustomIcons(cached.list);
      return;
    }
  } catch (_) { /* 缓存坏了就当没有 */ }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2000);
    const res = await fetch('api.php?p=site/icons', { credentials: 'same-origin', signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return;
    const data = await res.json();
    const list = Array.isArray(data?.icons) ? data.icons : [];
    applyCustomIcons(list);
    try { sessionStorage.setItem(CUSTOM_ICON_CACHE, JSON.stringify({ ts: Date.now(), list })); } catch (_) {}
  } catch (_) { /* 接口不可用时静默降级：只用内置图标 */ }
}

await loadCustomIcons();

/* ---------------- 卡片背景包 ----------------
   和自定义图标同一套路：会话内缓存两分钟，取不到就静默降级成「无背景」。
   分类 / 板块只存一个 id，页面用 backgroundById() 换成完整参数。 */
const BG_CACHE = 'nebula.backgrounds';
const BG_TTL = 120 * 1000;
let bgList = [];
let bgMap = new Map();

function num(v, d) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function applyBackgrounds(list) {
  const arr = [];
  const map = new Map();
  (Array.isArray(list) ? list : []).forEach((it) => {
    const id = String(it?.id || '').trim();
    if (!id || !it.bg) return;
    const item = {
      id,
      label: String(it.label || id),
      game: String(it.game || ''),
      desc: String(it.desc || ''),
      accent: /^#[0-9a-f]{6}$/i.test(String(it.accent || '')) ? it.accent : '#7c5cff',
      ratio: num(it.ratio, 1.7778),
      bg: String(it.bg),
      bg640: String(it.bg640 || it.bg),
      thumb: String(it.thumb || it.bg),
      cut: String(it.cut || ''),
      cut560: String(it.cut560 || it.cut || ''),
      left: num(it.left, 50),
      top: num(it.top, 0),
      height: num(it.height, 100),
      origin: String(it.origin || '50% 60%'),
      stageTop: num(it.stageTop, 0),
      tone: /^#[0-9a-f]{6}$/i.test(String(it.tone || '')) ? it.tone : '#0d0f14',
    };
    arr.push(item);
    map.set(id, item);
  });
  bgList = arr;
  bgMap = map;
}

async function loadBackgrounds() {
  try {
    const cached = JSON.parse(sessionStorage.getItem(BG_CACHE) || 'null');
    if (cached && Array.isArray(cached.list) && Date.now() - Number(cached.ts || 0) < BG_TTL) {
      applyBackgrounds(cached.list);
      return;
    }
  } catch (_) { /* 缓存坏了就当没有 */ }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2000);
    const res = await fetch('api.php?p=site/backgrounds', { credentials: 'same-origin', signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return;
    const data = await res.json();
    const list = Array.isArray(data?.items) ? data.items : [];
    applyBackgrounds(list);
    try { sessionStorage.setItem(BG_CACHE, JSON.stringify({ ts: Date.now(), list })); } catch (_) {}
  } catch (_) { /* 接口不可用时静默降级：卡片不带背景 */ }
}

await loadBackgrounds();

/** 全部可用背景包（分类 / 板块选择器用） */
export function backgroundList() { return bgList.slice(); }
/** 按 id 取背景包；没有就返回 null，调用方回退到默认卡片 */
export function backgroundById(id) { return bgMap.get(String(id || '')) || null; }
/** 解析「背景包列表」字段：历史单值 c3 与新的多值 c1,c2,c3 都支持，按出现顺序去重。
 *  找不到的 id 直接忽略；全部无效返回空数组，调用方回退到默认卡片。 */
export function backgroundsByIds(raw) {
  const s = String(raw || '').trim();
  if (!s) return [];
  const seen = new Set();
  const out = [];
  for (const part of s.split(',')) {
    const id = String(part || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const p = bgMap.get(id);
    if (p) out.push(p);
  }
  return out;
}
/** 后台改完背景包后清掉缓存重新拉一次 */
export async function refreshBackgrounds() {
  try { sessionStorage.removeItem(BG_CACHE); } catch (_) {}
  await loadBackgrounds();
}

/** 背景包选择器（多选）：缩略图网格 + 隐藏输入框（逗号分隔的多个 id）。
 *  不勾选=默认卡片；勾选多个=前台 2~3 秒随机轮播。兼容历史单值。 */
export function bgPickerField(name, value = '') {
  const ids = backgroundsByIds(value).map((p) => p.id);
  const chosen = ids.map((id) => bgMap.get(id)).filter(Boolean);
  const first = chosen[0] || null;
  const summary = chosen.length === 0
    ? '不使用背景包'
    : chosen.length === 1
      ? escapeHtml(chosen[0].label)
      : `已选 ${chosen.length} 个 · 随机轮播`;
  return `
    <div class="bg-picker" data-bg-picker data-multi="1">
      <div class="bg-picker-head">
        <span class="bg-picker-prev" data-bg-preview>${first
          ? `<img src="${escapeHtml(first.thumb)}" alt="">`
          : '<span class="bg-picker-none">默认</span>'}</span>
        <span class="bg-picker-cur">
          <b data-bg-label>${summary}</b>
          <i data-bg-code>${ids.length ? escapeHtml(ids.join(',')) : '默认卡片'}</i>
        </span>
      </div>
      <div class="bg-picker-hint" style="font-size:11px;color:var(--text-3);margin:6px 0 2px">可多选，勾选多个后前台每 2~3 秒随机切换</div>
      <div class="bg-picker-grid" data-bg-grid>
        <button type="button" class="bg-opt${chosen.length === 0 ? ' is-active' : ''}" data-value="">
          <span class="bg-opt-ph bg-opt-default"></span><span class="bg-opt-t">默认</span>
        </button>
        ${bgList.map((p) => `
        <button type="button" class="bg-opt${ids.includes(p.id) ? ' is-active' : ''}" data-value="${escapeHtml(p.id)}" title="${escapeHtml(p.label)}">
          <span class="bg-opt-ph" style="background-image:url('${escapeHtml(p.thumb)}')"></span>
          <span class="bg-opt-t">${escapeHtml(p.label)}</span>
        </button>`).join('')}
      </div>
      <input type="hidden" data-f="${escapeHtml(name)}" value="${escapeHtml(ids.join(','))}">
    </div>`;
}

/** 背景包网格：多选点选写回隐藏输入框（逗号分隔），并更新抬头预览 */
export function mountBgPicker(root) {
  root.querySelectorAll('[data-bg-picker]').forEach((box) => {
    const hidden = box.querySelector('input[type="hidden"][data-f]');
    const grid = box.querySelector('[data-bg-grid]');
    const prev = box.querySelector('[data-bg-preview]');
    const label = box.querySelector('[data-bg-label]');
    const code = box.querySelector('[data-bg-code]');
    if (!hidden || !grid) return;

    const paint = () => {
      const ids = hidden.value.split(',').map((s) => String(s || '').trim()).filter(Boolean);
      const chosen = ids.map((id) => bgMap.get(id)).filter(Boolean);
      const first = chosen[0] || null;
      if (first) prev.innerHTML = `<img src="${escapeHtml(first.thumb)}" alt="">`;
      else prev.innerHTML = '<span class="bg-picker-none">默认</span>';
      label.textContent = chosen.length === 0 ? '不使用背景包'
        : chosen.length === 1 ? chosen[0].label : `已选 ${chosen.length} 个 · 随机轮播`;
      code.textContent = ids.length ? ids.join(',') : '默认卡片';
      grid.querySelectorAll('.bg-opt').forEach((b) => {
        const v = b.dataset.value || '';
        b.classList.toggle('is-active', v === '' ? ids.length === 0 : ids.includes(v));
      });
    };
    grid.addEventListener('click', (e) => {
      const btn = e.target.closest('.bg-opt');
      if (!btn) return;
      const id = btn.dataset.value || '';
      let ids = hidden.value.split(',').map((s) => String(s || '').trim()).filter(Boolean);
      if (id === '') {
        ids = [];
      } else {
        // 多选：点过的取消，没点过的追加；「默认」与多选互斥由清空处理
        ids = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
      }
      hidden.value = ids.join(',');
      paint();
    });
    paint();
  });
}

export function isCustomIcon(name) {
  return Object.prototype.hasOwnProperty.call(customIcons, String(name || ''));
}
export function customIconLabel(name) {
  return customIcons[name]?.label || String(name || '');
}
/** 当前可用的自定义图标清单（图标选择器 / 后台图标库用） */
export function customIconsList() { return customIconList.slice(); }

/** 内置图标清单：标识 + 中文名 + 是否位图，后台图标库页面展示用 */
export function builtinIcons() {
  return ICON_CHOICES.map(([name, label]) => ({
    name,
    label,
    kind: isBitmapIcon(name) ? 'bitmap' : 'svg',
  }));
}

/** 后台改完图标后清掉缓存重新拉一次 */
export async function refreshIcons() {
  try { sessionStorage.removeItem(CUSTOM_ICON_CACHE); } catch (_) {}
  await loadCustomIcons();
}

function customIconHtml(name, size) {
  const it = customIcons[name];
  if (!it) return '';
  if (it.kind === 'image') {
    return `<img class="ui-bitmap-icon" src="${escapeHtml(it.url)}" alt="${escapeHtml(it.label)}" width="${size}" height="${size}" style="width:${size}px;height:${size}px;object-fit:contain;vertical-align:middle">`;
  }
  if (it.kind === 'emoji') {
    return `<span class="ui-emoji-icon" style="font-size:${Math.max(12, Math.round(size * 0.92))}px;line-height:1">${escapeHtml(it.text)}</span>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${it.svg}</svg>`;
}

export const defaultIcon = (name, size = 18) => {
  if (isCustomIcon(name)) return customIconHtml(name, size);
  if (isBitmapIcon(name)) return bitmapIconHtml(name, size);
  const p = ICON_PATHS[name] || '';
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
};

/* ---------------- 主题接口 ----------------
   主题可以通过 setIcon / setRenderer 替换这些渲染结果，
   所有页面无需改动，因为页面拿到的是这里导出的包装函数。 */
const RENDERERS = { resCard: null, featCard: null, catIcon: null, brandMark: null, boardIcon: null };
let iconImpl = defaultIcon;
let siteAssets = {};

/** 站点素材（站长在后台「外观」里上传的 Logo / 大图 / 背景 / 图标） */
export function setSiteAssets(a) { siteAssets = a && typeof a === 'object' ? a : {}; }
export function getAssets() { return siteAssets; }

export function setIcon(fn) { iconImpl = typeof fn === 'function' ? fn : defaultIcon; }
export function setRenderer(name, fn) {
  if (!(name in RENDERERS)) return;
  RENDERERS[name] = typeof fn === 'function' ? fn : null;
}
export function hasRenderer(name) { return !!RENDERERS[name]; }

export function icon(name, size = 18) { return iconImpl(name, size); }

/** 品牌标记（导航与页脚共用），主题可替换成自己的图形 */
export const defaultBrandMark = `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><ellipse cx="12" cy="12" rx="10" ry="4.4" transform="rotate(-28 12 12)"/></svg>`;
export function brandMark() {
  // 站长上传的 Logo 优先级最高：换主题也应该保留自己的品牌
  if (siteAssets.logo && siteAssets.logo.url) {
    return `<img class="brand-img" src="${siteAssets.logo.url}" alt="">`;
  }
  return RENDERERS.brandMark ? RENDERERS.brandMark() : defaultBrandMark;
}

/* ---------------- 站内自带的品牌图 ----------------
   仓库根目录的 gta-logo.png 是本站 Logo（后台与分享卡片已在用），
   但前台导航此前只显示主题内置图形。这里在不改后端、不依赖上传的前提下
   把它补到导航与页脚；文件不存在时静默回退，不出现碎图。 */
let fileLogoOk = null;
function swapBrandMarks() {
  document.querySelectorAll('.brand-mark').forEach((el) => {
    if (!el.querySelector('img')) el.innerHTML = '<img class="brand-img" src="gta-logo.png" alt="">';
  });
}
export function applyFileLogo() {
  if (siteAssets.logo && siteAssets.logo.url) return;   // 后台上传的优先
  if (fileLogoOk !== null) { if (fileLogoOk) swapBrandMarks(); return; }
  const probe = new Image();
  probe.onload = () => { fileLogoOk = true; swapBrandMarks(); };
  probe.onerror = () => { fileLogoOk = false; };
  probe.src = 'gta-logo.png';
}

/** 分类图标：默认按 slug / emoji 映射到同一套线性图标，认不出时回退到数据库里的 emoji */
const CAT_ICON_BY_SLUG = {
  'ui-kits': 'palette',
  'dev-tools': 'code',
  ebooks: 'book',
  media: 'film',
  'models-3d': 'cube',
  'ai-assets': 'sparkle',
  office: 'sheet',
  games: 'pad',
};
const CAT_ICON_BY_EMOJI = {
  '🎨': 'palette', '💻': 'code', '📚': 'book', '🎬': 'film', '🧊': 'cube',
  '🤖': 'sparkle', '📊': 'sheet', '🎮': 'pad', '📦': 'layers', '🎵': 'film',
};
export function catIcon(emoji, cat) {
  const raw = String(emoji || '').trim();
  // 位图 / 自定义图标优先：主题Renderer 也不接管它们，保证站长自己选的图标一定能显示
  if (isBitmapIcon(raw) || isCustomIcon(raw)) return icon(raw, 20);
  if (RENDERERS.catIcon) return RENDERERS.catIcon(cat || {});
  // 兼容数据库里直接存内置图标名（如 palette / code）的旧数据：没有 slug 时也能渲染成线性图标
  const name = CAT_ICON_BY_SLUG[cat?.slug] || CAT_ICON_BY_EMOJI[raw] || (ICON_PATHS[raw] ? raw : '');
  return name ? icon(name, 20) : escapeHtml(emoji || '');
}

/* ---------------- 板块图标 ----------------
   板块在数据库里存的也是 emoji，和线性图标混用会破坏统一感，
   这里统一映射成同一套线条图标；主题可用 setRenderer('boardIcon') 覆盖。 */
const BOARD_ICON_BY_SLUG = {
  general: 'chat',
  frontend: 'code',
  backend: 'server',
  design: 'palette',
  request: 'help',
  notice: 'megaphone',
  showcase: 'sparkle',
  feedback: 'edit',
};
const BOARD_ICON_BY_EMOJI = {
  '💬': 'chat', '⚛️': 'code', '🛠️': 'server', '🔧': 'server', '🎨': 'palette',
  '🙏': 'help', '❓': 'help', '📣': 'megaphone', '📢': 'megaphone', '🚀': 'sparkle',
  // 资源分类里历史遗留的 emoji 图标，转成同一套线性图标，进图标选择器时能正确显示选中态
  '📦': 'layers', '💻': 'code', '📚': 'book', '🎬': 'film', '🧊': 'cube',
  '🤖': 'sparkle', '📊': 'sheet', '🎮': 'pad', '🖼️': 'image', '🖼': 'image',
};
export function boardIcon(board, size = 18) {
  const b = board || {};
  const raw = String(b.icon || '').trim();
  // 位图与自定义图标优先，且不被主题 Renderer 接管
  if (isBitmapIcon(raw) || isCustomIcon(raw)) return icon(raw, size);
  if (RENDERERS.boardIcon) return RENDERERS.boardIcon(b, size);
  // 后台图标选择器保存的是图标标识（如 chat），老数据可能是 emoji
  const picked = raw ? (isKnownIcon(raw) ? raw : BOARD_ICON_BY_EMOJI[raw]) : '';
  const name = picked || BOARD_ICON_BY_SLUG[b.slug] || 'grid';
  return icon(name, size);
}

/* ---------------- 状态徽章 ----------------
   只用真实字段推导，不编造业务状态：
   置顶 / 精华 / 锁定 / 隐藏来自接口字段；
   「热」= 浏览或回复达到阈值，「新」= 24 小时内发布。 */
const BADGE_DEFS = {
  pinned: { icon: 'pin', text: '置顶', cls: 'pin' },
  digest: { icon: 'award', text: '精华', cls: 'digest' },
  locked: { icon: 'lock', text: '已关闭评论', cls: 'locked' },
  hidden: { icon: 'eyeOff', text: '已隐藏', cls: 'hidden' },
  hot: { icon: 'fire', text: '热门', cls: 'hot' },
  fresh: { icon: null, text: '新', cls: 'fresh' },
  op: { icon: null, text: '楼主', cls: 'op' },
};

export function badge(kind, text) {
  const d = BADGE_DEFS[kind];
  if (!d) return '';
  const ico = d.icon ? icon(d.icon, 11) : '';
  return `<span class="rf-badge rf-badge-${d.cls}">${ico}${escapeHtml(text || d.text)}</span>`;
}

const tsOf = (v) => {
  const t = new Date(String(v || '').replace(' ', 'T')).getTime();
  return Number.isFinite(t) ? t : 0;
};

export function isHot(t) {
  return (Number(t?.views) || 0) >= 1000 || (Number(t?.replies) || 0) >= 10;
}
export function isFresh(t) {
  const ts = tsOf(t?.createdAt || t?.at);
  return !!ts && Date.now() - ts < 24 * 3600 * 1000;
}

/** 主题的状态徽章组：置顶 > 精华 > 锁定 > 隐藏 > 热门 > 新 */
export function topicBadges(t, { max = 3 } = {}) {
  const list = [];
  if (t?.pinned) list.push('pinned');
  if (t?.digest) list.push('digest');
  if (t?.locked) list.push('locked');
  if (t?.status && t.status !== 'published') list.push('hidden');
  if (isHot(t)) list.push('hot');
  if (isFresh(t)) list.push('fresh');
  return list.slice(0, max).map((k) => badge(k)).join('');
}

/* ---------------- 头像 / 等级 ---------------- */
const GRADS = [
  ['#7c5cff', '#22d3ee'], ['#f472b6', '#fb923c'], ['#34d399', '#22d3ee'],
  ['#fbbf24', '#f472b6'], ['#60a5fa', '#a78bfa'], ['#fb7185', '#fbbf24'],
];
function gradOf(name) {
  let h = 0;
  for (let i = 0; i < String(name || '').length; i++) h = (h * 31 + name.charCodeAt(i)) % 997;
  return GRADS[h % GRADS.length];
}
export function avatarUrl(u) {
  if (!u?.avatar) return '';
  return u.avatar.startsWith('http') ? u.avatar : 'uploads/' + u.avatar;
}
export function avatarHtml(u, cls = '') {
  if (!u) return `<span class="avatar ${cls}">?</span>`;
  const url = avatarUrl(u);
  const name = escapeHtml(u.username || '?');
  if (url) return `<span class="avatar ${cls}"><img src="${url}" alt="${name}" loading="lazy"></span>`;
  const [a, b] = gradOf(u.username);
  const initial = String(u.username || '?').slice(0, 1).toUpperCase();
  return `<span class="avatar ${cls}" style="--av-a:${a};--av-b:${b}">${initial}</span>`;
}

/** 可点击的用户头像：默认输出真链接；asSpan 用于嵌套在卡片/按钮内部的场景（由全局代理拦截跳转） */
export function userAvatarLink(u, cls = '', { asSpan = false } = {}) {
  if (!u || !u.username) return avatarHtml(u, cls);
  const name = String(u.username);
  const label = escapeHtml(`查看 ${name} 的主页`);
  const inner = avatarHtml(u, cls);
  if (asSpan) {
    return `<span class="avatar-link" data-user-link="${escapeHtml(name)}" role="link" tabindex="0" title="${label}" aria-label="${label}">${inner}</span>`;
  }
  return `<a class="avatar-link" href="user.html?u=${encodeURIComponent(name)}" title="${label}" aria-label="${label}">${inner}</a>`;
}

/** 可点击的组织头像（组织作者的头像跳组织主页） */
export function orgAvatarLink(org, cls = '', { asSpan = false } = {}) {
  if (!org || !org.slug) return orgAvatarHtml(org, cls);
  const name = String(org.name || org.slug);
  const label = escapeHtml(`查看 ${name} 的主页`);
  const inner = orgAvatarHtml(org, cls);
  if (asSpan) {
    return `<span class="avatar-link avatar-link-org" data-org-link="${escapeHtml(org.slug)}" role="link" tabindex="0" title="${label}" aria-label="${label}">${inner}</span>`;
  }
  return `<a class="avatar-link avatar-link-org" href="org.html?o=${encodeURIComponent(org.slug)}" title="${label}" aria-label="${label}">${inner}</a>`;
}

// 嵌套在资源卡片 <a> / 消息行 <button> 里的头像用 span[data-*] 标记，捕获阶段拦截并跳转，避免外层点击抢走
if (typeof document !== 'undefined' && !window.__avatarLinkProxy) {
  window.__avatarLinkProxy = true;
  const urlOf = (el) => {
    if (el.dataset.userLink) return 'user.html?u=' + encodeURIComponent(el.dataset.userLink);
    if (el.dataset.orgLink) return 'org.html?o=' + encodeURIComponent(el.dataset.orgLink);
    return '';
  };
  document.addEventListener('click', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('[data-user-link], [data-org-link]') : null;
    if (!el) return;
    const url = urlOf(el);
    if (!url) return;
    e.preventDefault();
    e.stopPropagation();
    location.href = url;
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target && e.target.closest ? e.target.closest('[data-user-link], [data-org-link]') : null;
    if (!el || e.target !== el) return;
    const url = urlOf(el);
    if (!url) return;
    e.preventDefault();
    e.stopPropagation();
    location.href = url;
  });
}

/* ---------------- 组织 ---------------- */

/** 组织头像：沿用个人头像的渲染（首字 + 渐变色），有图就用图 */
export function orgAvatarHtml(org, cls = '') {
  if (!org) return '';
  return avatarHtml({ username: org.name || '?', avatar: org.avatar }, cls);
}

/** 组织头图地址：支持 http(s) 外链与本站 uploads 相对路径 */
export function orgCoverUrl(cover) {
  const s = String(cover || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return 'uploads/' + s.split('/').map(encodeURIComponent).join('/');
}

/** 组织头图裁切位置：top / center / bottom，异常值回退居中 */
export function orgCoverPos(pos) {
  return ['top', 'center', 'bottom'].includes(pos) ? pos : 'center';
}

/**
 * 署名行：有组织时以组织为主，个人身份以小字保留（责任可追溯）；
 * 没有组织时仍是原来的个人署名。
 */
export function bylineHtml(author, org, { compact = false } = {}) {
  if (org) {
    return `<span class="byline byline-org">${orgAvatarLink(org, compact ? 'sm' : 'sm', { asSpan: true })}`
      + `<b>${escapeHtml(org.name)}</b></span>`
      + `<span class="byline-sub" title="实际发布者">由 @${escapeHtml(author?.username || '成员')} 发布</span>`;
  }
  return `<span class="byline">${userAvatarLink(author || {}, compact ? 'sm' : 'sm', { asSpan: true })}`
    + `<span>${escapeHtml(author?.username || '匿名')}</span></span>`;
}

export function levelBadge(user, overrideLv) {
  const lv = levelOf(user, overrideLv);
  return `<span class="tag" style="color:${lv.color};border-color:${lv.color}33;background:${lv.color}14">Lv${lv.lv} ${lv.name}</span>`;
}

export function stars(rating, size = 12) {
  const r = Math.round(Number(rating) * 2) / 2 || 0;
  let h = '';
  for (let i = 1; i <= 5; i++) {
    const on = r >= i;
    const half = !on && r >= i - 0.5;
    h += `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${on || half ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.4"><path d="m12 2.6 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3-5.8 3 1.1-6.5L2.6 9.4l6.5-.9z"/></svg>`;
  }
  return `<span class="stars" style="color:#fbbf24;display:inline-flex;gap:1px">${h}</span>`;
}

/* ---------------- 站点信息 ---------------- */
let siteMetaCache = null;
export async function getSiteMeta() {
  if (siteMetaCache) return siteMetaCache;
  try {
    siteMetaCache = await api('/api/site/meta');
  } catch (e) {
    // 503：可能是未安装，也可能是维护中，按后端标记分流
    if (e && e.status === 503) {
      if (e.data && e.data.maintenance) {
        location.replace('maintenance.html');
      } else {
        location.replace('install.php');
      }
      return { name: 'GTAmod中文组', slogan: '', description: '' };
    }
    siteMetaCache = { name: 'GTAmod中文组', slogan: '', description: '高质量资源下载与技术社区' };
  }
  return siteMetaCache;
}

/** 当前站点名（页面标题拼接用，默认 GTAmod中文组） */
export function siteName() {
  return (siteMetaCache && siteMetaCache.name) || 'GTAmod中文组';
}

/**
 * 运行时同步页面 SEO / 分享卡片 meta（与服务端 seo.php 注入保持一致）。
 * 用于详情页动态内容：JS 渲染后标题、描述、og:image、canonical 不再停留在静态兜底值。
 */
export function applyPageMeta({ title, description, image, type = 'article', url, noindex = false } = {}) {
  const setMeta = (attr, key, val) => {
    const v = String(val ?? '').trim();
    let el = document.head.querySelector(`meta[${attr}="${key}"]`);
    if (!v) {
      if (el) el.remove();
      return;
    }
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attr, key);
      document.head.appendChild(el);
    }
    el.setAttribute('content', v);
  };
  const shortDesc = description !== undefined ? String(description || '').replace(/\s+/g, ' ').trim().slice(0, 160) : undefined;

  if (title) document.title = title;
  if (title) {
    setMeta('property', 'og:title', title);
    setMeta('name', 'twitter:title', title);
  }
  if (shortDesc !== undefined) {
    setMeta('name', 'description', shortDesc);
    setMeta('property', 'og:description', shortDesc);
    setMeta('name', 'twitter:description', shortDesc);
  }
  setMeta('property', 'og:type', type);
  setMeta('property', 'og:site_name', siteName());
  if (url) {
    setMeta('property', 'og:url', url);
    let link = document.head.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'canonical');
      document.head.appendChild(link);
    }
    link.setAttribute('href', url);
  }
  if (image !== undefined) {
    setMeta('property', 'og:image', image || '');
    setMeta('name', 'twitter:image', image || '');
  }
  setMeta('name', 'twitter:card', image ? 'summary_large_image' : 'summary');
  setMeta('name', 'robots', noindex ? 'noindex,follow' : '');
}

/* ---------------- 主题引导 ---------------- */
/**
 * 不分导航布局的页面（后台、登录/注册）也调一次，
 * 保证主题、明暗与"防闪烁隐藏"都被正确解除。
 */
export async function bootTheme() {
  try {
    const meta = await getSiteMeta();
    setSiteAssets(meta && meta.assets);
    applyAssets();
    const t = await themeModule();
    await t.applyTheme(meta);
  } catch (e) { /* 主题失败不影响页面 */ console.warn('[theme]', e); }
  applyFileLogo();
  document.documentElement.setAttribute('data-ready', '1');
}

/** 应用 SEO：标题、描述、关键词、站长验证 */
function applySeo(meta) {
  if (!meta) return;
  const seo = meta.seo || {};
  const name = meta.name || '';

  // 首页用 SEO 标题；内页保留自身的页面名，只替换品牌
  const isHome = /(^|\/)(index\.html)?$/.test(location.pathname);
  if (isHome && seo.title) {
    document.title = meta.slogan ? `${seo.title} — ${meta.slogan}` : seo.title;
  } else if (name && name !== 'GTAmod中文组') {
    document.title = document.title.replace(/Nebula Hub|GTAmod中文组/g, name);
  }

  const setMeta = (attr, key, val) => {
    if (!val) return;
    let el = document.querySelector(`meta[${attr}="${key}"]`);
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attr, key);
      document.head.appendChild(el);
    }
    el.setAttribute('content', val);
  };
  setMeta('name', 'description', seo.description || meta.description);
  setMeta('name', 'keywords', seo.keywords);
  if (seo.verify) setMeta('name', 'google-site-verification', seo.verify);
}

/** 公告弹窗：按会话 / 每天 / 仅一次 控制频率 */
function maybeShowNotice(meta) {
  const n = meta && meta.notice;
  if (!n || !n.content) return;

  const stamp = String(n.content).length + '-' + String(n.content).slice(0, 24);
  const key = 'nb_notice_' + stamp;
  const today = new Date().toISOString().slice(0, 10);

  try {
    if (n.freq === 'once' && localStorage.getItem(key)) return;
    if (n.freq === 'day' && localStorage.getItem(key) === today) return;
    if (n.freq === 'session' && sessionStorage.getItem(key)) return;
    localStorage.setItem(key, n.freq === 'day' ? today : '1');
    sessionStorage.setItem(key, '1');
  } catch (_) { /* 隐私模式忽略 */ }

  setTimeout(() => {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal notice-modal" style="max-width:460px">
        <div class="modal-title">${escapeHtml(n.title || '站点公告')}</div>
        <div class="notice-body">${escapeHtml(n.content).replace(/\n/g, '<br>')}</div>
        <div class="modal-actions">
          <button class="btn btn-primary" data-ok>知道了</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.querySelector('[data-ok]').onclick = close;
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
  }, 600);
}

/** 把站长上传的 favicon / 页面背景应用到文档 */
export function applyAssets() {
  const fav = siteAssets.favicon;
  if (fav && fav.url) {
    let link = document.querySelector('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    // 页面已由服务端 favicon.php 直接输出当前图标时不再换 href，
    // 否则浏览器会对新地址再取一次图标，标签页又闪一下
    const href = link.getAttribute('href') || '';
    if (!/(^|\/)favicon\.php(?:[?#]|$)/.test(href)) {
      link.type = fav.ext === 'svg' ? 'image/svg+xml' : 'image/png';
      link.href = fav.url;
    }
  }

  const bg = siteAssets.background;
  if (bg && bg.url) {
    document.documentElement.style.setProperty('--site-bg-image', `url("${bg.url}")`);
  } else {
    document.documentElement.style.removeProperty('--site-bg-image');
  }
}

/* ---------------- 当前用户 ---------------- */
let meCache = null;
let mePromise = null;

/* 登录态提示：供页面首屏同步判断用（服务端会话 Cookie 是 HttpOnly，脚本读不到） */
const MEMBER_HINT = 'nebula.member';
function rememberMember(u) {
  try {
    if (u) localStorage.setItem(MEMBER_HINT, '1');
    else localStorage.removeItem(MEMBER_HINT);
  } catch (_) { /* 隐私模式下忽略 */ }
}

export async function getMe(force = false) {
  if (!force && meCache) return meCache;
  if (!force && mePromise) return mePromise;
  mePromise = api('/api/auth/me')
    .then((d) => { meCache = d.user; rememberMember(d.user); return meCache; })
    .catch(() => { meCache = null; return null; })
    .finally(() => { mePromise = null; });
  return mePromise;
}
export function setMe(u) { meCache = u; rememberMember(u); }
export function isStaff(u) { return !!u && (u.role === 'admin' || u.role === 'moderator'); }

export function requireLogin() {
  const next = encodeURIComponent(location.pathname + location.search);
  location.href = `/login.html?next=${next}`;
  return false;
}

/* ---------------- 布局 ---------------- */
const LINKS = [
  ['home', 'index.html', '首页'],
  ['resources', 'resources.html', '资源库'],
  ['orgs', 'orgs.html', '组织'],
  ['forum', 'forum.html', '论坛'],
  ['leaderboard', 'leaderboard.html', '排行榜'],
];

export async function initLayout(active = '') {
  const navHost = document.getElementById('site-nav');
  const [me, meta] = await Promise.all([getMe(), getSiteMeta()]);

  // 维护模式：非管理员直接去维护页（site/meta 是放行的，所以必须主动判断）
  if (meta && meta.maintenance && meta.maintenance.enabled && !isStaff(me)) {
    location.replace('maintenance.html');
    return me;
  }

  setSiteAssets(meta && meta.assets);
  applyAssets();
  try {
    const t = await themeModule();
    await t.applyTheme(meta);
  } catch (e) { console.warn('[theme] 应用失败，沿用默认样式', e); }

  const brandName = meta?.name || 'GTAmod中文组';
  const brandHTML = brandName === 'GTAmod中文组'
    ? 'GTAmod<span class="hl">中文组</span>'
    : escapeHtml(brandName);
  const siteDesc = meta?.description || '高质量资源与技术社区';
  if (brandName !== 'GTAmod中文组') {
    document.title = document.title.replace(/Nebula Hub|GTAmod中文组/g, brandName);
  }

  if (navHost) {
    navHost.innerHTML = `
      <header class="nav">
        <div class="nav-inner">
          <a class="brand" href="index.html">
            <span class="brand-mark">${brandMark()}</span>
            <span>${brandHTML}</span>
          </a>
          <nav class="nav-links" aria-label="主导航">
            ${LINKS.map(([k, href, label]) => `<a class="nav-link ${active === k ? 'active' : ''}" href="${href}">${label}</a>`).join('')}
          </nav>
          <form class="nav-search" id="nav-search" role="search" aria-label="全站搜索">
            ${icon('search', 15).replace('<svg', '<svg class="icon" aria-hidden="true"')}
            <input type="search" name="q" placeholder="搜索资源、帖子…" autocomplete="off" aria-label="搜索资源、帖子">
            <kbd aria-hidden="true">/</kbd>
          </form>
          <div class="nav-actions" id="nav-actions"></div>
          <button class="icon-btn menu-toggle" id="menu-toggle" aria-label="菜单" aria-expanded="false" aria-controls="mobile-nav">${icon('menu', 20)}</button>
        </div>
        <span class="nav-progress" aria-hidden="true"></span>
      </header>
      <div class="mobile-nav" id="mobile-nav" role="navigation" aria-label="移动端导航">
        ${LINKS.map(([k, href, label]) => `<a class="${active === k ? 'active' : ''}" href="${href}">${label}</a>`).join('')}
        <a href="creator.html?pane=publish-resource">发布资源</a>
        <div id="mobile-actions" style="margin-top:6px;display:flex;gap:8px"></div>
      </div>`;

    renderActions(me);

    // 顶栏玻璃随滚动加深，并驱动 2px 阅读进度（只绑定一次，导航重绘后仍生效）
    if (!window.__navGlassBound) {
      window.__navGlassBound = true;
      let navTick = false;
      const syncNavGlass = () => {
        navTick = false;
        const bar = document.querySelector('.nav');
        const doc = document.documentElement;
        const y = window.scrollY || doc.scrollTop || 0;
        doc.classList.toggle('nav-scrolled', y > 8);
        if (bar) {
          const max = doc.scrollHeight - window.innerHeight;
          bar.style.setProperty('--nav-progress', max > 0 ? Math.min(1, y / max).toFixed(4) : '0');
        }
      };
      const queueNavGlass = () => {
        if (navTick) return;
        navTick = true;
        requestAnimationFrame(syncNavGlass);
      };
      window.addEventListener('scroll', queueNavGlass, { passive: true });
      window.addEventListener('resize', queueNavGlass, { passive: true });
      queueNavGlass();
    }

    // 日间 / 夜间一键切换（动态加载，缺文件也不影响页面）
    import('./mode-toggle.js?v=63375fd8')
      .then((m) => m.initModeToggle([document.getElementById('nav-actions'), document.getElementById('mobile-actions')]))
      .catch(() => {});

    document.getElementById('nav-search')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = new FormData(e.target).get('q')?.toString().trim();
      if (q) location.href = `search.html?q=${encodeURIComponent(q)}`;
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
        e.preventDefault();
        // 游客首页顶部搜索已精简：/ 聚焦 Hero 主搜索框；会员首页 Hero 隐藏，仍聚焦顶部搜索框
        const heroInput = document.querySelector('#hero-search input');
        const heroVisible = heroInput && heroInput.getBoundingClientRect().width > 0;
        const target = heroVisible ? heroInput : document.getElementById('nav-search')?.querySelector('input');
        target?.focus();
      }
    });

    const mt = document.getElementById('menu-toggle');
    const mn = document.getElementById('mobile-nav');
    mt?.addEventListener('click', () => {
      const open = mn.classList.toggle('open');
      mt.setAttribute('aria-expanded', open ? 'true' : 'false');
      mt.setAttribute('aria-label', open ? '关闭菜单' : '菜单');
      mt.innerHTML = open ? icon('close', 20) : icon('menu', 20);
    });
  }

  const footHost = document.getElementById('site-footer');
  if (footHost) {
    footHost.innerHTML = `
      <footer class="footer">
        <div class="container">
          <div class="footer-grid">
            <div>
              <a class="brand" href="index.html" style="margin-bottom:12px">
                <span class="brand-mark">${brandMark()}</span>
                <span>${brandHTML}</span>
              </a>
              <p class="text-3" style="font-size:13px;max-width:280px;margin-top:10px">${escapeHtml(siteDesc)}</p>
            </div>
            <div>
              <div class="footer-title">资源</div>
              <a href="resources.html?sort=latest">最新发布</a>
              <a href="resources.html?sort=hot">热门资源</a>
              <a href="creator.html?pane=publish-resource">我要投稿</a>
            </div>
            <div>
              <div class="footer-title">社区</div>
              <a href="forum.html">全部板块</a>
              <a href="leaderboard.html">贡献榜</a>
              <a href="forum.html?board=notice">站务公告</a>
            </div>
            <div>
              <div class="footer-title">关于</div>
              <a href="forum.html?board=notice">社区规则</a>
              <a href="help.html">帮助中心</a>
            </div>
          </div>
          <div class="footer-bottom">
            <span>
              ${escapeHtml(meta?.copyright || ('© ' + new Date().getFullYear() + ' ' + brandName + ' · 保留所有权利'))}
              ${meta?.icp ? ` · <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener" class="footer-icp">${escapeHtml(meta.icp)}</a>` : ''}
              ${meta?.email ? ` · <a href="mailto:${escapeHtml(meta.email)}" class="footer-icp">${escapeHtml(meta.email)}</a>` : ''}
            </span>
            <span class="mono" style="font-size:12px">${escapeHtml(meta?.slogan || '')}</span>
          </div>
          ${meta?.footerHtml ? `<div class="footer-custom">${meta.footerHtml}</div>` : ''}
        </div>
      </footer>`;
  }

  applySeo(meta);
  maybeShowNotice(meta);

  applyFileLogo();
  observeReveal();
  document.documentElement.setAttribute('data-ready', '1');
  return me;
}

function renderActions(me) {
  const host = document.getElementById('nav-actions');
  const mobile = document.getElementById('mobile-actions');
  if (!me) {
    if (host) host.innerHTML = `
      <a class="btn btn-ghost btn-sm" href="login.html">登录</a>
      <a class="btn btn-primary btn-sm" href="register.html">注册</a>`;
    if (mobile) mobile.innerHTML = `<a class="btn btn-ghost btn-block" href="login.html">登录</a><a class="btn btn-primary btn-block" href="register.html">注册</a>`;
    return;
  }

  if (host) {
    host.innerHTML = `
      <a class="points-chip" href="user.html#points" title="我的积分">${icon('sparkle', 14)} <span id="nav-points">${fmtNum(me.points)}</span></a>
      <a class="icon-btn nav-bell" href="messages.html" title="消息中心" id="nav-bell" aria-label="消息中心"><span class="icon-btn-ico nav-bell-ico" aria-hidden="true">${icon('bell', 18)}<span class="dot hidden" id="nav-bell-dot"></span></span></a>
      <a class="icon-btn nav-dm" href="dm.html" title="私信" id="nav-dm" aria-label="私信"><span class="icon-btn-ico nav-dm-ico" aria-hidden="true">${icon('chat', 18)}<span class="dot hidden" id="nav-dm-dot"></span></span></a>
      <div class="user-menu">
        <button class="user-menu-btn" id="user-menu-btn" aria-haspopup="true" aria-expanded="false" aria-controls="user-dropdown">
          ${avatarHtml(me, 'sm')}
          <span style="font-size:13px;font-weight:600;max-width:90px;overflow:hidden;text-overflow:ellipsis">${escapeHtml(me.username)}</span>
          ${icon('down', 14)}
        </button>
        <div class="dropdown" id="user-dropdown">
          <div class="dropdown-head">
            <div style="font-weight:650">${escapeHtml(me.username)}</div>
            <div class="text-3" style="font-size:12px">${levelBadge(me)}</div>
          </div>
          <a class="dropdown-item" href="user.html">${icon('user', 16)} 个人中心</a>
          <a class="dropdown-item" href="creator.html">${icon('pen', 16)} 创作中心</a>
          <a class="dropdown-item" href="messages.html">${icon('bell', 16)} 消息中心</a>
          <a class="dropdown-item" href="dm.html">${icon('chat', 16)} 私信</a>
          <a class="dropdown-item" href="creator.html?pane=publish-resource">${icon('upload', 16)} 发布资源</a>
          <div class="dropdown-sep"></div>
          ${isStaff(me) ? `<a class="dropdown-item" href="admin.html">${icon('settings', 16)} 管理后台</a>` : ''}
          <button type="button" class="dropdown-item" id="logout-btn">${icon('logout', 16)} 退出登录</button>
        </div>
      </div>`;
    const btn = document.getElementById('user-menu-btn');
    const dd = document.getElementById('user-dropdown');
    btn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = dd.classList.toggle('open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('click', () => {
      dd?.classList.remove('open');
      btn?.setAttribute('aria-expanded', 'false');
    });
    dd?.addEventListener('click', (e) => e.stopPropagation());
    document.getElementById('logout-btn')?.addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
      rememberMember(null);
      location.href = 'index.html';
    });
  }
  if (mobile) {
    mobile.innerHTML = `<a class="btn btn-soft btn-block" href="user.html">${escapeHtml(me.username)} · 个人中心</a>
      <a class="btn btn-soft btn-block" href="creator.html">创作中心</a>
      ${isStaff(me) ? '<a class="btn btn-soft btn-block" href="admin.html">管理后台</a>' : ''}
      <button class="btn btn-ghost btn-block" id="m-logout">退出</button>`;
    document.getElementById('m-logout')?.addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
      rememberMember(null);
      location.href = 'index.html';
    });
  }

  // 未读红点：通知显示在铃铛、私信单独显示在私信图标，均由 setNavUnread / setNavDmUnread / refreshNavUnread 维护
  refreshNavUnread();
  watchNavUnread();
}

const NAV_UNREAD_POLL_MS = 15000;
let navUnreadSeq = 0;
let navUnreadTimer = null;
let navUnreadWatching = false;

/** 更新单个导航图标红点：count 为 0 时隐藏，>0 时显示并同步无障碍标签 */
function setNavDot(dotId, linkId, count, name, unit) {
  const n = Math.max(0, Number(count) || 0);
  const dot = document.getElementById(dotId);
  const link = document.getElementById(linkId);
  if (dot) {
    dot.classList.toggle('hidden', n <= 0);
    if (n > 0) dot.setAttribute('aria-label', `${n} 条未读${unit}`);
    else dot.removeAttribute('aria-label');
  }
  if (link) {
    const label = n > 0 ? `${name}（${n} 条未读${unit}）` : name;
    link.setAttribute('title', label);
    link.setAttribute('aria-label', label);
  }
  return n;
}

/** 通知红点（消息中心铃铛）：只统计系统通知等，不含私信 */
export function setNavUnread(count) {
  return setNavDot('nav-bell-dot', 'nav-bell', count, '消息中心', '通知');
}

/** 私信红点：独立显示在私信图标上（个人 + 管理中的组织私信未读） */
export function setNavDmUnread(count) {
  return setNavDot('nav-dm-dot', 'nav-dm', count, '私信', '');
}

/** 重新读取 auth/me：unread=系统通知未读，dmUnread=私信未读，分别更新两个图标；序号丢弃过期响应 */
export async function refreshNavUnread() {
  if (!document.getElementById('nav-bell-dot') && !document.getElementById('nav-dm-dot')) return null;
  const seq = ++navUnreadSeq;
  try {
    const d = await api('/api/auth/me');
    if (seq !== navUnreadSeq) return null;
    const unread = setNavUnread(d && d.unread);
    const dmUnread = setNavDmUnread(d && d.dmUnread);
    return { unread, dmUnread };
  } catch (e) {
    return null;
  }
}

/** 任意页面收到新通知/私信或别处标已读后，回前台 / 定时同步一次红点 */
function watchNavUnread() {
  if (navUnreadWatching) return;
  navUnreadWatching = true;
  navUnreadTimer = setInterval(() => {
    if (document.visibilityState === 'visible') refreshNavUnread();
  }, NAV_UNREAD_POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshNavUnread();
  });
  window.addEventListener('focus', () => refreshNavUnread());
}

/* ---------------- 通用组件 ---------------- */
export function pagination(el, { page, pages }, onChange) {
  if (!el) return;
  if (!pages || pages <= 1) { el.innerHTML = ''; return; }
  const btn = (p, label, disabled, active) =>
    `<button class="page-btn ${active ? 'active' : ''} ${disabled ? 'disabled' : ''}" data-p="${p}" ${disabled ? 'disabled' : ''}>${label}</button>`;

  const nums = [];
  const push = (n) => nums.push(n);
  push(1);
  for (let i = page - 1; i <= page + 1; i++) if (i > 1 && i < pages) push(i);
  if (pages > 1) push(pages);
  const uniq = [...new Set(nums)].sort((a, b) => a - b);

  let h = btn(page - 1, '‹', page <= 1, false);
  let prev = 0;
  for (const n of uniq) {
    if (prev && n - prev > 1) h += `<span class="text-3" style="padding:0 4px">…</span>`;
    h += btn(n, n, false, n === page);
    prev = n;
  }
  h += btn(page + 1, '›', page >= pages, false);
  el.innerHTML = h;
  el.querySelectorAll('.page-btn:not(.disabled)').forEach((b) => {
    b.addEventListener('click', () => onChange(Number(b.dataset.p)));
  });
}

export function observeReveal() {
  const els = [...document.querySelectorAll('.reveal:not(.in)')];
  if (!els.length) return;

  // 已在视口内的元素直接显示，避免依赖 IO 回调时序
  els.forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.top < window.innerHeight * 0.96 && r.bottom > -60) el.classList.add('in');
  });

  const rest = els.filter((e) => !e.classList.contains('in'));
  if (rest.length && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.04, rootMargin: '0px 0px -30px 0px' });
    rest.forEach((e) => io.observe(e));
  } else {
    rest.forEach((e) => e.classList.add('in'));
  }

  // 兜底：任何情况下 2.4s 后全部可见
  setTimeout(() => els.forEach((e) => e.classList.add('in')), 2400);
}

export function skeletonCards(n = 6, h = 210) {
  return Array.from({ length: n }, () =>
    `<div class="card card-pad" style="height:${h}px;display:flex;flex-direction:column;gap:10px">
      <div class="skeleton" style="width:60%;height:14px"></div>
      <div class="skeleton" style="width:90%;height:12px"></div>
      <div class="skeleton" style="width:75%;height:12px"></div>
      <div style="flex:1"></div>
      <div class="skeleton" style="width:40%;height:12px"></div>
    </div>`).join('');
}

export function confirmDialog({ title = '确认操作', message = '', confirmText = '确认', danger = false }) {
  return new Promise((resolve) => {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal">
        <div class="modal-title">${escapeHtml(title)}</div>
        <div class="modal-sub">${escapeHtml(message)}</div>
        <div class="modal-actions">
          <button class="btn btn-ghost" data-x>取消</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${escapeHtml(confirmText)}</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    const close = (v) => { mask.remove(); resolve(v); };
    mask.querySelector('[data-x]').onclick = () => close(false);
    mask.querySelector('[data-ok]').onclick = () => close(true);
    mask.addEventListener('click', (e) => { if (e.target === mask) close(false); });
  });
}

/* ---------------- 弹窗无障碍：焦点陷阱 / Esc 关闭 / 焦点归还 ---------------- */
export function initModalA11y() {
  if (window.__modalA11yReady) return;
  window.__modalA11yReady = true;

  const MODAL_SEL = '.modal-mask, .slide-verify-mask';
  const FOCUSABLE = 'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), a[href], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
  const state = new WeakMap();

  const topMask = () => {
    const all = document.querySelectorAll(MODAL_SEL);
    return all.length ? all[all.length - 1] : null;
  };
  const focusables = (mask) => [...mask.querySelectorAll(FOCUSABLE)].filter((el) => {
    if (el.closest('[hidden]')) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getClientRects().length > 0;
  });

  const enhance = (mask) => {
    if (!mask || !mask.matches?.(MODAL_SEL) || state.has(mask)) return;
    state.set(mask, { prev: document.activeElement });
    const modal = mask.querySelector('.modal, .slide-verify-box') || mask;
    if (!modal.hasAttribute('role')) modal.setAttribute('role', 'dialog');
    if (!modal.hasAttribute('aria-modal')) modal.setAttribute('aria-modal', 'true');
    if (!modal.hasAttribute('tabindex')) modal.setAttribute('tabindex', '-1');
    if (!modal.hasAttribute('aria-label') && !modal.hasAttribute('aria-labelledby')) {
      const titleEl = modal.querySelector('.modal-title, .sv-title, h1, h2');
      if (titleEl) {
        if (!titleEl.id) titleEl.id = 'modal-title-' + Math.random().toString(36).slice(2, 8);
        modal.setAttribute('aria-labelledby', titleEl.id);
      }
    }
    setTimeout(() => {
      if (!mask.isConnected) return;
      if (mask.contains(document.activeElement) && document.activeElement !== mask) return;
      const list = focusables(mask);
      const pref = list.find((el) => /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) || list[0] || modal;
      try { pref.focus({ preventScroll: true }); } catch (_) { pref.focus(); }
    }, 0);
  };

  const mo = new MutationObserver((muts) => {
    for (const m of muts) {
      m.addedNodes.forEach((n) => {
        if (n.nodeType !== 1) return;
        if (n.matches?.(MODAL_SEL)) enhance(n);
        else n.querySelectorAll?.(MODAL_SEL).forEach(enhance);
      });
      m.removedNodes.forEach((n) => {
        if (n.nodeType !== 1) return;
        const masks = n.matches?.(MODAL_SEL) ? [n] : [...(n.querySelectorAll?.(MODAL_SEL) || [])];
        masks.forEach((mask) => {
          const st = state.get(mask);
          state.delete(mask);
          if (!st?.prev?.isConnected) return;
          if (document.querySelector(MODAL_SEL)) return;   // 还有下一层弹窗时不抢焦点
          try { st.prev.focus({ preventScroll: true }); } catch (_) {}
        });
      });
    }
  });
  document.querySelectorAll(MODAL_SEL).forEach(enhance);
  mo.observe(document.body, { childList: true });

  document.addEventListener('keydown', (e) => {
    const mask = topMask();
    if (!mask || e.isComposing) return;
    if (e.key === 'Escape') {
      if (e.defaultPrevented) return;
      e.preventDefault();
      const closer = mask.querySelector('[data-x], [data-close], .sv-cancel, .modal-close') || mask.querySelector('[data-ok]');
      if (closer) closer.click();
      else mask.remove();
      return;
    }
    if (e.key === 'Tab') {
      const list = focusables(mask);
      if (!list.length) { e.preventDefault(); return; }
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement;
      if (!mask.contains(active)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
      if (e.shiftKey && (active === first || active === mask)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    }
  });
}
initModalA11y();

/* ---------------- 运行时无障碍增强：表单标签关联 / 滚动区域键盘可达 ----------------
   WCAG 1.3.1 / 3.3.2 / 4.1.2：动态模板里常见的「label 无 for、控件无 id」自动配对；
   WCAG 2.1.1：横向滚动的表格容器在真正出现溢出时变成可聚焦 region，可用方向键滚动。 */
export function initA11yRuntime() {
  if (window.__a11yRuntimeReady) return;
  window.__a11yRuntimeReady = true;
  let seq = 0;

  const associateLabels = (root) => {
    const scope = root && root.querySelectorAll ? root : document;
    const labels = [];
    if (scope.matches?.('label:not([for])')) labels.push(scope);
    scope.querySelectorAll('label:not([for])').forEach((l) => labels.push(l));
    for (const lab of labels) {
      if (lab.querySelector('input,select,textarea')) continue; // 包裹式 label 本身有效
      // 覆盖表单常见容器：.field（前台/弹窗）、.set-row（站点设置/部署）、.ap-field / .ap-row（外观设计）
      const box = lab.closest('.field, .set-row, .ap-field, .ap-row');
      if (!box) continue;
      const ctrl = [...box.querySelectorAll('input:not([type="hidden"]), select, textarea')]
        .find((c) => !c.labels?.length && !c.hasAttribute('aria-label') && !c.hasAttribute('aria-labelledby'));
      if (!ctrl) continue;
      if (!ctrl.id) ctrl.id = 'auto-field-' + (++seq);
      lab.htmlFor = ctrl.id;
    }
    // 富文本编辑器（contenteditable）无原生 label 关联能力，从所在字段的 label 文本补可访问名
    const editables = [];
    if (scope.matches?.('[contenteditable="true"]')) editables.push(scope);
    scope.querySelectorAll?.('[contenteditable="true"]').forEach((el) => editables.push(el));
    for (const el of editables) {
      if (el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')) continue;
      const lab = el.closest('.field, .set-row, .ap-field')?.querySelector('label');
      const name = lab ? lab.textContent.trim().replace(/\s+/g, ' ') : '';
      if (name) el.setAttribute('aria-label', name);
    }
    // 外观设计的颜色输入：由紧邻的色板名称命名
    const colors = [];
    if (scope.matches?.('.ap-color input[type="color"]')) colors.push(scope);
    scope.querySelectorAll?.('.ap-color input[type="color"]').forEach((el) => colors.push(el));
    for (const el of colors) {
      if (el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')) continue;
      const name = el.closest('.ap-color')?.querySelector('.ap-color-txt span')?.textContent.trim();
      if (name) el.setAttribute('aria-label', name + '颜色');
    }
  };

  const markScrollRegion = (root) => {
    const scope = root && root.querySelectorAll ? root : document;
    const wraps = [];
    if (scope.matches?.('.table-wrap')) wraps.push(scope);
    scope.querySelectorAll('.table-wrap').forEach((w) => wraps.push(w));
    for (const el of wraps) {
      // 手机端后台表格已卡片化（.m-cards），不再需要作为横向滚动区域播报
      if (el.classList.contains('m-cards') && window.matchMedia('(max-width: 900px)').matches) {
        if (el.dataset.scrollRegion === '1') {
          el.removeAttribute('tabindex');
          el.removeAttribute('role');
          el.removeAttribute('aria-label');
          delete el.dataset.scrollRegion;
        }
        continue;
      }
      if (el.scrollWidth > el.clientWidth + 1) {
        if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
        if (!el.hasAttribute('role')) el.setAttribute('role', 'region');
        if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', '数据表格，可用方向键横向滚动');
        el.dataset.scrollRegion = '1';
      } else if (el.dataset.scrollRegion === '1') {
        el.removeAttribute('tabindex');
        el.removeAttribute('role');
        el.removeAttribute('aria-label');
        delete el.dataset.scrollRegion;
      }
    }
  };

  let scheduled = false;
  const run = (root) => {
    associateLabels(root);
    markScrollRegion(root);
  };
  const schedule = (root) => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      run(root || document);
    });
  };
  run(document);
  window.addEventListener('resize', () => schedule(document), { passive: true });
  if (document.body) {
    new MutationObserver((muts) => {
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          associateLabels(n);
          const wrap = n.closest?.('.table-wrap') || n;
          markScrollRegion(wrap);
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }
}
initA11yRuntime();
/* custom select: progressively enhance all native selects site-wide (dynamic nodes handled by module MutationObserver) */
if (document.body) initCustomSelects();
else document.addEventListener('DOMContentLoaded', () => initCustomSelects());

export function timeAgoText(t) { return timeAgo(t); }

export { toast };

/* ---------------- 资源卡（列表通用） ---------------- */
export function defaultResCard(r) {
  const free = !r.points;
  const cat = r.category || { name: '', icon: '📦', color: '#7c5cff' };
  const author = r.author || { username: '匿名' };
  const downloads = fmtNum(r.downloadCount ?? r.downloads);
  return `
    <a class="res-card card card-hover reveal res-card-fn" href="resource.html?id=${r.id}" style="--c:${cat.color}">
      <div class="res-cover${r.coverImage ? ' has-img' : ''}">
        ${r.coverImage
          ? `<img class="res-cover-bg" src="${escapeHtml(r.coverImage)}" alt="" aria-hidden="true" loading="lazy" decoding="async"><img class="res-cover-img" src="${escapeHtml(r.coverImage)}" alt="" loading="lazy" decoding="async">`
          : `<span class="res-emoji" aria-hidden="true">${catIcon(cat.icon, cat)}</span>`}
        <span class="res-badges">
          <span class="res-badges-left">
            ${r.pinned ? `<span class="res-pin">${icon('pin', 11)} 置顶</span>` : ''}
            <span class="res-cat"><i aria-hidden="true"></i><b>${escapeHtml(cat.name)}</b></span>
          </span>
        </span>
      </div>
      <div class="res-body">
        <div class="res-title">${escapeHtml(r.title)}</div>
        <div class="res-author res-author-sub">${bylineHtml(author, r.org, { compact: true })}</div>
        <div class="res-summary">${escapeHtml(r.summary || '')}</div>
        ${(r.tags && r.tags.length) ? `<div class="res-tags">${r.tags.slice(0, 3).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
      </div>
      <div class="res-foot res-action">
        <div class="res-action-price${free ? ' free' : ''}">
          <span class="res-action-label">${free ? '资源价格' : '所需积分'}</span>
          <strong>${free ? '免费' : fmtNum(r.points)}</strong>
        </div>
        <div class="res-action-meta">
          <span title="下载">${icon('download', 12)} ${downloads} 次下载</span>
          ${r.rating ? `<span class="rating-num" title="评分">${icon('star', 11)} ${r.rating}</span>` : ''}
        </div>
        <span class="res-action-cta" aria-hidden="true">查看详情 ${icon('arrowRight', 13)}</span>
      </div>
    </a>`;
}

/* ---------------- 资源卡（可被主题替换） ---------------- */
export function resCard(r) {
  return RENDERERS.resCard ? RENDERERS.resCard(r) : defaultResCard(r);
}

/* ---------------- 通用表单弹窗 ---------------- */
export function formModal({ title = '', subtitle = '', fields = [], submitText = '保存', onSubmit, onMount }) {
  return new Promise((resolve) => {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal" style="max-width:560px">
        <div class="modal-title">${escapeHtml(title)}</div>
        ${subtitle ? `<div class="modal-sub">${escapeHtml(subtitle)}</div>` : ''}
        <div class="stack gap-12">
          ${fields.map((f) => f.html ? `
            <div class="field" data-field-wrap="${escapeHtml(f.name || '')}">${f.html}</div>` : `
            <div class="field">
              <label class="label">${escapeHtml(f.label || '')}</label>
              ${f.type === 'textarea'
                ? `<textarea class="textarea" data-f="${f.name}" rows="${f.rows || 5}" placeholder="${escapeHtml(f.placeholder || '')}">${escapeHtml(f.value ?? '')}</textarea>`
                : `<input class="input" data-f="${f.name}" type="${f.type || 'text'}" placeholder="${escapeHtml(f.placeholder || '')}" value="${escapeHtml(f.value ?? '')}">`}
            </div>`).join('')}
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" data-x>取消</button>
          <button class="btn btn-primary" data-ok>${escapeHtml(submitText)}</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    try { onMount?.(mask); } catch (e) { console.error(e); }
    const close = (v) => { mask.remove(); resolve(v); };
    mask.querySelector('[data-x]').onclick = () => close(null);
    mask.addEventListener('click', (e) => { if (e.target === mask) close(null); });
    mask.querySelector('[data-ok]').onclick = async () => {
      const v = {};
      mask.querySelectorAll('[data-f]').forEach((el) => { v[el.dataset.f] = el.value.trim(); });
      const btn = mask.querySelector('[data-ok]');
      btn.disabled = true;
      try {
        const r = await onSubmit(v);
        close(r === undefined ? true : r);
      } catch (e) {
        toast(e.message, 'error');
        btn.disabled = false;
      }
    };
    setTimeout(() => mask.querySelector('[data-f]')?.focus(), 60);
  });
}

/* ---------------- 富文本字段（带格式工具栏） ---------------- */
const RICH_COMMANDS = [
  { cmd: 'bold', title: '加粗', text: 'B', cls: 'is-b' },
  { cmd: 'italic', title: '斜体', text: 'I', cls: 'is-i' },
  { cmd: 'underline', title: '下划线', text: 'U', cls: 'is-u' },
  { cmd: 'strikeThrough', title: '删除线', text: 'S', cls: 'is-s' },
  { cmd: 'createLink', title: '插入链接', icon: 'link' },
  { cmd: 'removeFormat', title: '清除格式', icon: 'close' },
];

/** 返回一个带工具栏的内联富文本输入框（不含外层 .field） */
export function richTextField(name, value = '', placeholder = '') {
  const bar = RICH_COMMANDS.map((c) => `
    <button type="button" class="rte-btn ${c.cls || ''}" data-cmd="${c.cmd}" title="${c.title}">
      ${c.icon ? icon(c.icon, 13) : c.text}
    </button>`).join('');
  return `
    <div class="rte" data-rte="${escapeHtml(name)}">
      <div class="rte-bar">${bar}</div>
      <div class="rte-input" contenteditable="true" role="textbox" aria-multiline="true"
           data-rte-input="${escapeHtml(name)}"
           data-placeholder="${escapeHtml(placeholder)}">${sanitizeHtml(value, { inline: true })}</div>
    </div>`;
}

/** 绑定工具栏按钮；root 可以是弹窗根节点 */
export function mountRichText(root) {
  root.querySelectorAll('[data-rte]').forEach((box) => {
    const input = box.querySelector('[data-rte-input]');
    if (!input) return;
    const syncEmpty = () => {
      const empty = plainText(input.innerHTML) === '' && !input.querySelector('img');
      if (empty) input.dataset.empty = '1';
      else delete input.dataset.empty;
    };
    input.addEventListener('input', syncEmpty);
    syncEmpty();
    box.querySelectorAll('[data-cmd]').forEach((btn) => {
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', () => {
        const cmd = btn.dataset.cmd;
        input.focus();
        if (cmd === 'createLink') {
          const url = (window.prompt('链接地址（需以 http:// 或 https:// 开头）') || '').trim();
          if (!url) return;
          if (!/^https?:\/\//i.test(url)) return toast('链接需以 http:// 或 https:// 开头', 'error');
          document.execCommand('createLink', false, url);
          return;
        }
        document.execCommand(cmd, false, null);
      });
    });
  });
}

/** 读取富文本字段值（已白名单净化，空内容返回空串） */
export function readRichText(root) {
  const values = {};
  root.querySelectorAll('[data-rte-input]').forEach((input) => {
    // contenteditable 回车会生成 div/p，先统一成换行再按行内 HTML 净化
    const raw = String(input.innerHTML || '')
      .replace(/<(?:div|p|li)\b[^>]*>/gi, '')
      .replace(/<\/(?:div|p|li)\s*>/gi, '<br>')
      .replace(/(?:<br\s*\/?>\s*)+$/i, '');
    const clean = sanitizeHtml(raw, { inline: true }).trim();
    const empty = plainText(clean) === '' && !/<img\b/i.test(clean);
    values[input.dataset.rteInput] = empty ? '' : clean;
  });
  return values;
}

/* ---------------- 图标选择器 ---------------- */
// [图标标识, 中文说明]；保存的仍是原来那个字符串标识
const ICON_CHOICES = [
  ['chat', '讨论'], ['help', '求助'], ['megaphone', '公告'], ['sparkle', '展示'],
  ['edit', '反馈'], ['code', '代码'], ['server', '服务'], ['palette', '设计'],
  ['book', '文档'], ['film', '影音'], ['cube', '模型'], ['sheet', '数据'],
  ['pad', '游戏'], ['layers', '素材'], ['image', '图片'], ['file', '文件'],
  ['download', '下载'], ['upload', '上传'], ['link', '链接'], ['bookmark', '收藏'],
  ['star', '精选'], ['heart', '喜欢'], ['fire', '热门'], ['award', '精华'],
  ['pin', '置顶'], ['lock', '锁定'], ['users', '社区'], ['user', '个人'],
  ['globe', '站点'], ['compass', '探索'], ['grid', '综合'], ['hash', '话题'],
  ['list', '列表'], ['filter', '筛选'], ['calendar', '日程'], ['clock', '时间'],
  ['settings', '设置'], ['gift', '福利'], ['inbox', '消息'], ['envelope', '邮件'],
  ['info', '说明'], ['alert', '提醒'], ['trend', '趋势'], ['pen', '写作'],
  ['write', '创作'], ['eye', '浏览'],
  ['gta-iii', 'GTA III'], ['gta-iv', 'GTA IV'], ['gta-sa', '圣安地列斯'],
  ['gta-v', 'GTA V'], ['gta-vi', 'GTA VI'], ['gta-vc', '罪恶都市'],
  ['gta-vcs', '罪恶都市传奇'], ['gta-lcs', '自由城故事'],
];

function iconLabel(name) {
  const hit = ICON_CHOICES.find(([n]) => n === name);
  if (hit) return hit[1];
  if (isCustomIcon(name)) return customIconLabel(name);
  return isBitmapIcon(name) ? bitmapIconLabel(name) : name;
}
/** 图标标识是否可被选择器识别（线性、位图或后台自定义） */
function isKnownIcon(name) {
  return !!ICON_PATHS[name] || isBitmapIcon(name) || isCustomIcon(name);
}

export function iconPickerField(name, value = '') {
  const raw = String(value || '').trim();
  // 老数据可能是 emoji，先映射成图标标识再参与选中态与保存
  const current = isKnownIcon(raw) ? raw : (BOARD_ICON_BY_EMOJI[raw] || '');
  const known = !!current && isKnownIcon(current);
  return `
    <div class="icon-picker" data-icon-picker>
      <div class="icon-picker-head">
        <span class="icon-picker-preview" data-icon-preview>${known ? icon(current, 20) : '<span class="icon-picker-none">默认</span>'}</span>
        <span class="icon-picker-cur">
          <b data-icon-label>${known ? escapeHtml(iconLabel(current)) : '未选择（使用默认图标）'}</b>
          <i data-icon-code>${escapeHtml(current || '—')}</i>
        </span>
      </div>
      <input class="input icon-search" type="search" data-icon-search placeholder="搜索图标：名称或用途，如 chat / 公告">
      <div class="icon-grid" data-icon-grid>
        <button type="button" class="icon-opt${current ? '' : ' is-active'}" data-value="" data-keywords="默认 default">
          <span class="icon-opt-none">默认</span>
        </button>
        ${ICON_CHOICES.map(([n, label]) => `
        <button type="button" class="icon-opt${current === n ? ' is-active' : ''}" data-value="${n}" data-keywords="${n} ${escapeHtml(label)}" title="${n} · ${escapeHtml(label)}">
          ${icon(n, 18)}<span>${escapeHtml(label)}</span>
        </button>`).join('')}
        ${customIconList.length ? `
        <div class="icon-grid-title">自定义图标<span>${customIconList.length}</span></div>
        ${customIconList.map((it) => `
        <button type="button" class="icon-opt${current === it.name ? ' is-active' : ''}" data-value="${escapeHtml(it.name)}" data-keywords="${escapeHtml([it.name, it.label, it.keywords, '自定义'].join(' '))}" title="${escapeHtml(it.name)} · ${escapeHtml(it.label)}">
          ${icon(it.name, 18)}<span>${escapeHtml(it.label)}</span>
        </button>`).join('')}` : ''}
      </div>
      <input type="hidden" data-f="${escapeHtml(name)}" value="${escapeHtml(current)}">
    </div>`;
}

/** 图标网格：点选 + 搜索过滤，选中值写回隐藏输入框 */
export function mountIconPicker(root) {
  root.querySelectorAll('[data-icon-picker]').forEach((box) => {
    const hidden = box.querySelector('input[type="hidden"][data-f]');
    const preview = box.querySelector('[data-icon-preview]');
    const label = box.querySelector('[data-icon-label]');
    const code = box.querySelector('[data-icon-code]');
    const grid = box.querySelector('[data-icon-grid]');
    const search = box.querySelector('[data-icon-search]');
    if (!hidden || !grid) return;

    const select = (value) => {
      hidden.value = value;
      grid.querySelectorAll('.icon-opt').forEach((b) => {
        b.classList.toggle('is-active', (b.dataset.value || '') === value);
      });
      if (value && isKnownIcon(value)) {
        preview.innerHTML = icon(value, 20);
        label.textContent = iconLabel(value);
        code.textContent = value;
      } else {
        preview.innerHTML = '<span class="icon-picker-none">默认</span>';
        label.textContent = '未选择（使用默认图标）';
        code.textContent = '—';
      }
    };

    grid.addEventListener('click', (e) => {
      const btn = e.target.closest('.icon-opt');
      if (btn) select(btn.dataset.value || '');
    });
    search?.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      grid.querySelectorAll('.icon-opt').forEach((b) => {
        b.hidden = q !== '' && !String(b.dataset.keywords || '').toLowerCase().includes(q);
      });
    });
  });
}

/* ---------------- 颜色选择器 ---------------- */
const COLOR_PRESETS = [
  '#22d3ee', '#38bdf8', '#7c5cff', '#a78bfa', '#f472b6',
  '#fb7185', '#fbbf24', '#34d399', '#94a3b8', '#e5e7eb',
];

function normalizeHex(value) {
  const s = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) return ('#' + s.slice(1).split('').map((c) => c + c).join('')).toLowerCase();
  if (/^[0-9a-f]{6}$/i.test(s)) return ('#' + s).toLowerCase();
  if (/^[0-9a-f]{3}$/i.test(s)) return normalizeHex('#' + s);
  return '';
}

export function colorPickerField(name, value = '#7c5cff') {
  const current = normalizeHex(value) || '#7c5cff';
  return `
    <div class="color-picker" data-color-picker>
      <div class="color-row">
        <input type="color" class="color-native" data-color-native value="${current}" aria-label="选择颜色">
        <input class="input color-hex" type="text" data-color-hex data-f="${escapeHtml(name)}" value="${current}" placeholder="#7c5cff" maxlength="7" spellcheck="false" autocomplete="off">
        <span class="color-dot" data-color-dot style="background:${current}"></span>
      </div>
      <div class="color-presets">
        ${COLOR_PRESETS.map((c) => `<button type="button" class="color-swatch${c === current ? ' is-active' : ''}" data-value="${c}" style="background:${c}" title="${c}" aria-label="${c}"></button>`).join('')}
      </div>
    </div>`;
}

/** 原生取色器 / 色板 / 十六进制输入三处联动，最终值来自十六进制输入框 */
export function mountColorPicker(root) {
  root.querySelectorAll('[data-color-picker]').forEach((box) => {
    const native = box.querySelector('[data-color-native]');
    const hex = box.querySelector('[data-color-hex]');
    const dot = box.querySelector('[data-color-dot]');
    const swatches = [...box.querySelectorAll('.color-swatch')];
    if (!native || !hex || !dot) return;

    const apply = (value, sync = { hex: true, native: true }) => {
      const v = normalizeHex(value);
      if (!v) return false;
      if (sync.hex) hex.value = v;
      if (sync.native) native.value = v;
      dot.style.background = v;
      swatches.forEach((s) => s.classList.toggle('is-active', s.dataset.value === v));
      return true;
    };

    native.addEventListener('input', () => apply(native.value));
    hex.addEventListener('input', () => {
      if (normalizeHex(hex.value)) apply(hex.value, { hex: false, native: true });
    });
    hex.addEventListener('blur', () => {
      if (!apply(hex.value)) hex.value = native.value;
    });
    swatches.forEach((s) => s.addEventListener('click', () => apply(s.dataset.value)));
    apply(hex.value);
  });
}

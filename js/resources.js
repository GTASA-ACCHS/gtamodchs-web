import { get, escapeHtml, fmtNum, debounce, toast } from './api.js?v=41832bb5';
import { initLayout, resCard, pagination, observeReveal, skeletonCards, icon, catIcon, siteName } from './ui.js?v=41832bb5';

const $ = (s) => document.querySelector(s);
await initLayout('resources');

const state = {
  q: new URLSearchParams(location.search).get('q') || '',
  category: new URLSearchParams(location.search).get('category') || '',
  tag: new URLSearchParams(location.search).get('tag') || '',
  featured: new URLSearchParams(location.search).get('featured') === '1',
  sort: new URLSearchParams(location.search).get('sort') || 'latest',
  page: Number(new URLSearchParams(location.search).get('page')) || 1,
};

$('#q-input').value = state.q;

/* ---------- 分类 chips ---------- */
const cats = await get('/api/resources/categories').then((d) => d.items).catch(() => []);
const totalAll = cats.reduce((s, c) => s + c.count, 0);

$('#cat-chips').innerHTML = [
  `<button class="chip ${!state.category ? 'active' : ''}" data-cat="">全部 <span class="n">${totalAll}</span></button>`,
  ...cats.map((c) => `<button class="chip ${state.category === c.slug ? 'active' : ''}" data-cat="${c.slug}">${catIcon(c.icon, c)} ${escapeHtml(c.name)} <span class="n">${c.count}</span></button>`),
].join('');

$('#cat-chips').addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  state.category = b.dataset.cat;
  state.page = 1;
  document.querySelectorAll('#cat-chips .chip').forEach((c) => c.classList.toggle('active', c === b));
  load();
});

/* ---------- 排序 ---------- */
function syncSort() {
  document.querySelectorAll('#sort-group .sort-item').forEach((b) => b.classList.toggle('active', b.dataset.sort === state.sort));
}
$('#sort-group').addEventListener('click', (e) => {
  const b = e.target.closest('.sort-item');
  if (!b) return;
  state.sort = b.dataset.sort;
  state.page = 1;
  syncSort();
  load();
});
syncSort();

/* ---------- 搜索 ---------- */
$('#q-input').addEventListener('input', debounce((e) => {
  state.q = e.target.value.trim();
  state.page = 1;
  load();
}, 320));

/* ---------- 渲染 ---------- */
const SORTS = { latest: '最新发布', hot: '最热门', downloads: '下载最多', rating: '评分最高' };

async function load() {
  const params = new URLSearchParams();
  if (state.q) params.set('q', state.q);
  if (state.category) params.set('category', state.category);
  if (state.tag) params.set('tag', state.tag);
  if (state.featured) params.set('featured', '1');
  params.set('sort', state.sort);
  params.set('page', state.page);
  params.set('pageSize', 12);

  history.replaceState(null, '', 'resources.html?' + params.toString());

  $('#list').innerHTML = skeletonCards(6, 250);
  $('#total-text').textContent = '加载中…';

  try {
    const d = await get('/api/resources?' + params.toString());
    if (!d.items.length) {
      $('#list').innerHTML = `<div class="empty" style="grid-column:1/-1">
        <div class="empty-ico">${icon('search', 22)}</div>
        <div class="empty-title">没有找到相关资源</div>
        <div>换个关键词或分类试试看</div></div>`;
      $('#total-text').textContent = '0 个结果';
      $('#pager').innerHTML = '';
      return;
    }

    $('#list').innerHTML = d.items.map(resCard).join('');
    $('#total-text').innerHTML = `共 <b style="color:var(--text-2)">${d.total}</b> 个资源 · 第 ${d.page}/${d.pages} 页 · 按${SORTS[state.sort] || '最新'}`;

    const cat = cats.find((c) => c.slug === state.category);
    const desc = state.q
      ? `搜索「${state.q}」的结果`
      : cat ? `${cat.name} · ${cat.description}` : '全部经过审核的高质量资源';
    $('#list-desc').textContent = desc;
    document.title = (state.q ? `${state.q} 的搜索结果` : cat ? cat.name : '资源库') + ' — ' + siteName();

    $('#active-filter').innerHTML = state.tag
      ? `<span class="tag tag-brand"># ${escapeHtml(state.tag)} <button style="background:none;border:none;color:inherit;cursor:var(--cursor-pointer,pointer);padding:0;margin-left:4px;display:inline-flex" id="clear-tag" title="清除标签">${icon('close', 11)}</button></span>`
      : '';
    $('#clear-tag')?.addEventListener('click', () => { state.tag = ''; state.page = 1; load(); });

    pagination($('#pager'), d, (p) => {
      state.page = p;
      load();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    observeReveal();
  } catch ( e) {
    $('#list').innerHTML = `<div class="empty" style="grid-column:1/-1"><div class="empty-ico">${icon('alert', 22)}</div><div class="empty-title">加载失败</div><div>${escapeHtml(e.message)}</div></div>`;
    toast(e.message, 'error');
  }
}

load();

/**
 * 本地浏览历史：记录看过的资源 / 帖子。
 * 只保存在当前浏览器 localStorage，最多 30 条，不同设备不互通。
 */
const KEY = 'nebula.view.history';
const MAX = 30;

export function getHistory() {
  try {
    const arr = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((x) => x && x.id && (x.type === 'resource' || x.type === 'topic'))
      .slice(0, MAX);
  } catch (_) { return []; }
}

export function recordView(type, item) {
  if (!item || !item.id) return;
  if (type !== 'resource' && type !== 'topic') return;
  const id = Number(item.id);
  if (!id) return;
  const list = getHistory().filter((x) => !(x.type === type && Number(x.id) === id));
  list.unshift({
    type,
    id,
    title: String(item.title || '').slice(0, 120),
    sub: String(item.sub || '').slice(0, 60),
    at: Date.now(),
  });
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch (_) {}
}

export function removeHistory(type, id) {
  const list = getHistory().filter((x) => !(x.type === type && Number(x.id) === Number(id)));
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (_) {}
}

export function clearHistory() {
  try { localStorage.removeItem(KEY); } catch (_) {}
}

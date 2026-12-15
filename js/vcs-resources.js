/* VCS 分站资源库：读取主站共用资源库中标签含 vcs 的已审核资源 */
(function () {
  var sec = document.getElementById('vcs-res');
  var grid = document.getElementById('vcsResGrid');
  if (!sec || !grid) return;

  var main = (sec.getAttribute('data-main') || '').replace(/\/+$/, '');
  var api = 'api.php?p=resources&tag=vcs&pageSize=12&sort=latest';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtNum(n) {
    n = Number(n) || 0;
    return n >= 10000 ? (n / 10000).toFixed(1) + 'w' : String(n);
  }

  function fullUrl(u) {
    if (!u) return '';
    if (/^https?:\/\//i.test(u)) return u;
    if (/^api\.php/i.test(u) || u.charAt(0) === '?') return u;
    return main + '/' + u.replace(/^\/+/, '');
  }

  fetch(api, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var items = (d && d.items) || [];
      if (!items.length) {
        grid.innerHTML = '<div class="vcs-res-state">还没有 VCS 资源。在主站后台发布资源并加上 <b>vcs</b> 标签后，会自动出现在这里。</div>';
        return;
      }
      grid.innerHTML = items.map(function (it) {
        var cover = it.coverImage
          ? '<img src="' + esc(fullUrl(it.coverImage)) + '" alt="" loading="lazy">'
          : '<span class="vcs-res-ph">' + esc((it.category && it.category.name) || 'VCS') + '</span>';
        var tags = (it.tags || []).slice(0, 3).map(function (t) {
          return '<span class="vcs-res-tag">#' + esc(t) + '</span>';
        }).join('');
        return '<a class="vcs-res-card" href="' + esc(main + '/resource.html?id=' + it.id) + '" target="_blank" rel="noopener">' +
          '<div class="vcs-res-cover">' + cover + '</div>' +
          '<div class="vcs-res-body">' +
            '<h3>' + esc(it.title || '未命名资源') + '</h3>' +
            '<p>' + esc(it.excerpt || it.summary || '') + '</p>' +
            '<div class="vcs-res-meta"><span>' + esc((it.category && it.category.name) || '资源') + '</span><span>下载 ' + fmtNum(it.downloadCount) + '</span></div>' +
            '<div class="vcs-res-tags">' + tags + '</div>' +
          '</div></a>';
      }).join('');
    })
    .catch(function () {
      grid.innerHTML = '<div class="vcs-res-state">资源加载失败，请稍后刷新重试。</div>';
    });
})();

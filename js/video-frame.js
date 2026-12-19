/**
 * 同源视频承载页脚本（由 video-frame.html 引入）：
 * 该页 meta referrer=no-referrer，所以页面内视频播放器发出的请求不带 Referer；
 * 供 js/video-player.js 通过 iframe 承载跨域 http(s) 视频（部分网盘/防盗链会校验 Referer）。
 */
import { mountArtPlayer } from './video-player.js?v=30bb9e0a';

const q = new URLSearchParams(location.search);
const raw = (q.get('src') || '').trim();
const poster = (q.get('poster') || '').trim();
const rawTheme = (q.get('theme') || '').trim();
const theme = /^[#a-z0-9(),.%\s-]{3,40}$/i.test(rawTheme) ? rawTheme : '';
const autoplay = q.get('autoplay') === '1';
const holder = document.getElementById('app');

function mountFallback() {
  holder.innerHTML = '';
  const v = document.createElement('video');
  v.controls = true;
  v.playsInline = true;
  v.preload = 'metadata';
  v.autoplay = autoplay;
  if (poster) v.poster = poster;
  v.src = raw;
  holder.appendChild(v);
}

if (!/^https?:\/\//i.test(raw)) {
  holder.innerHTML = '<div class="vp-error">视频地址无效或不受支持</div>';
} else {
  mountArtPlayer(holder, { url: raw, poster, autoplay, theme }).catch(mountFallback);
}

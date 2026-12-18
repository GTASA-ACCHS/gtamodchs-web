/**
 * 视频上传公共方法（演示视频 / 资源库视频）
 *
 * · 对象存储模式：/api/upload/sign { scope:'video' } → 浏览器直接 PUT 到 B2；
 * · 本地存储模式：POST /api/upload/video（multipart 兜底）。
 * 返回 { key, url, name, size }；key 即 videos/ 开头的对象键，后端播放时再签名。
 */
import { get, post, api } from './api.js?v=2134240c';

const MAX_TIMEOUT = 10 * 60 * 1000;

export async function uploadVideoFile(file, onProgress = () => {}) {
  if (!file) throw new Error('请选择视频文件');
  if (!/\.(mp4|webm)$/i.test(file.name || '')) throw new Error('仅支持 MP4 / WebM 视频');
  const st = await get('/api/upload/storage').catch(() => ({}));
  const maxMb = Number(st.maxMb) || 4096;
  if (file.size > maxMb * 1024 * 1024) throw new Error(`视频不能超过 ${maxMb}MB`);

  if (st.remote && st.ready) {
    const sign = await post('/api/upload/sign', { filename: file.name, size: file.size, scope: 'video' });
    if (!sign || sign.driver !== 's3' || !sign.uploadUrl) throw new Error('对象存储未就绪，请稍后重试');
    await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', sign.uploadUrl, true);
      xhr.timeout = MAX_TIMEOUT;
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(new Error('上传到对象存储失败（HTTP ' + xhr.status + '）——请检查存储桶 CORS 配置'));
      };
      xhr.onerror = () => reject(new Error('无法连接对象存储，请检查网络后重试'));
      xhr.ontimeout = () => reject(new Error('上传超时，请检查网络后重试'));
      xhr.send(file);
    });
    onProgress(100);
    return { key: sign.objectKey || '', url: sign.publicUrl || '', name: file.name, size: file.size };
  }

  // 本地存储：走服务端 multipart 上传
  const fd = new FormData();
  fd.append('file', file, file.name);
  onProgress(1);
  const r = await api('/api/upload/video', { method: 'POST', form: fd, timeout: MAX_TIMEOUT });
  onProgress(100);
  return { key: (r && r.objectKey) || '', url: (r && r.url) || '', name: file.name, size: file.size };
}

/** 把 videos/ 对象键或 http(s) 视频链接解析成可直接播放的地址 */
export function videoPlayUrl(raw) {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  if (/^videos\/[A-Za-z0-9._\-/]+\.(?:mp4|webm)$/i.test(v) && !v.includes('..')) {
    const qs = new URLSearchParams({ p: 'video', key: v });
    return 'api.php?' + qs.toString();
  }
  return '';
}

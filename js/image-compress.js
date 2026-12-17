/**
 * 浏览器端图片压缩：按最长边缩放并优先转 WebP，上传前调用即可显著减小体积。
 * - GIF（保留动画）、SVG、解码失败、以及本身已很小的图片原样返回。
 * - 用法：const out = await compressImage(file, { maxDim: 1600, quality: 0.82 });
 */

const SKIP_TYPE = /^image\/(gif|svg\+xml)$/i;
const SKIP_EXT = /\.(gif|svg)$/i;
const ALLOW_TYPE = /^image\/(png|jpe?g|webp|bmp|avif)$/i;

function closeBitmap(bmp) {
  if (bmp && typeof bmp.close === 'function') {
    try { bmp.close(); } catch (_) {}
  }
}

function loadViaImg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode failed')); };
    img.src = url;
  });
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file); } catch (_) {}
  }
  return loadViaImg(file);
}

function toBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), type, quality);
    } catch (_) { resolve(null); }
  });
}

/**
 * @param {File} file 原始图片
 * @param {{ maxDim?: number, quality?: number, maxBytes?: number }} opts
 * @returns {Promise<File>}
 */
export async function compressImage(file, opts = {}) {
  if (!file || typeof file !== 'object' || !(file instanceof Blob)) return file;
  const { maxDim = 1600, quality = 0.82, maxBytes = 350 * 1024 } = opts;
  const type = String(file.type || '').toLowerCase();
  const name = String(file.name || '');

  if (SKIP_TYPE.test(type) || SKIP_EXT.test(name)) return file;
  if (type && !ALLOW_TYPE.test(type)) return file;

  let bmp;
  try { bmp = await decode(file); } catch (_) { return file; }
  if (!bmp) return file;
  const w = bmp.width || bmp.naturalWidth || 0;
  const h = bmp.height || bmp.naturalHeight || 0;
  if (!w || !h) { closeBitmap(bmp); return file; }

  const scale = Math.min(1, maxDim / Math.max(w, h));
  // 尺寸不超限且文件本来就不大 → 不必重编码
  if (scale === 1 && file.size <= maxBytes) {
    closeBitmap(bmp);
    return file;
  }

  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) { closeBitmap(bmp); return file; }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, cw, ch);
  closeBitmap(bmp);

  let blob = await toBlob(canvas, 'image/webp', quality);
  if (!blob || blob.type !== 'image/webp') {
    blob = await toBlob(canvas, 'image/jpeg', quality);
  }
  if (!blob) return file;
  // 没有缩放且重编码后反而变大 → 保留原图
  if (scale === 1 && blob.size >= file.size) return file;

  const isWebp = blob.type === 'image/webp';
  const ext = isWebp ? 'webp' : 'jpg';
  const base = (name.replace(/\.[^.]+$/, '') || 'image').slice(0, 80);
  return new File([blob], `${base}.${ext}`, {
    type: isWebp ? 'image/webp' : 'image/jpeg',
    lastModified: Date.now(),
  });
}

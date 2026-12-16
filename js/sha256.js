// 文件 SHA-256 计算：小文件走 Web Crypto（原生、快），大文件走分块增量实现，避免整文件读入内存。
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;

function hexOf(h) {
  return Array.from(h, (x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

/**
 * @param {File} file
 * @param {(ratio:number)=>void} [onProgress] 0~1
 * @returns {Promise<string>} 64 位小写十六进制
 */
export async function sha256File(file, onProgress) {
  // 小文件直接用 Web Crypto，性能最好
  if (file.size <= 64 * 1024 * 1024 && globalThis.crypto?.subtle) {
    try {
      const buf = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      if (onProgress) onProgress(1);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    } catch (_) { /* 回退到分块实现 */ }
  }

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const block = new Uint8Array(64);
  let blockLen = 0;
  let bytesHashed = 0;

  function processBlock(b, offset = 0) {
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4;
      w[i] = ((b[j] << 24) | (b[j + 1] << 16) | (b[j + 2] << 8) | b[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) >>> 0;
      const s1 = (rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h[0], b1 = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (let i = 0; i < 64; i++) {
      const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const maj = ((a & b1) ^ (a & c) ^ (b1 & c)) >>> 0;
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e;
      e = (d + t1) >>> 0;
      d = c; c = b1; b1 = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b1) >>> 0;
    h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }

  const CHUNK = 4 * 1024 * 1024;
  for (let offset = 0; offset < file.size; offset += CHUNK) {
    const buf = await file.slice(offset, Math.min(offset + CHUNK, file.size)).arrayBuffer();
    const bytes = new Uint8Array(buf);
    let i = 0;
    while (i < bytes.length) {
      if (blockLen === 0 && i + 64 <= bytes.length) {
        processBlock(bytes, i);
        i += 64;
        bytesHashed += 64;
        continue;
      }
      const take = Math.min(64 - blockLen, bytes.length - i);
      block.set(bytes.subarray(i, i + take), blockLen);
      blockLen += take;
      i += take;
      bytesHashed += take;
      if (blockLen === 64) {
        processBlock(block, 0);
        blockLen = 0;
      }
    }
    if (onProgress) onProgress(Math.min(1, (offset + bytes.length) / Math.max(1, file.size)));
    await new Promise((r) => setTimeout(r, 0));
  }

  // 填充：0x80 + 补零到 56 + 64 位大端总比特长度
  const totalBits = bytesHashed * 8;
  const hi = Math.floor(totalBits / 0x100000000) >>> 0;
  const lo = totalBits >>> 0;
  block[blockLen++] = 0x80;
  if (blockLen > 56) {
    while (blockLen < 64) block[blockLen++] = 0;
    processBlock(block, 0);
    blockLen = 0;
  }
  while (blockLen < 56) block[blockLen++] = 0;
  block[56] = (hi >>> 24) & 0xff; block[57] = (hi >>> 16) & 0xff;
  block[58] = (hi >>> 8) & 0xff; block[59] = hi & 0xff;
  block[60] = (lo >>> 24) & 0xff; block[61] = (lo >>> 16) & 0xff;
  block[62] = (lo >>> 8) & 0xff; block[63] = lo & 0xff;
  processBlock(block, 0);

  if (onProgress) onProgress(1);
  return hexOf(h);
}

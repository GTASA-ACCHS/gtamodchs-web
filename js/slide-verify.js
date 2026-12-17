/* 滑块拼图人机验证（纯前端 Canvas 出图 + 后端轨迹校验，无第三方依赖） */
import { get, post } from './api.js?v=eb580a7a';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** 程序化生成一张海报风背景（无需外部图片 / GD） */
function paintScene(ctx, w, h, seed) {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#1b2a4a');
  g.addColorStop(0.5, '#3b2352');
  g.addColorStop(1, '#0f3460');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // 霓虹光斑
  for (let i = 0; i < 14; i++) {
    const x = rnd() * w, y = rnd() * h, r = 18 + rnd() * 54;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    const hue = Math.floor(rnd() * 360);
    rg.addColorStop(0, `hsla(${hue},85%,62%,.42)`);
    rg.addColorStop(1, `hsla(${hue},85%,62%,0)`);
    ctx.fillStyle = rg;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // 网格线
  ctx.strokeStyle = 'rgba(255,255,255,.07)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= w; x += 20) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = 0; y <= h; y += 20) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  // 星点
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  for (let i = 0; i < 40; i++) {
    ctx.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
  }
}

/**
 * 弹出滑块验证，用户完成且后端确认后 resolve(true)，取消 resolve(false)
 */
export function slideVerify(opts = {}) {
  const challengePath = opts.challengePath || '/api/verify/challenge';
  const checkPath = opts.checkPath || '/api/verify/check';
  return new Promise(async (resolve) => {
    let challenge;
    try {
      challenge = await get(challengePath);
    } catch (e) {
      resolve(false);
      return;
    }

    const W = 300, H = 160, PW = 46, PH = 46;
    const gapX = 60 + Math.floor(Math.random() * (W - PW - 90));
    const gapY = 34 + Math.floor(Math.random() * (H - PH - 34));
    const seed = (Math.random() * 0xffffffff) >>> 0;

    const mask = document.createElement('div');
    mask.className = 'slide-verify-mask';
    mask.innerHTML = `
      <div class="slide-verify-box">
        <div class="sv-title">安全验证</div>
        <div class="sv-sub">拖动滑块，将拼图填入缺口</div>
        <div class="sv-picture" style="width:${W}px;height:${H}px">
          <canvas class="sv-bg" width="${W}" height="${H}"></canvas>
          <canvas class="sv-gap" width="${W}" height="${H}"></canvas>
          <canvas class="sv-piece" width="${PW}" height="${PH}"></canvas>
          <div class="sv-hint">请按住下方滑块拖动</div>
        </div>
        <div class="sv-track">
          <div class="sv-fill"></div>
          <div class="sv-handle">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6-6 6 6 6M15 6l6 6-6 6"/></svg>
          </div>
          <span class="sv-track-text">向右拖动完成验证</span>
        </div>
        <div class="sv-actions"><button type="button" class="btn btn-ghost btn-sm sv-cancel">取消</button></div>
      </div>`;
    document.body.appendChild(mask);

    const bg = mask.querySelector('.sv-bg');
    const gap = mask.querySelector('.sv-gap');
    const piece = mask.querySelector('.sv-piece');
    const handle = mask.querySelector('.sv-handle');
    const fill = mask.querySelector('.sv-fill');
    const track = mask.querySelector('.sv-track');
    const trackText = mask.querySelector('.sv-track-text');
    const hint = mask.querySelector('.sv-hint');

    // 场景画到临时画布，供主图/缺口/拼图共用同一张图
    const scene = document.createElement('canvas');
    scene.width = W; scene.height = H;
    paintScene(scene.getContext('2d'), W, H, seed);
    bg.getContext('2d').drawImage(scene, 0, 0);

    // 缺口层：暗化整图 + 挖出缺口框
    const gctx = gap.getContext('2d');
    gctx.drawImage(scene, 0, 0);
    gctx.fillStyle = 'rgba(8,10,18,.55)';
    gctx.fillRect(0, 0, W, H);
    gctx.clearRect(gapX, gapY, PW, PH);
    gctx.strokeStyle = 'rgba(255,255,255,.85)';
    gctx.lineWidth = 2;
    gctx.strokeRect(gapX + 1, gapY + 1, PW - 2, PH - 2);

    // 拼图块：裁切缺口位置的图像
    const pctx = piece.getContext('2d');
    pctx.drawImage(scene, gapX, gapY, PW, PH, 0, 0, PW, PH);
    piece.style.position = 'absolute';
    piece.style.left = '0px';
    piece.style.top = gapY + 'px';
    piece.style.boxShadow = '0 3px 12px rgba(0,0,0,.5)';
    piece.style.borderRadius = '4px';

    const maxX = W - PW;
    let dragging = false, startX = 0, startLeft = 0, offset = 0;
    let points = [], startTime = 0, done = false;

    function onMove(clientX) {
      offset = clamp(startLeft + (clientX - startX), 0, maxX);
      handle.style.transform = `translateX(${offset}px)`;
      fill.style.width = (offset + 18) + 'px';
      piece.style.left = offset + 'px';
      points.push(offset);
    }

    async function onEnd() {
      if (!dragging || done) return;
      dragging = false;
      const duration = Date.now() - startTime;
      hint.textContent = '验证中…';

      // 前端先判对齐（容差 ±9px），再交后端校验轨迹
      const aligned = Math.abs(offset - gapX) <= 9;
      if (!aligned || points.length < 6 || duration < 300) {
        fail('拼图未对齐，再试一次');
        return;
      }
      try {
        const res = await post(checkPath, {
          token: challenge.token,
          duration,
          points: points.slice(0, 150),
        });
        if (res.ok) {
          done = true;
          hint.textContent = '验证通过';
          trackText.textContent = '验证成功';
          fill.style.background = 'var(--brand)';
          piece.style.left = gapX + 'px';
          setTimeout(() => { mask.remove(); resolve(true); }, 380);
        } else {
          fail('验证失败，请重试');
        }
      } catch (e) {
        fail(e.message || '验证失败，请重试');
      }
    }

    function fail(msg) {
      handle.style.transform = 'translateX(0)';
      fill.style.width = '0px';
      piece.style.left = '0px';
      offset = 0; points = [];
      trackText.textContent = msg;
      hint.textContent = '请按住下方滑块拖动';
      // 挑战失效，重新取一个
      get(challengePath).then((c) => { if (c && c.token) challenge.token = c.token; }).catch(() => {});
    }

    handle.addEventListener('pointerdown', (e) => {
      if (done) return;
      dragging = true;
      startX = e.clientX;
      startLeft = offset;
      startTime = Date.now();
      points = [offset];
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    handle.addEventListener('pointermove', (e) => { if (dragging) onMove(e.clientX); });
    handle.addEventListener('pointerup', onEnd);
    handle.addEventListener('pointercancel', onEnd);
    mask.querySelector('.sv-cancel').addEventListener('click', () => { mask.remove(); resolve(false); });
    mask.addEventListener('click', (e) => { if (e.target === mask) { mask.remove(); resolve(false); } });
  });
}

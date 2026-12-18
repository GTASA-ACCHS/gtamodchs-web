/* 滑块拼图人机验证（纯前端 Canvas 出图 + 后端轨迹校验，无第三方依赖）
 * 无障碍（WCAG 2.1.1 / 2.5.7）：除拖拽外，支持
 *   ① 聚焦滑块后用 ←/→/↑/↓（Shift 加速）、Home/End 调整，Enter/Space 提交；
 *   ② 直接点击轨道任意位置平滑移动滑块，再点「确认验证」；
 *   ③ 两种方式都会生成带缓动的采样轨迹并通过后端校验，不降低原拖拽检查强度。
 */
import { get, post } from './api.js?v=6c22a59e';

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
    const maxX = W - PW;

    const mask = document.createElement('div');
    mask.className = 'slide-verify-mask';
    mask.innerHTML = `
      <div class="slide-verify-box" role="dialog" aria-modal="true" aria-labelledby="svTitle" aria-describedby="svDesc">
        <div class="sv-title" id="svTitle">安全验证</div>
        <div class="sv-sub" id="svDesc">拖动滑块，或用方向键/点击轨道，将拼图对齐缺口后按回车或点「确认验证」</div>
        <div class="sv-picture" style="width:${W}px;height:${H}px">
          <canvas class="sv-bg" width="${W}" height="${H}" aria-hidden="true"></canvas>
          <canvas class="sv-gap" width="${W}" height="${H}" aria-hidden="true"></canvas>
          <canvas class="sv-piece" width="${PW}" height="${PH}" aria-hidden="true"></canvas>
          <div class="sv-hint" aria-live="polite">请按住滑块拖动，或用方向键/点击轨道定位</div>
        </div>
        <div class="sv-track">
          <div class="sv-fill" aria-hidden="true"></div>
          <div class="sv-handle" role="slider" tabindex="0"
               aria-label="拼图位置" aria-orientation="horizontal"
               aria-valuemin="0" aria-valuemax="${maxX}" aria-valuenow="0" aria-valuetext="当前位置 0">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6-6 6 6 6M15 6l6 6-6 6"/></svg>
          </div>
          <span class="sv-track-text" aria-live="polite">向右拖动完成验证，或点击轨道定位</span>
        </div>
        <div class="sv-actions" style="gap:8px">
          <button type="button" class="btn btn-ghost btn-sm sv-cancel">取消</button>
          <button type="button" class="btn btn-primary btn-sm sv-confirm">确认验证</button>
        </div>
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

    let dragging = false, startX = 0, startLeft = 0, offset = 0;
    let points = [], startTime = 0, done = false, submitting = false;
    let animId = 0, lastDragEnd = 0;

    function updateAria() {
      handle.setAttribute('aria-valuenow', String(Math.round(offset)));
      handle.setAttribute('aria-valuetext', `当前位置 ${Math.round(offset)}`);
    }

    function setOffset(v, record = false) {
      offset = clamp(v, 0, maxX);
      handle.style.transform = `translateX(${offset}px)`;
      fill.style.width = (offset + 18) + 'px';
      piece.style.left = offset + 'px';
      updateAria();
      if (record) points.push(+offset.toFixed(2));
    }

    /** 非拖拽路径：用缓动补间生成自然采样轨迹（满足后端轨迹变化校验） */
    function tweenTo(target) {
      if (done) return;
      cancelAnimationFrame(animId);
      const from = offset;
      const to = clamp(target, 0, maxX);
      const t0 = performance.now();
      const dur = 240;
      const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
      const step = (now) => {
        if (done) return;
        const p = Math.min(1, (now - t0) / dur);
        setOffset(from + (to - from) * ease(p), true);
        if (p < 1) animId = requestAnimationFrame(step);
        else { cancelAnimationFrame(animId); setOffset(to, true); }
      };
      animId = requestAnimationFrame(step);
    }

    function fail(msg) {
      cancelAnimationFrame(animId);
      dragging = false; submitting = false; startTime = 0; points = [];
      offset = 0;
      handle.style.transform = 'translateX(0)';
      fill.style.width = '0px';
      piece.style.left = '0px';
      updateAria();
      trackText.textContent = msg;
      hint.textContent = msg;
      // 挑战失效，重新取一个
      get(challengePath).then((c) => { if (c && c.token) challenge.token = c.token; }).catch(() => {});
    }

    async function submit() {
      if (done || submitting) return;
      cancelAnimationFrame(animId);
      const duration = startTime ? (Date.now() - startTime) : 0;
      const aligned = Math.abs(offset - gapX) <= 9;
      if (!aligned) { fail('拼图未对齐，再试一次'); return; }
      if (points.length < 6 || duration < 300) { fail('操作过快，请调整后稍候再确认'); return; }
      submitting = true;
      hint.textContent = '验证中…';
      trackText.textContent = '验证中…';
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

    /* ---------- 拖拽（原有主路径） ---------- */
    handle.addEventListener('pointerdown', (e) => {
      if (done) return;
      cancelAnimationFrame(animId);
      dragging = true;
      startX = e.clientX;
      startLeft = offset;
      startTime = Date.now();
      points = [offset];
      try { handle.setPointerCapture(e.pointerId); } catch (_) { /* 忽略 */ }
      try { handle.focus({ preventScroll: true }); } catch (_) { /* 忽略 */ }
      e.preventDefault();
    });
    handle.addEventListener('pointermove', (e) => {
      if (dragging) setOffset(startLeft + (e.clientX - startX), true);
    });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      lastDragEnd = Date.now();
      submit();
    };
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);

    /* ---------- 键盘（2.1.1）：方向键移动，Enter/Space 提交 ---------- */
    handle.addEventListener('keydown', (e) => {
      if (done) return;
      const step = e.shiftKey ? 10 : 2;
      const move = (t) => {
        e.preventDefault();
        if (!startTime) startTime = Date.now();
        tweenTo(t);
      };
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') move(offset + step);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') move(offset - step);
      else if (e.key === 'Home') move(0);
      else if (e.key === 'End') move(maxX);
      else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        submit();
      }
    });

    /* ---------- 点击轨道定位（2.5.7 单指针不拖拽替代） ---------- */
    track.addEventListener('click', (e) => {
      if (done || dragging || e.target.closest('.sv-handle')) return;
      if (Date.now() - lastDragEnd < 350) return;
      const r = track.getBoundingClientRect();
      if (!startTime) startTime = Date.now();
      // 滑块左侧 2px + 滑块半宽 19px
      tweenTo(e.clientX - r.left - 21);
    });

    mask.querySelector('.sv-confirm').addEventListener('click', () => { submit(); });
    mask.querySelector('.sv-cancel').addEventListener('click', () => {
      cancelAnimationFrame(animId);
      mask.remove();
      resolve(false);
    });
    mask.addEventListener('click', (e) => {
      if (e.target === mask) { cancelAnimationFrame(animId); mask.remove(); resolve(false); }
    });

    updateAria();
  });
}

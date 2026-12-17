/**
 * 前台举报弹窗：帖子 / 回复 / 资源 / 资源评论共用。
 * 登录检查由调用方处理；提交后返回 Promise<boolean>。
 */
import { post, toast, escapeHtml } from './api.js?v=74703f67';

export const REPORT_REASONS = [
  ['spam', '垃圾广告 / 引流'],
  ['illegal', '违法违规'],
  ['porn', '色情低俗'],
  ['abuse', '人身攻击 / 引战'],
  ['piracy', '侵权盗版'],
  ['other', '其他'],
];

export function openReportDialog(targetType, targetId, label = '内容', opts = {}) {
  return new Promise((resolve) => {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal" style="max-width:520px">
        <div class="modal-title">举报${escapeHtml(label)}</div>
        <div class="modal-sub">请选择举报理由，管理员会尽快核实处理；请勿虚假举报。</div>
        <div class="stack gap-12">
          <div class="field">
            <label class="label">举报理由</label>
            <div class="report-reasons" role="radiogroup" aria-label="举报理由">
              ${REPORT_REASONS.map(([v, l]) => `
                <label class="report-reason-opt">
                  <input type="radio" name="report-reason" value="${v}">
                  <span>${escapeHtml(l)}</span>
                </label>`).join('')}
            </div>
          </div>
          <div class="field">
            <label class="label">补充说明（选填，选择「其他」时必填）</label>
            <textarea class="textarea" id="report-detail" rows="3" maxlength="300" placeholder="可以描述具体违规位置或情况，最多 300 字"></textarea>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" type="button" data-x>取消</button>
          <button class="btn btn-primary" type="button" data-ok>提交举报</button>
        </div>
      </div>`;
    document.body.appendChild(mask);

    let onKey = null;
    const close = (v) => {
      if (onKey) document.removeEventListener('keydown', onKey, true);
      mask.remove();
      resolve(v);
    };
    const okBtn = mask.querySelector('[data-ok]');
    mask.querySelector('[data-x]').onclick = () => close(false);
    mask.addEventListener('click', (e) => { if (e.target === mask) close(false); });

    okBtn.onclick = async () => {
      const sel = mask.querySelector('input[name="report-reason"]:checked');
      if (!sel) return toast('请选择举报理由', 'error');
      const reason = sel.value;
      const detail = mask.querySelector('#report-detail').value.trim();
      if (reason === 'other' && detail.length < 2) return toast('选择「其他」时请填写补充说明', 'error');
      okBtn.disabled = true;
      try {
        await post('/api/reports', { targetType, targetId, targetRef: opts.targetRef || '', reason, detail });
        toast('举报已提交，感谢反馈，管理员会尽快核实', 'success');
        close(true);
      } catch (e) {
        toast(e.message, 'error');
        okBtn.disabled = false;
      }
    };

    onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => mask.querySelector('input[name="report-reason"]')?.focus(), 60);
  });
}

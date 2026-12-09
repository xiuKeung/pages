/* 复用计算器逐月计划，不在弹窗中另写还款公式。 */
(() => {
  const buttons = new Map();
  for (const method of ['equal', 'principal']) {
    const anchor = document.getElementById(method === 'equal' ? 'equalMonthly' : 'principalMonthly')?.closest('.monthly')?.querySelector('small');
    if (!anchor) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'monthly-details-open';
    button.dataset.monthlyMethod = method;
    button.textContent = '月供明细';
    button.disabled = true;
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', 'repaymentMonthlyDialog');
    anchor.after(button);
    buttons.set(method, button);
  }

  const dialog = document.createElement('div');
  dialog.id = 'repaymentMonthlyDialog';
  dialog.className = 'monthly-details-dialog';
  dialog.hidden = true;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'repaymentMonthlyTitle');
  dialog.innerHTML = '<section class="monthly-details-panel"><header><div><h2 id="repaymentMonthlyTitle">月供明细</h2><p class="monthly-details-caption"></p></div><button type="button" class="monthly-details-close" aria-label="关闭月供明细">关闭</button></header><div class="monthly-details-scroll" tabindex="0" role="region" aria-label="逐月还款金额"><table><thead></thead><tbody></tbody></table></div></section>';
  document.body.append(dialog);
  const closeButton = dialog.querySelector('.monthly-details-close');
  const scroll = dialog.querySelector('.monthly-details-scroll');
  const money = value => new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.max(0, value));
  const snapshots = new Map();
  let plans = [], combined = false, savedScroll = null, currentMethod = 'principal';

  const close = () => {
    if (dialog.hidden) return;
    dialog.hidden = true;
    if (savedScroll) {
      const state = savedScroll;
      Object.assign(document.body.style, state.body);
      document.documentElement.style.overflow = state.rootOverflow;
      savedScroll = null;
      buttons.get(currentMethod)?.focus({ preventScroll: true });
      window.scrollTo(0, state.top);
    }
  };
  const render = () => {
    const months = plans[0]?.length || 0;
    dialog.querySelector('h2').textContent = `${currentMethod === 'equal' ? '等额本息' : '等额本金'} · 月供明细`;
    dialog.querySelector('.monthly-details-caption').textContent = `共 ${months} 期 · 单位：元 · 左右滑动可查看完整列`;
    const headers = combined ? ['期数', '商贷月供', '公积金月供', '合计月供', '本金合计', '利息合计'] : ['期数', '月供', '本金', '利息'];
    dialog.querySelector('thead').innerHTML = `<tr>${headers.map(label => `<th scope="col">${label}</th>`).join('')}</tr>`;
    dialog.querySelector('tbody').innerHTML = Array.from({ length: months }, (_, index) => {
      const parts = plans.map(plan => plan[index]);
      const sum = key => parts.reduce((value, part) => value + part[key], 0);
      const values = combined
        ? [parts[0].payment, parts[1].payment, sum('payment'), sum('principal'), sum('interest')]
        : [sum('payment'), sum('principal'), sum('interest')];
      return `<tr><th scope="row">第 ${index + 1} 期</th>${values.map(value => `<td>${money(value)}</td>`).join('')}</tr>`;
    }).join('');
  };
  window.MortgageMonthlyDetails = {
    setPlan(method, next, isCombined) {
      snapshots.set(method, { plans: next, combined: isCombined });
      const button = buttons.get(method);
      button.disabled = !next?.[0]?.length || !next.some(plan => plan.some(item => item.principal > 0 && Number.isFinite(item.payment)));
      if (!dialog.hidden && currentMethod === method) {
        if (button.disabled) close();
        else { plans = next; combined = isCombined; render(); }
      }
    }
  };
  buttons.forEach((openButton, method) => openButton.addEventListener('click', () => {
    if (openButton.disabled || !dialog.hidden) return;
    currentMethod = method;
    ({ plans, combined } = snapshots.get(method));
    render();
    savedScroll = {
      top: window.scrollY,
      rootOverflow: document.documentElement.style.overflow,
      body: { position: document.body.style.position, top: document.body.style.top, width: document.body.style.width, overflow: document.body.style.overflow }
    };
    Object.assign(document.body.style, { position: 'fixed', top: `-${savedScroll.top}px`, width: '100%', overflow: 'hidden' });
    document.documentElement.style.overflow = 'hidden';
    dialog.hidden = false;
    scroll.scrollTop = scroll.scrollLeft = 0;
    closeButton.focus({ preventScroll: true });
  }));
  closeButton.addEventListener('click', close);
  dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
  document.addEventListener('keydown', event => {
    if (dialog.hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    if (event.key === 'Tab') {
      if (event.shiftKey && document.activeElement === closeButton) { event.preventDefault(); scroll.focus(); }
      else if (!event.shiftKey && document.activeElement === scroll) { event.preventDefault(); closeButton.focus(); }
    }
  });
})();

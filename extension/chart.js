// Daily bar chart used by the widget and the popup. Built with DOM calls only,
// because X blocks innerHTML through Trusted Types.
globalThis.ReplyPacerChart = {
  css: `
    .chart{position:relative;padding-top:18px}
    .plot{position:relative;display:flex;height:72px}
    .slot{position:relative;flex:1;height:100%;outline:none}
    .bar{position:absolute;left:0;right:0;margin:0 auto;width:calc(100% - 2px);max-width:20px;background:var(--series);border-radius:4px 4px 0 0}
    .bar.down{border-radius:0 0 4px 4px}
    .slot:hover .bar,.slot:focus-visible .bar{filter:brightness(1.15)}
    .zero{position:absolute;left:0;right:0;border-top:1px solid var(--axis);pointer-events:none}
    .goal{position:absolute;left:0;right:0;border-top:1.5px dashed var(--ink-2);pointer-events:none}
    .key{position:absolute;top:0;right:0;font-size:10px;color:var(--ink-2)}
    .key::before{content:'';display:inline-block;width:14px;border-top:1.5px dashed var(--ink-2);vertical-align:middle;margin-right:4px}
    .labels{display:flex;margin-top:4px}
    .labels span{flex:1;text-align:center;font-size:10px;color:var(--ink-2);white-space:nowrap;overflow:visible;width:0}
    .tip{position:absolute;top:0;transform:translateX(-50%);font-size:11px;background:var(--ink);color:var(--surface);padding:2px 6px;border-radius:4px;white-space:nowrap;pointer-events:none;z-index:1}
  `,
  // points: { date, count }, where count can be negative, or null for no data.
  render(root, points, goal, describe = (p) => `${p.count} ${p.count === 1 ? 'reply' : 'replies'}`) {
    const el = (cls, tag = 'div') => Object.assign(document.createElement(tag), { className: cls });
    const values = points.map((p) => p.count || 0);
    const max = Math.max(goal || 0, 1, ...values) * 1.05;
    const min = Math.min(0, ...values) * 1.05;
    const percent = (n) => (n / (max - min)) * 100;
    const zero = percent(-min);
    const chart = el('chart');
    const plot = el('plot');
    const labels = el('labels');
    let tip;
    const hide = () => { if (tip) tip.remove(); tip = null; };
    points.forEach((p, i) => {
      const slot = el('slot');
      const name = p.date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      const text = `${name}: ${describe(p)}`;
      slot.tabIndex = 0;
      slot.setAttribute('role', 'img');
      slot.setAttribute('aria-label', text);
      if (p.count !== null) {
        const bar = el(p.count < 0 ? 'bar down' : 'bar');
        const height = percent(Math.abs(p.count));
        bar.style.height = `${height}%`;
        bar.style.bottom = `${p.count < 0 ? zero - height : zero}%`;
        slot.append(bar);
      }
      const show = () => {
        hide();
        tip = el('tip');
        tip.textContent = text;
        tip.style.left = `${Math.min(70, Math.max(30, ((i + 0.5) / points.length) * 100))}%`;
        chart.append(tip);
      };
      slot.addEventListener('pointerenter', show);
      slot.addEventListener('focus', show);
      slot.addEventListener('pointerleave', hide);
      slot.addEventListener('blur', hide);
      plot.append(slot);
      const label = el('', 'span');
      const fromEnd = points.length - 1 - i;
      if (points.length <= 7) label.textContent = p.date.toLocaleDateString(undefined, { weekday: 'narrow' });
      else if (fromEnd % 7 === 0) label.textContent = p.date.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' });
      labels.append(label);
    });
    const base = el('zero');
    base.style.bottom = `${zero}%`;
    plot.append(base);
    if (goal) {
      const line = el('goal');
      line.style.bottom = `${zero + percent(goal)}%`;
      plot.append(line);
      const key = el('key');
      key.textContent = `Goal ${goal}`;
      chart.append(key);
    }
    chart.append(plot, labels);
    root.replaceChildren(chart);
  },
};

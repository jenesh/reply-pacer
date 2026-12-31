// Draws the shareable image for a daily update, sized for a post on X.
// 1,000 dots stand for the goal. Lit dots are followers, and today's new ones are blue.
globalThis.ReplyPacerCard = function draw(u) {
  const RP = globalThis.ReplyPacer;
  const canvas = Object.assign(document.createElement('canvas'), { width: 1200, height: 675 });
  const c = canvas.getContext('2d');
  const [ink, soft, line, unlit, blue] = ['#f5f7fa', '#98a1ae', '#232933', '#29303b', '#3d9bff'];
  const LEFT = 72;
  const RIGHT = 1128;
  const font = (size, weight, spacing = 0) => {
    c.font = `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    c.letterSpacing = `${spacing}px`;
  };
  const text = (value, x, y, size, color, weight = 500, { align = 'left', spacing = 0 } = {}) => {
    font(size, weight, spacing);
    c.fillStyle = color;
    c.textAlign = align;
    c.fillText(value, x, y);
    return c.measureText(value).width;
  };

  c.fillStyle = '#0c0f14';
  c.fillRect(0, 0, 1200, 675);

  text(`Day ${u.day}`, LEFT, 104, 40, ink, 700, { spacing: -0.5 });
  if (u.handle) text(`@${u.handle}`, RIGHT, 102, 28, soft, 500, { align: 'right' });

  // The number, as large as its column allows.
  const total = RP.formatCount(u.to);
  let size = 230;
  for (font(size, 700, -size * 0.04); c.measureText(total).width > 400 && size > 60; font(size, 700, -size * 0.04)) size -= 4;
  text(total, LEFT - size * 0.04, 366, size, ink, 700, { spacing: -size * 0.04 });
  text(`of ${RP.formatCount(u.goal)} friends on X`, LEFT, 426, 32, soft);

  const [COLUMNS, ROWS, GAP, RADIUS] = [40, 25, 14.6, 4.6];
  const DOTS = COLUMNS * ROWS;
  const dots = (n) => (n > 0 ? Math.min(DOTS, Math.max(1, Math.round((n / u.goal) * DOTS))) : 0);
  const lit = dots(u.to);
  const before = Math.min(lit, dots(u.from));
  const gridLeft = RIGHT - RADIUS - (COLUMNS - 1) * GAP;
  for (let i = 0; i < DOTS; i += 1) {
    c.fillStyle = i < before ? ink : i < lit ? blue : unlit;
    c.beginPath();
    c.arc(gridLeft + (i % COLUMNS) * GAP, 154 + Math.floor(i / COLUMNS) * GAP, RADIUS, 0, Math.PI * 2);
    c.fill();
  }

  c.fillStyle = line;
  c.fillRect(LEFT, 546, RIGHT - LEFT, 2);
  const stats = [
    u.day === 1 ? ['Started from', RP.formatCount(u.start)] : ['New today', RP.signed(u.to - u.from), blue],
    ['Replies', RP.formatCount(u.replies)],
    ['Streak', `${u.streak} ${u.streak === 1 ? 'day' : 'days'}`],
  ];
  let x = LEFT;
  for (const [label, value, color = ink] of stats) {
    const a = text(value, x, 604, 36, color, 700, { spacing: -0.5 });
    const b = text(label, x, 636, 22, soft);
    x += Math.max(a, b) + 72;
  }
  text(`Tracked with ${RP.NAME}`, RIGHT, 636, 22, soft, 500, { align: 'right' });
  return canvas;
};

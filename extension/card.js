// The shareable picture for a daily update, in a few styles. Every style is drawn by
// time: `t` runs from 0 to 1, and 1 is the finished picture. That way the same code
// makes the still image, the live preview and the GIF.
//
// To add a style: write a function (c, u, t) that draws on a 1200x675 canvas, then add it to
// STYLES here and to CARD_STYLES in core.js.
(() => {
  const RP = globalThis.ReplyPacer;
  const [W, H, SECONDS] = [1200, 675, 2.6];
  const INK = '#17181c';
  const COLORS = ['#ff6b5e', '#3f8cff', '#22b573', '#a06bff', '#ff9f1c', '#ff7ac0', '#19b8c9'];

  const clamp = (n) => Math.min(1, Math.max(0, n));
  // The same friend always gets the same look.
  const random = (seed) => { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const pop = (t) => (t >= 1 ? 1 : 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2);
  // When item i of n starts and finishes, spread over most of the clip.
  const turn = (t, i, n, length) => clamp((t - (i / Math.max(1, n)) * (0.9 - length)) / length);

  function text(c, value, x, y, size, color, { weight = 500, align = 'left', spacing = 0, max = 0 } = {}) {
    const font = (s) => { c.font = `${weight} ${s}px system-ui, -apple-system, "Segoe UI", sans-serif`; c.letterSpacing = `${spacing * s}px`; };
    font(size);
    while (max && size > 20 && c.measureText(value).width > max) font(size -= 4);
    c.fillStyle = color;
    c.textAlign = align;
    c.fillText(value, x, y);
    return c.measureText(value).width;
  }
  function box(c, x, y, w, h, r, color) {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  }
  function circle(c, x, y, r, color) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  const plural = (n, word) => `${RP.formatCount(n)} ${n === 1 ? word : { reply: 'replies' }[word] || `${word}s`}`;

  // The words on the left, shared by every style.
  function words(c, u, t, { ink, soft, tag, tagInk, note }) {
    const day = `Day ${u.day}`;
    c.font = '700 34px system-ui, -apple-system, "Segoe UI", sans-serif';
    c.letterSpacing = '0px';
    box(c, 64, 60, c.measureText(day).width + 44, 60, 30, tag);
    text(c, day, 86, 102, 34, tagInk, { weight: 700 });
    const shown = Math.round(u.from + (u.to - u.from) * clamp(t / 0.85));
    text(c, RP.formatCount(shown), 56, 352, 230, ink, { weight: 800, spacing: -0.045, max: 400 });
    text(c, `of ${RP.formatCount(u.goal)} friends on X`, 64, 410, 34, soft, { weight: 600 });
    if (note) text(c, note, 64, 456, 28, soft);
    text(c, plural(u.replies, 'reply'), 64, 566, 32, ink, { weight: 700 });
    text(c, [u.day > 1 && `${RP.signed(u.to - u.from)} followers`, `${plural(u.streak, 'day')} in a row`].filter(Boolean).join(', '), 64, 606, 26, soft);
    text(c, [u.handle && `@${u.handle}`, `made with ${RP.NAME}`].filter(Boolean).join(', '), 1136, 636, 24, soft, { weight: 600, align: 'right' });
  }

  function face(c, x, y, r, color, seed) {
    circle(c, x, y, r, color);
    if (r < 5) return;
    const kind = Math.floor(random(seed + 9) * 5);
    const look = (random(seed + 3) - 0.5) * r * 0.16;
    c.strokeStyle = INK;
    c.lineWidth = Math.max(1, r * 0.09);
    c.lineCap = 'round';
    const arc = (cx, cy, radius, from, to) => { c.beginPath(); c.arc(cx, cy, radius, from, to); c.stroke(); };
    if (kind === 4 && r > 14) { // sunglasses
      box(c, x - r * 0.62 + look, y - r * 0.36, r * 0.54, r * 0.38, r * 0.13, INK);
      box(c, x + r * 0.08 + look, y - r * 0.36, r * 0.54, r * 0.38, r * 0.13, INK);
      box(c, x - r * 0.2 + look, y - r * 0.32, r * 0.4, r * 0.09, 0, INK);
    } else {
      circle(c, x - r * 0.33 + look, y - r * 0.16, r * 0.12, INK);
      if (kind === 3) arc(x + r * 0.33 + look, y - r * 0.1, r * 0.14, Math.PI * 1.1, Math.PI * 1.9); // wink
      else circle(c, x + r * 0.33 + look, y - r * 0.16, r * 0.12, INK);
    }
    if (kind === 1) { // big laugh
      c.fillStyle = INK;
      c.beginPath();
      c.arc(x + look, y + r * 0.16, r * 0.38, 0, Math.PI);
      c.closePath();
      c.fill();
    } else arc(x + look, y + r * 0.08, r * 0.38, Math.PI * 0.15, Math.PI * 0.85);
  }

  // A face for every friend. Today's new ones are in color and pop in.
  function crowd(c, u, t) {
    c.fillStyle = '#ffd94a';
    c.fillRect(0, 0, W, H);
    words(c, u, t, { ink: INK, soft: '#6b5a14', tag: INK, tagInk: '#ffd94a' });
    const [X, Y, w, h] = [500, 48, 652, 536];
    const n = Math.min(1000, u.to);
    if (!n) return;
    let columns = 1;
    while (columns * Math.floor(h / (w / columns)) < n) columns += 1;
    const cell = Math.min(w / columns, 150);
    const across = Math.min(n, Math.floor(w / cell));
    const rows = Math.ceil(n / across);
    const top = Y + (h - rows * cell) / 2;
    const old = Math.round((n * Math.min(u.from, u.to)) / u.to);
    for (let i = 0; i < n; i += 1) {
      const row = Math.floor(i / across);
      const inRow = Math.min(across, n - row * across);
      const x = X + (w - inRow * cell) / 2 + (i % across + 0.5) * cell;
      const isNew = i >= old;
      const p = isNew ? turn(t, i - old, n - old, 0.22) : 1;
      if (p <= 0) continue;
      const wiggle = Math.sin(t * Math.PI * 4 + random(i) * 6) * cell * 0.03 * (1 - t);
      face(c, x, top + (row + 0.5) * cell + wiggle, cell * 0.43 * pop(p), isNew ? COLORS[(i * 3 + row) % COLORS.length] : '#fff6cf', i);
    }
  }

  // Friends drop into a jar. When it is full, the next jar is bigger.
  function jar(c, u, t) {
    c.fillStyle = '#1f1a4a';
    c.fillRect(0, 0, W, H);
    const size = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 50000, 100000].filter((n) => n < u.goal).concat(u.goal).find((n) => n >= u.to) || u.goal;
    const left = Math.max(0, size - u.to);
    const note = left ? `${RP.formatCount(left)} more to fill this jar` : 'This jar is full!';
    words(c, u, t, { ink: '#ffffff', soft: '#b9b2ea', tag: '#ffd94a', tagInk: INK, note });
    const [X, Y, w, h, wall] = [606, 104, 420, 480, 12];
    const total = Math.min(1000, size);
    const [iw, ih] = [w - wall * 2, h - wall * 2 - 24];
    const fits = (r) => {
      const [wide, narrow] = [Math.floor(iw / (2 * r)), Math.floor(iw / (2 * r) - 0.5)];
      const rows = Math.floor((ih - 2 * r) / (r * 1.74)) + 1;
      return Math.ceil(rows / 2) * wide + Math.floor(rows / 2) * Math.max(1, narrow);
    };
    let r = 120;
    while (fits(r) < total) r *= 0.985;
    const wide = Math.floor(iw / (2 * r));
    const narrow = Math.max(1, Math.floor(iw / (2 * r) - 0.5));
    const gap = (iw - wide * 2 * r) / wide; // spread so the balls reach both sides
    const n = Math.min(total, Math.round((u.to * total) / size));
    const old = u.to ? Math.round((n * Math.min(u.from, u.to)) / u.to) : 0;

    box(c, X, Y, w, h, 58, '#2e2769');
    c.save();
    c.beginPath();
    c.rect(X, 0, w, H);
    c.clip();
    let [row, column] = [0, 0];
    for (let i = 0; i < n; i += 1) {
      const odd = row % 2 === 1;
      const x = X + wall + (r * 2 + gap) * (column + (odd ? 1 : 0.5));
      const y = Y + h - wall - r - row * r * 1.74;
      column += 1;
      if (column >= (odd ? narrow : wide)) { row += 1; column = 0; }
      let drop = 0;
      if (i >= old) {
        const p = turn(t, i - old, n - old, 0.3);
        if (p <= 0) continue;
        // Falls, then one small bounce.
        drop = p < 0.7 ? 1 - (p / 0.7) ** 2 : 0.05 * Math.sin(((p - 0.7) / 0.3) * Math.PI);
      }
      const at = y - drop * (y + r * 2);
      circle(c, x, at, r * 0.96, COLORS[Math.floor(random(i + 5) * COLORS.length)]);
      if (r > 9) circle(c, x - r * 0.32, at - r * 0.36, r * 0.16, 'rgba(255,255,255,.65)');
    }
    c.restore();
    c.strokeStyle = '#cfc8ff';
    c.lineWidth = wall;
    c.beginPath();
    c.moveTo(X + 34, Y - 8);
    c.bezierCurveTo(X + 34, Y + 22, X, Y + 22, X, Y + 62);
    c.lineTo(X, Y + h - 56);
    c.quadraticCurveTo(X, Y + h, X + 56, Y + h);
    c.lineTo(X + w - 56, Y + h);
    c.quadraticCurveTo(X + w, Y + h, X + w, Y + h - 56);
    c.lineTo(X + w, Y + 62);
    c.bezierCurveTo(X + w, Y + 22, X + w - 34, Y + 22, X + w - 34, Y - 8);
    c.stroke();
    box(c, X + 14, Y - 32, w - 28, 26, 13, '#cfc8ff');
  }

  // A dot for every friend on the way to the goal.
  function dots(c, u, t) {
    c.fillStyle = '#0c0f14';
    c.fillRect(0, 0, W, H);
    words(c, u, t, { ink: '#f5f7fa', soft: '#98a1ae', tag: '#3d9bff', tagInk: '#06101d' });
    const [COLUMNS, ROWS, GAP, R] = [40, 25, 15.4, 5];
    const count = (n) => (n > 0 ? Math.min(1000, Math.max(1, Math.round((n / u.goal) * 1000))) : 0);
    const lit = count(u.to);
    const old = Math.min(lit, count(u.from));
    const [x0, y0] = [1136 - R - (COLUMNS - 1) * GAP, 124];
    for (let i = 0; i < COLUMNS * ROWS; i += 1) {
      const [x, y] = [x0 + (i % COLUMNS) * GAP, y0 + Math.floor(i / COLUMNS) * GAP];
      const p = i < old ? 1 : i < lit ? turn(t, i - old, lit - old, 0.16) : 0;
      if (p < 1) circle(c, x, y, R, '#29303b');
      if (p > 0) circle(c, x, y, i < old ? R : R * (1 + 1.3 * Math.sin(Math.PI * p)), i < old ? '#f5f7fa' : '#3d9bff');
    }
  }

  const STYLES = { crowd, jar, dots };

  function canvas() { return Object.assign(document.createElement('canvas'), { width: W, height: H }); }
  function draw(target, u, style, t = 1) {
    const c = target.getContext('2d', { willReadFrequently: true });
    c.save();
    (STYLES[style] || crowd)(c, u, t);
    c.restore();
    return target;
  }
  globalThis.ReplyPacerCard = { STYLES, SECONDS, canvas, draw };
})();

// A small GIF maker, so clips can be made in the browser without sending anything anywhere.
// frames: a list of { delay in ms, draw() that returns a canvas }.
globalThis.ReplyPacerGif = async function encode(width, height, frames, onProgress = () => {}) {
  const CLEAR = 255; // this slot means "same as the frame before"
  const pixels = (canvas) => new Uint32Array(canvas.getContext('2d').getImageData(0, 0, width, height).data.buffer);
  const pause = () => new Promise((resolve) => { setTimeout(resolve); });

  // Pick the 255 most used colors across a few frames.
  const bucket = (p) => ((p & 0xf8) >> 3) | ((p & 0xf800) >> 6) | ((p & 0xf80000) >> 9);
  const uses = new Uint32Array(32768);
  const exact = new Map();
  for (const i of new Set([0, 0.3, 0.6].map((part) => Math.floor(part * (frames.length - 1))))) {
    for (const p of pixels(frames[i].draw())) { uses[bucket(p)] += 1; exact.set(p, (exact.get(p) || 0) + 1); }
  }
  const best = new Map(); // the most used exact color of each bucket, so flat areas stay exact
  for (const [p, n] of exact) { const b = bucket(p); if (!best.has(b) || best.get(b)[1] < n) best.set(b, [p, n]); }
  const palette = [...best.entries()].sort((a, b) => uses[b[0]] - uses[a[0]]).slice(0, 255).map(([, [p]]) => [p & 255, (p >> 8) & 255, (p >> 16) & 255]);
  const nearest = new Int16Array(32768).fill(-1);
  const lookup = (p) => {
    const b = bucket(p);
    if (nearest[b] >= 0) return nearest[b];
    const [r, g, bl] = [p & 255, (p >> 8) & 255, (p >> 16) & 255];
    let [at, distance] = [0, Infinity];
    palette.forEach((q, i) => {
      const d = (q[0] - r) ** 2 * 3 + (q[1] - g) ** 2 * 4 + (q[2] - bl) ** 2 * 2;
      if (d < distance) { distance = d; at = i; }
    });
    nearest[b] = at;
    return at;
  };

  let out = new Uint8Array(1 << 20);
  let size = 0;
  const byte = (v) => {
    if (size === out.length) { const bigger = new Uint8Array(out.length * 2); bigger.set(out); out = bigger; }
    out[size] = v;
    size += 1;
  };
  const short = (v) => { byte(v & 255); byte(v >> 8); };
  const ascii = (s) => { for (const ch of s) byte(ch.charCodeAt(0)); };

  ascii('GIF89a');
  short(width); short(height); byte(0xf7); byte(0); byte(0);
  for (let i = 0; i < 256; i += 1) for (let k = 0; k < 3; k += 1) byte(palette[i]?.[k] ?? 0);
  byte(0x21); byte(0xff); byte(11); ascii('NETSCAPE2.0'); byte(3); byte(1); short(0); byte(0); // loop forever

  function compress(data) {
    byte(8);
    const start = size;
    byte(0);
    let [block, bits, held] = [0, 0, 0];
    let blockAt = start;
    const put = (v) => {
      if (block === 255) { out[blockAt] = 255; blockAt = size; byte(0); block = 0; }
      byte(v);
      block += 1;
    };
    const code = (value, length) => {
      held |= value << bits;
      bits += length;
      while (bits >= 8) { put(held & 255); held >>>= 8; bits -= 8; }
    };
    const HASH = 1 << 14;
    const keys = new Int32Array(HASH).fill(-1);
    const values = new Int16Array(HASH);
    let [next, length] = [258, 9];
    code(256, 9);
    let prefix = data[0];
    for (let i = 1; i < data.length; i += 1) {
      const key = (prefix << 8) | data[i];
      let slot = (Math.imul(key, 0x9e3779b1) >>> 18) & (HASH - 1);
      while (keys[slot] !== -1 && keys[slot] !== key) slot = (slot + 1) & (HASH - 1);
      if (keys[slot] === key) { prefix = values[slot]; continue; }
      code(prefix, length);
      if (next < 4096) {
        keys[slot] = key;
        values[slot] = next;
        if (next === 1 << length) length += 1;
        next += 1;
      } else {
        code(256, length);
        keys.fill(-1);
        next = 258;
        length = 9;
      }
      prefix = data[i];
    }
    code(prefix, length);
    code(257, length);
    if (bits) put(held & 255);
    out[blockAt] = block;
    if (block) byte(0);
  }

  let before = null;
  for (const [index, frame] of frames.entries()) {
    const image = pixels(frame.draw());
    const now = new Uint8Array(image.length);
    for (let i = 0; i < image.length; i += 1) now[i] = lookup(image[i]);
    // Only store the part that changed.
    let [x1, y1, x2, y2] = before ? [width, height, -1, -1] : [0, 0, width - 1, height - 1];
    if (before) {
      for (let i = 0; i < now.length; i += 1) {
        if (now[i] === before[i]) continue;
        const x = i % width;
        const y = (i / width) | 0;
        if (x < x1) x1 = x;
        if (x > x2) x2 = x;
        if (y < y1) y1 = y;
        y2 = y;
      }
      if (x2 < 0) [x1, y1, x2, y2] = [0, 0, 0, 0];
    }
    const [w, h] = [x2 - x1 + 1, y2 - y1 + 1];
    const part = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = (y + y1) * width + x + x1;
        part[y * w + x] = before && now[i] === before[i] ? CLEAR : now[i];
      }
    }
    byte(0x21); byte(0xf9); byte(4); byte(0x05); short(Math.round(frame.delay / 10)); byte(CLEAR); byte(0);
    byte(0x2c); short(x1); short(y1); short(w); short(h); byte(0);
    compress(part);
    before = now;
    onProgress((index + 1) / frames.length);
    await pause();
  }
  byte(0x3b);
  return new Blob([out.slice(0, size)], { type: 'image/gif' });
};

// Starts on the finished picture (it is what people see before a clip plays), then builds it up.
globalThis.ReplyPacerClip = function clip(u, style, onProgress) {
  const Card = globalThis.ReplyPacerCard;
  const target = Card.canvas();
  const FPS = 20;
  const count = Math.round(Card.SECONDS * FPS);
  const at = (t, delay) => ({ delay, draw: () => Card.draw(target, u, style, t) });
  const frames = [at(1, 900), ...Array.from({ length: count }, (_, i) => at(i / count, 1000 / FPS)), at(1, 2600)];
  return globalThis.ReplyPacerGif(target.width, target.height, frames, onProgress);
};

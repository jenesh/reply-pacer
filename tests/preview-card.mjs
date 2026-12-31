// Draws every style at several stages, and makes a GIF of each: node tests/preview-card.mjs FOLDER
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
const out = process.argv[2] || 'tests/output';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
page.on('pageerror', (e) => console.log('ERROR', e.message));
for (const f of ['core', 'card', 'gif']) await page.addScriptTag({ path: new URL(`../extension/${f}.js`, import.meta.url).pathname });
await page.evaluate(() => {
  document.body.style.cssText = 'margin:0;display:grid;grid-template-columns:repeat(3,1fr);gap:8px;background:#888';
  const base = { start: 0, goal: 1000, handle: 'techwithjenesh' };
  globalThis.first = { ...base, day: 1, from: 0, to: 18, replies: 50, streak: 1 };
  const stages = [[first, 1], [first, 0.45], [{ ...base, day: 9, from: 121, to: 143, replies: 62, streak: 9 }, 1], [{ ...base, day: 41, from: 655, to: 640, replies: 1204, streak: 12 }, 1], [{ ...base, day: 300, from: 48210, to: 48655, goal: 50000, replies: 90, streak: 300 }, 1]];
  for (const [u, t] of stages) for (const style of Object.keys(ReplyPacerCard.STYLES)) { const card = ReplyPacerCard.draw(ReplyPacerCard.canvas(), u, style, t); card.style.width = '100%'; document.body.append(card); }
});
await page.screenshot({ path: `${out}/styles.png`, fullPage: true });
const names = await page.evaluate(() => Object.keys(ReplyPacerCard.STYLES));
for (const style of names) {
  const { png, gif, ms } = await page.evaluate(async (s) => {
    const url = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
    const begin = performance.now();
    const clip = await ReplyPacerClip(first, s);
    return { ms: performance.now() - begin, gif: await url(clip), png: ReplyPacerCard.draw(ReplyPacerCard.canvas(), first, s).toDataURL('image/png') };
  }, style);
  for (const [kind, data] of [['png', png], ['gif', gif]]) writeFileSync(`${out}/${style}.${kind}`, Buffer.from(data.split(',')[1], 'base64'));
  console.log(style, 'gif', Math.round(gif.length * 0.75 / 1024), 'KB', Math.round(ms), 'ms');
}
await browser.close();

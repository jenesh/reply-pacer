// Draws the daily image at several stages into one picture: node tests/preview-card.mjs OUTPUT.png
import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chromium', args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1220, height: 690 } });
for (const f of ['core', 'card']) await page.addScriptTag({ path: new URL(`../extension/${f}.js`, import.meta.url).pathname });
await page.evaluate(() => {
  document.body.style.cssText = 'margin:0;display:grid;grid-template-columns:1fr 1fr;gap:10px;background:#888';
  const base = { start: 0, goal: 1000, handle: 'techwithjenesh' };
  for (const u of [
    { day: 1, from: 0, to: 18, replies: 50, streak: 1 }, { day: 9, from: 121, to: 143, replies: 62, streak: 9 },
    { day: 41, from: 655, to: 640, replies: 1204, streak: 12 }, { day: 300, from: 48210, to: 48655, replies: 90, streak: 300, goal: 50000 },
  ]) { const card = ReplyPacerCard({ ...base, ...u }); card.style.width = '100%'; document.body.append(card); }
});
await page.screenshot({ path: process.argv[2] });
await page.evaluate(() => { document.body.style.display = 'block'; [...document.querySelectorAll('canvas')].slice(1).forEach((c) => c.remove()); });
await page.locator('canvas').screenshot({ path: process.argv[2].replace('.png', '-day1.png') });
await browser.close();

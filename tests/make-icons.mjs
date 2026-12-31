import { chromium } from 'playwright';
const b = await chromium.launch();
for (const s of [16, 48, 128]) {
  const p = await b.newPage({ viewport: { width: s, height: s } });
  await p.setContent(`<style>body{margin:0}svg{display:block}</style><svg width="${s}" height="${s}" viewBox="0 0 128 128"><rect width="128" height="128" rx="30" fill="#257de0"/><circle cx="64" cy="64" r="36" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="13"/><path d="M64 28a36 36 0 1 1-34 48" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round"/></svg>`);
  await p.screenshot({ path: new URL(`../extension/icons/${s}.png`, import.meta.url).pathname, omitBackground: true });
}
await b.close();

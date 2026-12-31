// The countdown must fit inside the Reply button and never cover the letter counter next to it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { output } from './harness.mjs';
const css = process.env.CSS || new URL('../extension/content.css', import.meta.url).pathname;
// Same layout as X: a row pushed to the right, a round letter counter, then the button.
const row = (label, height, pad) => `<div style="display:flex;justify-content:flex-end;align-items:center;width:320px;margin:14px">
<i class="counter" style="flex:none;width:20px;height:20px;border:2px solid #555;border-radius:50%;margin-right:12px"></i>
<button ${label ? `data-rp-wait="${label}"` : ''} style="display:flex;flex-direction:column;justify-content:center;box-sizing:border-box;height:${height}px;min-width:${height}px;padding:0 ${pad}px;border:1px solid #fff;border-radius:9999px;background:#eff3f4;opacity:.5;overflow:hidden">
<div style="display:flex;justify-content:center;font:700 15px system-ui"><span>Reply</span></div></button></div>`;
const labels = ['', 'Queue 0:05', 'Queue 1:24', 'Queue 12:34', 'Queue 1:23:45'];
const b = await chromium.launch();
try {
  const page = await b.newPage({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2 });
  await page.setContent(`<style>${readFileSync(css, 'utf8')}</style><body style="margin:0;background:#000">${[[36, 16], [32, 14]].map(([h, p]) => labels.map((l) => row(l, h, p)).join('')).join('')}`);
  await page.screenshot({ path: output + 'button.png' });
  const sizes = await page.evaluate(() => [...document.querySelectorAll('button')].map((el) => {
    const box = el.getBoundingClientRect(); const label = el.dataset.rpWait || '';
    const probe = Object.assign(document.createElement('span'), { textContent: label }); probe.style.cssText = `position:absolute;white-space:nowrap;font:${getComputedStyle(el, '::after').font}`;
    document.body.append(probe); const text = probe.getBoundingClientRect().width; probe.remove();
    return { label, text, width: box.width, height: box.height, gap: box.left - el.previousElementSibling.getBoundingClientRect().right, over: getComputedStyle(el, '::after').position === 'absolute', hidden: getComputedStyle(el.firstElementChild).display === 'none' };
  }));
  sizes.forEach((s, i) => {
    assert.equal(s.height, i < labels.length ? 36 : 32, 'height stays the same');
    assert.ok(s.gap >= 11, `counter is not covered: ${JSON.stringify(s)}`);
    assert.equal(s.hidden, !!s.label, 'X\'s own word is back after the wait');
    if (s.label) assert.ok(!s.over && s.width >= s.text + 24, `text fits: ${JSON.stringify(s)}`);
  });
  console.log('ok the countdown fits the button, at both sizes and all lengths');
} finally { await b.close(); }

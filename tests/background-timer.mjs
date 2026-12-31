// The slow path: waits over 35 seconds use a Chrome alarm. Takes about 40 seconds.
import assert from 'node:assert/strict';
import { start, until } from './harness.mjs';
const t = await start();
try {
  await t.worker.evaluate(() => chrome.storage.local.set({ settings: { cooldownMode: 'fixed', fixedSec: 37 } }));
  const page = await t.open('https://x.com/a/status/1');
  await page.locator('#reply-pacer .count').waitFor();
  await page.evaluate(() => api('xhr'));
  assert.ok(await until(async () => (await t.store()).cooldown));
  assert.equal((await t.store()).cooldown.pinged, false);
  assert.ok(await until(async () => (await t.store()).cooldown.pinged, 45000));
  const s = await t.store();
  console.log('ok long cooldown pinged', Date.now() - s.cooldown.until, 'ms after it ended');
} finally { await t.stop(); }

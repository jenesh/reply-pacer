// Migration, two accounts, growth, backup and the welcome page.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { start, count, until, sleep, output } from './harness.mjs';
const t = await start();
const ok = (name) => console.log('ok', name);
const run = (fn, arg) => t.worker.evaluate(fn, arg);
try {
  await t.welcome.setViewportSize({ width: 700, height: 960 });
  await t.welcome.getByLabel('Raise goal').click();
  assert.ok(await until(async () => (await t.store()).settings?.goal === 21)); ok('welcome page opens on install and saves');
  await t.welcome.screenshot({ path: output + 'welcome.png', fullPage: true });

  // Data exactly as version 0.4 stored it.
  await run(async () => {
    const RP = globalThis.ReplyPacer; const day = (n) => RP.dayKey(RP.daysAgo(n));
    await chrome.storage.local.clear();
    await chrome.storage.local.set({ settings: { goal: 2, cooldownMode: 'off' }, account: { id: '7', followers: 1222, following: 321, at: Date.now() - 8 * 864e5 }, lastPostAt: 1e12,
      ['day:' + day(1)]: { goal: 2, replies: [{ id: '1', at: 1 }, { id: '2', at: 2 }] }, ['day:' + day(0)]: { goal: 2, replies: [{ id: '3', at: 3 }] } });
    await enqueue(migrate); await enqueue(migrate);
  });
  let s = await t.store();
  assert.equal(count(s), 3);
  assert.deepEqual([s.activeId, s.lastPosts['7'], s.accounts['7'].followers, 'account' in s, 'lastPostAt' in s], ['7', 1e12, 1222, false, false]);
  assert.ok(Object.keys(s).filter((k) => k.startsWith('day:')).every((k) => k.startsWith('day:7:'))); ok('old history moves over with nothing lost');

  const page = await t.open('https://x.com/ana/status/11');
  const shown = () => page.locator('#reply-pacer .count').textContent();
  await page.locator('#reply-pacer .count').waitFor();
  await page.evaluate(() => api('xhr'));
  assert.ok(await until(async () => (await shown()) === '2'));
  assert.match(await page.locator('#reply-pacer .change').textContent(), /^\+12 since /); ok('follower growth shows');

  await run(() => enqueue(() => queueAdd({ targetId: '5', author: 'zed', text: 'from account 7' })));
  assert.ok(await until(async () => (await page.locator('#reply-pacer .queue li').count()) === 1));
  await run(() => enqueue(() => saveAccount({ id: '8', handle: 'second', followers: 50, following: 60 }, true)));
  assert.ok(await until(async () => (await shown()) === '0'));
  assert.equal(await page.locator('#reply-pacer .queue li').count(), 0); ok('a second account has its own count and queue');
  await run(async () => { const q = (await chrome.storage.local.get('queue')).queue[0]; globalThis.openedUrl = null; await enqueue(() => queueOpen(q.id)); });
  assert.equal(await t.openedUrl(), null); ok('a queued reply cannot open under the wrong account');

  const popup = await t.open(`chrome-extension://${t.id}/popup.html`);
  await popup.setViewportSize({ width: 340, height: 1100 });
  await popup.locator('#account').selectOption('7');
  assert.ok(await until(async () => (await popup.locator('#count').textContent()) === '2')); ok('popup can show either account');
  await popup.screenshot({ path: output + 'popup-accounts.png', fullPage: true });

  await popup.getByRole('tab', { name: 'Settings' }).click();
  const [download] = await Promise.all([popup.waitForEvent('download'), popup.locator('#export').click()]);
  const file = output + 'backup.json';
  await download.saveAs(file);
  assert.ok(!readFileSync(file, 'utf8').includes('from account 7')); ok('export downloads, without queued text');
  const total = count(await t.store());
  const importer = await t.open(`chrome-extension://${t.id}/import.html`);
  const result = importer.locator('#result');
  await importer.locator('#file').setInputFiles(file);
  await importer.getByText('Done. 0 replies added.').waitFor();
  assert.equal(count(await t.store()), total); ok('importing twice adds nothing');
  await run(() => chrome.storage.local.clear());
  await importer.locator('#file').setInputFiles(file);
  await importer.getByText(`Done. ${total} replies added.`).waitFor();
  s = await t.store();
  assert.deepEqual([count(s), s.settings.goal, s.accounts['8'].handle], [total, 2, 'second']); ok('a wiped browser is fully restored');
  writeFileSync(output + 'bad.json', '{"hello":1}');
  await importer.locator('#file').setInputFiles(output + 'bad.json');
  await importer.getByText('Nothing was imported.').waitFor();
  assert.match(await result.textContent(), /not a Reply Pacer backup/);
  assert.equal(count(await t.store()), total); ok('a wrong file changes nothing');

  await run(async () => { await chrome.storage.local.clear(); await enqueue(() => recordReply('900')); });
  assert.ok(Object.keys(await t.store()).some((k) => k.startsWith('day:unknown:')));
  await run(() => enqueue(() => saveAccount({ id: '7', handle: 'ana', followers: 1, following: 1 }, true)));
  await sleep(100);
  assert.deepEqual(Object.keys(await t.store()).filter((k) => k.startsWith('day:')).map((k) => k.slice(0, 6)), ['day:7:']); ok('early replies join the account once it is known');
  assert.deepEqual(t.errors, []); ok('no page errors');
} finally { await t.stop(); }

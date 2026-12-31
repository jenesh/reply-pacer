// Fills a reply into the real Draft.js editor.
import assert from 'node:assert/strict';
import { start, until, sleep } from './harness.mjs';
const t = await start({ draft: true });
const ok = (name) => console.log('ok', name);
const run = (fn, arg) => t.worker.evaluate(fn, arg);
try {
  await run(() => chrome.storage.local.set({ settings: { cooldownMode: 'off' } }));
  const feed = await t.open('https://x.com/home');
  const text = 'Great point & 100% true? #yes @bob\nSecond line 🚀';
  const queue = async (id, body = text) => { await run((q) => enqueue(() => queueAdd(q)), { targetId: id, author: 'zed', text: body }); };
  await queue('55'); await queue('66', 'second one'); await queue('77', 'third');
  const next = (p) => p.locator('#reply-pacer .next:not(.backup)').first();
  await next(feed).waitFor();
  const [tab] = await Promise.all([t.ctx.waitForEvent('page'), next(feed).click()]);
  const go = async (id) => { assert.ok(await until(async () => (await t.openedUrl()).endsWith(`/status/${id}`))); await tab.goto(await t.openedUrl()); };
  await go(55);
  assert.ok(await until(() => tab.evaluate((v) => window.editorText === v, text))); ok('the editor registers the exact text, with line breaks and emoji');
  await sleep(600);
  assert.equal(await tab.evaluate(() => window.editorText), text); ok('it is filled in once, not twice');
  assert.match(await tab.locator('#reply-pacer .note').textContent(), /Press Reply/);
  assert.equal((await t.store()).queue.length, 3); ok('nothing is sent until you press Reply');
  await tab.getByTestId('tweetButtonInline').click();
  assert.ok(await until(async () => (await t.store()).queue.length === 2));
  const pages = t.ctx.pages().length;
  await next(tab).click(); await go(66);
  assert.ok(await until(() => tab.evaluate(() => window.editorText === 'second one')));
  assert.equal(t.ctx.pages().length, pages); ok('the next one reuses the reply tab');

  await run(() => enqueue(() => saveSettings({ closeAfterReply: true })));
  await tab.getByTestId('tweetButtonInline').click();
  assert.ok(await until(() => tab.isClosed())); ok('closes only if you turn that on');

  // A visit that did not come from the queue is left alone.
  const other = await t.open('https://x.com/zed/status/77');
  await sleep(1600);
  assert.equal(await other.evaluate(() => window.editorText), ''); ok('other posts are never filled in');
  assert.deepEqual(t.errors, []); ok('no page errors');
} finally { await t.stop(); }

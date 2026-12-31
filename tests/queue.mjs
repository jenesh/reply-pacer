import assert from 'node:assert/strict';
import { start, count, sleep, until, output } from './harness.mjs';
const t = await start();
const { store } = t;
const ok = (name) => console.log('ok', name);
const queued = async () => (await store()).queue || [];
try {
  await t.worker.evaluate(() => chrome.storage.local.set({ settings: { goal: 5, cooldownMode: 'fixed', fixedSec: 6 } }));
  const page = await t.open('https://x.com/ana/status/11');
  await page.locator('#reply-pacer .count').waitFor();
  const box = page.getByTestId('tweetTextarea_0');
  const button = page.getByTestId('tweetButtonInline');
  await button.click();
  assert.ok(await until(async () => /^Queue 0:/.test(await button.getAttribute('data-rp-wait'))));

  const text = 'Great point & 100% true? #yes\nSecond line 🚀';
  await box.evaluate((el, v) => { el.replaceChildren(...v.split('\n').map((l) => Object.assign(document.createElement('div'), { textContent: l }))); [...el.children].forEach((d) => d.setAttribute('data-block', 'true')); }, text);
  await button.click();
  assert.ok(await until(async () => (await queued()).length === 1));
  const [first] = await queued();
  assert.deepEqual([first.targetId, first.author, first.text], ['11', 'ana', text]); ok('queues the text and the right post');
  assert.ok(await until(async () => (await box.innerText()).trim() === '')); ok('box is emptied after saving');
  await button.click(); await sleep(200);
  assert.equal((await queued()).length, 1); ok('empty replies are not queued');

  // Pop-up box: direct link, then handle match only, then a mismatch.
  const popup = (link, handle, body) => page.evaluate(async ([l, h, b]) => {
    const node = (tag, attrs, ...kids) => { const n = document.createElement(tag); for (const k in attrs) n.setAttribute(k, attrs[k]); n.append(...kids); return n; };
    const a = (u) => node('a', { href: u }, node('time', {}, '1h'));
    const feed = node('article', { 'data-testid': 'tweet' }, a('/bob/status/22'), node('button', { 'data-testid': 'reply' }, 'r'));
    document.body.append(feed); feed.querySelector('button').click(); feed.remove();
    const send = node('button', { 'data-testid': 'tweetButton' }, 'Reply');
    const box = node('div', { role: 'dialog' }, node('article', { 'data-testid': 'tweet' }, ...(l ? [a(l)] : []), h), node('div', { 'data-testid': 'tweetTextarea_0', contenteditable: 'true' }, b), send);
    document.body.append(box); send.click();
    await new Promise((r) => setTimeout(r, 250)); box.remove();
  }, [link, handle, body]);
  await popup('/cy/status/33', '@cy', 'direct');
  await popup('', '@bob', 'by handle');
  await popup('', '@someoneelse', 'must not queue');
  assert.deepEqual((await queued()).slice(1).map((q) => [q.author, q.targetId, q.text]), [['cy', '33', 'direct'], ['bob', '22', 'by handle']]); ok('pop-up replies find the right post, and never guess');
  await page.screenshot({ path: output + 'queue-waiting.png' });
  assert.equal(await page.locator('#reply-pacer .next:not(.backup)').isVisible(), false); ok('cannot open the next one while waiting');

  await page.locator('#reply-pacer .next:not(.backup)').waitFor({ timeout: 8000 });
  await page.screenshot({ path: output + 'queue-ready.png' });
  const before = count(await store());
  await sleep(500);
  assert.equal(count(await store()), before); ok('nothing sends by itself');
  const [tab] = await Promise.all([t.ctx.waitForEvent('page'), page.locator('#reply-pacer .next:not(.backup)').click()]);
  await until(async () => /x\.com/.test(await t.openedUrl()));
  assert.equal(await t.openedUrl(), 'https://x.com/ana/status/11');
  await tab.goto(`${await t.openedUrl()}?empty=1`);
  assert.ok(await until(async () => (await tab.getByTestId('tweetTextarea_0').innerText()).startsWith('Great point & 100%'))); ok('opens the post itself, filled in');
  await sleep(300);
  assert.equal((await queued()).length, 3); ok('stays queued until X confirms');
  await tab.getByTestId('tweetButtonInline').click();
  assert.ok(await until(async () => (await queued()).length === 2));
  assert.equal(count(await store()), before + 1);
  assert.ok((await store()).cooldown.until > Date.now()); ok('sent reply leaves the queue, counts, and restarts the cooldown');
  await sleep(1600);
  assert.equal(tab.isClosed(), false); ok('the post stays open, to like or follow');
  await page.locator('#reply-pacer .queue button').first().click();
  assert.ok(await until(async () => (await queued()).length === 1)); ok('remove works');
  assert.deepEqual(t.errors, []); ok('no page errors');
} finally { await t.stop(); }

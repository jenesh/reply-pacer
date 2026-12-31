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
  await page.locator('#reply-pacer .queue [data-do=remove]').first().click();
  assert.ok(await until(async () => (await queued()).length === 1)); ok('remove works');

  // Order: four replies here, plus one from another account that must never move or go away.
  await t.worker.evaluate(() => chrome.storage.local.get(['queue', 'activeId']).then(({ activeId }) => chrome.storage.local.set({
    queue: [['x', 'other'], ...'abcd'.split('').map((id) => [id, activeId])].map(([id, accountId], i) => ({ id, accountId, targetId: String(50 + i), author: id, text: `reply ${id}`, at: 1 })) })));
  const order = async () => (await queued()).map((q) => q.id).join('');
  const rows = page.locator('#reply-pacer .queue li');
  const shown = async () => (await rows.locator('span').allTextContents()).map((s) => s[1]).join('');
  const settles = (want) => until(async () => await order() === `x${want}` && await shown() === want);
  await page.bringToFront();
  assert.ok(await settles('abcd'));
  assert.equal(await rows.first().locator('[data-do=up]').count(), 0);
  await rows.nth(2).locator('[data-do=up]').click();
  assert.ok(await settles('acbd'), await order()); ok('the arrow moves a reply up');
  const drag = async (from, to, edge) => {
    const a = await rows.nth(from).locator('span').boundingBox(); const b = await rows.nth(to).boundingBox();
    await page.mouse.move(a.x + 20, a.y + a.height / 2); await page.mouse.down();
    await page.mouse.move(b.x + 20, b.y + b.height / 2, { steps: 6 }); await page.mouse.move(b.x + 20, edge === 'top' ? b.y + 1 : b.y + b.height - 1, { steps: 3 });
  };
  await drag(0, 3, 'bottom');
  await page.screenshot({ path: output + 'queue-drag.png' });
  assert.equal(await order(), 'xacbd'); await page.mouse.up();
  assert.ok(await settles('cbda'), await order()); ok('drag to the bottom, saved when let go');
  await drag(3, 1, 'top'); await page.mouse.up();
  assert.ok(await settles('cabd'), await order()); ok('drag up to the middle');
  await drag(1, 1, 'top'); await page.mouse.up(); await sleep(300);
  assert.ok(await settles('cabd')); ok('letting go in the same spot changes nothing');
  await page.locator('#reply-pacer .queue [data-do=up]').last().focus(); await page.keyboard.press('Enter');
  assert.ok(await settles('cadb'));
  await page.keyboard.press('Enter'); assert.ok(await settles('cdab'), await order()); ok('works with the keyboard, and keeps its place');
  assert.match(await page.locator('#reply-pacer .next:not(.backup)').textContent(), /@c$/); ok('the top one is next');
  const clear = page.locator('#reply-pacer .queue-head button');
  await clear.click(); await sleep(200);
  assert.equal(await clear.textContent(), 'Delete all 4?'); assert.equal(await order(), 'xcdab');
  assert.ok(await until(async () => await clear.textContent() === 'Clear all')); ok('clear all asks first, and forgets if you wait');
  await clear.click(); await clear.click();
  assert.ok(await until(async () => await order() === 'x')); ok('clear all empties this account only');
  assert.deepEqual(t.errors, []); ok('no page errors');
} finally { await t.stop(); }

import assert from 'node:assert/strict';
import { start, count, sleep, until, output } from './harness.mjs';
const t = await start();
const { worker, store } = t;
const set = (s) => worker.evaluate((v) => chrome.storage.local.set(v), s);
const ok = (name) => console.log('ok', name);
try {
  await set({ settings: { goal: 5, cooldownMode: 'off' } });
  const page = await t.open('https://x.com/a/status/1');
  await page.locator('#reply-pacer .count').waitFor();

  await page.evaluate(async () => {
    await api('xhr'); await api('fetch'); await api('fetch', { op: 'CreateNoteTweet' });
    await api('xhr', { id: 555 }); await api('xhr', { id: 555 }); // duplicate
    await api('fetch', { fail: true }); await api('xhr', { fail: true });
    await api('xhr', { reply: null }); // normal post
    await api('xhr', { to: '7' }); // own thread
  });
  await sleep(400);
  assert.equal(count(await store()), 4); ok('counts only confirmed replies to other people');

  const second = await t.open('https://x.com/a/status/2');
  await Promise.all([page, second].map((p, i) => p.evaluate((b) => Promise.all([1, 2, 3, 4, 5].map((n) => api('fetch', { id: b + n }))), 1000 * (i + 1))));
  await until(async () => count(await store()) === 14);
  assert.equal(count(await store()), 14); ok('two tabs at once lose nothing');
  assert.equal(await page.locator('#reply-pacer .count').textContent(), '14'); ok('widget updates live');

  await set({ settings: { goal: 5, cooldownMode: 'fixed', fixedSec: 4 } });
  await sleep(150);
  const button = page.getByTestId('tweetButtonInline');
  await button.click();
  assert.ok(await until(() => button.getAttribute('data-rp-wait')));
  await button.click();
  await page.getByTestId('tweetTextarea_0').press('Meta+Enter');
  assert.equal(await page.evaluate(() => sends), 1); ok('click and keyboard shortcut are blocked while waiting');
  assert.ok(await until(() => second.getByTestId('tweetButtonInline').getAttribute('data-rp-wait'))); ok('cooldown covers other tabs');
  await page.screenshot({ path: output + 'widget-dark.png' });
  assert.ok(await until(async () => (await store()).cooldown.pinged, 6000));
  assert.ok(await worker.evaluate(() => chrome.offscreen.hasDocument())); ok('sound player starts when the wait ends');
  await sleep(300);
  await page.getByTestId('tweetTextarea_0').press('Meta+Enter');
  assert.equal(await page.evaluate(() => sends), 2); ok('replying works again');

  await until(() => button.getAttribute('data-rp-wait'));
  await page.evaluate(() => history.pushState({}, '', '/home'));
  await sleep(400);
  assert.equal(await button.getAttribute('data-rp-wait'), null);
  await button.click();
  assert.equal(await page.evaluate(() => sends), 3); ok('normal posts are never blocked');
  // Pop-up box on the home feed: it is a reply only when it shows the post being answered.
  const marks = await page.evaluate(async () => {
    const make = (withTweet) => {
      const box = document.createElement('div');
      box.setAttribute('role', 'dialog');
      if (withTweet) box.append(Object.assign(document.createElement('article'), { textContent: 'Original post' }));
      if (withTweet) box.firstChild.dataset.testid = 'tweet';
      const b = document.createElement('button');
      b.dataset.testid = 'tweetButton';
      box.append(b); document.body.append(box);
      return b;
    };
    const [reply, post] = [make(true), make(false)];
    await new Promise((r) => setTimeout(r, 600));
    const found = [reply.hasAttribute('data-rp-wait'), post.hasAttribute('data-rp-wait')];
    reply.parentElement.remove(); post.parentElement.remove();
    return found;
  });
  assert.deepEqual(marks, [true, false]); ok('pop-up replies wait, pop-up posts do not');
  await page.evaluate(() => history.pushState({}, '', '/a/status/1'));

  await page.locator('#reply-pacer .skip').click();
  assert.ok(await until(async () => (await store()).cooldown.until === 0)); ok('skip ends the wait');

  const head = await page.locator('#reply-pacer .count').boundingBox();
  await page.mouse.move(head.x + 5, head.y + 5); await page.mouse.down(); await page.mouse.move(80, 60, { steps: 5 }); await page.mouse.up();
  assert.ok(await until(async () => (await store()).settings.position === 'top-left')); ok('dragging snaps to a corner');
  const again = await page.locator('#reply-pacer .count').boundingBox();
  await page.mouse.move(again.x + 5, again.y + 5); await page.mouse.down(); await page.mouse.move(1000, 420, { steps: 5 }); await page.mouse.up();
  assert.ok(await until(async () => (await store()).settings.position === 'bottom-right')); ok('dragging reaches the opposite corner');
  await set({ settings: { ...(await store()).settings, position: 'top-left' } });

  // A month of sample history for the graph check.
  await worker.evaluate(() => {
    const RP = globalThis.ReplyPacer; const out = {};
    for (let n = 1; n < 30; n++) out['day:7:' + RP.dayKey(RP.daysAgo(n))] = { goal: 5, replies: Array.from({ length: n === 9 ? 0 : 5 + ((n * 7) % 11) }, (_, i) => ({ id: n + '-' + i, at: 0 })) };
    return chrome.storage.local.set(out);
  });
  const popup = await t.open(`chrome-extension://${t.id}/popup.html`);
  await popup.setViewportSize({ width: 320, height: 720 });
  await popup.locator('#chart .bar').first().waitFor();
  assert.match(await popup.locator('#facts').textContent(), /^9 day streak/); ok('streak shows in popup');
  await popup.getByRole('tab', { name: 'Settings' }).click();
  await popup.getByText('Random', { exact: true }).click();
  const longest = popup.locator('[data-duration=maxSec] input');
  for (const [i, v] of [[0, '2'], [1, '5'], [2, '30']]) { await longest.nth(i).fill(v); await longest.nth(i).press('Tab'); await sleep(150); }
  assert.equal((await store()).settings.maxSec, 7530);
  await popup.reload(); await popup.locator('#chart .bar').first().waitFor();
  await popup.getByRole('tab', { name: 'Settings' }).click();
  assert.deepEqual(await longest.evaluateAll((els) => els.map((e) => e.value)), ['2', '5', '30']); ok('hours, minutes and seconds save and reload');
  await popup.screenshot({ path: output + 'popup-7.png', fullPage: true });
  await popup.emulateMedia({ colorScheme: 'dark' });
  await popup.screenshot({ path: output + 'popup-dark.png', fullPage: true });
  await popup.getByRole('tab', { name: 'Stats' }).click();
  await popup.getByText('30 days').click();
  await until(async () => (await popup.locator('#chart .bar').count()) === 30);
  await popup.locator('#chart .slot').nth(12).hover();
  await popup.screenshot({ path: output + 'popup-30.png', fullPage: true });
  await popup.getByRole('tab', { name: 'Settings' }).click();
  await popup.locator('#form input[name=goal]').fill('30');
  assert.ok(await until(async () => (await store()).settings.goal === 30)); ok('settings save while typing, without leaving the box');
  assert.equal(await popup.locator('#saved.show').textContent(), 'Saved ✓'); ok('shows a saved message');
  await popup.locator('#form input[name=goal]').fill('');
  await popup.locator('#form input[name=goal]').press('Tab');
  assert.ok(await until(async () => (await popup.locator('#form input[name=goal]').inputValue()) === '30')); ok('an emptied box goes back to the saved value');
  await popup.getByLabel('Raise goal').click(); await popup.getByLabel('Raise goal').click();
  assert.ok(await until(async () => (await store()).settings.goal === 32)); ok('plus button works on fast clicks');
  await popup.locator('input[name=sound]').click();
  assert.ok(await until(async () => (await store()).settings.sound === false)); ok('switches save');
  await page.evaluate(() => { document.body.style.background = '#fff'; document.body.style.color = '#000'; });
  await sleep(5300);
  await page.screenshot({ path: output + 'widget-light.png' });
  assert.deepEqual(t.errors, []); ok('no page errors');
} finally { await t.stop(); }

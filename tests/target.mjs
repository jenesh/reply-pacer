// A queued reply must go to the post it was written for, or not be queued at all.
import assert from 'node:assert/strict';
import { start, sleep, until } from './harness.mjs';
const t = await start();
const queued = async () => (await t.store()).queue || [];
try {
  await t.worker.evaluate(() => chrome.storage.local.set({ settings: { goal: 5, cooldownMode: 'fixed', fixedSec: 600, sound: false } }));
  const page = await t.open('https://x.com/ana/status/11');
  await page.locator('#reply-pacer .count').waitFor();
  await page.getByTestId('tweetButtonInline').click();
  assert.ok(await until(async () => /^Queue/.test(await page.getByTestId('tweetButtonInline').getAttribute('data-rp-wait') || '')));
  // Builds a window like X's: posts above the reply box, the box, then posts below it.
  const run = async ({ path, above = [], below = [], keys = false }) => {
    await t.worker.evaluate(() => chrome.storage.local.set({ queue: [] }));
    const result = await page.evaluate(async ([path, above, below, keys]) => {
      history.pushState({}, '', path);
      const node = (tag, attrs, ...kids) => { const n = document.createElement(tag); for (const k in attrs) n.setAttribute(k, attrs[k]); n.append(...kids); return n; };
      const post = (link) => node('article', { 'data-testid': 'tweet' }, node('a', { href: link }, node('time', {}, '1h')), node('button', { 'data-testid': 'reply' }, 'r'));
      let sent = 0; let closed = 0;
      const send = node('button', { 'data-testid': 'tweetButton' }, 'Reply'); send.addEventListener('click', () => { sent++; });
      const close = node('button', { 'data-testid': 'app-bar-close' }, 'x'); close.addEventListener('click', () => { closed++; });
      const text = node('div', { 'data-testid': 'tweetTextarea_0', contenteditable: 'true' }, 'my reply');
      const box = node('div', { role: 'dialog' }, close, ...above.map(post), text, send, ...below.map(post));
      document.body.append(box);
      if (keys) text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true })); else send.click();
      await new Promise((r) => setTimeout(r, 500));
      const left = text.innerText.trim(); box.remove();
      return { sent, closed, left };
    }, [path, above, below, keys]);
    return { ...result, items: (await queued()).map((q) => `${q.author}/${q.targetId}`) };
  };
  const comments = ['/cat/status/71', '/me/status/72', '/jake/status/73'];
  const photo = '/cat/status/70/photo/3';
  const is = async (name, setup, want) => { const r = await run(setup); assert.deepEqual(r.items, want, `${name}: ${JSON.stringify(r)}`); assert.equal(r.left, want.length ? '' : 'my reply'); console.log('ok', name); return r; };

  let r = await is('photo view: goes to the post with the photo, not to a comment', { path: photo, above: ['/cat/status/70'], below: comments }, ['cat/70']);
  assert.equal(r.closed, 0); console.log('ok the photo stays open after queueing');
  await is('photo view: same with the keyboard', { path: photo, above: ['/cat/status/70'], below: comments, keys: true }, ['cat/70']);
  await is('photo in a comment: not to the post above it', { path: '/bob/status/80/photo/1', above: ['/cat/status/70', '/bob/status/80'], below: comments }, ['bob/80']);
  await is('photo view: works when X has not drawn the post', { path: photo, above: [], below: comments }, ['cat/70']);
  await is('video view', { path: '/cat/status/70/video/1', above: ['/cat/status/70'], below: comments }, ['cat/70']);
  await is('address and post do not match: nothing is queued', { path: photo, above: ['/zed/status/99'], below: comments }, []);
  r = await is('reply window: goes to the post right above the box', { path: '/compose/post', above: ['/cat/status/70', '/bob/status/80'] }, ['bob/80']);
  assert.equal(r.closed, 1);
  await is('reply window with a post below the box', { path: '/compose/post', above: ['/bob/status/80'], below: ['/zed/status/99'] }, ['bob/80']);
  r = await is('a new post that quotes someone is not a reply', { path: '/compose/post', below: ['/zed/status/99'] }, []);
  assert.equal(r.sent, 1);
  assert.deepEqual(t.errors, []);
} finally { await t.stop(); }

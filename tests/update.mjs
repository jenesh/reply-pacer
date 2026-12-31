import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { start, until, sleep, output } from './harness.mjs';
const t = await start();
const ok = (name) => console.log('ok', name);
const run = (fn, arg) => t.worker.evaluate(fn, arg);
try {
  await t.ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  const popup = await t.open(`chrome-extension://${t.id}/popup.html`);
  await popup.setViewportSize({ width: 340, height: 1200 });
  const tab = (name) => popup.getByRole('tab', { name }).click();
  await tab('Daily update');
  await popup.getByText('Open X once').waitFor(); ok('asks for X first when the account is unknown');
  await run(() => enqueue(() => saveAccount({ id: '7', handle: 'ana', followers: 7, following: 26 }, true)));
  await popup.locator('#challenge').waitFor();
  await tab('Stats');
  const x = await t.open('https://x.com/ana/status/11');
  const change = x.locator('#reply-pacer .change');
  assert.ok(await until(async () => (await change.textContent()) === '0 today'));
  await popup.locator('#dayStart').fill('0');
  assert.ok(await until(async () => (await change.textContent()) === '+7 today')); ok('typing the starting number updates today at once');
  assert.equal(await popup.locator('#netChart .bar').count(), 1);
  await run(() => enqueue(() => saveAccount({ id: '7', handle: 'ana', followers: 8, following: 26 }, true)));
  assert.ok(await until(async () => (await change.textContent()) === '+8 today')); ok('a new follower raises today straight away');
  await run(async () => { // pretend all of that was yesterday, then load X again
    const RP = ReplyPacer; const y = RP.dayKey(RP.daysAgo(1));
    await chrome.storage.local.set({ 'followers:7': { [y]: 8 }, 'starts:7': { [y]: 0 } });
    await enqueue(() => saveAccount({ id: '7', handle: 'ana', followers: 10, following: 26 }, true));
  });
  assert.ok(await until(async () => (await change.textContent()) === '+2 today'));
  assert.deepEqual(await run(async () => ReplyPacer.netSeries(await chrome.storage.local.get(null), '7', 2).map((p) => p.count)), [8, 2]); ok('the next day starts where the last one ended');
  await run(async () => { await chrome.storage.local.remove(['followers:7', 'starts:7', 'accounts']); await enqueue(() => saveAccount({ id: '7', handle: 'ana', followers: 7, following: 26 }, true)); });
  await tab('Daily update');
  const value = (n) => popup.locator(`#challenge [name=${n}]`).inputValue();
  assert.deepEqual([await value('start'), await value('goal'), await value('startDate')], ['0', '1000', await run(() => ReplyPacer.dayKey())]); ok('setup suggests 0 to 1,000 from today');
  await popup.locator('#challenge [name=goal]').fill('0'); // browser blocks it
  await popup.locator('#challenge .strong').click();
  assert.equal((await t.store()).challenges, undefined);
  await popup.locator('#challenge [name=goal]').fill('1000');
  await popup.locator('#challenge .strong').click();
  await popup.locator('#update').waitFor();
  assert.match(await popup.locator('#post').inputValue(), /^Day 1: 0 → 1,000 friends on X\n\nFollowers: 0 → 7\n/); ok('Day 1 reads 0 to 7');
  assert.ok(await popup.locator('[data-back="1"]').isDisabled()); ok('no yesterday on Day 1');
  assert.ok(await until(async () => (await change.textContent()) === '+7 today'));
  await popup.locator('#post').pressSequentially('be early');
  await run(() => enqueue(() => saveAccount({ id: '7', handle: 'ana', followers: 8, following: 26 }, true)));
  await sleep(200);
  assert.match(await popup.locator('#post').inputValue(), /be early/); ok('new numbers do not erase your words');
  await popup.locator('#copyPost').click();
  await popup.getByText('Copied ✓').waitFor();
  assert.match(await popup.evaluate(() => navigator.clipboard.readText()), /^Day 1: /); ok('copies the post');
  await sleep(1500);
  await popup.locator('#copyImage').click();
  await popup.getByText('Copied ✓').waitFor();
  assert.deepEqual(await popup.evaluate(async () => (await navigator.clipboard.read())[0].types), ['image/png']); ok('copies the image');

  await run(async () => {
    const RP = ReplyPacer; const day = (n) => RP.dayKey(RP.daysAgo(n)); const out = {};
    [7, 12, 11, 19, 24, 31].forEach((n, i) => { out[day(5 - i)] = n; });
    const replies = (n, k) => ({ goal: 20, replies: Array.from({ length: n }, (_, i) => ({ id: `${k}${i}`, at: 1 })) });
    const days = Object.fromEntries([22, 25, 14, 28, 21, 24].map((n, i) => [RP.dayStoreKey('7', day(5 - i)), replies(n, i + 1)]));
    await chrome.storage.local.set({ ...days, 'starts:7': {}, 'followers:7': out, accounts: { 7: { id: '7', handle: 'ana', followers: 31, following: 26, at: 1 } }, challenges: { 7: { startDate: day(5), start: 0, goal: 1000 } } });
  });
  await popup.reload();
  await popup.locator('#netChart .bar').first().waitFor();
  await popup.screenshot({ path: output + 'stats-tab.png', fullPage: true });
  await tab('Daily update');
  await popup.locator('#update').waitFor();
  assert.match(await popup.locator('#post').inputValue(), /^Day 6: .*\n\nFollowers: 24 → 31 \(\+7\)\nReplies: 24\nStreak: 3 days/);
  assert.equal(await popup.locator('#netChart .bar').count(), 6);
  assert.equal(await popup.locator('#netChart .bar.down').count(), 1); ok('net followers per day, including a drop');
  await popup.locator('[data-back="1"]').click();
  assert.match(await popup.locator('#post').inputValue(), /^Day 5: /); ok('can write yesterday\'s update');
  await popup.locator('[data-back="0"]').click();
  const [file] = await Promise.all([popup.waitForEvent('download'), popup.locator('#saveImage').click()]);
  await file.saveAs(output + 'card.png'); ok('saves the image');
  const looks = new Set();
  for (const style of ['jar', 'dots', 'crowd']) {
    await popup.locator(`[data-style=${style}]`).click();
    assert.ok(await until(async () => (await t.store()).settings.cardStyle === style && (await popup.locator(`[data-style=${style}]`).getAttribute('aria-pressed')) === 'true'));
    const [gif] = await Promise.all([popup.waitForEvent('download'), popup.locator('#saveGif').click()]);
    assert.match(gif.suggestedFilename(), /^daily-update-.*\.gif$/);
    const data = readFileSync(await gif.path());
    assert.equal(data.subarray(0, 6).toString(), 'GIF89a');
    assert.ok(data.length > 50000 && data.length < 5e6, `${style} ${data.length}`);
    looks.add(data.length);
  }
  assert.equal(looks.size, 3); ok('three styles, each saves as a GIF small enough for X');
  await popup.locator('#editChallenge').click();
  await popup.locator('#stopChallenge').click();
  assert.ok(await until(async () => !(await t.store()).challenges[7])); ok('can be removed');
  // The morning after Day 1: replies and followers from yesterday, nothing sent yet today.
  await run(async () => {
    const RP = ReplyPacer; const y = RP.dayKey(RP.daysAgo(1));
    const keys = Object.keys(await chrome.storage.local.get(null)).filter((k) => k.startsWith('day:'));
    await chrome.storage.local.remove([...keys, 'challenges', 'starts:7']);
    await chrome.storage.local.set({ 'followers:7': { [y]: 18 }, accounts: { 7: { id: '7', handle: 'ana', followers: 18, following: 26, at: 1 } },
      [RP.dayStoreKey('7', y)]: { goal: 50, replies: Array.from({ length: 50 }, (_, i) => ({ id: `d${i}`, at: 1 })) } });
  });
  await popup.reload();
  await popup.setViewportSize({ width: 340, height: 600 }); // the tallest a popup can be
  await tab('Daily update');
  await popup.locator('#challenge').waitFor();
  assert.equal(await value('startDate'), await run(() => ReplyPacer.dayKey(ReplyPacer.daysAgo(1))));
  await popup.locator('#challenge .strong').click();
  await popup.locator('#update').waitFor();
  assert.match(await popup.locator('#post').inputValue(), /^Day 1: .*\n\nFollowers: 0 → 18\nReplies: 50\n/);
  await popup.screenshot({ path: output + 'daily-tab.png' });
  await popup.locator('#dayFollowers').fill('19');
  await popup.locator('#dayFollowers').press('Tab');
  assert.ok(await until(async () => /Followers: 0 → 19\n/.test(await popup.locator('#post').inputValue()))); ok('a wrong follower count can be fixed on the update');
  await popup.locator('[data-back="0"]').click();
  assert.match(await popup.locator('#post').inputValue(), /^Day 2: /); ok('the next morning opens on yesterday, and today is one click away');
  // Day 1 saved with the wrong date, then corrected.
  const dates = await run(() => [0, 1].map((n) => ReplyPacer.dayKey(ReplyPacer.daysAgo(n))));
  for (const date of dates) {
    await popup.locator('#editChallenge').click();
    await popup.locator('#challenge [name=startDate]').fill(date);
    await popup.locator('#challenge .strong').click();
    assert.ok(await until(async () => (await t.store()).challenges[7].startDate === date));
  }
  assert.deepEqual((await t.store())['starts:7'], { [dates[1]]: 0 }); ok('correcting the Day 1 date leaves today counting from yesterday');
  const [wide] = await Promise.all([t.ctx.waitForEvent('page'), popup.locator('#fullPage').click()]);
  await wide.waitForURL(/popup\.html\?full$/);
  await wide.setViewportSize({ width: 1000, height: 1100 });
  const past = wide.locator('#table input');
  assert.equal(await past.count(), 6);
  await past.nth(0).fill('17');
  await past.nth(0).press('Tab');
  assert.ok(await until(async () => (await t.store())['followers:7'][dates[1]] === 17));
  assert.ok(await until(async () => /\+17$/.test(await wide.locator('#table tr').nth(1).textContent())));
  await past.nth(1).pressSequentially('5'); // still typing when X reports a new follower
  await run(() => enqueue(() => saveAccount({ id: '7', handle: 'ana', followers: 20, following: 26 }, true)));
  await sleep(300);
  assert.equal(await past.nth(1).inputValue(), '5');
  await wide.screenshot({ path: output + 'full-page.png' });
  await wide.getByRole('tab', { name: 'Daily update' }).click();
  await wide.screenshot({ path: output + 'full-daily.png' }); ok('full page: past days can be edited, and typing is not lost');
  assert.deepEqual(t.errors, []); ok('no page errors');
} finally { await t.stop(); }

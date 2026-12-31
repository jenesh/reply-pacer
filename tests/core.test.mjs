import test from 'node:test';
import assert from 'node:assert/strict';
import '../extension/core.js';
const RP = globalThis.ReplyPacer;
const now = new Date(2026, 11, 30, 9);
const build = (list) => Object.fromEntries(list.map(([n, count, goal = 5]) => [RP.dayKey(RP.daysAgo(n, now)), { count, goal }]));

test('streak counts met days and forgives an unfinished today', () => {
  assert.equal(RP.streak({}, now), 0);
  assert.equal(RP.streak(build([[0, 5], [1, 6], [2, 5]]), now), 3);
  assert.equal(RP.streak(build([[0, 1], [1, 6], [2, 5]]), now), 2);
  assert.equal(RP.streak(build([[0, 5], [2, 5]]), now), 1);
  assert.equal(RP.streak(build([[0, 5], [1, 5, 10]]), now), 1);
});
test('random cooldown stays inside the range and reaches both ends', () => {
  const s = RP.cleanSettings({ cooldownMode: 'random', minSec: 1, maxSec: 86400 });
  assert.equal(RP.pickCooldownSec(s, () => 0), 1);
  assert.equal(RP.pickCooldownSec(s, () => 0.999999), 86400);
  const reversed = RP.cleanSettings({ cooldownMode: 'random', minSec: 90, maxSec: 30 });
  assert.deepEqual([0, 0.999999].map((r) => RP.pickCooldownSec(reversed, () => r)), [30, 90]);
});
test('settings are corrected', () => {
  const s = RP.cleanSettings({ goal: '', minSec: 90000, maxSec: 0, position: 'nope', cooldownMode: 'x' });
  assert.deepEqual([s.goal, s.minSec, s.maxSec, s.position, s.cooldownMode], [20, 86400, 1, 'middle-right', 'fixed']);
});
test('series is continuous over a clock change', () => {
  const keys = RP.series({}, 30, new Date(2026, 2, 20, 0, 30)).map((p) => p.key);
  assert.equal(new Set(keys).size, 30);
  assert.equal(keys.at(-1), '2026-03-20');
});
test('follower growth', () => {
  const day = (n) => RP.dayKey(RP.daysAgo(n, now));
  assert.equal(RP.growth({}, 10, now), null);
  assert.equal(RP.growth({ [day(0)]: 10 }, 12, now), null);
  assert.equal(RP.growth({ [day(9)]: 1, [day(7)]: 100, [day(3)]: 105 }, 112, now), '+12 this week');
  assert.match(RP.growth({ [day(2)]: 100, [day(0)]: 95 }, 95, now), /^-5 since /);
  assert.match(RP.growth({ [day(10)]: 100 }, 100, now), /^No change since /);
});
test('accounts stay separate', () => {
  const reply = { id: '1', at: 5 };
  const store = { 'day:7:2026-12-30': { goal: 5, replies: [reply] }, 'day:77:2026-12-30': { goal: 5, replies: [reply, { id: '2', at: 9 }] } };
  assert.equal(RP.readDays(store, '7')['2026-12-30'].count, 1);
  assert.equal(RP.lastReplyAt(store, '7'), 5);
  assert.deepEqual(RP.queueFor([{ id: 'a', accountId: '7' }, { id: 'b', accountId: '8' }, { id: 'c' }], '7').map((q) => q.id), ['a', 'c']);
});
test('backups round trip and bad files are refused', () => {
  const store = { settings: RP.cleanSettings({ goal: 9 }), activeId: '7', accounts: { 7: { id: '7', handle: 'ana', followers: 5, following: 6, at: 1 } }, lastPosts: { 7: 3 }, 'followers:7': { '2026-12-30': 5 }, 'day:7:2026-12-30': { goal: 9, replies: [{ id: '1', at: 5 }] }, queue: [{ text: 'private' }] };
  const { queue, ...kept } = store;
  const text = JSON.stringify(RP.makeBackup(store));
  assert.ok(!text.includes('private'));
  assert.deepEqual(RP.readBackup(text), kept);
  for (const bad of ['nope', '{}', 'null', '{"app":"other"}']) assert.throws(() => RP.readBackup(bad), /not a Reply Pacer/);
  const odd = RP.readBackup(JSON.stringify({ app: 'reply-pacer', format: 1, data: { 'day:7:2026-12-30': { replies: [{ id: 'x' }, null] }, evil: 1, accounts: { 7: null } } }));
  assert.deepEqual(odd, { accounts: {}, lastPosts: {} });
});
test('daily update and net followers', () => {
  const day = (n) => RP.dayKey(RP.daysAgo(n, now));
  const one = { challenges: { 7: { startDate: day(0), start: 0, goal: 1000 } }, 'followers:7': { [day(0)]: 7 }, [`day:7:${day(0)}`]: { goal: 1, replies: [{ id: '1', at: 1 }] } };
  assert.equal(RP.updateText(RP.dailyUpdate(one, '7', now)), 'Day 1: 0 → 1,000 friends on X\n\nFollowers: 0 → 7\nReplies: 1\nStreak: 1 day\n\nWhat I learned: ');
  const history = { [day(5)]: 2, [day(4)]: 7, [day(3)]: 12, [day(1)]: 10, [day(0)]: 10 };
  const c = { startDate: day(4), start: 0, goal: 1000 };
  const store = { challenges: { 7: c }, 'followers:7': history };
  assert.deepEqual(RP.netSeries(store, '7', 7, now).map((p) => p.count), [null, null, 7, 5, null, -2, 0]);
  assert.equal(RP.netSeries(store, '7', 7, now)[5].since, day(3));
  const typed = { ...store, 'starts:7': { [day(1)]: 11, [day(0)]: 2 } };
  assert.deepEqual(RP.netSeries(typed, '7', 2, now).map((p) => [p.count, p.since]), [[-1, null], [8, null]]);
  assert.equal(RP.netToday(typed, '7', now), '+8 today');
  assert.equal(RP.netToday({}, '7', now), '');
  assert.match(RP.updateText(RP.dailyUpdate(store, '7', RP.daysAgo(3, now))), /^Day 2: .*\n\nFollowers: 7 → 12 \(\+5\)/);
  assert.match(RP.updateText(RP.dailyUpdate(store, '7', RP.daysAgo(1, now))), /^Day 4: .*\n\nFollowers: 12 → 10 \(-2\)/);
  assert.match(RP.updateText(RP.dailyUpdate(store, '7', now)), /^Day 5: .*\n\nFollowers: 10 \(no change\)/);
  assert.equal(RP.dailyUpdate(store, '7', RP.daysAgo(6, now)), null);
  assert.equal(RP.cleanChallenge({ startDate: day(-1), start: 0, goal: 10 }, now), null);
  assert.equal(RP.cleanChallenge({ startDate: day(0), start: 10, goal: 10 }, now), null);
  const spring = { challenges: { 7: { startDate: '2026-03-01', start: 0, goal: 9 } } };
  assert.equal(RP.dailyUpdate(spring, '7', new Date(2026, 2, 31, 0, 5)).day, 31);
});
test('time since', () => {
  const at = 1e12;
  assert.deepEqual([0, 59e3, 5 * 6e4, 3 * 36e5, 50 * 36e5].map((ms) => RP.formatAgo(at, at + ms)), ['Just now', 'Just now', '5m ago', '3h ago', '2d ago']);
  assert.equal(RP.formatAgo(0), 'Not yet');
});
test('clock format', () => {
  assert.equal(RP.formatClock(61000), '1:01');
  assert.equal(RP.formatClock(3600000), '1:00:00');
  assert.equal(RP.formatClock(-5), '0:00');
});

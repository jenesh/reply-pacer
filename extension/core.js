// Pure logic shared by the service worker, the widget, the popup and the tests.
(() => {
  const NAME = 'Reply Pacer'; // placeholder, also in manifest.json and the page titles
  const HOME = 'https://github.com/jenesh/reply-pacer';
  const COFFEE = 'https://techwithjenesh.com/coffee/?ref=reply-pacer'; // the button is hidden while this is empty
  const DAY_PREFIX = 'day:';
  const X_FREE_DAILY_REPLIES = 200;
  const MIN_SEC = 1;
  const MAX_SEC = 24 * 3600;
  const MAX_QUEUE = 50;
  const MAX_LINK = 6000; // very long links are not reliable
  const POSITIONS = ['top-left', 'top-center', 'top-right', 'middle-left', 'middle-center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'];

  const SOUNDS = ['chime', 'bell', 'pop', 'arcade', 'gentle', 'marimba', 'harp', 'sunrise', 'bowl', 'reminder', 'custom'];

  const CARD_STYLES = ['crowd', 'jar', 'dots']; // drawn in card.js
  const DEFAULTS = {
    goal: 20,
    cooldownMode: 'fixed', // off | fixed | random
    fixedSec: 60,
    minSec: 30,
    maxSec: 120,
    sound: true,
    volume: 0.6,
    soundChoice: 'chime',
    notify: false,
    closeAfterReply: false,
    showWidget: true,
    collapsed: false,
    position: 'middle-right',
    freeAccount: false,
    showActivity: true,
    showFollowers: true,
    cardStyle: 'crowd',
  };

  const clampInt = (value, min, max, fallback) => {
    if (value === '' || value === null || value === undefined) return fallback;
    const n = Math.round(Number(value));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };

  function cleanSettings(raw) {
    const s = { ...DEFAULTS, ...(raw || {}) };
    s.goal = clampInt(s.goal, 1, 1000, DEFAULTS.goal);
    s.fixedSec = clampInt(s.fixedSec, MIN_SEC, MAX_SEC, DEFAULTS.fixedSec);
    s.minSec = clampInt(s.minSec, MIN_SEC, MAX_SEC, DEFAULTS.minSec);
    s.maxSec = clampInt(s.maxSec, MIN_SEC, MAX_SEC, DEFAULTS.maxSec);
    s.volume = Math.min(1, Math.max(0, Number(s.volume) || 0));
    if (!['off', 'fixed', 'random'].includes(s.cooldownMode)) s.cooldownMode = DEFAULTS.cooldownMode;
    if (!SOUNDS.includes(s.soundChoice)) s.soundChoice = DEFAULTS.soundChoice;
    if (!CARD_STYLES.includes(s.cardStyle)) s.cardStyle = DEFAULTS.cardStyle;
    if (!POSITIONS.includes(s.position)) s.position = DEFAULTS.position;
    return s;
  }

  // Days follow the user's own clock, not UTC.
  function dayKey(date = new Date()) {
    const d = new Date(date);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // Noon avoids skipping or repeating a day when the clocks change.
  function daysAgo(n, from = new Date()) {
    const d = new Date(from);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - n);
    return d;
  }

  function pickCooldownSec(settings, random = Math.random) {
    if (settings.cooldownMode === 'off') return 0;
    if (settings.cooldownMode === 'fixed') return settings.fixedSec;
    // Works in either order, so a half-typed value never moves the user's numbers around.
    const low = Math.min(settings.minSec, settings.maxSec);
    const high = Math.max(settings.minSec, settings.maxSec);
    return low + Math.floor(random() * (high - low + 1));
  }

  // Each X account has its own days. UNKNOWN holds replies made before the account is identified.
  const UNKNOWN = 'unknown';
  const dayStoreKey = (accountId, day) => `${DAY_PREFIX}${accountId}:${day}`;
  const activeId = (store) => store.activeId || UNKNOWN;
  const queueFor = (items, accountId) => (items || []).filter((q) => !q.accountId || q.accountId === accountId);

  // One account's history as { '2026-12-30': { count, goal } }.
  function readDays(store, accountId) {
    const prefix = dayStoreKey(accountId, '');
    const days = {};
    for (const [key, value] of Object.entries(store)) {
      if (!key.startsWith(prefix)) continue;
      days[key.slice(prefix.length)] = { count: value.replies.length, goal: value.goal };
    }
    return days;
  }

  function streak(days, now = new Date()) {
    const met = (n) => {
      const d = days[dayKey(daysAgo(n, now))];
      return Boolean(d && d.count >= d.goal);
    };
    let total = met(0) ? 1 : 0; // an unfinished today does not break the streak
    for (let n = 1; met(n); n++) total++;
    return total;
  }

  function series(days, length, now = new Date()) {
    return Array.from({ length }, (_, i) => {
      const date = daysAgo(length - 1 - i, now);
      const key = dayKey(date);
      return { key, date, count: days[key] ? days[key].count : 0 };
    });
  }

  function formatClock(ms) {
    const sec = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = String(sec % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  }

  function lastReplyAt(store, accountId) {
    let latest = 0;
    for (const [key, day] of Object.entries(store)) {
      if (key.startsWith(dayStoreKey(accountId, ''))) for (const r of day.replies) latest = Math.max(latest, r.at);
    }
    return latest;
  }

  // Includes scheduled posts once their time has passed.
  function lastPostAt(store, accountId, now = Date.now()) {
    const due = Object.values(store.scheduled?.[accountId] || {}).filter((at) => at <= now);
    return Math.max(store.lastPosts?.[accountId] || 0, ...due);
  }

  function formatAgo(at, now = Date.now()) {
    if (!at) return 'Not yet';
    const min = Math.floor((now - at) / 60000);
    if (min < 1) return 'Just now';
    if (min < 60) return `${min}m ago`;
    if (min < 1440) return `${Math.floor(min / 60)}h ago`;
    return `${Math.floor(min / 1440)}d ago`;
  }

  const formatCount = (n) => (n < 100000 ? n.toLocaleString() : new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n));

  function mergeDay(a, b) {
    if (!a) return b;
    const seen = new Set(a.replies.map((r) => r.id));
    return { goal: a.goal, replies: [...a.replies, ...b.replies.filter((r) => !seen.has(r.id))].sort((x, y) => x.at - y.at) };
  }

  // Follower change against a week ago, or against the first saved day until then.
  function growth(history, current, now = new Date()) {
    const dates = Object.keys(history || {}).sort();
    const weekAgo = dayKey(daysAgo(7, now));
    const base = dates.filter((d) => d <= weekAgo).pop() || dates[0];
    if (!base || base >= dayKey(now) || !Number.isFinite(current)) return null;
    const change = current - history[base];
    const amount = change === 0 ? 'No change' : `${change > 0 ? '+' : '-'}${formatCount(Math.abs(change))}`;
    if (base === weekAgo) return `${amount} this week`;
    const [y, m, d] = base.split('-').map(Number);
    return `${amount} since ${new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  }

  const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const dateOf = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const lastKnownBefore = (history, key) => Object.keys(history).filter((d) => d < key).sort().pop();

  // A public goal such as "0 to 1,000", counted in days from startDate.
  function cleanChallenge(raw, now = new Date()) {
    if (!raw || !isDay(raw.startDate) || raw.startDate > dayKey(now)) return null;
    const start = clampInt(raw.start, 0, 1e9, null);
    const goal = clampInt(raw.goal, 1, 1e9, null);
    return start === null || goal === null || goal <= start ? null : { startDate: raw.startDate, start, goal };
  }

  // What a day started with: the number the user typed, or where the last known day ended.
  function dayStart(store, accountId, key) {
    const history = store[`followers:${accountId}`] || {};
    const typed = store[`starts:${accountId}`]?.[key];
    if (Number.isFinite(typed)) return { start: typed, since: null };
    const challenge = store.challenges?.[accountId];
    if (challenge && key === challenge.startDate) return { start: challenge.start, since: null };
    const before = lastKnownBefore(history, key);
    if (!before) return { start: null, since: null };
    return { start: history[before], since: before === dayKey(daysAgo(1, dateOf(key))) ? null : before };
  }

  // Net new followers per day, today included. null means there is no count for that day.
  function netSeries(store, accountId, length, now = new Date()) {
    const history = store[`followers:${accountId}`] || {};
    return Array.from({ length }, (_, i) => {
      const date = daysAgo(length - 1 - i, now);
      const key = dayKey(date);
      const { start, since } = dayStart(store, accountId, key);
      const known = Number.isFinite(history[key]) && start !== null;
      return { key, date, count: known ? history[key] - start : null, since: known ? since : null };
    });
  }

  function netToday(store, accountId, now = new Date()) {
    const [today] = netSeries(store, accountId, 1, now);
    if (today.count === null) return '';
    const when = today.since ? `since ${dateOf(today.since).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'today';
    return `${today.count > 0 ? '+' : ''}${today.count < 0 ? '-' : ''}${formatCount(Math.abs(today.count))} ${when}`;
  }

  // The first day with any history, which is the likely Day 1.
  function firstDay(store, accountId) {
    const days = [...Object.keys(readDays(store, accountId)), ...Object.keys(store[`followers:${accountId}`] || {})];
    return days.sort()[0] || dayKey();
  }

  function dailyUpdate(store, accountId, date = new Date()) {
    const challenge = store.challenges?.[accountId];
    const key = dayKey(date);
    if (!challenge || key < challenge.startDate) return null;
    const history = store[`followers:${accountId}`] || {};
    const from = dayStart(store, accountId, key).start ?? challenge.start;
    const to = history[key] ?? from;
    const days = readDays(store, accountId);
    return {
      day: Math.round((dateOf(key) - dateOf(challenge.startDate)) / 864e5) + 1,
      start: challenge.start, goal: challenge.goal, from, to,
      replies: days[key]?.count || 0,
      streak: streak(days, date),
      handle: store.accounts?.[accountId]?.handle || '',
    };
  }

  const signed = (n) => (n > 0 ? `+${formatCount(n)}` : n < 0 ? `-${formatCount(-n)}` : '0');

  function updateText(u) {
    const followers = u.from === u.to ? `${formatCount(u.to)} (no change)`
      : u.day === 1 ? `${formatCount(u.from)} → ${formatCount(u.to)}`
        : `${formatCount(u.from)} → ${formatCount(u.to)} (${signed(u.to - u.from)})`;
    return [`Day ${u.day}: ${formatCount(u.start)} → ${formatCount(u.goal)} friends on X`, '',
      `Followers: ${followers}`, `Replies: ${u.replies}`, `Streak: ${u.streak} ${u.streak === 1 ? 'day' : 'days'}`, '', 'What I learned: '].join('\n');
  }

  const BACKUP_KEYS = /^(day:(\d+|unknown):\d{4}-\d{2}-\d{2}|(followers|starts):\d+|settings|accounts|lastPosts|activeId|challenges)$/;

  function makeBackup(store) {
    const data = Object.fromEntries(Object.entries(store).filter(([key]) => BACKUP_KEYS.test(key)));
    return { app: 'reply-pacer', format: 1, exportedAt: new Date().toISOString(), data };
  }

  // Reads a backup file. Copies only known fields, and throws a readable message if it is not ours.
  function readBackup(text) {
    let file;
    try { file = JSON.parse(text); } catch { throw new Error('This file is not a Reply Pacer backup.'); }
    if (!file || file.app !== 'reply-pacer' || !file.data) throw new Error('This file is not a Reply Pacer backup.');
    if (file.format !== 1) throw new Error('This backup is from a newer version. Update the extension first.');
    const isId = (v) => /^\d+$/.test(v);
    const count = (v) => Number.isFinite(v) && v >= 0;
    const out = { accounts: {}, lastPosts: {} };
    for (const [key, value] of Object.entries(file.data)) {
      if (!BACKUP_KEYS.test(key) || !value) continue;
      if (key.startsWith(DAY_PREFIX)) {
        if (!Array.isArray(value.replies)) continue;
        const replies = value.replies.filter((r) => r && isId(r.id) && count(r.at)).map((r) => ({ id: String(r.id), at: r.at }));
        if (replies.length) out[key] = { goal: clampInt(value.goal, 1, 1000, DEFAULTS.goal), replies };
      } else if (/^(followers|starts):/.test(key)) {
        out[key] = Object.fromEntries(Object.entries(value).filter(([d, n]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && count(n)));
      } else if (key === 'settings') {
        const clean = cleanSettings(value);
        out.settings = Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, typeof DEFAULTS[k] === 'boolean' ? Boolean(clean[k]) : clean[k]]));
      } else if (key === 'accounts') {
        for (const [id, a] of Object.entries(value)) {
          if (isId(id) && a && count(a.followers) && count(a.following)) out.accounts[id] = { id, handle: /^\w{1,20}$/.test(a.handle) ? a.handle : '', followers: a.followers, following: a.following, at: count(a.at) ? a.at : 0 };
        }
      } else if (key === 'lastPosts') {
        for (const [id, at] of Object.entries(value)) if (isId(id) && count(at)) out.lastPosts[id] = at;
      } else if (key === 'challenges') {
        out.challenges = {};
        for (const [id, c] of Object.entries(value)) if (isId(id) && cleanChallenge(c)) out.challenges[id] = cleanChallenge(c);
      } else if (key === 'activeId' && isId(value)) out.activeId = String(value);
    }
    return out;
  }

  const composeUrl = ({ targetId, text }) => `https://x.com/intent/post?in_reply_to=${targetId}&text=${encodeURIComponent(text)}`;

  const postUrl = ({ author, targetId }) => `https://x.com/${author}/status/${targetId}`;

  globalThis.ReplyPacer = { postUrl, NAME, HOME, COFFEE, dateOf, cleanChallenge, lastPostAt, dayStart, netSeries, netToday, isDay, firstDay, dailyUpdate, updateText, signed, MAX_QUEUE, MAX_LINK, composeUrl, UNKNOWN, dayStoreKey, activeId, queueFor, mergeDay, growth, makeBackup, readBackup, lastReplyAt, formatAgo, formatCount, DAY_PREFIX, X_FREE_DAILY_REPLIES, POSITIONS, SOUNDS, CARD_STYLES, DEFAULTS, cleanSettings, dayKey, daysAgo, pickCooldownSec, readDays, streak, series, formatClock };
})();

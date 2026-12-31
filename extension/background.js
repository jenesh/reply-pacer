importScripts('core.js');
const RP = globalThis.ReplyPacer;
const ALARM = 'cooldown-ready';
const LATE_PING_LIMIT_MS = 2 * 60 * 1000; // stay quiet if the computer was asleep

// All writes go through one queue, so two X tabs cannot overwrite each other.
let queue = Promise.resolve();
const enqueue = (job) => (queue = queue.then(job, job));

const getSettings = async () => RP.cleanSettings((await chrome.storage.local.get('settings')).settings);

// Marks which X account is in use, and gives it any replies saved before it was known.
async function activate(accountId) {
  if (!accountId) return RP.activeId(await chrome.storage.local.get('activeId'));
  const id = String(accountId);
  const store = await chrome.storage.local.get(null);
  const prefix = RP.dayStoreKey(RP.UNKNOWN, '');
  const early = Object.keys(store).filter((key) => key.startsWith(prefix));
  if (store.activeId === id && !early.length) return id;
  const update = { activeId: id };
  for (const key of early) {
    const target = RP.dayStoreKey(id, key.slice(prefix.length));
    update[target] = RP.mergeDay(store[target], store[key]);
  }
  await chrome.storage.local.set(update);
  if (early.length) await chrome.storage.local.remove(early);
  return id;
}

// Versions before 0.5 kept one shared history.
async function migrate() {
  const store = await chrome.storage.local.get(null);
  const oldDays = Object.keys(store).filter((key) => /^day:\d{4}-\d{2}-\d{2}$/.test(key));
  const old = [...oldDays, ...['account', 'lastPostAt'].filter((key) => key in store)];
  if (!old.length) return;
  const id = store.account ? store.account.id : RP.activeId(store);
  const update = {};
  for (const key of oldDays) {
    const target = RP.dayStoreKey(id, key.slice(RP.DAY_PREFIX.length));
    update[target] = RP.mergeDay(store[target], store[key]);
  }
  if (store.account) {
    update.accounts = { [id]: { handle: '', ...store.account }, ...store.accounts };
    update.activeId = store.activeId || id;
    update[`followers:${id}`] = { [RP.dayKey(store.account.at)]: store.account.followers, ...store[`followers:${id}`] };
  }
  if (store.lastPostAt) update.lastPosts = { [id]: store.lastPostAt, ...store.lastPosts };
  await chrome.storage.local.set(update);
  await chrome.storage.local.remove(old);
}

async function recordReply(id, accountId) {
  const now = Date.now();
  const settings = await getSettings();
  const key = RP.dayStoreKey(await activate(accountId), RP.dayKey(now));
  const day = (await chrome.storage.local.get(key))[key] || { goal: settings.goal, replies: [] };
  if (day.replies.some((r) => r.id === id)) return;
  day.goal = settings.goal;
  day.replies.push({ id, at: now });
  const ms = RP.pickCooldownSec(settings) * 1000;
  const cooldown = { until: now + ms, totalMs: ms, pinged: ms === 0 };
  await chrome.storage.local.set({ [key]: day, cooldown });
  schedulePing(cooldown);
}

// The queue only stores replies. The user presses Reply on X for every one of them.
async function queueAdd({ targetId, author, text }) {
  const { queue: items = [], activeId } = await chrome.storage.local.get(['queue', 'activeId']);
  if (RP.queueFor(items, activeId).some((q) => q.targetId === targetId && q.text === text)) return;
  if (items.length >= RP.MAX_QUEUE) throw new Error('The queue is full');
  items.push({ id: crypto.randomUUID(), targetId, author, text, at: Date.now(), ...(activeId && { accountId: activeId }) });
  await chrome.storage.local.set({ queue: items });
}

async function queueRemove(ids) {
  const { queue: items = [] } = await chrome.storage.local.get('queue');
  await chrome.storage.local.set({ queue: items.filter((q) => !ids.includes(q.id)) });
}

// Puts a reply right before another one, or last when there is no other one.
async function queueMove(id, beforeId) {
  const { queue: items = [] } = await chrome.storage.local.get('queue');
  const item = items.find((q) => q.id === id);
  if (!item || id === beforeId) return;
  const rest = items.filter((q) => q !== item);
  const at = rest.findIndex((q) => q.id === beforeId);
  rest.splice(at < 0 ? rest.length : at, 0, item);
  await chrome.storage.local.set({ queue: rest });
}

// Opens the post itself, so the user can also like it, follow the author or read the thread.
// The page asks for the text with 'queue-current' and fills in the reply box.
async function queueOpen(id, fromTab) {
  const { queue: items = [], cooldown, activeId } = await chrome.storage.local.get(['queue', 'cooldown', 'activeId']);
  // Never open a reply written on one account while another is in use.
  const item = RP.queueFor(items, activeId).find((q) => q.id === id);
  if (!item) return;
  if ((await getSettings()).cooldownMode !== 'off' && cooldown && cooldown.until > Date.now()) return;
  const { sending, replyTabId } = await chrome.storage.session.get(['sending', 'replyTabId']);
  if (sending && sending.itemId === id) {
    const reopened = await chrome.tabs.update(sending.tabId, { active: true }).catch(() => null);
    if (reopened) return;
  }
  // Working through the queue from the reply tab reuses it. From the feed, the feed stays put.
  const reuse = fromTab && fromTab.id === replyTabId;
  const place = fromTab && { openerTabId: fromTab.id, index: fromTab.index + 1 };
  const tab = reuse ? fromTab : await chrome.tabs.create({ url: 'about:blank', ...place });
  // Saved before the post loads, so the page always finds its text.
  await chrome.storage.session.set({ replyTabId: tab.id, sending: { tabId: tab.id, itemId: id, targetId: item.targetId } });
  await chrome.tabs.update(tab.id, { url: RP.postUrl(item) });
}

async function currentItem(tab) {
  const { sending } = await chrome.storage.session.get('sending');
  if (!sending || !tab || sending.tabId !== tab.id) return null;
  const { queue: items = [] } = await chrome.storage.local.get('queue');
  return items.find((q) => q.id === sending.itemId) || null;
}

// Backup when the box on the post cannot be filled: X's own compose link.
async function openCompose(tab) {
  const item = await currentItem(tab);
  if (item) await chrome.tabs.update(tab.id, { url: RP.composeUrl(item) });
}

// Once X confirms the reply from that tab, drop it from the queue. True if the tab will close.
async function finishQueued(targetId, tab) {
  const { sending } = await chrome.storage.session.get('sending');
  if (!sending || !tab || sending.tabId !== tab.id || sending.targetId !== targetId) return false;
  await queueRemove(sending.itemId);
  await chrome.storage.session.remove('sending');
  if (!(await getSettings()).closeAfterReply) return false;
  setTimeout(() => chrome.tabs.remove(tab.id).catch(() => {}), 1200);
  return true;
}

async function recordPost(accountId) {
  const id = await activate(accountId);
  const { lastPosts = {} } = await chrome.storage.local.get('lastPosts');
  await chrome.storage.local.set({ lastPosts: { ...lastPosts, [id]: Date.now() } });
}

async function saveSchedule(id, at) {
  const { scheduled = {}, activeId, lastPosts = {} } = await chrome.storage.local.get(['scheduled', 'activeId', 'lastPosts']);
  if (!activeId) return;
  const last = RP.lastPostAt({ scheduled, lastPosts }, activeId);
  // Posts that already went out are folded into lastPosts, so the list stays short.
  const waiting = Object.fromEntries(Object.entries(scheduled[activeId] || {}).filter(([key, time]) => time > Date.now() && key !== id));
  if (at) waiting[id] = at;
  await chrome.storage.local.set({ scheduled: { ...scheduled, [activeId]: waiting }, ...(last && { lastPosts: { ...lastPosts, [activeId]: last } }) });
}

// Seen on a profile page. Kept only for the user's own accounts.
async function savePostSeen(accountId, at) {
  const { accounts = {}, lastPosts = {} } = await chrome.storage.local.get(['accounts', 'lastPosts']);
  if (!accounts[accountId] || !(at > (lastPosts[accountId] || 0)) || at > Date.now() + 60000) return;
  await chrome.storage.local.set({ lastPosts: { ...lastPosts, [accountId]: at } });
}

// Profiles of other people are ignored: only accounts the user signs in with are kept.
async function saveAccount(account, own) {
  const historyKey = `followers:${account.id}`;
  const store = await chrome.storage.local.get(null);
  const { accounts = {}, [historyKey]: history = {} } = store;
  const known = accounts[account.id];
  if (!own && !known) return;
  if (own) await activate(account.id);
  const today = RP.dayKey();
  const update = {};
  const handle = account.handle || (known && known.handle) || '';
  if (!known || known.handle !== handle || known.followers !== account.followers || known.following !== account.following) {
    update.accounts = { ...accounts, [account.id]: { ...account, handle, at: Date.now() } };
  }
  if (history[today] !== account.followers) update[historyKey] = { ...history, [today]: account.followers };
  // The very first day has nothing before it, so it starts from the first number seen.
  if (RP.dayStart(store, account.id, today).start === null) update[`starts:${account.id}`] = { [today]: history[today] ?? account.followers };
  if (Object.keys(update).length) await chrome.storage.local.set(update);
}

// The number the user says today started with. On Day 1 it is also the challenge's start.
async function saveStart(accountId, value) {
  if (!Number.isInteger(value) || value < 0) throw new Error('Enter a whole number.');
  const key = `starts:${accountId}`;
  const today = RP.dayKey();
  const { [key]: starts = {}, challenges = {} } = await chrome.storage.local.get([key, 'challenges']);
  const update = { [key]: { ...starts, [today]: value } };
  const challenge = challenges[accountId];
  if (challenge && challenge.startDate === today && value < challenge.goal) update.challenges = { ...challenges, [accountId]: { ...challenge, start: value } };
  await chrome.storage.local.set(update);
}

// A past day's follower count, corrected by hand. Today's number always comes from X.
async function saveFollowers(accountId, day, value) {
  if (!RP.isDay(day) || day >= RP.dayKey()) throw new Error('Only past days can be edited.');
  if (value !== null && (!Number.isInteger(value) || value < 0 || value > 1e9)) throw new Error('Enter a whole number.');
  const { accounts = {} } = await chrome.storage.local.get('accounts');
  if (!accounts[accountId]) throw new Error('Open X once first.');
  const key = `followers:${accountId}`;
  const history = { ...(await chrome.storage.local.get(key))[key] };
  if (value === null) delete history[day];
  else history[day] = value;
  await chrome.storage.local.set({ [key]: history });
}

async function saveSettings(patch) {
  const settings = RP.cleanSettings({ ...(await getSettings()), ...patch });
  const store = await chrome.storage.local.get(null);
  const update = { settings };
  for (const [key, day] of Object.entries(store)) {
    if (key.startsWith(RP.DAY_PREFIX) && key.endsWith(`:${RP.dayKey()}`)) update[key] = { ...day, goal: settings.goal };
  }
  await chrome.storage.local.set(update);
}

async function saveChallenge(accountId, raw) {
  const { challenges = {} } = await chrome.storage.local.get('challenges');
  const { [accountId]: old, ...rest } = challenges;
  const challenge = raw && RP.cleanChallenge(raw);
  if (raw && !challenge) throw new Error('The goal must be higher than the starting number, and Day 1 cannot be in the future.');
  const update = { challenges: challenge ? { ...rest, [accountId]: challenge } : rest };
  if (challenge) {
    const key = `starts:${accountId}`;
    const starts = { ...(await chrome.storage.local.get(key))[key] };
    // Moving Day 1: the old date goes back to starting where the day before it ended.
    if (old && old.startDate !== challenge.startDate && starts[old.startDate] === old.start) delete starts[old.startDate];
    update[key] = { ...starts, [challenge.startDate]: challenge.start };
  }
  await chrome.storage.local.set(update);
}

// Adds a backup to what is already here. Nothing is deleted and no reply is counted twice.
async function importBackup(text) {
  const { settings, accounts, lastPosts, activeId, challenges, ...rest } = RP.readBackup(text);
  const store = await chrome.storage.local.get(null);
  const update = { accounts: { ...store.accounts }, lastPosts: { ...store.lastPosts } };
  // Notifications depend on a permission in this browser, so keep this browser's choice.
  if (settings) update.settings = { ...settings, notify: RP.cleanSettings(store.settings).notify };
  if (challenges) update.challenges = { ...challenges, ...store.challenges };
  if (activeId && !store.activeId) update.activeId = activeId;
  for (const [id, a] of Object.entries(accounts)) if (!store.accounts?.[id] || store.accounts[id].at < a.at) update.accounts[id] = a;
  for (const [id, at] of Object.entries(lastPosts)) update.lastPosts[id] = Math.max(at, store.lastPosts?.[id] || 0);
  let added = 0;
  for (const [key, value] of Object.entries(rest)) {
    if (key.startsWith(RP.DAY_PREFIX)) {
      update[key] = RP.mergeDay(store[key], value);
      added += update[key].replies.length - (store[key] ? store[key].replies.length : 0);
    } else update[key] = { ...value, ...store[key] };
  }
  await chrome.storage.local.set(update);
  return { added };
}

async function skipCooldown() {
  await chrome.storage.local.set({ cooldown: { until: 0, totalMs: 0, pinged: true } });
  await chrome.alarms.clear(ALARM);
}

// Chrome alarms cannot fire sooner than 30 seconds. Short waits use a timer, kept
// alive by storage reads because Chrome stops idle service workers after 30 seconds.
function schedulePing({ until, pinged }) {
  if (pinged) return;
  const wait = Math.max(0, until - Date.now());
  chrome.alarms.create(ALARM, { when: Math.max(until, Date.now() + 30000) });
  if (wait <= 35000) {
    const keepAlive = setInterval(() => chrome.storage.local.get('cooldown'), 10000);
    setTimeout(() => {
      clearInterval(keepAlive);
      enqueue(pingIfReady);
    }, wait + 50);
  }
}

async function pingIfReady() {
  const { cooldown } = await chrome.storage.local.get('cooldown');
  if (!cooldown || cooldown.pinged) return;
  if (cooldown.until > Date.now()) return; // a newer reply restarted the wait
  await chrome.storage.local.set({ cooldown: { ...cooldown, pinged: true } });
  const settings = await getSettings();
  if (Date.now() - cooldown.until >= LATE_PING_LIMIT_MS) return;
  if (settings.notify) await notifyReady().catch(() => {});
  if (settings.sound) await playSound(settings);
}

// Permission is optional, so chrome.notifications exists only after the user allows it.
async function notifyReady() {
  if (!chrome.notifications) return;
  const { queue: items, activeId } = await chrome.storage.local.get(['queue', 'activeId']);
  const next = RP.queueFor(items, activeId)[0];
  await chrome.notifications.clear('ready');
  await chrome.notifications.create('ready', {
    type: 'basic',
    iconUrl: 'icons/128.png',
    title: next ? 'Next reply ready' : 'Ready to reply',
    message: next ? `Click to open your reply to @${next.author}.` : 'Your cooldown is over. Click to go back to X.',
    silent: true, // the extension plays its own sound
  });
}

async function openFromNotification() {
  await chrome.notifications.clear('ready');
  const { queue: items, activeId } = await chrome.storage.local.get(['queue', 'activeId']);
  const { lastTabId } = await chrome.storage.session.get('lastTabId');
  const tab = lastTabId ? await chrome.tabs.get(lastTabId).catch(() => null) : null;
  if (tab) {
    await chrome.windows.update(tab.windowId, { focused: true });
    await chrome.tabs.update(tab.id, { active: true });
  }
  const next = RP.queueFor(items, activeId)[0];
  if (next) await queueOpen(next.id, tab);
  else if (!tab) await chrome.tabs.create({ url: 'https://x.com/home' });
}

let listening = false;
function listenForClicks() {
  if (listening || !chrome.notifications) return;
  listening = true;
  chrome.notifications.onClicked.addListener(() => enqueue(openFromNotification));
}
listenForClicks();
// The permission question can close the popup, so the switch is saved from here.
chrome.permissions.onAdded.addListener(({ permissions = [] }) => {
  if (!permissions.includes('notifications')) return;
  listenForClicks();
  enqueue(() => saveSettings({ notify: true }));
});
chrome.permissions.onRemoved.addListener(({ permissions = [] }) => {
  if (permissions.includes('notifications')) enqueue(() => saveSettings({ notify: false }));
});

async function playSound({ volume, soundChoice }) {
  if (!(await chrome.offscreen.hasDocument())) {
    await chrome.offscreen.createDocument({
      url: 'sound.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Plays a short sound when the reply cooldown ends.',
    });
  }
  await chrome.runtime.sendMessage({ target: 'offscreen', volume, choice: soundChoice });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) enqueue(pingIfReady);
});

async function resume() {
  const { cooldown } = await chrome.storage.local.get('cooldown');
  if (cooldown) schedulePing(cooldown);
}
chrome.runtime.onStartup.addListener(resume);
chrome.runtime.onInstalled.addListener(({ reason }) => {
  enqueue(migrate);
  resume();
  if (reason === 'install') chrome.tabs.create({ url: 'welcome.html' });
});

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  const jobs = {
    'reply-sent': async () => {
      await recordReply(String(msg.id), msg.accountId);
      const closing = await finishQueued(String(msg.targetId), sender.tab);
      if (!closing && sender.tab) await chrome.storage.session.set({ lastTabId: sender.tab.id });
    },
    'post-sent': () => recordPost(msg.accountId),
    'save-challenge': () => saveChallenge(msg.accountId, msg.challenge),
    'save-followers': () => saveFollowers(msg.accountId, msg.day, msg.value),
    'save-start': () => saveStart(msg.accountId, msg.value),
    'schedule': () => saveSchedule(msg.id, msg.at),
    'post-seen': () => savePostSeen(msg.accountId, msg.at),
    'import-backup': () => importBackup(msg.text),
    'account': () => saveAccount(msg.account, msg.own),
    'queue-add': () => queueAdd(msg.item),
    'queue-current': async () => ({ item: await currentItem(sender.tab) }),
    'queue-compose': () => openCompose(sender.tab),
    'queue-remove': () => queueRemove(msg.ids),
    'queue-move': () => queueMove(msg.id, msg.beforeId),
    'queue-open': () => queueOpen(msg.id, sender.tab),
    'save-settings': () => saveSettings(msg.patch),
    'skip-cooldown': skipCooldown,
    'test-sound': async () => playSound(await getSettings()),
  };
  if (msg.target || !jobs[msg.type]) return false;
  enqueue(jobs[msg.type]).then((result) => respond({ ok: true, ...result }), (e) => respond({ ok: false, error: e.message }));
  return true;
});

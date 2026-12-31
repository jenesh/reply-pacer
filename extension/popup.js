const RP = globalThis.ReplyPacer;
const $ = (id) => document.getElementById(id);
const showSettings = globalThis.ReplyPacerForm($('form'));
let range = 7;
let viewing = null; // an account picked in the menu; otherwise the one in use on X


// The same screens in a normal tab, with more room.
const full = location.search === '?full';
document.body.classList.toggle('full', full);
$('fullPage').hidden = full;
document.querySelector('details').open = full;
$('fullPage').addEventListener('click', async () => { await chrome.tabs.create({ url: 'popup.html?full' }); window.close(); });

async function render() {
  const store = await chrome.storage.local.get(null);
  const settings = RP.cleanSettings(store.settings);
  const accounts = Object.values(store.accounts || {});
  const id = viewing || RP.activeId(store);
  const days = RP.readDays(store, id);
  const today = days[RP.dayKey()] || { count: 0 };
  const best = Math.max(0, ...Object.values(days).map((d) => d.count));
  $('count').textContent = today.count;
  $('goalText').textContent = `of ${settings.goal} replies today`;
  $('facts').textContent = `${RP.streak(days)} day streak, best day ${best}`;

  const account = store.accounts?.[id];
  const growth = account && RP.growth(store[`followers:${id}`], account.followers);
  $('followers').textContent = account ? [`${RP.formatCount(account.followers)} followers`, RP.netToday(store, id), growth && !growth.includes('since') && growth].filter(Boolean).join(', ') : '';

  $('account').hidden = accounts.length < 2;
  $('account').replaceChildren(...accounts.map((a) => new Option(a.handle ? `@${a.handle}` : `Account ${a.id}`, a.id, false, a.id === id)));

  const points = RP.series(days, range);
  globalThis.ReplyPacerChart.render($('chart'), points, settings.goal);
  const net = RP.netSeries(store, id, range);
  const describeNet = (q) => {
    if (q.count === null) return 'no data';
    const since = q.since ? `, since ${RP.dateOf(q.since).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : '';
    return `${RP.signed(q.count)} ${Math.abs(q.count) === 1 ? 'follower' : 'followers'}${since}`;
  };
  globalThis.ReplyPacerChart.render($('netChart'), net, 0, describeNet);
  $('startRow').hidden = !account || Boolean(viewing && viewing !== RP.activeId(store));
  if (document.activeElement !== $('dayStart')) $('dayStart').value = RP.dayStart(store, id, RP.dayKey()).start ?? '';
  // Redrawing must not take away a box someone is typing in.
  const typing = $('table').contains(document.activeElement) ? document.activeElement : null;
  const history = store[`followers:${id}`] || {};
  $('table').replaceChildren(...points.map((q, i) => {
    const row = document.createElement('tr');
    const { key } = net[i];
    const name = q.date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    let total = history[key] ?? '';
    if (account && key < RP.dayKey()) {
      total = Object.assign(document.createElement('input'), { type: 'number', min: 0, step: 1, value: total });
      total.dataset.day = key;
      total.setAttribute('aria-label', `Followers on ${name}`);
    }
    row.append(...[name, q.count, total, net[i].count === null ? '' : RP.signed(net[i].count)].map((content) => {
      const cell = document.createElement('td');
      cell.append(content);
      return cell;
    }));
    return row;
  }).reverse());
  const again = typing && $('table').querySelector(`[data-day="${typing.dataset.day}"]`);
  if (again) { again.value = typing.value; again.focus(); }
  renderUpdate(store, id);
  showSettings(settings, store.customSoundName || '');
}

async function saveFollowers(day, input, problem) {
  const value = input.value === '' && !input.validity.badInput ? null : Number(input.value || NaN);
  const reply = await chrome.runtime.sendMessage({ type: 'save-followers', accountId: current.id, day, value }).catch((e) => ({ error: e.message }));
  problem.textContent = reply.ok ? '' : reply.error;
}
$('table').addEventListener('change', ({ target }) => { if (target.isConnected) saveFollowers(target.dataset.day, target, $('followersProblem')); });
$('dayFollowers').addEventListener('change', ({ target }) => saveFollowers(RP.dayKey(RP.daysAgo(back)), target, $('dayProblem')));

$('dayStart').addEventListener('input', ({ target }) => {
  if (target.value !== '') chrome.runtime.sendMessage({ type: 'save-start', accountId: current.id, value: Number(target.value) });
});
$('dayStart').addEventListener('blur', () => setTimeout(render));

// Daily update
let current = { id: null, challenge: null };
let editing = false;
let back = 0; // 0 is today, 1 is yesterday
let picked = false; // the user chose a day; until then a day with no replies yet shows yesterday
let edited = false; // keep the user's own words when the numbers refresh

function renderUpdate(store, id) {
  const account = store.accounts?.[id];
  const challenge = store.challenges?.[id] || null;
  if (current.id !== id) { editing = false; edited = false; }
  current = { id, challenge };
  const form = $('challenge');
  const setup = Boolean(account) && (!challenge || editing);
  $('needAccount').hidden = Boolean(account);
  $('editChallenge').hidden = !challenge || editing;
  $('stopChallenge').hidden = !challenge;
  $('update').hidden = !challenge || editing;
  if (setup && form.hidden) {
    const now = account.followers;
    const goal = [1000, 5000, 10000, 50000, 100000, 1000000].find((n) => n > now) || now * 2;
    const values = challenge || { startDate: RP.firstDay(store, id), start: now < 100 ? 0 : now, goal };
    for (const name of ['startDate', 'start', 'goal']) form.elements[name].value = values[name];
    form.elements.startDate.max = RP.dayKey();
  }
  form.hidden = !setup;
  if (!challenge || editing) return;
  const yesterday = $('which').querySelector('[data-back="1"]');
  yesterday.disabled = challenge.startDate >= RP.dayKey();
  if (yesterday.disabled) back = 0;
  else if (!picked) back = RP.dailyUpdate(store, id).replies ? 0 : 1;
  for (const b of $('which').children) b.setAttribute('aria-pressed', Number(b.dataset.back) === back);
  const update = RP.dailyUpdate(store, id, RP.daysAgo(back));
  $('dayRow').hidden = back === 0;
  if (document.activeElement !== $('dayFollowers')) $('dayFollowers').value = store[`followers:${id}`]?.[RP.dayKey(RP.daysAgo(back))] ?? '';
  if (!edited) $('post').value = RP.updateText(update);
  showCard(update, RP.cleanSettings(store.settings).cardStyle);
}

$('challenge').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { startDate, start, goal } = e.target.elements;
  await saveChallenge({ startDate: startDate.value, start: start.value, goal: goal.value });
});
$('stopChallenge').addEventListener('click', () => saveChallenge(null));
async function saveChallenge(challenge) {
  const reply = await chrome.runtime.sendMessage({ type: 'save-challenge', accountId: current.id, challenge }).catch((e) => ({ error: e.message }));
  $('challengeProblem').textContent = reply.ok ? '' : reply.error;
  if (!reply.ok) return;
  editing = false;
  edited = false;
  $('challenge').hidden = true;
  render();
}
$('editChallenge').addEventListener('click', () => { editing = true; render(); });
$('which').addEventListener('click', ({ target }) => {
  if (!target.dataset.back) return;
  back = Number(target.dataset.back);
  picked = true;
  edited = false;
  render();
});
$('post').addEventListener('input', () => { edited = true; });

// The picture. It plays once when it changes, and copying always uses the finished one.
const Card = globalThis.ReplyPacerCard;
const preview = Card.canvas();
let shown = { update: null, style: 'crowd', key: '' };
let playing = 0;
$('card').append(preview);
for (const style of RP.CARD_STYLES) {
  const button = Object.assign(document.createElement('button'), { textContent: style[0].toUpperCase() + style.slice(1) });
  button.dataset.style = style;
  button.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'save-settings', patch: { cardStyle: style } }));
  $('style').append(button);
}
function showCard(update, style) {
  for (const b of $('style').children) b.setAttribute('aria-pressed', b.dataset.style === style);
  const key = JSON.stringify([update, style]);
  if (shown.key === key) return;
  shown = { update, style, key };
  play();
}
function play() {
  cancelAnimationFrame(playing);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || $('daily').hidden) { Card.draw(preview, shown.update, shown.style); return; }
  let begin;
  const step = (now) => {
    begin ??= now;
    const t = Math.min(1, (now - begin) / 1000 / Card.SECONDS);
    Card.draw(preview, shown.update, shown.style, t);
    if (t < 1) playing = requestAnimationFrame(step);
  };
  playing = requestAnimationFrame(step);
}
$('replay').addEventListener('click', play);
$('tab-daily').addEventListener('click', () => setTimeout(() => { if (shown.update) play(); }));
$('saveGif').addEventListener('click', async ({ target }) => {
  target.disabled = true;
  const day = RP.dayKey(RP.daysAgo(back));
  try {
    download(await globalThis.ReplyPacerClip(shown.update, shown.style, (part) => { target.textContent = `Making it ${Math.round(part * 100)}%`; }), `daily-update-${day}.gif`);
  } finally {
    target.textContent = 'Save GIF';
    target.disabled = false;
  }
});

const cardImage = () => new Promise((resolve) => { Card.draw(Card.canvas(), shown.update, shown.style).toBlob(resolve, 'image/png'); });
async function copy(button, write) {
  const label = button.dataset.label || (button.dataset.label = button.textContent);
  button.textContent = await write().then(() => 'Copied ✓', () => 'Not copied');
  setTimeout(() => { button.textContent = label; }, 1400);
}
$('copyPost').addEventListener('click', ({ target }) => copy(target, () => navigator.clipboard.writeText($('post').value.trim())));
$('copyImage').addEventListener('click', ({ target }) => copy(target, () => navigator.clipboard.write([new ClipboardItem({ 'image/png': cardImage() })])));
$('saveImage').addEventListener('click', async () => download(await cardImage(), `daily-update-${RP.dayKey(RP.daysAgo(back))}.png`));

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('home').href = RP.HOME;
$('coffee').href = RP.COFFEE;
$('coffee').hidden = !RP.COFFEE;
$('version').textContent = chrome.runtime.getManifest().version;
for (const tab of document.querySelectorAll('[role=tab]')) {
  tab.addEventListener('click', () => {
    for (const t of document.querySelectorAll('[role=tab]')) {
      t.setAttribute('aria-selected', t === tab);
      document.getElementById(t.getAttribute('aria-controls')).hidden = t !== tab;
    }
  });
}

$('account').addEventListener('change', ({ target }) => { viewing = target.value; render(); });
$('range').addEventListener('click', ({ target }) => {
  if (!target.dataset.days) return;
  range = Number(target.dataset.days);
  for (const b of $('range').children) b.setAttribute('aria-pressed', b === target);
  render();
});
$('export').addEventListener('click', async () => {
  const backup = RP.makeBackup(await chrome.storage.local.get(null));
  download(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }), `reply-pacer-${RP.dayKey()}.json`);
});
// Import opens in a tab because choosing a file can close the popup.
$('import').addEventListener('click', () => chrome.tabs.create({ url: 'import.html' }));
$('guide').addEventListener('click', () => chrome.tabs.create({ url: 'welcome.html' }));

const style = new CSSStyleSheet();
style.replaceSync(globalThis.ReplyPacerChart.css);
document.adoptedStyleSheets = [style];
chrome.storage.onChanged.addListener(render);
render();

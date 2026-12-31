(() => {
  const RP = globalThis.ReplyPacer;
  const BUTTONS = '[data-testid="tweetButton"], [data-testid="tweetButtonInline"]';
  let settings = RP.cleanSettings();
  let cooldown = { until: 0 };
  let days = {};
  let queue = [];
  let lastReplyClick = null;
  let account = null;
  let growth = null;
  let lastPostAt = () => 0; // a function, so a scheduled post shows up when its time comes
  let lastReplyAt = 0;
  let ui = null;
  let shownDay = RP.dayKey();
  let ticker = null;

  // After the extension is updated, the old copy in open tabs loses its connection.
  const connected = () => Boolean(chrome.runtime && chrome.runtime.id);
  const send = (msg) => { if (connected()) chrome.runtime.sendMessage(msg).catch(() => {}); };
  const remaining = () => (connected() && settings.cooldownMode !== 'off' ? Math.max(0, cooldown.until - Date.now()) : 0);

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'reply-pacer') return;
    const { type, id, targetId, accountId, account, own, at } = e.data;
    if (type === 'reply-sent') send({ type, id, targetId, accountId });
    if (type === 'post-sent') send({ type, accountId });
    if (type === 'schedule') send({ type, id, at });
    if (type === 'post-seen') send({ type, accountId, at });
    if (type === 'account') send({ type, account, own });
  });

  // The post you answer sits above the reply box. Anything below it is a comment or a quote.
  const postsAbove = (button, dialog) => [...dialog.querySelectorAll('[data-testid="tweet"]')]
    .filter((post) => post.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING);

  // X shows a photo or video in its own window, with the post and all its comments beside it.
  function mediaPost() {
    const match = location.pathname.match(/^\/([^/]+)\/status\/(\d+)\/(?:photo|video)\/\d+/);
    return match ? { author: match[1], targetId: match[2] } : null;
  }

  // New posts use the same button as replies, so look at where the button sits.
  function isReplyButton(button) {
    const dialog = button.closest('[role="dialog"]');
    if (dialog) return Boolean(mediaPost() || postsAbove(button, dialog).length);
    return /\/status\/\d+/.test(location.pathname);
  }

  function block(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  // The post's own link is the one wrapped around its time.
  function postLink(article) {
    const time = article && article.querySelector('a[href*="/status/"] time');
    const match = time && time.closest('a').getAttribute('href').match(/([^/]+)\/status\/(\d+)/);
    return match ? { author: match[1], targetId: match[2] } : null;
  }

  // Works out which post is being answered. Returns null rather than guessing.
  function findTarget(button) {
    const dialog = button.closest('[role="dialog"]');
    if (!dialog) {
      const match = location.pathname.match(/^\/([^/]+)\/status\/(\d+)/);
      return match ? { author: match[1], targetId: match[2] } : null;
    }
    const above = postsAbove(button, dialog);
    const media = mediaPost();
    if (media) return !above.length || above.some((post) => postLink(post)?.targetId === media.targetId) ? media : null;
    const shown = above[above.length - 1];
    if (!shown) return null;
    const link = postLink(shown);
    if (link) return link;
    const handles = (shown.textContent.match(/@\w+/g) || []).map((h) => h.toLowerCase());
    const clicked = lastReplyClick;
    return clicked && handles.some((h) => h.startsWith(`@${clicked.author.toLowerCase()}`)) ? clicked : null;
  }

  function readText(box) {
    const blocks = [...box.querySelectorAll('[data-block="true"]')];
    return (blocks.length ? blocks.map((b) => b.textContent).join('\n') : box.innerText).trim();
  }

  // Empties the box only after the reply is safely stored.
  function clearBox(box) {
    box.focus();
    const selection = getSelection();
    selection.selectAllChildren(box);
    if (box.contains(selection.anchorNode)) document.execCommand('delete');
  }

  async function queueReply(button) {
    const say = (text, isProblem) => {
      if (!ui) return;
      ui.say(text);
      if (isProblem) ui.nudge();
    };
    const dialog = button.closest('[role="dialog"]');
    const scope = dialog || document;
    const boxes = [...scope.querySelectorAll('[data-testid^="tweetTextarea_"][contenteditable="true"]')]
      .filter((b) => dialog || !b.closest('[role="dialog"]'));
    if (boxes.length !== 1) return say(boxes.length ? 'Threads cannot be queued.' : 'Could not find your reply text.', true);
    const text = readText(boxes[0]);
    if (!text) return say('Write a reply first.', true);
    if (scope.querySelector('[data-testid="attachments"]')) return say('Only text can be queued. Wait to send this one.', true);
    const target = findTarget(button);
    if (!target) return say('Could not tell which post this answers. Open the post and try again.', true);
    if (RP.composeUrl({ ...target, text }).length > RP.MAX_LINK) return say('This reply is too long to queue.', true);
    const result = await chrome.runtime.sendMessage({ type: 'queue-add', item: { ...target, text } }).catch(() => null);
    if (!result || !result.ok) return say('Not queued. Your text is still in the box.', true);
    say(`Queued for @${target.author}`);
    if (readText(boxes[0]) !== text) return; // the user kept typing
    clearBox(boxes[0]);
    if (dialog && !mediaPost()) setTimeout(() => {
      const close = dialog.querySelector('[data-testid="app-bar-close"]');
      if (close && !readText(boxes[0])) close.click();
    }, 200);
  }

  window.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const icon = e.target.closest('[data-testid="reply"]');
    if (icon) lastReplyClick = postLink(icon.closest('[data-testid="tweet"]'));
    if (!remaining()) return;
    const button = e.target.closest(BUTTONS);
    if (!button || !isReplyButton(button)) return;
    block(e);
    queueReply(button);
  }, true);

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || !remaining() || !(e.target instanceof Element)) return;
    if (!e.target.closest('[data-testid^="tweetTextarea"]')) return;
    const scope = e.target.closest('[role="dialog"]') || document;
    const button = scope.querySelector(BUTTONS);
    if (!button || !isReplyButton(button)) return;
    block(e);
    if (!e.repeat) queueReply(button);
  }, true);

  // Puts text in X's editor the way a paste would, so the editor registers it itself.
  function insertText(box, text) {
    box.focus();
    const data = new DataTransfer();
    data.setData('text/plain', text);
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }

  const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  const sameText = (a, b) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

  // On a post opened from the queue: fill in the reply. The user presses Reply.
  async function fillQueued() {
    if (!/\/status\/\d+/.test(location.pathname)) return;
    const result = await chrome.runtime.sendMessage({ type: 'queue-current' }).catch(() => null);
    const item = result && result.item;
    if (!item || !location.pathname.includes(`/status/${item.targetId}`)) return;
    const findBox = () => [...document.querySelectorAll('[data-testid="tweetTextarea_0"][contenteditable="true"]')].find((b) => !b.closest('[role="dialog"]'));
    for (let i = 0; i < 60 && !findBox(); i++) await pause(250);
    await pause(300); // let the page finish attaching its editor
    if (findBox() && !readText(findBox())) {
      insertText(findBox(), item.text);
      await pause(400);
      if (findBox() && !readText(findBox())) {
        findBox().focus();
        document.execCommand('insertText', false, item.text);
        await pause(400);
      }
    }
    if (findBox() && sameText(readText(findBox()), item.text)) {
      if (ui) ui.say('Your reply is filled in. Press Reply when you are ready.');
    } else if (ui) ui.offerCompose(findBox() ? 'The reply box has other text in it.' : 'No reply box found. This post may limit who can reply.');
  }

  function markButtons(ms) {
    for (const button of document.querySelectorAll(`${BUTTONS}, [data-rp-wait]`)) {
      if (ms > 0 && button.matches(BUTTONS) && isReplyButton(button)) button.setAttribute('data-rp-wait', `Queue ${RP.formatClock(ms)}`);
      else button.removeAttribute('data-rp-wait');
    }
  }

  function buildWidget() {
    const host = document.createElement('div');
    host.id = 'reply-pacer';
    const root = host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(WIDGET_CSS + globalThis.ReplyPacerChart.css);
    root.adoptedStyleSheets = [sheet];

    const make = (tag, cls, text) => {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text) node.textContent = text;
      return node;
    };
    const card = make('section', 'card');
    card.setAttribute('aria-label', 'Reply Pacer');
    const head = make('div', 'head');
    head.title = 'Drag to move';
    const count = make('span', 'count');
    const goal = make('span', 'goal-text');
    const mini = make('span', 'mini');
    const toggle = make('button', 'icon');
    head.append(count, goal, mini, toggle);
    const track = make('div', 'track');
    const fill = make('div', 'fill');
    track.append(fill);
    const body = make('div', 'body');
    const facts = make('div', 'facts');
    const streak = make('span');
    const left = make('span');
    facts.append(streak, left);
    const timer = make('div', 'timer');
    const status = make('span', 'status');
    const skip = make('button', 'skip', 'Skip');
    timer.append(status, skip);
    const note = make('div', 'note');
    note.setAttribute('role', 'status');
    let noteTimer = null;
    const compose = make('button', 'next backup', 'Open in reply window');
    compose.hidden = true;
    compose.addEventListener('click', () => send({ type: 'queue-compose' }));
    const next = make('button', 'next');
    const list = make('ul', 'queue');
    const queueHead = make('div', 'queue-head');
    const queueCount = make('span');
    const clear = make('button', '', 'Clear all');
    queueHead.append(queueCount, clear);
    const chart = make('div');
    const stats = make('dl', 'stats');
    const stat = (name, title) => {
      const cell = make('div');
      cell.title = title;
      const value = make('dd');
      cell.append(make('dt', '', name), value);
      stats.append(cell);
      return { cell, value };
    };
    const accountHint = 'Updates when X loads your account, or when you post or reply.';
    const followers = stat('Followers', accountHint);
    const change = make('dd', 'change');
    followers.cell.append(change);
    const following = stat('Following', accountHint);
    const lastPost = stat('Last post', 'Posts and scheduled posts from this browser. Open your profile to pick up any others.');
    const lastReply = stat('Last reply', 'Replies you send in this browser.');
    body.append(facts, stats, timer, chart);
    card.append(head, track, next, note, compose, queueHead, list, body);
    root.append(card);

    toggle.addEventListener('click', () => send({ type: 'save-settings', patch: { collapsed: !settings.collapsed } }));
    next.addEventListener('click', () => { if (queue[0]) send({ type: 'queue-open', id: queue[0].id }); });
    skip.addEventListener('click', () => send({ type: 'skip-cooldown' }));

    // The first click asks, the second one clears.
    let asking = null;
    const stopAsking = () => { clearTimeout(asking); asking = null; clear.textContent = 'Clear all'; };
    clear.addEventListener('click', () => {
      if (asking) {
        stopAsking();
        send({ type: 'queue-remove', ids: queue.map((q) => q.id) });
        return;
      }
      clear.textContent = `Delete all ${queue.length}?`;
      asking = setTimeout(stopAsking, 4000);
    });

    // Drag a queued reply up or down. The list only saves when it is let go.
    let moving = null;
    let shownQueue = '';
    const queueRow = (item, i) => {
      const row = make('li');
      row.dataset.id = item.id;
      const label = make('span', '', `@${item.author}: ${item.text}`);
      label.title = queue.length > 1 ? `${item.text}\n\nDrag to change the order` : item.text;
      const button = (name, text, hint, message) => {
        const b = make('button', '', text);
        b.dataset.do = name;
        b.title = hint;
        b.setAttribute('aria-label', `${hint}: reply to @${item.author}`);
        b.addEventListener('click', () => send(message));
        return b;
      };
      row.append(label);
      if (i) row.append(button('up', '↑', 'Move up', { type: 'queue-move', id: item.id, beforeId: queue[i - 1].id }));
      row.append(button('remove', '×', 'Remove', { type: 'queue-remove', ids: [item.id] }));
      label.addEventListener('pointerdown', (e) => {
        if (e.button || queue.length < 2) return;
        e.preventDefault();
        label.setPointerCapture(e.pointerId);
        moving = row;
        row.classList.add('moving');
      });
      label.addEventListener('pointermove', (e) => {
        if (moving !== row) return;
        const others = [...list.children].filter((r) => r !== row);
        const below = others.find((r) => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; }) || null;
        if (row.nextElementSibling === below) return;
        // Move the others around this row, since moving the row itself would end the drag.
        const order = others.slice();
        order.splice(below ? others.indexOf(below) : others.length, 0, row);
        const place = order.indexOf(row);
        order.slice(0, place).forEach((r) => row.before(r));
        order.slice(place + 1).reverse().forEach((r) => row.after(r));
      });
      const drop = (save) => {
        if (moving !== row) return;
        moving = null;
        row.classList.remove('moving');
        const after = row.nextElementSibling;
        const before = after ? after.dataset.id : null;
        const now = queue.findIndex((q) => q.id === item.id);
        if (save && now >= 0 && before !== (queue[now + 1]?.id ?? null)) send({ type: 'queue-move', id: item.id, beforeId: before });
        else { shownQueue = ''; render(); }
      };
      label.addEventListener('pointerup', () => drop(true));
      label.addEventListener('pointercancel', () => drop(false));
      return row;
    };
    const renderQueue = () => {
      const key = JSON.stringify(queue.map((q) => q.id));
      if (moving || key === shownQueue) return;
      shownQueue = key;
      stopAsking();
      // Keep the keyboard on the same button after the list is drawn again.
      const focused = root.activeElement && root.activeElement.dataset.do;
      const id = focused && root.activeElement.closest('li').dataset.id;
      list.replaceChildren(...queue.map(queueRow));
      if (focused) {
        const row = [...list.children].find((r) => r.dataset.id === id);
        const target = row && (row.querySelector(`[data-do="${focused}"]`) || row.querySelector('button'));
        if (target) target.focus();
      }
    };

    // Drag anywhere, then snap to the nearest of the nine spots.
    let drag = null;
    head.addEventListener('pointerdown', (e) => {
      if (e.target === toggle) return;
      drag = { x: e.clientX, y: e.clientY };
      head.setPointerCapture(e.pointerId);
    });
    head.addEventListener('pointermove', (e) => {
      if (drag) card.style.translate = `${e.clientX - drag.x}px ${e.clientY - drag.y}px`;
    });
    head.addEventListener('pointerup', (e) => {
      if (!drag) return;
      const moved = Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5;
      drag = null;
      const box = card.getBoundingClientRect();
      card.style.translate = '';
      if (!moved) return;
      // Compare with where the card would really sit in each spot, whatever its size.
      const nearest = (start, size, room) => {
        const spots = [16, (room - size) / 2, room - size - 16].map((spot) => Math.abs(spot - start));
        return spots.indexOf(Math.min(...spots));
      };
      const row = ['top', 'middle', 'bottom'][nearest(box.top, box.height, innerHeight)];
      const col = ['left', 'center', 'right'][nearest(box.left, box.width, innerWidth)];
      settings.position = `${row}-${col}`;
      host.dataset.position = settings.position;
      send({ type: 'save-settings', patch: { position: settings.position } });
    });
    head.addEventListener('pointercancel', () => { drag = null; card.style.translate = ''; });

    return {
      host,
      offerCompose(text) {
        this.say(text);
        clearTimeout(noteTimer);
        compose.hidden = false;
      },
      say(text) {
        compose.hidden = true;
        note.textContent = text;
        clearTimeout(noteTimer);
        noteTimer = setTimeout(() => { note.textContent = ''; }, 6000);
      },
      nudge() {
        card.classList.remove('nudge');
        void card.offsetWidth;
        card.classList.add('nudge');
      },
      render() {
        const today = days[RP.dayKey()] || { count: 0 };
        const run = RP.streak(days);
        host.dataset.position = settings.position;
        host.dataset.theme = pageTheme();
        card.classList.toggle('collapsed', settings.collapsed);
        count.textContent = today.count;
        goal.textContent = today.count >= settings.goal ? `/ ${settings.goal} ✓ goal hit` : `/ ${settings.goal} replies`;
        toggle.textContent = settings.collapsed ? '+' : '–';
        toggle.setAttribute('aria-label', settings.collapsed ? 'Expand' : 'Collapse');
        fill.style.width = `${Math.min(100, (today.count / settings.goal) * 100)}%`;
        streak.textContent = `${run} day streak`;
        const capLeft = Math.max(0, RP.X_FREE_DAILY_REPLIES - today.count);
        left.textContent = settings.freeAccount ? `~${capLeft} left on X today` : '';
        left.title = 'X caps free accounts at 200 replies a day. Replies from your phone are not included here.';
        timer.hidden = settings.cooldownMode === 'off';
        renderQueue();
        list.hidden = !queue.length;
        queueHead.hidden = queue.length < 2;
        queueCount.textContent = `${queue.length} queued`;
        next.textContent = queue.length ? `Open next reply: @${queue[0].author}` : '';
        for (const s of [followers, following]) s.cell.hidden = !settings.showFollowers;
        for (const s of [lastPost, lastReply]) s.cell.hidden = !settings.showActivity;
        stats.hidden = !settings.showFollowers && !settings.showActivity;
        followers.value.textContent = account ? RP.formatCount(account.followers) : 'Not yet';
        following.value.textContent = account ? RP.formatCount(account.following) : 'Not yet';
        change.textContent = growth || '';
        this.times();
        globalThis.ReplyPacerChart.render(chart, RP.series(days, 7), settings.goal);
        this.tick(remaining());
      },
      times() {
        lastPost.value.textContent = RP.formatAgo(lastPostAt());
        lastReply.value.textContent = RP.formatAgo(lastReplyAt);
      },
      tick(ms) {
        const waiting = ms > 0;
        status.textContent = waiting ? `Next reply in ${RP.formatClock(ms)}` : queue.length ? 'Next reply ready' : 'Ready to reply';
        mini.textContent = [waiting && RP.formatClock(ms), queue.length && `${queue.length} queued`].filter(Boolean).join(', ');
        next.hidden = waiting || !queue.length;
        skip.hidden = !waiting;
        timer.classList.toggle('waiting', waiting);
      },
    };
  }

  function pageTheme() {
    const rgb = getComputedStyle(document.body).backgroundColor.match(/\d+/g);
    return rgb && Number(rgb[0]) + Number(rgb[1]) + Number(rgb[2]) < 380 ? 'dark' : 'light';
  }

  function render() {
    if (!document.body) return;
    if (!settings.showWidget) {
      if (ui) ui.host.remove();
      ui = null;
    } else {
      if (!ui) ui = buildWidget();
      if (!ui.host.isConnected) document.documentElement.append(ui.host);
      ui.render();
    }
    tick();
  }

  function tick() {
    const ms = remaining();
    markButtons(ms);
    if (ui) ui.tick(ms);
    clearTimeout(ticker);
    if (ms > 0) ticker = setTimeout(tick, 250);
  }

  async function load() {
    if (!connected()) return;
    const store = await chrome.storage.local.get(null);
    settings = RP.cleanSettings(store.settings);
    cooldown = store.cooldown || { until: 0 };
    const id = RP.activeId(store);
    days = RP.readDays(store, id);
    queue = RP.queueFor(store.queue, id);
    account = store.accounts?.[id] || null;
    growth = account && RP.netToday(store, id);
    lastPostAt = () => RP.lastPostAt(store, id);
    lastReplyAt = RP.lastReplyAt(store, id);
    render();
  }

  chrome.storage.onChanged.addListener(load);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => load().then(fillQueued));
  else load().then(fillQueued);

  // Roll over at midnight, follow theme changes, and clean up after an update.
  const upkeep = setInterval(() => {
    if (!connected()) {
      if (ui) ui.host.remove();
      ui = null;
      markButtons(0);
      clearInterval(upkeep);
      return;
    }
    if (ui) ui.times();
    if (ui && (shownDay !== RP.dayKey() || ui.host.dataset.theme !== pageTheme())) {
      shownDay = RP.dayKey();
      render();
    }
  }, 5000);

  const WIDGET_CSS = `
    :host{all:initial;position:fixed;z-index:2147483000;--surface:#fff;--ink:#191919;--ink-2:#666;--axis:#c2c2c2;--line:rgba(11,11,11,.12);--track:#e7e7e7;--tile:#f3f4f6;--series:#257de0}
    :host([data-theme="dark"]){--surface:#191919;--ink:#efefef;--ink-2:#9c9c9c;--axis:#474747;--line:rgba(255,255,255,.16);--track:#303030;--tile:#262628;--series:#338ced}
    :host([data-position^="top"]){top:16px} :host([data-position^="bottom"]){bottom:16px} :host([data-position^="middle"]){top:50%;transform:translateY(-50%)}
    :host([data-position$="left"]){left:16px} :host([data-position$="right"]){right:16px} :host([data-position$="center"]){left:50%;transform:translateX(-50%)}
    :host([data-position="middle-center"]){transform:translate(-50%,-50%)}
    [hidden]{display:none!important}
    .card{box-sizing:border-box;width:232px;padding:12px;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:14px;box-shadow:0 6px 24px rgba(0,0,0,.18);font:13px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif}
    .card.collapsed{width:auto;padding:8px 12px} .collapsed .body,.collapsed .track,.collapsed .queue,.collapsed .queue-head{display:none}
    .next{display:block;width:100%;margin:8px 0;padding:8px;background:#1b64be;color:#fff;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .next:hover{background:#1757ac;color:#fff}
    .note{color:var(--ink);font-size:12px;max-width:206px} .note:empty{display:none}
    .queue{list-style:none;margin:6px 0;padding:0;max-height:120px;overflow-y:auto} .queue li{display:flex;align-items:center;font-size:12px;border-radius:6px} .queue li.moving{background:var(--track)} .queue li:not(:only-child) span{cursor:grab;touch-action:none;user-select:none} .queue li.moving span{cursor:grabbing!important}
    .queue-head{display:flex;justify-content:space-between;align-items:center;margin-top:6px;font-size:12px;color:var(--ink-2)} .queue-head + .queue{margin-top:2px}
    .queue span{flex:1;padding:2px 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .head{display:flex;align-items:baseline;gap:6px;cursor:grab;touch-action:none;user-select:none}
    .count{font-size:26px;font-weight:700;line-height:1} .collapsed .count{font-size:16px}
    .goal-text{color:var(--ink-2);flex:1;white-space:nowrap}
    .mini{display:none;font-weight:600;font-variant-numeric:tabular-nums} .collapsed .mini{display:inline}
    button{font:inherit;color:var(--ink-2);background:none;border:0;cursor:pointer;padding:2px 6px;border-radius:6px}
    button:hover{background:var(--track);color:var(--ink)} button:focus-visible{outline:2px solid var(--series)}
    .track{height:6px;margin:10px 0;background:var(--track);border-radius:3px;overflow:hidden} .fill{height:100%;background:var(--series);border-radius:3px;transition:width .3s}
    .facts{display:flex;justify-content:space-between;color:var(--ink-2);font-size:12px}
    .stats{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 0 0} .stats div{background:var(--tile);border-radius:8px;padding:6px 8px} .stats dt{font-size:11px;color:var(--ink-2)} .stats dd{margin:0;font-weight:600} .stats .change{font-size:11px;font-weight:400;color:var(--ink-2)} .change:empty{display:none}
    .timer{display:flex;align-items:center;justify-content:space-between;min-height:24px;margin-top:6px}
    .status{font-weight:600;font-variant-numeric:tabular-nums}
    .nudge{animation:nudge .35s} @keyframes nudge{25%{translate:-5px}50%{translate:5px}75%{translate:-3px}}
    @media (prefers-reduced-motion:reduce){.nudge{animation:none;outline:2px solid var(--series)}.fill{transition:none}}
  `;
})();

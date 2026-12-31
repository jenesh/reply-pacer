// Real Chromium with the extension loaded, and a stand-in for x.com. Audio is muted.
import { chromium } from 'playwright';
import { mkdtempSync, rmSync, mkdirSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const source = new URL('../extension', import.meta.url).pathname;
export const output = new URL('./output/', import.meta.url).pathname;
mkdirSync(output, { recursive: true });

const PAGE = `<!doctype html><body style="background:#000;color:#fff;font-family:system-ui;margin:40px 300px">
<h1>Stand-in X page</h1>
<div data-testid="tweetTextarea_0" contenteditable="true" style="border:1px solid #555;padding:12px">Nice work</div>
<button data-testid="tweetButtonInline" style="margin-top:12px;height:36px;width:90px;border-radius:99px"><span>Reply</span></button>
<script>
window.sends = 0; let next = Math.floor(Math.random() * 1e9) + 1e6;
window.api = (how, { op = 'CreateTweet', reply = '1', to = '9', fail = false, id } = {}) => {
  const body = JSON.stringify({ variables: { tweet_text: 'x', ...(reply && { reply: { in_reply_to_tweet_id: reply } }) } });
  const url = '/i/api/graphql/abc/' + op + '?id=' + (id || next++) + '&to=' + to + (fail ? '&fail=1' : '');
  if (how === 'fetch') return fetch(url, { method: 'POST', body }).then((r) => r.json());
  return new Promise((done) => { const x = new XMLHttpRequest(); x.open('POST', url); x.onload = done; x.send(body); });
};
const params = new URLSearchParams(location.search);
if (params.has('empty')) document.querySelector('[contenteditable]').textContent = '';
if (params.get('text')) document.querySelector('[contenteditable]').textContent = params.get('text');
document.querySelector('button').onclick = () => { window.sends++; api('xhr', { reply: params.get('in_reply_to') || (params.has('empty') && location.pathname.split('/')[3]) || '1' }); };
document.querySelector('[contenteditable]').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.metaKey) { window.sends++; api('fetch'); } });
</script></body>`;

// Same shape as the real site, which also deletes the variable while loading.
const startupScript = (followers) => (followers ? `<script>window.__INITIAL_STATE__=${JSON.stringify({ session: { user_id: '7' }, entities: { users: { entities: { 7: { id_str: '7', screen_name: 'ana', description: 'tricky };window. text', followers_count: Number(followers), friends_count: 9 } } } } })};window.__META_DATA__={"env":"prod"};</script><script>delete window.__INITIAL_STATE__</script>` : '');

// The same editor library X uses, to check that filled-in text really registers.
const lib = (path) => readFileSync(new URL(`../node_modules/${path}`, import.meta.url), 'utf8');
const draftPage = () => `<!doctype html><meta charset="utf-8"><body style="background:#000;color:#fff;margin:40px 300px"><article data-testid="tweet">Post</article><div id="app"></div>
<script>var global = window;${['react/umd/react.production.min.js', 'react-dom/umd/react-dom.production.min.js', 'immutable/dist/immutable.min.js', 'draft-js/dist/Draft.min.js'].map(lib).join('\n;')}</script>
<script>
const h = React.createElement; const { Editor, EditorState } = Draft;
function App() {
  const [state, set] = React.useState(EditorState.createEmpty());
  window.editorText = state.getCurrentContent().getPlainText();
  const reply = () => fetch('/i/api/graphql/a/CreateTweet?to=9&id=' + Math.floor(Math.random() * 1e9), { method: 'POST', body: JSON.stringify({ variables: { tweet_text: window.editorText, reply: { in_reply_to_tweet_id: location.pathname.split('/')[3] } } }) });
  return h('div', null, h(Editor, { editorState: state, onChange: set, webDriverTestID: 'tweetTextarea_0' }), h('button', { 'data-testid': 'tweetButtonInline', disabled: !window.editorText, onClick: reply }, 'Reply'));
}
setTimeout(() => ReactDOM.render(h(App), document.getElementById('app')), 600);
</script></body>`;

export async function start({ allowNotifications = false, draft = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'reply-pacer-'));
  let ext = source;
  if (allowNotifications) { // a test cannot click the browser's own permission question
    ext = join(dir, 'extension-copy');
    cpSync(source, ext, { recursive: true });
    const manifest = JSON.parse(readFileSync(join(ext, 'manifest.json')));
    manifest.permissions.push('notifications');
    delete manifest.optional_permissions;
    writeFileSync(join(ext, 'manifest.json'), JSON.stringify(manifest));
  }
  const ctx = await chromium.launchPersistentContext(dir, {
    channel: 'chromium', headless: true, viewport: { width: 1200, height: 760 },
    args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND', // never touch the real site
      `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  await ctx.route('https://x.com/**', (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.includes('/graphql/')) return route.fulfill({ contentType: 'text/html', headers: { 'content-security-policy': "style-src 'self' 'unsafe-inline'; require-trusted-types-for 'script'" }, body: draft && url.pathname.includes('/status/') ? draftPage() : startupScript(url.searchParams.get('state')) + PAGE });
    const user = (id, n) => ({ rest_id: id, legacy: { followers_count: n, friends_count: 321 } });
    if (url.pathname.includes('ScheduledTweet')) return route.fulfill({ json: { data: { tweet: { rest_id: url.searchParams.get('id') } } } });
    if (/\/User(Tweets|\w+Timeline)$/.test(url.pathname)) {
      const at = Number(url.searchParams.get('at')); const who = url.searchParams.get('who');
      const make = (ms, extra) => ({ content: { itemContent: { tweet_results: { result: { rest_id: String((BigInt(ms) - 1288834974657n) << 22n), legacy: { user_id_str: who, ...extra } } } } } });
      const entries = [make(at), make(at - 9e6), make(at + 6e5, { in_reply_to_user_id_str: '999' }), make(at + 7e5, { retweeted_status_result: {} })];
      return route.fulfill({ json: { data: { user: { result: { timeline: { timeline: { instructions: [{ entries }] } } } } } } });
    }
    if (url.pathname.endsWith('/Viewer')) return route.fulfill({ json: { data: { viewer: { user_results: { result: user('7', 1200) } } } } });
    if (url.pathname.endsWith('/UserByScreenName')) return route.fulfill({ json: { data: { user: { result: user(url.searchParams.get('who'), Number(url.searchParams.get('n'))) } } } });
    if (url.searchParams.get('fail')) return route.fulfill({ json: { errors: [{ message: 'limit' }], data: {} } });
    const result = { rest_id: url.searchParams.get('id'), core: { user_results: { result: user('7', 1234) } }, legacy: { user_id_str: '7', in_reply_to_user_id_str: url.searchParams.get('to') } };
    const note = url.pathname.endsWith('CreateNoteTweet');
    return route.fulfill({ json: { data: { [note ? 'notetweet_create' : 'create_tweet']: { tweet_results: { result: note ? { tweet: result } : result } } } } });
  });
  const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  // A fresh install opens the welcome page.
  if (!(await until(() => ctx.pages().some((p) => p.url().endsWith('/welcome.html'))))) throw new Error('Welcome page did not open');
  const welcome = ctx.pages().find((p) => p.url().endsWith('/welcome.html'));
  // Tabs opened by the extension load before the stand-in can catch them, so open them
  // blank, note the link that was asked for, and let the test load it.
  await worker.evaluate(() => {
    const create = chrome.tabs.create.bind(chrome.tabs);
    const update = chrome.tabs.update.bind(chrome.tabs);
    chrome.tabs.create = (o) => { globalThis.openedUrl = o.url; return create({ ...o, url: 'about:blank' }); };
    chrome.tabs.update = (id, { url, ...o }) => { if (url) globalThis.openedUrl = url; return url ? chrome.tabs.get(id) : update(id, o); };
  });
  const openedUrl = () => worker.evaluate(() => globalThis.openedUrl);
  const errors = [];
  const open = async (url) => {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    return page;
  };
  const stop = async () => { await ctx.close(); rmSync(dir, { recursive: true, force: true }); };
  const store = () => worker.evaluate(() => chrome.storage.local.get(null));
  const id = new URL(worker.url()).host;
  return { ctx, worker, open, stop, store, errors, id, openedUrl, welcome };
}
export const count = (s) => Object.entries(s).filter(([k]) => k.startsWith('day:')).reduce((n, [, d]) => n + d.replies.length, 0);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(check, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await check()) return true; await sleep(50); }
  return false;
}

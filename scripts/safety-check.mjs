// Fails if the extension could talk to a server, run outside code, ask for new permissions,
// or if any file contains something that looks like a key. No dependencies: node scripts/safety-check.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (f) => readFileSync(join(root, f), 'utf8');
const problems = [];
const add = (file, line, why) => problems.push(`${file}${line ? `:${line}` : ''}  ${why}`);

// 1. The manifest may only ask for these. Changing this list is a decision, not an accident.
const m = JSON.parse(read('extension/manifest.json'));
const X = ['https://twitter.com/*', 'https://x.com/*'];
const same = (a = [], b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const KEYS = ['manifest_version', 'name', 'version', 'description', 'minimum_chrome_version', 'permissions', 'optional_permissions', 'background', 'action', 'icons', 'content_scripts'];
for (const key of Object.keys(m)) if (!KEYS.includes(key)) add('extension/manifest.json', 0, `new setting "${key}"`);
if (!same(m.permissions, ['storage', 'alarms', 'offscreen'])) add('extension/manifest.json', 0, 'permissions changed');
if (!same(m.optional_permissions, ['notifications'])) add('extension/manifest.json', 0, 'optional permissions changed');
for (const s of m.content_scripts) if (!same(s.matches, X)) add('extension/manifest.json', 0, 'runs on a site other than X');

// 2. No requests and no outside code. page-hook.js wraps X's own requests to read the answers,
//    so these exact lines are allowed there, once each, and nowhere else.
const ALLOWED = new Map([
  ['const { open, send } = XMLHttpRequest.prototype;', 1], ['XMLHttpRequest.prototype.open = function (method, url, ...rest) {', 1],
  ['XMLHttpRequest.prototype.send = function (body) {', 1], ['const originalFetch = window.fetch;', 1],
  ['window.fetch = function (input, init) {', 1], ['const result = originalFetch.apply(this, arguments);', 1],
]);
const BANNED = [
  [/fetch\b/i, 'can send a request'], [/XMLHttpRequest|WebSocket|WebTransport|EventSource|sendBeacon|RTCPeerConnection/, 'can send a request'],
  [/\beval\b|new Function|\bFunction\(|\bimport\s*\(|executeScript|WebAssembly/, 'can run hidden code'],
  [/importScripts\((?!'core\.js'\))/, 'loads another script'], [/createElement\(\s*['"`](script|iframe|object|embed)/, 'adds outside code to a page'],
  [/innerHTML|outerHTML|insertAdjacentHTML|document\.write/, 'can add outside code to a page'], [/document\.cookie|chrome\.cookies/, 'reads cookies'],
  [/\batob\(|\\x[0-9a-f]{2}\\x|\\u00[0-9a-f]{2}\\u00/i, 'hides text'],
];
const LINKS = ['https://x.com/', 'https://twitter.com/', 'https://github.com/jenesh/reply-pacer', 'https://techwithjenesh.com/'];
const files = readdirSync(join(root, 'extension'), { recursive: true }).map(String).filter((f) => f.includes('.'));
for (const f of files) {
  const file = `extension/${f}`;
  if (/^icons\/\d+\.png$/.test(f)) continue;
  if (!/\.(js|html|css|json)$/.test(f)) { add(file, 0, 'unexpected kind of file'); continue; }
  read(file).split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (raw.length > 2000) add(file, i + 1, 'very long line, nobody can review this');
    for (const url of line.match(/\b(?:https?|wss?):\/\/[^\s'"`)]+/g) || []) if (!LINKS.some((l) => url.startsWith(l))) add(file, i + 1, `unknown address ${url}`);
    if (/<script(?![^>]*\ssrc="[a-z-]+\.js")/.test(line) && f.endsWith('.html')) add(file, i + 1, 'script that is not one of our files');
    if (/url\(\s*['"]?(https?:)?\/\//.test(line)) add(file, i + 1, 'loads something from the internet');
    if (line.startsWith('//') || !/\.(js|html)$/.test(f)) return;
    if (f === 'page-hook.js' && ALLOWED.get(line) > 0) { ALLOWED.set(line, ALLOWED.get(line) - 1); return; }
    for (const [re, why] of BANNED) if (re.test(line)) add(file, i + 1, `${why}: ${line.slice(0, 80)}`);
  });
}

// 3. Keys and passwords, in every file of the project.
const SECRETS = /\b(sk|rk|pk)_(live|test)_\w{10,}|\bsk-[\w-]{20,}|\bgh[pousr]_\w{30,}|github_pat_\w{30,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{35}|\bxox[abprs]-[\w-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY|\bBearer\s+[\w%.-]{40,}/;
for (const f of execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => f && !/\.(png|gif)$/.test(f)))
  read(f).split('\n').forEach((line, i) => { if (SECRETS.test(line)) add(f, i + 1, 'looks like a key'); });

if (problems.length) { console.error(`Safety check failed:\n${problems.join('\n')}`); process.exit(1); }
console.log(`Safety check passed (${files.length} files): sends no requests, loads no outside code, only runs on X, no keys found.`);

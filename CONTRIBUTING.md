# Working on Reply Pacer

Plain JavaScript, no build step. Load the `extension` folder as described in the README. After changing code, click the reload arrow on the extension's card, then refresh X.

Bug reports are the biggest help. X changes its site often, so please say what you did, what you expected, and your browser and extension version (it is at the bottom of Settings).

## Rules for changes
- Never send, like, follow or post anything for the user.
- Make no requests to X or anywhere else. Only read what X's own page already loads.
- Keep all data in the browser.
- `node scripts/safety-check.mjs` must pass. It runs on every pull request.

## How it works
- `page-hook.js` watches X's own CreateTweet and CreateNoteTweet responses. A reply counts only when X confirms it. Failed sends, normal posts and replies to yourself do not count.
- Followers and following come from responses X already sends (page load, Viewer, own profile, own posts). The extension makes no requests of its own. Last reply covers this browser only. Last post also uses scheduled times and the posts X sends when the user opens their own profile.
- `background.js` does all the writing, the cooldown and the sound.
- `content.js` draws the widget. While waiting, the reply button and Cmd/Ctrl+Enter add the reply to a queue.
- Queue: text only, stored under `queue` until sent or removed. When the wait ends, one click opens the post with the text filled in, and the user presses Reply. X's compose link is the backup if the box cannot be filled. Never send automatically: X's rules prohibit scripting the site.
- Storage: one `day:ACCOUNT:YYYY-MM-DD` record per day, `{ goal, replies: [{ id, at }] }`, plus `followers:ACCOUNT` (one count per day), `accounts`, `lastPosts` and `activeId`. The post id makes later server sync safe to repeat. Goal, settings and cooldown are shared by all accounts; queued replies belong to one account.
- Backups: `makeBackup` and `readBackup` in `core.js`. Import merges and never deletes. Queued text is left out.

If X changes and the extension stops working, check the `data-testid` names in `content.js` and the response shape in `page-hook.js`.

## Alerts
Built-in sounds are note lists in `sounds.js`. The user's own file is kept in IndexedDB, because X tabs reload everything in `chrome.storage` on each change. Notifications use an optional permission, asked for only when the switch is turned on. They never show the reply text.

## Daily update
Net new followers today = current count minus the start of the day. The start is the number typed by the user (`starts:ACCOUNT`), or the last count of the previous known day. `challenges` holds a start date, starting number and goal per account. `dailyUpdate` and `updateText` in `core.js` build the post, `card.js` draws the image. The follower count for a day is the last one seen that day; days without X open have none. The name shown on the card is `NAME` in `core.js`. Past days can be corrected by hand (`save-followers`).


## Adding a picture style
Styles live in `extension/card.js`. Each one is a function `(c, u, t)` that draws on a 1200x675 canvas. `t` goes from 0 to 1, and 1 is the finished picture, so the image, the preview and the GIF all use the same code.

1. Write your function and add it to `STYLES` in `card.js`.
2. Add its name to `CARD_STYLES` in `core.js`. The button appears by itself.
3. Run `node tests/preview-card.mjs` and look in `tests/output/`. Check it with 18, 143 and 640 followers.

Keep GIFs under 5 MB. Flat colors make small files.

## Tests
The tests are muted and use a stand-in for x.com. They never touch the real site.

```
npm install
npx playwright install chromium
npm test
npm run test:timer
```

## Releasing
Update the version in `extension/manifest.json` and `package.json`, write `docs/release-notes.md`, then push a tag like `v0.10.1`. GitHub checks, builds, signs and publishes the zip.

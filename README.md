# Reply Pacer for X

A free browser extension for people growing on X by talking to people. It counts your replies, helps you hit a daily goal, and makes you slow down between them.

![The daily update picture](docs/daily-update.png)

## What it does
- **Counts your replies** and shows your daily goal, streak and history
- **Cooldown between replies**, fixed or random, with a sound when you can reply again
- **Reply queue:** write your next reply while you wait, then send it yourself when the timer ends
- **Net new followers** per day
- **A daily update** you can post, with the text and picture made for you
- A small widget on X that you can move around

It never replies, likes or follows for you. You always press the button.

![The widget on X](docs/widget.png)

## Install
Works in Chrome, Brave, and other Chromium browsers (version 120 or newer). It is not in the Chrome Web Store yet, so you add it by hand:

1. [Download the latest version](https://github.com/jenesh/reply-pacer/releases/latest) (`reply-pacer.zip`) and unzip it.
2. Move the `reply-pacer` folder somewhere it can stay. The browser loads it from there.
3. Open `chrome://extensions` (or `brave://extensions`) and turn on **Developer mode**.
4. Click **Load unpacked** and pick the `reply-pacer` folder.
5. Refresh any X tabs you have open.

## Update
1. Download the new version, and replace the files in the same folder.
2. Click the reload arrow on Reply Pacer in `chrome://extensions`, then refresh X.

**Do not click Remove.** That deletes your history. You can save a backup any time in Settings, under Your data.

## Privacy
Everything stays in your browser. There is no account, no server and no tracking. The extension reads what X's page already loads, and makes no requests of its own.

## Good to know
- It counts replies sent from this browser, not from your phone.
- X changes often. If something stops working, [open an issue](https://github.com/jenesh/reply-pacer/issues).
- It does not protect you from X's limits or spam rules.
- This project is not made by or connected to X.

## Contributing
See [CONTRIBUTING.md](CONTRIBUTING.md).

## License
[MIT](LICENSE)

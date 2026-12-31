# Reply Pacer for X

[![Safety check](https://github.com/jenesh/reply-pacer/actions/workflows/safety.yml/badge.svg)](https://github.com/jenesh/reply-pacer/actions/workflows/safety.yml)

A free, open source browser extension for people growing on X by talking to people. It counts your replies, helps you hit a daily goal, and makes you slow down between them.

![Day 1: a smiling face pops in for each of 18 new friends](docs/crowd.gif)

**[Download](https://github.com/jenesh/reply-pacer/releases/latest)** · [Install](#install) · [Make it yours](#make-it-yours) · [Report a problem](https://github.com/jenesh/reply-pacer/issues) · [Buy me a coffee](https://techwithjenesh.com/coffee/?ref=github)

## Why I built it
I wanted to grow on X by talking to people, and I needed something to keep me accountable. So I made this to count my replies and space them out.

It isn't for spamming, and nothing is automated. I read the posts, I write the replies, and I press the button.

## What it does
- **Counts your replies** and shows your daily goal, streak and history
- **Cooldown between replies**, fixed or random
- **A sound when you can reply again:** pick from ten, short or long, or add your own
- **Browser notifications**, if you turn them on
- **Reply queue:** write your next reply while you wait, then send it yourself when the timer ends. Drag replies to change the order, remove one, or clear them all
- **Net new followers** per day
- **A daily update** you can post, with the text and an animated picture made for you
- A small widget on X that you can move around

It never replies, likes or follows for you. You always press the button.

<img src="docs/widget.png" width="232" alt="The widget: 34 of 50 replies, 143 followers with 12 new today, and a chart of the week">

## Pictures for your daily post
Pick a style and save it as an image or a GIF. All of it is made on your computer.

| Crowd | Jar | Dots |
|---|---|---|
| ![Crowd](docs/crowd.gif) | ![Jar](docs/jar.gif) | ![Dots](docs/dots.gif) |
| A face for every friend | Fill it up and you get a bigger jar | One dot for each friend on the way to your goal |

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
Everything is saved in your browser's local storage, on your computer. There is no login, no server and no tracking. It does not use X's API: it reads what X's page already loads, and makes no requests of its own.

You can export your history and settings to a file any time, and import them again.

**Is it safe?** Every change is scanned for keys, viruses and code that could talk to a server. [See what gets checked, and check it yourself](SECURITY.md).

## Good to know
- It counts replies sent from this browser, not from your phone.
- X changes often. If something stops working, [open an issue](https://github.com/jenesh/reply-pacer/issues).
- It does not protect you from X's limits or spam rules.
- This project is not made by or connected to X.

## Make it yours
It is plain JavaScript with no build step, so you can change it and reload.

- **A new picture style:** add a drawing function in `extension/card.js`
- **A new sound:** add its notes in `extension/sounds.js`
- **The widget:** `extension/content.js`
- **Colors in the popup:** the top of `extension/popup.css`

Made something good? Send a pull request so others can use it too. New picture styles and sounds are a great first one. Ideas and bug reports are welcome in [issues](https://github.com/jenesh/reply-pacer/issues). [CONTRIBUTING.md](CONTRIBUTING.md) explains how it works.

## License
[MIT](LICENSE)

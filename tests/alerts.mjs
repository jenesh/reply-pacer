// Sounds are rendered to memory and measured, never played aloud.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { start, until, sleep, output } from './harness.mjs';
const t = await start({ allowNotifications: true });
const ok = (name) => console.log('ok', name);
const run = (fn, arg) => t.worker.evaluate(fn, arg);
try {
  const popup = await t.open(`chrome-extension://${t.id}/popup.html`);
  await popup.getByRole('tab', { name: 'Settings' }).click();
  const page = await t.open(`chrome-extension://${t.id}/custom-sound.html`);
  const measure = (choice, volume) => page.evaluate(async ([c, v]) => {
    const ctx = new OfflineAudioContext(1, 44100 * 11, 44100);
    const seconds = await ReplyPacerSounds.play(ctx, c, v);
    const data = (await ctx.startRendering()).getChannelData(0);
    let peak = 0; let last = 0;
    data.forEach((x, i) => { const a = Math.abs(x); if (a > peak) peak = a; if (a > 0.01) last = i / 44100; });
    return { peak, last, seconds };
  }, [choice, volume]);
  const long = ['marimba', 'harp', 'sunrise', 'bowl', 'reminder'];
  for (const name of ['chime', 'bell', 'pop', 'arcade', 'gentle', ...long]) {
    const loud = await measure(name, 1); const quiet = await measure(name, 0.2);
    assert.ok(loud.peak > 0.1 && loud.peak <= 1, `${name} ${loud.peak}`);
    assert.ok(quiet.peak < loud.peak * 0.4 && (long.includes(name) ? loud.seconds > 2.5 && loud.seconds <= 6 && loud.last > 1.8 : loud.seconds < 2), `${name} ${JSON.stringify(loud)}`);
    console.log(`   ${name}: ${loud.seconds.toFixed(1)}s, heard for ${loud.last.toFixed(1)}s, peak ${loud.peak.toFixed(2)}`);
  }
  ok('ten sounds: audible, no distortion, volume works');
  const offered = await popup.locator('#soundChoice option').evaluateAll((o) => o.map((x) => x.value));
  assert.deepEqual(offered, await popup.evaluate(() => ReplyPacer.SOUNDS));
  assert.deepEqual(offered.slice(0, -1), await page.evaluate(() => Object.keys(ReplyPacerSounds.BUILT_IN))); ok('every sound in the list exists and can be saved');
  assert.ok((await measure('custom', 1)).peak > 0.1); ok('a missing custom sound falls back to the chime');

  // A real 12 second WAV file.
  const rate = 8000; const n = rate * 12; const wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(Math.sin(i / 4) * 16000), 44 + i * 2);
  writeFileSync(output + 'my ping.wav', wav); writeFileSync(output + 'fake.mp3', 'not audio'); writeFileSync(output + 'big.wav', Buffer.alloc(5 * 1024 * 1024 + 1));
  const choose = (f) => page.locator('#file').setInputFiles(output + f);
  await choose('fake.mp3'); await page.getByText('could not be read as audio').waitFor();
  await choose('big.wav'); await page.getByText('over 5 MB').waitFor();
  assert.equal((await t.store()).settings, undefined); ok('bad and oversized files are refused');
  await choose('my ping.wav'); await page.getByText('Saved.').waitFor();
  assert.equal((await t.store()).settings.soundChoice, 'custom');
  const custom = await measure('custom', 1);
  assert.ok(custom.peak > 0.4 && custom.seconds === 10 && custom.last < 10.01, JSON.stringify(custom)); ok('own sound is saved and stops at 10 seconds');
  assert.ok(await until(async () => /Yours: my ping.wav/.test(await popup.locator('#soundChoice').textContent())));
  await popup.setViewportSize({ width: 340, height: 1150 }); await sleep(300);
  await popup.screenshot({ path: output + 'popup-alerts.png', fullPage: true });
  await popup.locator('#soundChoice').selectOption('bell');
  assert.ok(await until(async () => (await t.store()).settings.soundChoice === 'bell'));
  assert.ok(await until(() => run(() => chrome.offscreen.hasDocument()))); ok('picking a sound saves it and previews it');

  await popup.locator('input[name=notify]').click();
  assert.ok(await until(async () => (await t.store()).settings.notify === true)); ok('notification switch saves');
  await run(async () => {
    globalThis.shown = []; const create = chrome.notifications.create.bind(chrome.notifications);
    chrome.notifications.create = (id, o) => { shown.push(o); return create(id, o); };
    await enqueue(() => saveSettings({ cooldownMode: 'fixed', fixedSec: 2 }));
  });
  const x = await t.open('https://x.com/ana/status/11');
  await x.locator('#reply-pacer .count').waitFor();
  await x.evaluate(() => api('xhr'));
  assert.ok(await until(() => run(() => shown.length === 1), 5000));
  assert.equal(await run(() => shown[0].title), 'Ready to reply');
  assert.equal(await run(() => shown[0].silent), true); ok('notification appears when the wait ends');
  await popup.bringToFront();
  await run(() => enqueue(openFromNotification));
  assert.ok(await until(() => run(async () => { const { lastTabId } = await chrome.storage.session.get('lastTabId'); return (await chrome.tabs.get(lastTabId)).active; }))); ok('clicking it goes back to the X tab');
  await run(() => enqueue(() => queueAdd({ targetId: '55', author: 'zed', text: 'secret words' })));
  await x.evaluate(() => api('xhr'));
  assert.ok(await until(() => run(() => shown.length === 2), 5000));
  const next = await run(() => shown[1]);
  assert.ok(next.message.includes('@zed') && !next.message.includes('secret')); ok('with a queue it names the person, not your text');
  await run(() => { globalThis.openedUrl = null; return enqueue(openFromNotification); });
  assert.match(await t.openedUrl(), /x\.com\/zed\/status\/55$/); ok('clicking it opens the next reply');
  assert.deepEqual(t.errors, []); ok('no page errors');
} finally { await t.stop(); }

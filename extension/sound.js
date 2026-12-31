let playing = null;
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.target !== 'offscreen') return;
  if (playing) playing.close(); // a new sound replaces the last one
  const ctx = new AudioContext();
  playing = ctx;
  globalThis.ReplyPacerSounds.play(ctx, msg.choice, msg.volume).then((seconds) => {
    setTimeout(() => {
      if (playing !== ctx) return;
      playing = null;
      ctx.close();
    }, seconds * 1000 + 300);
  });
});

// Built-in sounds are generated in code, so there are no audio files to license.
// The user's own sound lives in IndexedDB, away from the settings that every X tab loads.
(() => {
  const MAX_SECONDS = 10;
  const MAX_BYTES = 5 * 1024 * 1024;

  // Each note: [frequency, start, length, loudness, wave, frequency to slide to]
  const BUILT_IN = {
    chime: [[660, 0, 0.5, 0.5, 'sine'], [880, 0.16, 0.5, 0.5, 'sine']],
    bell: [[523, 0, 1.6, 0.35, 'sine'], [1256, 0, 1.0, 0.16, 'sine'], [2190, 0, 0.5, 0.08, 'sine']],
    pop: [[320, 0, 0.13, 0.7, 'sine', 900]],
    arcade: [[523, 0, 0.1, 0.14, 'square'], [659, 0.09, 0.1, 0.14, 'square'], [1047, 0.18, 0.25, 0.14, 'square']],
    gentle: [[392, 0, 0.9, 0.4, 'sine'], [494, 0.3, 1.1, 0.4, 'sine']],
  };

  // Returns how long the sound lasts, in seconds.
  function playNotes(ctx, notes, volume) {
    const now = ctx.currentTime;
    for (const [freq, delay, length, loudness, wave, slideTo] of notes) {
      const start = now + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, start);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + length);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(Math.max(0.0002, loudness * volume), start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + length + 0.02);
    }
    return Math.max(...notes.map((n) => n[1] + n[2]));
  }

  function playBuffer(ctx, buffer, volume) {
    const length = Math.min(buffer.duration, MAX_SECONDS);
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    if (buffer.duration > MAX_SECONDS) {
      gain.gain.setValueAtTime(volume, ctx.currentTime + length - 0.5);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + length);
    }
    source.connect(gain).connect(ctx.destination);
    source.start(0, 0, length);
    return length;
  }

  const wrap = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  async function withStore(mode, job) {
    const opening = indexedDB.open('reply-pacer', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('files');
    const db = await wrap(opening);
    try { return await wrap(job(db.transaction('files', mode).objectStore('files'))); } finally { db.close(); }
  }
  const saveCustom = (bytes) => withStore('readwrite', (s) => s.put(bytes, 'sound'));
  const loadCustom = () => withStore('readonly', (s) => s.get('sound'));

  // A missing or unreadable custom sound falls back to the chime, so a ping is never lost.
  async function play(ctx, choice, volume) {
    if (choice === 'custom') {
      try {
        const bytes = await loadCustom();
        if (bytes) return playBuffer(ctx, await ctx.decodeAudioData(bytes.slice(0)), volume);
      } catch { /* fall through */ }
    }
    return playNotes(ctx, BUILT_IN[choice] || BUILT_IN.chime, volume);
  }

  globalThis.ReplyPacerSounds = { MAX_SECONDS, MAX_BYTES, BUILT_IN, play, saveCustom, loadCustom };
})();

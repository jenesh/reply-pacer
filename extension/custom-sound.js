const Sounds = globalThis.ReplyPacerSounds;
const result = document.getElementById('result');
const test = document.getElementById('test');

document.getElementById('file').addEventListener('change', async ({ target }) => {
  const file = target.files[0];
  if (!file) return;
  target.value = '';
  if (file.size > Sounds.MAX_BYTES) { result.textContent = 'This file is over 5 MB. Try a shorter one.'; return; }
  result.textContent = 'Checking...';
  const bytes = await file.arrayBuffer();
  try {
    await new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes.slice(0));
  } catch {
    result.textContent = 'This file could not be read as audio. Your current sound has not changed.';
    return;
  }
  try {
    await Sounds.saveCustom(bytes);
    await chrome.storage.local.set({ customSoundName: file.name.slice(0, 60) });
    const saved = await chrome.runtime.sendMessage({ type: 'save-settings', patch: { soundChoice: 'custom', sound: true } });
    if (!saved.ok) throw new Error(saved.error);
    result.textContent = `Saved. "${file.name}" will play when your cooldown ends.`;
    test.hidden = false;
  } catch {
    result.textContent = 'The sound could not be saved. Please try again.';
  }
});
test.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'test-sound' }));

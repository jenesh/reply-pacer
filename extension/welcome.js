const show = globalThis.ReplyPacerForm(document.getElementById('form'));
const load = async () => {
  const store = await chrome.storage.local.get(['settings', 'customSoundName']);
  show(globalThis.ReplyPacer.cleanSettings(store.settings), store.customSoundName || '');
};
chrome.storage.onChanged.addListener(load);
load();

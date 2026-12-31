const result = document.getElementById('result');
document.getElementById('file').addEventListener('change', async ({ target }) => {
  const file = target.files[0];
  if (!file) return;
  result.textContent = 'Importing...';
  const reply = file.size > 50e6
    ? { ok: false, error: 'This file is too large to be a backup.' }
    : await chrome.runtime.sendMessage({ type: 'import-backup', text: await file.text() }).catch((e) => ({ ok: false, error: e.message }));
  result.textContent = reply.ok ? `Done. ${reply.added} replies added.` : `Nothing was imported. ${reply.error}`;
  target.value = '';
});

// Settings controls shared by the popup and the welcome page. Every change saves at once.
globalThis.ReplyPacerForm = function attach(form) {
  const RP = globalThis.ReplyPacer;
  const saved = document.getElementById('saved');
  let savedTimer;
  let current = RP.cleanSettings();
  let customName = '';

  async function save(patch) {
    const result = await chrome.runtime.sendMessage({ type: 'save-settings', patch }).catch(() => null);
    flash(result && result.ok ? 'Saved ✓' : 'Could not save');
  }

  function flash(text) {
    saved.textContent = text;
    saved.classList.add('show');
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => saved.classList.remove('show'), 1400);
  }

  const openSoundPage = () => chrome.tabs.create({ url: 'custom-sound.html' });

  async function allowNotifications(input) {
    const allowed = await chrome.permissions.request({ permissions: ['notifications'] }).catch(() => false);
    if (allowed) return save({ notify: true });
    input.checked = false;
    flash('Notifications not allowed');
  }

  const positions = form.querySelector('#positions');
  if (positions) for (const position of RP.POSITIONS) {
    const button = Object.assign(document.createElement('button'), { type: 'button', title: position.replace('-', ' ') });
    button.setAttribute('aria-label', button.title);
    button.dataset.position = position;
    button.addEventListener('click', () => save({ position }));
    positions.append(button);
  }

  // Cooldowns are stored in seconds and shown as hours, minutes and seconds.
  const UNITS = [['h', 3600, 'hours', 24], ['m', 60, 'minutes', 59], ['s', 1, 'seconds', 59]];
  const durations = [...form.querySelectorAll('[data-duration]')];
  for (const group of durations) {
    for (const [short, size, name, max] of UNITS) {
      const input = Object.assign(document.createElement('input'), { type: 'number', min: 0, max });
      input.dataset.size = size;
      input.setAttribute('aria-label', name);
      const label = document.createElement('label');
      label.append(input, short);
      group.append(label);
    }
    group.addEventListener('input', () => {
      const total = [...group.querySelectorAll('input')].reduce((sum, i) => sum + Math.max(0, Number(i.value) || 0) * i.dataset.size, 0);
      if (total > 0) save({ [group.dataset.duration]: total });
    });
  }

  form.addEventListener('submit', (e) => e.preventDefault());
  // Save on every keystroke: the popup can close before a "change" event would fire.
  form.addEventListener('input', ({ target }) => {
    if (!target.name || target.value === '') return;
    if (target.name === 'notify' && target.checked) return allowNotifications(target);
    if (target.name === 'soundChoice') {
      if (target.value === 'custom' && !customName) return openSoundPage();
      save({ soundChoice: target.value, sound: true });
      chrome.runtime.sendMessage({ type: 'test-sound' }); // hear it straight away
      return;
    }
    save({ [target.name]: target.type === 'checkbox' ? target.checked : target.value });
  });
  form.addEventListener('focusout', () => setTimeout(() => show(current))); // shows the corrected value
  form.addEventListener('click', ({ target }) => {
    if (target.id === 'changeSound') openSoundPage();
    if (target.id === 'test') chrome.runtime.sendMessage({ type: 'test-sound' });
    if (!target.dataset.step) return;
    const input = form.elements.goal;
    const { goal } = RP.cleanSettings({ goal: Number(input.value) + Number(target.dataset.step) });
    input.value = goal;
    save({ goal });
  });

  function show(settings, name = customName) {
    current = settings;
    customName = name;
    const own = form.elements.soundChoice.querySelector('[value=custom]');
    own.textContent = customName ? `Yours: ${customName}` : 'Add your own...';
    form.querySelector('#changeSound').hidden = settings.soundChoice !== 'custom' || !customName;
    for (const input of form.elements) {
      if (!input.name) continue;
      if (input.type === 'radio') input.checked = input.value === settings[input.name];
      else if (input.type === 'checkbox') input.checked = settings[input.name];
      else if (input !== document.activeElement) input.value = settings[input.name]; // do not fight the user's typing
    }
    for (const group of durations) {
      if (group.contains(document.activeElement)) continue;
      let rest = settings[group.dataset.duration];
      for (const input of group.querySelectorAll('input')) {
        input.value = Math.floor(rest / input.dataset.size);
        rest %= input.dataset.size;
      }
    }
    for (const row of form.querySelectorAll('[data-mode]')) row.hidden = row.dataset.mode !== settings.cooldownMode;
    if (positions) for (const b of positions.children) b.setAttribute('aria-pressed', b.dataset.position === settings.position);
  }
  return show;
};

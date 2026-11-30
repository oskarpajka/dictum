'use strict';

// Settings form. Loads the current values, saves on every change.
// The hotkey field is a recorder: click it, press a combination, Escape cancels.

const api = window.dictum;

function el(id) {
  return document.getElementById(id);
}

function readForm() {
  return {
    hotkey: el('hotkey').value.trim(),
    language: el('language').value,
    modelId: el('model').value,
    injectMethod: el('injectMethod').value,
    trimSilence: el('trimSilence').checked,
    launchAtLogin: el('launchAtLogin').checked,
  };
}

function writeForm(config) {
  el('hotkey').value = config.hotkey;
  el('language').value = config.language;
  el('injectMethod').value = config.injectMethod;
  el('trimSilence').checked = config.trimSilence;
  el('launchAtLogin').checked = config.launchAtLogin;
}

async function save(patch) {
  el('error').textContent = '';
  try {
    await api.updateSettings(patch);
    el('status').textContent = 'Saved';
  } catch (error) {
    el('status').textContent = '';
    el('error').textContent = error instanceof Error ? error.message : String(error);
  }
}

// --- Hotkey recorder -------------------------------------------------------

const hotkey = el('hotkey');
let recording = false;

// Canonical key names, matching src/contracts/hotkey.ts.
const NAMED_KEYS = { Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Tab: 'Tab', Backspace: 'Backspace' };

// Uses the physical key (event.code), not the produced character (event.key): with Option on macOS or AltGr on
// e.g. a Polish layout, Ctrl+Alt+A yields 'ą' and could never be recorded. The global hook also sees physical keys.
function keyName(code) {
  if (NAMED_KEYS[code] !== undefined) return NAMED_KEYS[code];
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1];
  m = /^Digit([0-9])$/.exec(code);
  if (m) return m[1];
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  return null; // not a recordable key
}

function accelerator(event, key) {
  const parts = [];
  if (event.ctrlKey) parts.push('Ctrl');
  if (event.shiftKey) parts.push('Shift');
  if (event.altKey) parts.push('Alt');
  if (event.metaKey) parts.push('Meta');
  parts.push(key);
  return parts.join('+');
}

function setRecording(on) {
  recording = on;
  hotkey.classList.toggle('recording', on);
  hotkey.placeholder = on ? 'Press a key combination\u2026' : '';
}

hotkey.addEventListener('focus', () => setRecording(true));
hotkey.addEventListener('click', () => setRecording(true));
hotkey.addEventListener('blur', () => setRecording(false));
hotkey.addEventListener('keydown', (event) => {
  if (!recording) return;
  event.preventDefault();
  if (event.key === 'Escape') {
    setRecording(false);
    hotkey.blur();
    return;
  }
  // A bare modifier alone never saves; wait for the rest of the combination.
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return;
  const key = keyName(event.code);
  if (key === null) return;
  hotkey.value = accelerator(event, key);
  setRecording(false);
  hotkey.blur();
  save({ hotkey: hotkey.value });
});

// --- System checks ----------------------------------------------------------

function systemCheckAlert(check) {
  const alert = document.createElement('div');
  alert.className = 'alert';
  const message = document.createElement('p');
  message.textContent = check.message;
  alert.appendChild(message);
  if (check.action) {
    const button = document.createElement('button');
    button.textContent = check.action.label;
    button.addEventListener('click', () => {
      void api.openSystemSettings(check.action.url);
    });
    alert.appendChild(button);
  }
  return alert;
}

async function renderSystemChecks() {
  const box = el('systemCheckAlerts');
  let checks = [];
  try {
    checks = await api.systemChecks();
  } catch {
    box.replaceChildren();
    return;
  }
  if (checks.length === 0) {
    const ok = document.createElement('p');
    ok.className = 'ok';
    ok.textContent = 'Everything looks good';
    box.replaceChildren(ok);
    return;
  }
  box.replaceChildren(...checks.map(systemCheckAlert));
}

// --- Model download status -------------------------------------------------

const modelStatus = el('modelStatus');
const modelProgress = el('modelProgress');
const modelError = el('modelError');
let downloading = null; // { received, total } for the selected model while it downloads

function renderModelStatus(state) {
  if (state === 'downloading') {
    const pct = downloading !== null && downloading.total > 0
      ? Math.floor((downloading.received / downloading.total) * 100)
      : null;
    modelStatus.textContent = pct === null ? 'Downloading\u2026' : `Downloading\u2026 ${pct}%`;
    if (pct !== null) modelProgress.value = pct;
    modelProgress.hidden = false;
    return;
  }
  modelProgress.hidden = true;
  modelStatus.textContent = state === 'downloaded' ? 'Downloaded' : 'Not downloaded';
}

async function refreshModelStatus() {
  const status = await api.modelStatus();
  for (const option of el('model').options) {
    option.textContent = status[option.value] === 'downloaded'
      ? `${option.dataset.label} \u2713`
      : option.dataset.label;
  }
  downloading = null;
  renderModelStatus(status[el('model').value] ?? 'missing');
}

api.onModelProgress((progress) => {
  if (progress.modelId !== el('model').value) return;
  modelError.textContent = progress.error ?? '';
  if (progress.done) {
    downloading = null;
    void refreshModelStatus();
    return;
  }
  downloading = { received: progress.received, total: progress.total };
  renderModelStatus('downloading');
});

el('model').addEventListener('change', () => {
  modelError.textContent = '';
  downloading = null;
  void refreshModelStatus();
});

// --- Load ------------------------------------------------------------------

async function main() {
  const [config, models] = await Promise.all([api.getSettings(), api.listModels()]);
  const modelSelect = el('model');
  for (const model of models) {
    const option = document.createElement('option');
    option.value = model.id;
    option.dataset.label = `${model.id} (${Math.round(model.sizeBytes / 1e6)} MB)`;
    option.textContent = option.dataset.label;
    modelSelect.appendChild(option);
  }
  writeForm(config);
  modelSelect.value = config.modelId;
  el('settings').addEventListener('change', () => save(readForm()));
  await refreshModelStatus();
  await renderSystemChecks();
}

void main();

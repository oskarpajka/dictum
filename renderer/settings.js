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
const NAMED_KEYS = { ' ': 'Space', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace' };

function keyName(key) {
  if (NAMED_KEYS[key] !== undefined) return NAMED_KEYS[key];
  if (/^[a-z]$/i.test(key)) return key.toUpperCase();
  if (/^[0-9]$/.test(key)) return key;
  if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(key)) return `F${key.slice(1)}`;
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
  const key = keyName(event.key);
  if (key === null) return;
  hotkey.value = accelerator(event, key);
  setRecording(false);
  hotkey.blur();
  save({ hotkey: hotkey.value });
});

// --- Load ------------------------------------------------------------------

async function main() {
  const [config, models] = await Promise.all([api.getSettings(), api.listModels()]);
  const modelSelect = el('model');
  for (const model of models) {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = `${model.id} (${Math.round(model.sizeBytes / 1e6)} MB)`;
    modelSelect.appendChild(option);
  }
  writeForm(config);
  modelSelect.value = config.modelId;
  el('settings').addEventListener('change', () => save(readForm()));
}

void main();

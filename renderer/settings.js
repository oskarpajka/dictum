'use strict';

// Settings form. Loads the current values, saves on every change.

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

async function save() {
  try {
    await api.updateSettings(readForm());
    el('status').textContent = 'Saved';
  } catch (error) {
    el('status').textContent = error instanceof Error ? error.message : String(error);
  }
}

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
  el('settings').addEventListener('change', save);
}

void main();

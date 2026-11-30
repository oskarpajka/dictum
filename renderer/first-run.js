'use strict';

// First-run setup wizard, driven by steps pushed from the main process.
// Each step renders buttons that answer over IPC; the flow lives in src/modules/first-run.

const api = window.dictumFirstRun;
const wizard = document.getElementById('wizard');

function send(answer) {
  api.answer(answer);
}

function button(label, onClick, primary) {
  const element = document.createElement('button');
  element.textContent = label;
  if (primary) element.className = 'primary';
  element.addEventListener('click', onClick);
  return element;
}

function actions(...buttons) {
  const row = document.createElement('div');
  row.className = 'actions';
  for (const element of buttons) row.appendChild(element);
  return row;
}

function renderWelcome() {
  wizard.replaceChildren(
    h1('Welcome to Dictum'),
    p('Push-to-talk dictation for any app: hold a hotkey, speak, release.'),
    p('Dictum runs fully offline. Audio never leaves this machine; transcription runs locally through whisper.cpp.'),
    actions(button('Cancel', () => send({ action: 'cancel' })), button('Get started', () => send({ action: 'next' }), true)),
  );
}

function renderMicrophone(step) {
  const denied = step.status === 'denied';
  wizard.replaceChildren(
    h1('Microphone access'),
    p(denied ? 'Dictum could not access the microphone. You can retry, or continue without it and configure it later.' : 'The microphone is not available right now.'),
    actions(
      button('Cancel', () => send({ action: 'cancel' })),
      button('Retry', () => send({ action: 'retry' })),
      button('Continue', () => send({ action: 'next' }), true),
    ),
  );
}

function renderModel(step) {
  const select = document.createElement('select');
  for (const model of step.options) {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = `${model.id} (${Math.round(model.sizeBytes / 1e6)} MB)`;
    if (model.id === step.recommendedId) option.textContent += ' — recommended';
    select.appendChild(option);
  }
  select.value = step.recommendedId;
  wizard.replaceChildren(
    h1('Choose a model'),
    p('The model is downloaded once and stored locally. It is used for all transcription.'),
    select,
    actions(
      button('Cancel', () => send({ action: 'cancel' })),
      button('Continue', () => send({ action: 'select', modelId: select.value }), true),
    ),
  );
}

function renderDownloading(step) {
  const percent = step.total > 0 ? Math.round((step.received / step.total) * 100) : 0;
  const bar = document.createElement('div');
  bar.style.width = `${percent}%`;
  const progress = document.createElement('div');
  progress.className = 'progress';
  progress.appendChild(bar);
  wizard.replaceChildren(
    h1(`Downloading ${step.modelId}`),
    p(`${Math.round(step.received / 1e6)} of ${Math.round(step.total / 1e6)} MB (${percent}%)`),
    progress,
  );
}

function renderDownloadFailed(step) {
  const message = document.createElement('p');
  message.className = 'error';
  message.textContent = step.message;
  wizard.replaceChildren(
    h1('Download failed'),
    message,
    actions(
      button('Cancel', () => send({ action: 'cancel' })),
      button('Choose another model', () => send({ action: 'next' })),
      button('Retry', () => send({ action: 'retry' }), true),
    ),
  );
}

function renderHotkey(step) {
  const input = document.createElement('input');
  input.value = step.current;
  input.spellcheck = false;
  wizard.replaceChildren(
    h1('Push-to-talk hotkey'),
    p('Hold this key combination while speaking; the text is typed into the focused window when you release it.'),
    input,
    actions(
      button('Cancel', () => send({ action: 'cancel' })),
      button('Continue', () => send({ action: 'setHotkey', hotkey: input.value.trim() || step.current }), true),
    ),
  );
}

function renderDone() {
  wizard.replaceChildren(
    h1('Setup complete'),
    p('Dictum is ready. Hold the hotkey, speak, release — and the text appears in the focused window.'),
    p('You can close this window.'),
  );
}

function h1(text) {
  const element = document.createElement('h1');
  element.textContent = text;
  return element;
}

function p(text) {
  const element = document.createElement('p');
  element.textContent = text;
  return element;
}

const renderers = {
  welcome: renderWelcome,
  microphone: renderMicrophone,
  model: renderModel,
  downloading: renderDownloading,
  'download-failed': renderDownloadFailed,
  hotkey: renderHotkey,
  done: renderDone,
};

api.onStep((step) => {
  const render = renderers[step.kind] ?? renderDone;
  render(step);
});

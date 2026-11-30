'use strict';

// First-run setup wizard, driven by steps pushed from the main process.
// Each step renders buttons that answer over IPC; the flow lives in src/modules/first-run.

const api = window.dictumFirstRun;
const steps = document.getElementById('steps');
const wizard = document.getElementById('wizard');

const STEP_LABELS = ['Welcome', 'Microphone', 'Model', 'Hotkey'];
// 'downloading' and 'download-failed' still belong to the model step.
const STEP_INDEX = {
  welcome: 0,
  microphone: 1,
  model: 2,
  downloading: 2,
  'download-failed': 2,
  hotkey: 3,
  done: 3,
};

function send(answer) {
  api.answer(answer);
}

function updateStepIndicator(current) {
  const items = STEP_LABELS.map((label, index) => {
    const item = document.createElement('li');
    item.textContent = label;
    if (index === current) item.setAttribute('aria-current', 'step');
    else if (index < current) item.classList.add('done');
    return item;
  });
  steps.replaceChildren(...items);
}

function heading(text) {
  const element = document.createElement('h1');
  element.textContent = text;
  return element;
}

function p(text) {
  const element = document.createElement('p');
  element.textContent = text;
  return element;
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

function cancelContinue(continueLabel, onContinue) {
  return actions(
    button('Cancel', () => send({ action: 'cancel' })),
    button(continueLabel, onContinue, true),
  );
}

function renderWelcome() {
  const problems = document.createElement('div');
  const frag = document.createDocumentFragment();
  frag.append(
    heading('Welcome to Dictum'),
    p('Push-to-talk dictation for any app: hold a hotkey, speak, release.'),
    p('Dictum runs fully offline. Audio never leaves this machine; transcription runs locally through whisper.cpp.'),
    problems,
    cancelContinue('Get started', onGetStarted),
  );
  void loadSystemChecks(problems);
  return frag;
}

// --- System checks (shown on the welcome step) -------------------------------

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
      void window.dictum.openSystemSettings(check.action.url);
    });
    alert.appendChild(button);
  }
  return alert;
}

async function loadSystemChecks(container) {
  let checks = [];
  try {
    checks = await window.dictum.systemChecks();
  } catch {
    return; // cannot gather facts: show the welcome step without them
  }
  if (currentKind !== 'welcome' || checks.length === 0) return;
  container.replaceChildren(...checks.map(systemCheckAlert));
}

function renderMicrophone(step) {
  const denied = step.status === 'denied';
  const frag = document.createDocumentFragment();
  frag.append(
    heading('Microphone access'),
    p(
      denied
        ? 'Dictum could not access the microphone. You can retry, or continue without it and configure it later.'
        : 'The microphone is not available right now.',
    ),
    actions(
      button('Cancel', () => send({ action: 'cancel' })),
      button('Retry', () => send({ action: 'retry' })),
      button('Continue', () => send({ action: 'next' }), true),
    ),
  );
  return frag;
}

function modelOption(model, recommendedId) {
  const label = document.createElement('label');
  label.className = 'model-option';
  const radio = document.createElement('input');
  radio.type = 'radio';
  radio.name = 'model';
  radio.value = model.id;
  radio.checked = model.id === recommendedId;
  const name = document.createElement('span');
  name.className = 'model-name';
  name.textContent = model.id;
  const size = document.createElement('span');
  size.className = 'model-size';
  size.textContent = `${Math.round(model.sizeBytes / 1e6)} MB`;
  label.append(radio, name, size);
  if (model.id === recommendedId) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = 'Recommended';
    label.appendChild(badge);
  }
  return label;
}

function renderModel(step) {
  const frag = document.createDocumentFragment();
  frag.append(heading('Choose a model'), p('Downloaded once and stored locally. Bigger models are more accurate but slower.'));
  for (const model of step.options) frag.appendChild(modelOption(model, step.recommendedId));
  frag.appendChild(
    cancelContinue('Continue', () => {
      const checked = wizard.querySelector('input[name="model"]:checked');
      send({ action: 'select', modelId: checked ? checked.value : step.recommendedId });
    }),
  );
  return frag;
}

function renderDownloading(step) {
  const percent = step.total > 0 ? Math.round((step.received / step.total) * 100) : 0;
  const bar = document.createElement('div');
  bar.className = 'progress-fill';
  bar.style.width = `${percent}%`;
  const track = document.createElement('div');
  track.className = 'progress';
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', String(percent));
  track.appendChild(bar);
  const frag = document.createDocumentFragment();
  frag.append(
    heading(`Downloading ${step.modelId}`),
    p(`${Math.round(step.received / 1e6)} of ${Math.round(step.total / 1e6)} MB (${percent}%)`),
    track,
  );
  return frag;
}

function renderDownloadFailed(step) {
  const message = document.createElement('p');
  message.className = 'error';
  message.textContent = step.message;
  const frag = document.createDocumentFragment();
  frag.append(
    heading('Download failed'),
    message,
    actions(
      button('Cancel', () => send({ action: 'cancel' })),
      button('Choose another model', () => send({ action: 'next' })),
      button('Retry', () => send({ action: 'retry' }), true),
    ),
  );
  return frag;
}

function renderHotkey(step) {
  const input = document.createElement('input');
  input.type = 'text';
  input.value = step.current;
  input.spellcheck = false;
  const frag = document.createDocumentFragment();
  frag.append(
    heading('Push-to-talk hotkey'),
    p('Hold this key combination while speaking; the text is typed into the focused window when you release it.'),
    input,
    cancelContinue('Continue', () => {
      send({ action: 'setHotkey', hotkey: input.value.trim() || step.current });
    }),
  );
  return frag;
}

function renderDone() {
  const frag = document.createDocumentFragment();
  frag.append(
    heading('Setup complete'),
    p('Dictum is ready. Hold the hotkey, speak, release \u2014 and the text appears in the focused window.'),
    p('You can close this window.'),
  );
  return frag;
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

function render(step) {
  currentKind = step.kind;
  updateStepIndicator(STEP_INDEX[step.kind] ?? STEP_LABELS.length - 1);
  wizard.replaceChildren((renderers[step.kind] ?? renderDone)(step));
}

// --- Fallback for shells that drop wizard answers ---------------------------
// "Get started" answers over IPC and the main process pushes the next step.
// Some shell builds never deliver the answer (the preload sends it on a
// channel nobody listens on), so when no step arrives within a short wait the
// wizard renders the model choice itself, from the local model catalog, and
// keeps moving. A real step from the main process always wins.

const ANSWER_TIMEOUT_MS = 500;
let currentKind = 'welcome';

async function localModelStep() {
  try {
    const [models, config] = await Promise.all([window.dictum.listModels(), window.dictum.getSettings()]);
    render({ kind: 'model', options: models, recommendedId: config.modelId });
  } catch {
    // No local catalog; the main process has to push the step instead.
  }
}

function onGetStarted() {
  send({ action: 'next' });
  window.setTimeout(() => {
    if (currentKind === 'welcome') void localModelStep();
  }, ANSWER_TIMEOUT_MS);
}

api.onStep(render);

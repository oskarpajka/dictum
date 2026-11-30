'use strict';

// Recording overlay. The main process pushes the app state ('overlay:state')
// and the live input level ('overlay:level'); the window never takes focus.

const api = window.dictumOverlay;
const LABELS = { recording: 'Listening…', transcribing: 'Transcribing…' };
const stateEl = document.getElementById('state');
const levelEl = document.getElementById('level');

api.onState((state) => {
  stateEl.textContent = LABELS[state] ?? '';
  document.body.classList.toggle('transcribing', state === 'transcribing');
});

api.onLevel((rms) => {
  // x4 so a normal speaking voice (rms ~0.1) fills most of the meter.
  levelEl.style.transform = `scaleX(${Math.min(1, rms * 4)})`;
});

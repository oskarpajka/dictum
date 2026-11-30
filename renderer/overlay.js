'use strict';

// The on-screen pill. The main process pushes the app state ('overlay:state': recording | transcribing |
// done | error), the live input level ('overlay:level') and transcript segments ('overlay:text').
// The window never takes focus.

const api = window.dictumOverlay;
const LABELS = { recording: 'Listening', transcribing: 'Transcribing', done: 'Typed', error: "Didn't catch that" };
const STATES = Object.keys(LABELS);
const stateEl = document.getElementById('state');
const textEl = document.getElementById('text');
const bars = [...document.querySelectorAll('#bars i')];
const history = new Array(bars.length - 1).fill(0);

api.onState((state) => {
  for (const s of STATES) document.body.classList.toggle(s, s === state);
  stateEl.textContent = LABELS[state] ?? '';
  if (state === 'recording') {
    textEl.textContent = '';
    history.fill(0);
  }
  // Re-run the entry animation each time the pill (re)appears.
  if (state === 'recording') {
    const pill = document.getElementById('pill');
    pill.style.animation = 'none';
    void pill.offsetWidth;
    pill.style.animation = '';
  }
});

api.onLevel((rms) => {
  // x4 so a normal speaking voice (rms ~0.1) moves the bars well; newest level enters on the right.
  history.push(Math.min(1, rms * 4));
  history.shift();
  history.forEach((level, i) => bars[i].style.setProperty('--l', level.toFixed(3)));
  // The last bar is the cursor block: it tracks the loudest recent level.
  bars[bars.length - 1].style.setProperty('--l', Math.max(...history).toFixed(3));
});

if (api.onText) {
  api.onText((segment) => {
    textEl.textContent = `${textEl.textContent} ${segment}`.trim();
  });
}

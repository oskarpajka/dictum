'use strict';

// Hidden window that owns the microphone. 'mic:start' begins capture:
// getUserMedia + a ScriptProcessor, chunks of Float32 mono (with the device
// sample rate) go to the main process on 'mic:chunk'.

const api = window.dictumMic;
const CHUNK_SIZE = 4096;

let audioContext = null;
let stream = null;
let processor = null;
let sending = false;

async function start() {
  stop();
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioContext = new AudioContext();
    if (audioContext.state === 'suspended') await audioContext.resume();
    const source = audioContext.createMediaStreamSource(stream);
    processor = audioContext.createScriptProcessor(CHUNK_SIZE, 1, 1);
    processor.onaudioprocess = (event) => {
      if (!sending || audioContext === null) return;
      // Copy: the underlying buffer is reused for the next callback.
      api.sendChunk(new Float32Array(event.inputBuffer.getChannelData(0)), audioContext.sampleRate);
    };
    source.connect(processor);
    processor.connect(audioContext.destination);
    sending = true;
    api.sendReady();
  } catch (error) {
    api.sendError(error instanceof Error ? error.message : String(error));
  }
}

function stop() {
  sending = false;
  if (processor !== null) processor.onaudioprocess = null;
  processor = null;
  if (audioContext !== null) {
    void audioContext.close();
    audioContext = null;
  }
  if (stream !== null) {
    for (const track of stream.getTracks()) track.stop();
    stream = null;
  }
}

async function probe() {
  try {
    const test = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of test.getTracks()) track.stop();
    api.sendResult('granted');
  } catch {
    api.sendResult('denied');
  }
}

api.onStart(() => {
  void start();
});
api.onStop(stop);
api.onProbe(() => {
  void probe();
});

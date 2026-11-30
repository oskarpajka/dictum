import type {
  AppController,
  ControllerDeps,
  ControllerEvent,
  CreateAppController,
} from '../../contracts/app-controller.js';
import type { AppState } from '../../contracts/tray-settings.js';
import type { Unsubscribe } from '../../contracts/common.js';

const DEFAULT_MIN_DURATION_MS = 300;

export const createAppController: CreateAppController = (deps: ControllerDeps) => {
  const minDurationMs = deps.minDurationMs ?? DEFAULT_MIN_DURATION_MS;

  let state: AppState = 'idle';
  let paused = false;
  // Tail of the async work chain (recorder.start, pipeline, pause-stop).
  // Never rejects, so it is safe to hand out as the idle() promise.
  let work: Promise<void> = Promise.resolve();
  const listeners = new Set<(e: ControllerEvent) => void>();
  const unsubscribers: Unsubscribe[] = [];

  const emit = (event: ControllerEvent): void => {
    for (const listener of listeners) listener(event);
  };

  const setState = (next: AppState): void => {
    if (state === next) return;
    state = next;
    deps.setTrayState(next);
    emit({ type: 'state', state: next });
  };

  const handleError = (err: unknown): void => {
    const error = err instanceof Error ? err : new Error(String(err));
    emit({ type: 'error', error });
    setState('error');
  };

  // Runs op once all in-flight work has settled; errors become the 'error' state.
  const enqueue = (op: () => Promise<void>): void => {
    work = work.then(op).then(
      () => {},
      handleError,
    );
  };

  const discard = (reason: 'too-short' | 'silent' | 'empty'): void => {
    emit({ type: 'discarded', reason });
    setState('idle');
  };

  const transcribePipeline = async (): Promise<void> => {
    const clip = await deps.recorder.stop();
    const durationMs = (clip.samples.length / clip.sampleRate) * 1000;
    if (durationMs < minDurationMs) {
      discard('too-short');
      return;
    }
    const config = deps.getConfig();
    const trimmed = config.trimSilence ? deps.trimSilence(clip) : clip;
    if (deps.isSilent(trimmed)) {
      discard('silent');
      return;
    }
    setState('transcribing');
    const raw = await deps.transcribe(deps.encodeWav(trimmed), config.language);
    const text = deps.postprocess(raw, config.language);
    if (text.length === 0) {
      discard('empty');
      return;
    }
    await deps.inject(text, config.injectMethod);
    emit({ type: 'transcribed', text });
    setState('idle');
  };

  const onPress = (): void => {
    if (paused || (state !== 'idle' && state !== 'error')) return;
    setState('recording');
    enqueue(() => deps.recorder.start());
  };

  const onRelease = (): void => {
    if (state !== 'recording') return;
    enqueue(transcribePipeline);
  };

  const controller: AppController = {
    start(): void {
      unsubscribers.push(deps.hotkey.onPress(onPress), deps.hotkey.onRelease(onRelease));
      deps.hotkey.start();
    },

    stop(): void {
      deps.hotkey.stop();
      for (const unsubscribe of unsubscribers) unsubscribe();
      unsubscribers.length = 0;
    },

    setPaused(value: boolean): void {
      if (paused === value) return;
      paused = value;
      if (!value) {
        setState('idle');
        return;
      }
      const wasRecording = state === 'recording';
      setState('paused');
      if (wasRecording) {
        // Stop the in-flight recording; the clip is discarded.
        enqueue(async () => {
          await deps.recorder.stop();
        });
      }
    },

    getState(): AppState {
      return state;
    },

    onEvent(listener: (e: ControllerEvent) => void): Unsubscribe {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    idle(): Promise<void> {
      return work;
    },
  };

  return controller;
};

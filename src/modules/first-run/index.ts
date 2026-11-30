import type { RunFirstRun, NeedsFirstRun, FirstRunDeps } from '../../contracts/first-run.js';
import type { ModelInfo } from '../../contracts/model-picker.js';

export const needsFirstRun: NeedsFirstRun = (config) => !config.firstRunComplete;

/** Welcome step. Returns false when the user cancelled. */
const promptWelcome = async (deps: FirstRunDeps): Promise<boolean> => {
  const answer = await deps.ui.prompt({ kind: 'welcome' });
  return answer.action !== 'cancel';
};

/** Microphone step. Skipped when access is granted. Returns false when the user cancelled. */
const handleMic = async (deps: FirstRunDeps): Promise<boolean> => {
  let status = await deps.checkMic();
  if (status === 'prompt') status = await deps.requestMic();
  while (status !== 'granted') {
    const answer = await deps.ui.prompt({ kind: 'microphone', status });
    if (answer.action === 'cancel') return false;
    if (answer.action !== 'retry') return true; // continue without the microphone
    status = await deps.checkMic();
    if (status === 'prompt') status = await deps.requestMic();
  }
  return true;
};

/** Model step. Unknown ids re-prompt; 'next' picks the recommended model. Null when cancelled. */
const pickModel = async (deps: FirstRunDeps): Promise<ModelInfo | null> => {
  for (;;) {
    const answer = await deps.ui.prompt({ kind: 'model', options: deps.models, recommendedId: deps.recommendedId });
    if (answer.action === 'cancel') return null;
    const id = answer.action === 'select' ? answer.modelId : deps.recommendedId;
    const model = deps.models.find((candidate) => candidate.id === id);
    if (model) return model; // unknown id falls through and prompts again
  }
};

type DownloadOutcome = 'downloaded' | 'cancelled' | 'pick-again';

/** Download step. 'retry' downloads again; 'next' goes back to model selection. */
const download = async (deps: FirstRunDeps, model: ModelInfo): Promise<DownloadOutcome> => {
  for (;;) {
    try {
      await deps.downloadModel(model, (received, total) => {
        deps.ui.show({ kind: 'downloading', modelId: model.id, received, total });
      });
      return 'downloaded';
    } catch (error) {
      const answer = await deps.ui.prompt({
        kind: 'download-failed',
        modelId: model.id,
        message: error instanceof Error ? error.message : String(error),
      });
      if (answer.action === 'cancel') return 'cancelled';
      if (answer.action !== 'retry') return 'pick-again';
    }
  }
};

/** Model selection and download, repeated until a model is downloaded. Null when cancelled. */
const pickAndDownloadModel = async (deps: FirstRunDeps): Promise<ModelInfo | null> => {
  for (;;) {
    const model = await pickModel(deps);
    if (!model) return null;
    const outcome = await download(deps, model);
    if (outcome === 'cancelled') return null;
    if (outcome === 'downloaded') return model;
  }
};

/** Hotkey step. Returns the chosen accelerator, or null when the user cancelled. */
const pickHotkey = async (deps: FirstRunDeps): Promise<string | null> => {
  const current = deps.config.get().hotkey;
  const answer = await deps.ui.prompt({ kind: 'hotkey', current });
  if (answer.action === 'cancel') return null;
  return answer.action === 'setHotkey' ? answer.hotkey : current;
};

export const runFirstRun: RunFirstRun = async (deps) => {
  if (!(await promptWelcome(deps))) return { completed: false };
  if (!(await handleMic(deps))) return { completed: false };

  const model = await pickAndDownloadModel(deps);
  if (!model) return { completed: false };

  const hotkey = await pickHotkey(deps);
  if (hotkey === null) return { completed: false };

  await deps.config.update({ modelId: model.id, hotkey, firstRunComplete: true });
  deps.ui.show({ kind: 'done' });
  return { completed: true };
};

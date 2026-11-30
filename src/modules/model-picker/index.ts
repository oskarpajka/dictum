import type { CreateModelPicker, MachineInfo, ModelInfo, ModelPicker } from '../../contracts/model-picker.js';
import type { Language } from '../../contracts/common.js';

const GIB = 1024 ** 3;

/**
 * Static catalog of the ggml models published in the ggerganov/whisper.cpp
 * repository. Kept smallest-first; sizes are the published download sizes.
 * sha256 is left null: Dictum falls back to a presence check until hashes
 * are confirmed against the repository (never guessed).
 */
const CATALOG: ModelInfo[] = [
  entry('tiny', 77_700_000),
  entry('tiny.en', 77_800_000),
  entry('base', 148_300_000),
  entry('base.en', 148_400_000),
  entry('small', 483_300_000),
  entry('small.en', 483_400_000),
  entry('medium', 1_533_000_000),
  entry('medium.en', 1_534_000_000),
  entry('large-v3-turbo', 1_635_000_000),
];

function entry(id: string, sizeBytes: number): ModelInfo {
  return {
    id,
    fileName: `ggml-${id}.bin`,
    url: `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${id}.bin`,
    sizeBytes,
    sha256: null,
    multilingual: !id.endsWith('.en'),
  };
}

/** The base recommendation, ignoring language: pick the .en twin later if wanted. */
function baseRecommendationId(machine: MachineInfo): string {
  if (machine.totalMemBytes < 4 * GIB) return 'base';
  if (machine.totalMemBytes < 8 * GIB || machine.cpuCores < 8) return 'small';
  return 'large-v3-turbo';
}

function createModelPickerInstance(): ModelPicker {
  const byId = new Map(CATALOG.map((m) => [m.id, m]));

  const copy = (m: ModelInfo): ModelInfo => ({ ...m });

  return {
    list(): ModelInfo[] {
      return CATALOG.map(copy);
    },

    get(id: string): ModelInfo {
      const model = byId.get(id);
      if (model === undefined) throw new Error(`Unknown model id: ${id}`);
      return copy(model);
    },

    forLanguage(language: Language): ModelInfo[] {
      return CATALOG.filter((m) => language === 'en' || m.multilingual).map(copy);
    },

    recommend(machine: MachineInfo, language: Language): ModelInfo {
      const id = baseRecommendationId(machine);
      if (language === 'en') {
        const english = byId.get(`${id}.en`);
        if (english !== undefined) return copy(english);
      }
      return copy(byId.get(id)!);
    },
  };
}

export const createModelPicker: CreateModelPicker = createModelPickerInstance;

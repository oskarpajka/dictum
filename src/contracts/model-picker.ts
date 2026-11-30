import type { Language } from './common.js';

export interface ModelInfo {
  /** e.g. 'tiny', 'base.en', 'large-v3-turbo' */
  id: string;
  /** `ggml-${id}.bin` */
  fileName: string;
  /** `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${fileName}` */
  url: string;
  /** Approximate download size in bytes. */
  sizeBytes: number;
  /** Lowercase hex sha256, or null when unknown (then only presence is checked). */
  sha256: string | null;
  /** '.en' models are English-only. */
  multilingual: boolean;
}

export interface MachineInfo {
  totalMemBytes: number;
  cpuCores: number;
}

export interface ModelPicker {
  /** Catalog, smallest first. Must contain: tiny, tiny.en, base, base.en, small, small.en, medium, medium.en, large-v3-turbo. */
  list(): ModelInfo[];
  /** Throws Error for an unknown id. */
  get(id: string): ModelInfo;
  /** Models usable for a language: 'en' => all; 'pl' | 'auto' => multilingual only. */
  forLanguage(language: Language): ModelInfo[];
  /**
   * Recommendation: mem < 4 GiB => base; mem < 8 GiB or cores < 8 => small; otherwise large-v3-turbo.
   * For language 'en' pick the '.en' variant when one exists (large-v3-turbo has none).
   */
  recommend(machine: MachineInfo, language: Language): ModelInfo;
}

export type CreateModelPicker = () => ModelPicker;

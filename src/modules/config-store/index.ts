import type { Unsubscribe } from '../../contracts/common.js';
import { DEFAULT_CONFIG } from '../../contracts/config-store.js';
import type { CreateConfigStore, DictumConfig } from '../../contracts/config-store.js';

/** Thrown by `update()` when a patch field fails validation. Nothing is written when this is thrown. */
export class ConfigValidationError extends Error {
  readonly field: string;

  constructor(field: string, reason: string) {
    super(`Invalid config field "${field}": ${reason}`);
    this.name = 'ConfigValidationError';
    this.field = field;
  }
}

const LANGUAGES = ['auto', 'en', 'pl'] as const;
const INJECT_METHODS = ['type', 'paste'] as const;

const isValid: { [K in keyof DictumConfig]: (v: unknown) => v is DictumConfig[K] } = {
  hotkey: (v): v is string => typeof v === 'string' && v.length > 0,
  language: (v): v is DictumConfig['language'] =>
    typeof v === 'string' && (LANGUAGES as readonly string[]).includes(v),
  modelId: (v): v is string => typeof v === 'string' && v.length > 0,
  injectMethod: (v): v is DictumConfig['injectMethod'] =>
    typeof v === 'string' && (INJECT_METHODS as readonly string[]).includes(v),
  trimSilence: (v): v is boolean => typeof v === 'boolean',
  launchAtLogin: (v): v is boolean => typeof v === 'boolean',
  firstRunComplete: (v): v is boolean => typeof v === 'boolean',
};

const FIELDS = Object.keys(isValid) as (keyof DictumConfig)[];

/** Assigns one validated field; a plain `config[field] = value` does not typecheck for a union `field`. */
function setField<K extends keyof DictumConfig>(config: DictumConfig, key: K, value: DictumConfig[K]): void {
  config[key] = value;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Keeps valid fields from `raw`, falls back to defaults for missing/invalid ones, drops unknown keys. */
function parseConfig(raw: unknown): DictumConfig {
  const config = { ...DEFAULT_CONFIG };
  if (!isPlainObject(raw)) return config;
  for (const field of FIELDS) {
    const value = raw[field];
    if (isValid[field](value)) setField(config, field, value);
  }
  return config;
}

/** Throws ConfigValidationError for the first patch entry that is not a valid config field value. */
function validatePatch(patch: Partial<DictumConfig>): void {
  for (const [key, value] of Object.entries(patch)) {
    const field = key as keyof DictumConfig;
    const check = isValid[field];
    if (check === undefined || !check(value)) {
      throw new ConfigValidationError(key, 'expected a valid DictumConfig value');
    }
  }
}

function parentDir(path: string): string {
  const i = path.lastIndexOf('/');
  return i > 0 ? path.slice(0, i) : '';
}

export const createConfigStore: CreateConfigStore = ({ filePath, fs }) => {
  let current: DictumConfig | undefined;
  const listeners = new Set<(config: DictumConfig) => void>();

  async function persist(config: DictumConfig): Promise<void> {
    const tmp = `${filePath}.tmp`;
    const dir = parentDir(filePath);
    if (dir !== '') await fs.mkdir(dir);
    await fs.writeFile(tmp, `${JSON.stringify(config, null, 2)}\n`);
    await fs.rename(tmp, filePath);
  }

  function notify(config: DictumConfig): void {
    for (const listener of listeners) listener({ ...config });
  }

  return {
    async load(): Promise<DictumConfig> {
      let raw: unknown;
      try {
        raw = JSON.parse(await fs.readFile(filePath));
      } catch {
        raw = undefined; // missing or corrupt file: fall back to defaults
      }
      current = parseConfig(raw);
      return { ...current };
    },

    get(): DictumConfig {
      if (current === undefined) throw new Error('config-store: load() must be called before get()');
      return { ...current };
    },

    async update(patch: Partial<DictumConfig>): Promise<DictumConfig> {
      validatePatch(patch);
      const next: DictumConfig = { ...(current ?? DEFAULT_CONFIG) };
      for (const field of FIELDS) {
        const value = patch[field];
        if (value !== undefined) setField(next, field, value);
      }
      await persist(next);
      current = next;
      notify(next);
      return { ...next };
    },

    onChange(listener: (config: DictumConfig) => void): Unsubscribe {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

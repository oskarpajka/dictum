import type { Unsubscribe } from '../contracts/common.js';
import type { KeyEvent, KeyEventSource } from '../contracts/hotkey.js';

export interface SyntheticKeySource {
  /** A KeyEventSource that forwards this emitter's events to its subscribers. */
  source: KeyEventSource;
  /** Feeds a synthetic key event to every current subscriber. */
  emit(event: KeyEvent): void;
}

/** A key event source the --smoke-dictation mode can drive programmatically. */
export function createSyntheticKeySource(): SyntheticKeySource {
  const listeners = new Set<(event: KeyEvent) => void>();
  return {
    source: {
      subscribe(listener: (event: KeyEvent) => void): Unsubscribe {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    emit(event: KeyEvent): void {
      for (const listener of [...listeners]) listener(event);
    },
  };
}

/** One key event source forwarding every event of the given sources. */
export function mergeKeySources(sources: readonly KeyEventSource[]): KeyEventSource {
  return {
    subscribe(listener: (event: KeyEvent) => void): Unsubscribe {
      const unsubscribers = sources.map((source) => source.subscribe(listener));
      return () => {
        for (const unsubscribe of unsubscribers) unsubscribe();
      };
    },
  };
}

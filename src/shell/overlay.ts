import { BrowserWindow, screen } from 'electron';
import type { AppState } from '../contracts/tray-settings.js';

const WIDTH = 360;
const HEIGHT = 84;
/** How long the pill lingers to show 'Typed' (after transcribing) or the error shake before hiding. */
const EXIT_MS = { done: 900, error: 1400 } as const;
const OVERLAY_STATES: ReadonlySet<AppState> = new Set(['recording', 'transcribing']);
const MAX_LEVELS = 4096;

export interface OverlayWindowInfo {
  alwaysOnTop: boolean;
  focusable: boolean;
  frame: boolean;
}

export interface Overlay {
  /**
   * Shows the pill for 'recording'/'transcribing'. Leaving them, the pill first plays a short exit
   * ('done' after a transcription, 'error' on failure) and then hides.
   */
  setState(state: AppState): void;
  /** A transcript segment as whisper produces it, shown live in the pill while transcribing. */
  appendText(segment: string): void;
  /** Live input level (RMS 0..1) for the meter; only kept while shown. */
  setLevel(rms: number): void;
  /** True once the overlay has been shown for a 'recording' state. */
  shownWhileRecording(): boolean;
  isVisible(): boolean;
  /** Level values received while the overlay was shown, in order. */
  levels(): number[];
  windowInfo(): OverlayWindowInfo;
}

export interface OverlayOptions {
  preloadPath: string;
  pagePath: string;
}

/**
 * Small pill-shaped overlay above the app the user is dictating into:
 * transparent, frameless, always on top and never focusable, so showing it
 * with showInactive() does not steal focus. The window is created lazily on
 * the first 'recording' state and reused afterwards.
 */
export function createOverlay(opts: OverlayOptions): Overlay {
  const { preloadPath, pagePath } = opts;
  const windowInfo: OverlayWindowInfo = { alwaysOnTop: true, focusable: false, frame: false };

  let win: BrowserWindow | null = null;
  let pageReady = false;
  let shownRecording = false;
  let currentState: AppState = 'idle';
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  const receivedLevels: number[] = [];

  function send(channel: string, value: number | string): void {
    if (win !== null && !win.isDestroyed() && pageReady) win.webContents.send(channel, value);
  }

  function ensureWindow(): void {
    if (win !== null && !win.isDestroyed()) return;
    const workArea = screen.getPrimaryDisplay().workArea;
    win = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      x: workArea.x + Math.round((workArea.width - WIDTH) / 2),
      y: workArea.y + workArea.height - HEIGHT,
      ...windowInfo,
      transparent: true,
      skipTaskbar: true,
      resizable: false,
      show: false,
      webPreferences: { preload: preloadPath, contextIsolation: true, nodeIntegration: false },
    });
    // macOS: follow the user across Spaces and over full-screen apps, or the pill stays on the Space it was created on.
    if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    pageReady = false;
    void win.loadFile(pagePath).then(
      () => {
        pageReady = true;
        send('overlay:state', currentState);
      },
      () => {
        /* the pill just stays blank; nothing else to do */
      },
    );
  }

  return {
    setState(state: AppState): void {
      const previous = currentState;
      currentState = state;
      if (hideTimer !== null) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
      if (!OVERLAY_STATES.has(state)) {
        if (win === null || win.isDestroyed() || !win.isVisible()) return;
        const exit = state === 'error' ? 'error' : previous === 'transcribing' && state === 'idle' ? 'done' : null;
        if (exit === null) {
          win.hide();
          return;
        }
        send('overlay:state', exit);
        hideTimer = setTimeout(() => {
          hideTimer = null;
          if (win !== null && !win.isDestroyed()) win.hide();
        }, EXIT_MS[exit]);
        return;
      }
      if (state === 'recording') shownRecording = true;
      ensureWindow();
      send('overlay:state', state);
      const window = win;
      if (window !== null && !window.isVisible()) window.showInactive();
    },

    appendText(segment: string): void {
      if (currentState === 'transcribing') send('overlay:text', segment);
    },

    setLevel(rms: number): void {
      if (!OVERLAY_STATES.has(currentState)) return;
      if (receivedLevels.length < MAX_LEVELS) receivedLevels.push(rms);
      send('overlay:level', rms);
    },

    shownWhileRecording(): boolean {
      return shownRecording;
    },

    isVisible(): boolean {
      return win !== null && !win.isDestroyed() && win.isVisible();
    },

    levels(): number[] {
      return [...receivedLevels];
    },

    windowInfo(): OverlayWindowInfo {
      return { ...windowInfo };
    },
  };
}

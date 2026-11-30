import { nativeImage, type Clipboard as ElectronClipboard } from 'electron';
import type { Clipboard } from '../contracts/text-injection.js';

/** What the user had on the clipboard, in every format Dictum knows how to put back. */
interface ClipboardSnapshot {
  text: string;
  html: string;
  rtf: string;
  /** PNG bytes, or null when there was no image. */
  image: Buffer | null;
}

/**
 * Clipboard adapter for the text injector. Pasting a dictation temporarily replaces the clipboard, so the snapshot
 * keeps text, HTML, RTF and images (not just plain text) and puts all of them back afterwards.
 */
export function createElectronClipboard(clipboard: ElectronClipboard): Clipboard {
  return {
    read: async () => clipboard.readText(),
    write: async (text) => {
      clipboard.writeText(text);
    },
    snapshot: async (): Promise<ClipboardSnapshot> => {
      const image = clipboard.readImage();
      return {
        text: clipboard.readText(),
        html: clipboard.readHTML(),
        rtf: clipboard.readRTF(),
        image: image.isEmpty() ? null : image.toPNG(),
      };
    },
    restore: async (saved) => {
      const s = saved as ClipboardSnapshot;
      const data: Parameters<ElectronClipboard['write']>[0] = {};
      if (s.text) data.text = s.text;
      if (s.html) data.html = s.html;
      if (s.rtf) data.rtf = s.rtf;
      if (s.image) data.image = nativeImage.createFromBuffer(s.image);
      if (Object.keys(data).length === 0) clipboard.clear();
      else clipboard.write(data);
    },
  };
}

import type { Language } from './common.js';

export interface PostprocessOptions {
  language: Language;
  /** Uppercase the first letter of the text and of each sentence (after . ! ? followed by whitespace, and after "\n"). Default true. Unicode-aware (ż -> Ż). */
  capitalize?: boolean;
  /** Append a single trailing space to non-empty output so consecutive dictations don't glue. Default true. */
  trailingSpace?: boolean;
}

/**
 * Pipeline, in order:
 * 1. Remove whisper artifacts: any [...] or (...) tag such as [BLANK_AUDIO], [MUSIC], (music), [Muzyka], (applause).
 * 2. If what remains (trimmed, case-insensitive, ignoring trailing punctuation) is a known hallucination
 *    ("thanks for watching", "thank you for watching", "dziękuję za uwagę", "dzięki za obejrzenie", "napisy stworzone przez społeczność amara.org") return ''.
 * 3. Spoken punctuation (whole words, case-insensitive). en: "comma"->",", "period"|"full stop"->".", "question mark"->"?",
 *    "exclamation mark"->"!", "new line"->"\n". pl: "przecinek"->",", "kropka"->".", "znak zapytania"->"?", "wykrzyknik"->"!",
 *    "nowa linia"->"\n". language 'auto' applies both sets.
 * 4. Whitespace: collapse runs of spaces/tabs to one space, no space before , . ? ! ; :, exactly one space after them
 *    when directly followed by a letter (so "3.5" and "1,5" stay intact), no spaces around "\n", trim ends.
 * 5. Capitalize (see options). 6. Trailing space (see options).
 */
export type Postprocess = (text: string, opts: PostprocessOptions) => string;

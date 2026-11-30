// Contract: src/contracts/postprocess.ts
import type { Language } from '../../contracts/common.js';
import type { Postprocess, PostprocessOptions } from '../../contracts/postprocess.js';

/** Whole transcripts whisper is known to invent on silence/music; dropped entirely. */
const HALLUCINATIONS: ReadonlySet<string> = new Set([
  'thanks for watching',
  'thank you for watching',
  'dziękuję za uwagę',
  'dzięki za obejrzenie',
  'napisy stworzone przez społeczność amara.org',
]);

/** Spoken punctuation commands, longest phrase first. [phrase, replacement] */
const EN_PUNCTUATION: ReadonlyArray<readonly [string, string]> = [
  ['question mark', '?'],
  ['exclamation mark', '!'],
  ['full stop', '.'],
  ['new line', '\n'],
  ['period', '.'],
  ['comma', ','],
];

const PL_PUNCTUATION: ReadonlyArray<readonly [string, string]> = [
  ['znak zapytania', '?'],
  ['nowa linia', '\n'],
  ['wykrzyknik', '!'],
  ['kropka', '.'],
  ['przecinek', ','],
];

const SPOKEN_PUNCTUATION: Record<Language, ReadonlyArray<readonly [string, string]>> = {
  en: EN_PUNCTUATION,
  pl: PL_PUNCTUATION,
  auto: [...EN_PUNCTUATION, ...PL_PUNCTUATION],
};

/** Removes whisper artifact tags such as [BLANK_AUDIO], (music), [Muzyka]. */
function removeArtifacts(text: string): string {
  return text.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ');
}

/** True when the whole (trimmed, lowercased, trailing-punctuation-stripped) text is a known hallucination. */
function isHallucination(text: string): boolean {
  const bare = text.trim().toLowerCase().replace(/[\s\p{P}]+$/u, '');
  return bare !== '' && HALLUCINATIONS.has(bare);
}

/** Replaces whole spoken punctuation words ("comma", "kropka", "question mark", ...) with their marks. */
function replaceSpokenPunctuation(text: string, language: Language): string {
  let out = text;
  for (const [phrase, mark] of SPOKEN_PUNCTUATION[language]) {
    const words = phrase.split(' ').join('\\s+');
    out = out.replace(new RegExp(`\\b${words}\\b`, 'gi'), mark);
  }
  return out;
}

/** Strongest mark first: a run like ", , ." (whisper's own punctuation around a spoken command) keeps only the strongest. */
const PUNCTUATION_STRENGTH = '?!.;:,';

function mergePunctuationRuns(text: string): string {
  return text.replace(/[,.!?;:](?:[ \t]*[,.!?;:])+/g, (run: string): string => {
    for (const mark of PUNCTUATION_STRENGTH) if (run.includes(mark)) return mark;
    return run;
  });
}

/** Collapses space runs, merges punctuation runs, fixes spacing around punctuation and newlines, trims the ends. */
function fixSpacing(text: string): string {
  return mergePunctuationRuns(text)
    .replace(/[ \t]+/g, ' ')
    .replace(/ +([,.!?;:])/g, '$1')
    .replace(/([,.!?;:])(?=\p{L})/gu, '$1 ')
    .replace(/ *\n */g, '\n')
    .trim();
}

/** Uppercases the first letter of the text and of each sentence (after . ! ? plus whitespace, and after \n). */
function capitalizeSentences(text: string): string {
  return text.replace(
    /(^|[.!?]\s+|\n)(\p{Ll})/gu,
    (_match: string, lead: string, letter: string): string => lead + letter.toUpperCase(),
  );
}

export const postprocess: Postprocess = (text, opts: PostprocessOptions): string => {
  const capitalize = opts.capitalize ?? true;
  const trailingSpace = opts.trailingSpace ?? true;

  const cleaned = removeArtifacts(text);
  if (isHallucination(cleaned)) return '';

  let out = fixSpacing(replaceSpokenPunctuation(cleaned, opts.language));
  if (capitalize) out = capitalizeSentences(out);
  return out === '' ? '' : trailingSpace ? `${out} ` : out;
};

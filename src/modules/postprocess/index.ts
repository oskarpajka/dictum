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

/** Spoken commands, longest phrase first. [phrase, replacement] */
const EN_COMMANDS: ReadonlyArray<readonly [string, string]> = [
  ['new paragraph', '\n\n'],
  ['exclamation mark', '!'],
  ['question mark', '?'],
  ['close bracket', ')'],
  ['open bracket', '('],
  ['close quote', '"'],
  ['open quote', '"'],
  ['full stop', '.'],
  ['new line', '\n'],
  ['semicolon', ';'],
  ['period', '.'],
  ['comma', ','],
  ['colon', ':'],
  ['dash', ' – '],
];

const PL_COMMANDS: ReadonlyArray<readonly [string, string]> = [
  ['zamknij cudzysłów', '”'],
  ['otwórz cudzysłów', '„'],
  ['nowy akapit', '\n\n'],
  ['znak zapytania', '?'],
  ['zamknij nawias', ')'],
  ['otwórz nawias', '('],
  ['nowa linia', '\n'],
  ['dwukropek', ':'],
  ['wykrzyknik', '!'],
  ['myślnik', ' – '],
  ['przecinek', ','],
  ['średnik', ';'],
  ['kropka', '.'],
];

const SPOKEN_COMMANDS: Record<Language, ReadonlyArray<readonly [string, string]>> = {
  en: EN_COMMANDS,
  pl: PL_COMMANDS,
  auto: [...EN_COMMANDS, ...PL_COMMANDS],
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

/**
 * Replaces whole spoken commands ("comma", "kropka", "open quote", "myślnik", ...) with their marks.
 * Boundaries are Unicode-aware: \b is ASCII-only and would not match phrases such as "średnik",
 * while lookarounds still keep "colonel", "dashboard", "średnikiem" and "nawiasami" intact.
 */
function replaceSpokenCommands(text: string, language: Language): string {
  let out = text;
  for (const [phrase, mark] of SPOKEN_COMMANDS[language]) {
    const words = phrase.split(' ').join('\\s+');
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])`, 'giu'), mark);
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

/** Straight quotes are both openers and closers, so pairs are matched up and their content hugged. */
function hugStraightQuotes(text: string): string {
  return text.replace(/"([^"]*)"/g, (_match: string, inner: string): string => `"${inner.trim()}"`);
}

/**
 * Collapses space runs, merges punctuation runs, fixes spacing around punctuation, quotes,
 * brackets and newlines, trims the ends.
 */
function fixSpacing(text: string): string {
  const spaced = mergePunctuationRuns(text)
    .replace(/(\n+)[.!?]+/g, '$1') // a spoken break already ends the sentence; whisper's mark is redundant
    .replace(/[ \t]+/g, ' ')
    .replace(/ +([,.!?;:])/g, '$1')
    .replace(/([,.!?;:])(?=\p{L})/gu, '$1 ');

  return hugStraightQuotes(spaced)
    .replace(/([„(]) +/g, '$1') // opening Polish quotes and brackets hug their content
    .replace(/ +([”)])/g, '$1') // ... and so do the closing ones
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

  let out = fixSpacing(replaceSpokenCommands(cleaned, opts.language));
  if (capitalize) out = capitalizeSentences(out);
  return out === '' ? '' : trailingSpace ? `${out} ` : out;
};

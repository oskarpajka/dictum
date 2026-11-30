import { describe, it, expect } from 'vitest';
import { postprocess } from '../src/modules/postprocess/index.js';

const raw = { capitalize: false, trailingSpace: false } as const;

describe('postprocess', () => {
  it('cleans whitespace and adds trailing space + capitalization by default', () => {
    expect(postprocess('  hello   world.  ', { language: 'en' })).toBe('Hello world. ');
  });

  it('removes whisper artifacts', () => {
    expect(postprocess('[BLANK_AUDIO]', { language: 'auto' })).toBe('');
    expect(postprocess('hello [MUSIC] world (applause)', { language: 'en', ...raw })).toBe('hello world');
    expect(postprocess('[Muzyka] cześć', { language: 'pl', ...raw })).toBe('cześć');
  });

  it('drops known hallucinations', () => {
    expect(postprocess(' Thanks for watching! ', { language: 'en' })).toBe('');
    expect(postprocess('Dziękuję za uwagę.', { language: 'pl' })).toBe('');
    expect(postprocess('Thanks for watching the demo', { language: 'en', ...raw })).toBe('Thanks for watching the demo');
  });

  it('converts English spoken punctuation', () => {
    expect(postprocess('hello comma world period how are you question mark', { language: 'en' }))
      .toBe('Hello, world. How are you? ');
    expect(postprocess('wow exclamation mark done full stop', { language: 'en', ...raw })).toBe('wow! done.');
    expect(postprocess('first line new line second line', { language: 'en', trailingSpace: false })).toBe('First line\nSecond line');
  });

  it('converts Polish spoken punctuation', () => {
    expect(postprocess('cześć przecinek jak się masz znak zapytania', { language: 'pl' })).toBe('Cześć, jak się masz? ');
    expect(postprocess('super wykrzyknik koniec Kropka', { language: 'pl', ...raw })).toBe('super! koniec.');
    expect(postprocess('raz nowa linia dwa', { language: 'pl', ...raw })).toBe('raz\ndwa');
  });

  it('applies the right command set per language', () => {
    expect(postprocess('jeden przecinek dwa', { language: 'en', ...raw })).toBe('jeden przecinek dwa');
    expect(postprocess('one kropka two comma', { language: 'pl', ...raw })).toBe('one. two comma');
    expect(postprocess('a comma b przecinek c', { language: 'auto', ...raw })).toBe('a, b, c');
  });

  it('matches whole words only', () => {
    expect(postprocess('the periodic table', { language: 'en', ...raw })).toBe('the periodic table');
    expect(postprocess('kropkami', { language: 'pl', ...raw })).toBe('kropkami');
  });

  it('fixes spacing around punctuation without breaking numbers', () => {
    expect(postprocess('hello , world .yes', { language: 'en', ...raw })).toBe('hello, world. yes');
    expect(postprocess('pi is 3.14 and 1,5 kg', { language: 'en', ...raw })).toBe('pi is 3.14 and 1,5 kg');
  });

  it('merges whisper punctuation around spoken commands', () => {
    expect(postprocess('Dzień dobry, przecinek, jak się masz, znak zapytania.', { language: 'pl', trailingSpace: false })).toBe('Dzień dobry, jak się masz?');
    expect(postprocess('Hello, comma, world. Period.', { language: 'en', trailingSpace: false })).toBe('Hello, world.');
    expect(postprocess('wait... what', { language: 'en', ...raw })).toBe('wait. what');
  });

  it('capitalizes sentences with Unicode letters', () => {
    expect(postprocess('żółw idzie. ćma leci! łoś?', { language: 'pl', trailingSpace: false })).toBe('Żółw idzie. Ćma leci! Łoś?');
  });

  it('returns empty string (no trailing space) for empty input', () => {
    expect(postprocess('   ', { language: 'en' })).toBe('');
  });
});

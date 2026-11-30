/** Extended spoken commands (wave 7). The original tests/postprocess.test.ts must keep passing too. */
import { describe, it, expect } from 'vitest';
import { postprocess } from '../src/modules/postprocess/index.js';

const raw = { capitalize: false, trailingSpace: false } as const;
const pl = (t: string) => postprocess(t, { language: 'pl', trailingSpace: false });
const en = (t: string) => postprocess(t, { language: 'en', trailingSpace: false });

describe('more spoken commands', () => {
  it('paragraphs', () => {
    expect(en('first new paragraph second')).toBe('First\n\nSecond');
    expect(pl('pierwszy nowy akapit drugi')).toBe('Pierwszy\n\nDrugi');
  });

  it('colon, semicolon and dash', () => {
    expect(en('note colon buy milk semicolon eggs')).toBe('Note: buy milk; eggs');
    expect(pl('uwaga dwukropek kup mleko średnik jajka')).toBe('Uwaga: kup mleko; jajka');
    expect(en('yes dash no')).toBe('Yes – no');
    expect(pl('tak myślnik nie')).toBe('Tak – nie');
  });

  it('quotes hug their content; Polish uses „…”', () => {
    expect(en('he said open quote hello close quote')).toBe('He said "hello"');
    expect(pl('powiedział otwórz cudzysłów cześć zamknij cudzysłów')).toBe('Powiedział „cześć”');
  });

  it('parentheses hug their content', () => {
    expect(en('see open bracket below close bracket')).toBe('See (below)');
    expect(pl('patrz otwórz nawias niżej zamknij nawias')).toBe('Patrz (niżej)');
  });

  it('commands work with whisper punctuation and capitalisation around them', () => {
    expect(pl('Lista, Dwukropek, mleko, przecinek, chleb, Kropka.')).toBe('Lista: mleko, chleb.');
    expect(en('Item one. New paragraph. Item two.')).toBe('Item one.\n\nItem two.');
  });
});

describe('realistic Polish dictation', () => {
  const cases: Array<[string, string]> = [
    ['Cześć Ania, przecinek, jutro spotkanie o dziesiątej, kropka.', 'Cześć Ania, jutro spotkanie o dziesiątej.'],
    ['Czy możesz wysłać raport, znak zapytania.', 'Czy możesz wysłać raport?'],
    ['Świetnie wykrzyknik dzięki za pomoc kropka', 'Świetnie! Dzięki za pomoc.'],
    ['Zakupy dwukropek chleb przecinek masło przecinek żółty ser kropka', 'Zakupy: chleb, masło, żółty ser.'],
    ['Pozdrawiam nowa linia Oskar', 'Pozdrawiam\nOskar'],
    ['ćwiczenie numer 3,5 kropka', 'Ćwiczenie numer 3,5.'],
  ];
  for (const [input, want] of cases) it(input, () => expect(pl(input)).toBe(want));
});

it('leaves ordinary words that contain command words alone', () => {
  expect(postprocess('the colonel ate a dashboard snack', { language: 'en', ...raw })).toBe('the colonel ate a dashboard snack');
  expect(postprocess('średnikiem i nawiasami', { language: 'pl', ...raw })).toBe('średnikiem i nawiasami');
});

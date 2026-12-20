import { describe, expect, it } from 'vitest';
import { TEXTS, pickLocale } from '../src/ui/i18n/locale';

describe('language choice', () => {
  it('prefers the remembered language over the browser', () => {
    expect(pickLocale('en', ['fr-FR'])).toBe('en');
    expect(pickLocale('fr', ['en-US'])).toBe('fr');
  });

  it('follows the first supported browser language when nothing valid is remembered', () => {
    expect(pickLocale(null, ['fr-CA', 'en'])).toBe('fr');
    expect(pickLocale(null, ['de-DE', 'fr'])).toBe('fr');
    expect(pickLocale('klingon', ['en-GB', 'fr'])).toBe('en');
  });

  it('falls back to English for unsupported languages', () => {
    expect(pickLocale(null, ['de-DE'])).toBe('en');
    expect(pickLocale(null, [])).toBe('en');
  });
});

describe('texts', () => {
  it('agrees nouns with their count in each language', () => {
    expect(TEXTS.fr.waveSummary(1, 0, 2, -1)).toBe('Vague 1 : 0 élimination, 2 sorties, −1 vie.');
    expect(TEXTS.en.waveSummary(1, 0, 1, -1)).toBe('Wave 1: 0 kills, 1 leak, −1 life.');
  });

  it('formats decimals in each language', () => {
    expect(TEXTS.fr.walkSpeed(1.8)).toBe('1,8 case/s');
    expect(TEXTS.en.walkSpeed(1.8)).toBe('1.8 tiles/s');
  });
});

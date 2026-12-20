import { createContext, useContext, useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Texts } from './fr';
import { initialLocale, LOCALES, rememberLocale, TEXTS } from './locale';
import type { Locale } from './locale';

const LocaleContext = createContext<{ locale: Locale; choose: (locale: Locale) => void } | null>(null);

function useLocale() {
  const context = useContext(LocaleContext);
  if (!context) throw new Error('LocaleProvider is missing');
  return context;
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState(initialLocale);

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // Only an explicit choice is remembered, so the browser language keeps deciding until then.
  function choose(next: Locale) {
    rememberLocale(next);
    setLocale(next);
  }

  return <LocaleContext value={{ locale, choose }}>{children}</LocaleContext>;
}

export function useTexts(): Texts {
  return TEXTS[useLocale().locale];
}

const LOCALE_NAMES: Record<Locale, string> = { fr: 'Français', en: 'English' };

export function LocaleSwitch() {
  const { locale, choose } = useLocale();
  return (
    <div className="locale-switch" role="group" aria-label={TEXTS[locale].language}>
      {LOCALES.map(value => (
        <button key={value} type="button" lang={value} aria-pressed={locale === value} title={LOCALE_NAMES[value]} aria-label={LOCALE_NAMES[value]}
          onClick={() => choose(value)}>{value.toUpperCase()}</button>
      ))}
    </div>
  );
}

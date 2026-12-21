import { useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { chooseConsent, getConsent, subscribeConsent } from '../analytics';
import type { Consent } from '../analytics';
import { analyticsAvailable } from '../analytics/posthog';
import { useTexts } from './i18n/LocaleProvider';

export function Privacy() {
  const t = useTexts().privacy;
  const choice = useSyncExternalStore(subscribeConsent, getConsent);
  const dialog = useRef<HTMLDialogElement>(null);
  if (!analyticsAvailable) return null;

  function choose(next: Consent) {
    dialog.current?.close();
    chooseConsent(next);
  }

  const actions = (
    <div className="privacy-actions">
      <button type="button" className="secondary" onClick={() => choose('declined')}>{t.decline}</button>
      <button type="button" className="secondary" onClick={() => choose('accepted')}>{t.accept}</button>
    </div>
  );

  return (
    <li className="privacy-entry">
      <button className="privacy-link" type="button" onClick={() => dialog.current?.showModal()}>{t.label}</button>
      {createPortal(
        <>
          {!choice && <section className="privacy-banner" aria-labelledby="privacy-title">
            <img src="/sprites/tower-freeze.png" width="44" height="44" alt="" />
            <div>
              <h2 id="privacy-title">{t.title}</h2>
              <p>{t.intro} <button type="button" className="privacy-link" onClick={() => dialog.current?.showModal()}>{t.more}</button></p>
            </div>
            {actions}
          </section>}
          <dialog className="stats-dialog privacy-dialog" ref={dialog} aria-labelledby="privacy-heading"
            onKeyDown={event => event.stopPropagation()}>
            <div className="stats-body">
              <div className="stats-head">
                <h2 id="privacy-heading">{t.label}</h2>
                <button className="icon-btn" type="button" aria-label={t.close} onClick={() => dialog.current?.close()}>×</button>
              </div>
              <p>{t.data}</p>
              <p>{t.storage}</p>
              <p>{t.control}</p>
              <a className="privacy-link" href="https://posthog.com/privacy" target="_blank" rel="noreferrer">{t.policy}</a>
              {choice && <strong>{choice === 'accepted' ? t.enabled : t.disabled}</strong>}
              {actions}
            </div>
          </dialog>
        </>, document.body)}
    </li>
  );
}

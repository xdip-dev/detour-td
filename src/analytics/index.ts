import { version } from '../../package.json';
import type { Environment } from './events';
import { analyticsAvailable, startPostHog, stopPostHog } from './posthog';
import { GameTelemetry } from './telemetry';

/** Milliseconds the page has been visible: time spent in a hidden tab does not count. */
function visibleClock(): () => number {
  let hiddenTotal = 0;
  let hiddenSince: number | null = document.hidden ? performance.now() : null;
  document.addEventListener('visibilitychange', () => {
    const now = performance.now();
    if (document.hidden && hiddenSince === null) hiddenSince = now;
    else if (!document.hidden && hiddenSince !== null) {
      hiddenTotal += now - hiddenSince;
      hiddenSince = null;
    }
  });
  return () => {
    const now = performance.now();
    return now - hiddenTotal - (hiddenSince === null ? 0 : now - hiddenSince);
  };
}

/** A random game id; `randomUUID` is missing outside secure contexts, such as the LAN dev server. */
function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

const environment: Environment = import.meta.env.PROD ? 'production' : 'development';

const choiceKey = 'detourtd.analytics.v1';
export type Consent = 'accepted' | 'declined';
const listeners = new Set<() => void>();
let choice: Consent | null = null;
let clock: ReturnType<typeof visibleClock> | undefined;
export let telemetry: GameTelemetry | undefined;

export function getConsent() {
  return choice;
}

export function subscribeConsent(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function applyConsent(next: Consent | null) {
  if (choice === next) return;
  choice = next;
  if (next === 'accepted' && analyticsAvailable) {
    clock ??= visibleClock();
    telemetry = new GameTelemetry({
      sink: startPostHog({ gameVersion: version, environment }),
      now: clock,
      newId,
      gameVersion: version,
      environment,
    });
  } else {
    telemetry = undefined;
    stopPostHog();
  }
  listeners.forEach(listener => listener());
}

export function chooseConsent(next: Consent) {
  try {
    window.localStorage.setItem(choiceKey, next);
  } catch {
    // When storage is blocked, the choice applies to this page only.
  }
  applyConsent(next);
}

function restoreConsent() {
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(choiceKey);
  } catch {
    // No readable decision means no consent.
  }
  applyConsent(saved === 'accepted' || saved === 'declined' ? saved : null);
}

if (analyticsAvailable) {
  restoreConsent();
  window.addEventListener('storage', event => {
    if (event.key === choiceKey || event.key === null) restoreConsent();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) restoreConsent();
  });
}

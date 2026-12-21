import { version } from '../../package.json';
import type { Environment } from './events';
import { startPostHog } from './posthog';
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

/** The page's one telemetry instance, alive across map changes so replays stay linked. */
export const telemetry = new GameTelemetry({
  sink: startPostHog({ gameVersion: version, environment }),
  now: visibleClock(),
  newId,
  gameVersion: version,
  environment,
});

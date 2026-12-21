import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function openPage(initial: string | null = null) {
  vi.stubEnv('VITE_POSTHOG_DEBUG', 'true');
  vi.stubEnv('VITE_POSTHOG_PROJECT_TOKEN', 'phc_test');
  vi.stubEnv('VITE_POSTHOG_HOST', 'https://eu.i.posthog.com');
  let saved = initial;
  const localStorage = {
    getItem: () => saved,
    setItem: (_key: string, value: string) => { saved = value; },
  };
  const appendChild = vi.fn();
  const client = {
    register: vi.fn(), capture: vi.fn(), opt_in_capturing: vi.fn(), opt_out_capturing: vi.fn(),
  };
  type Loader = { _i: [[string, { loaded: (sdk: typeof client) => void }]] };
  const browser: EventTarget & { localStorage: typeof localStorage; posthog?: Loader; location: { hostname: string } } = Object.assign(new EventTarget(), {
    location: { hostname: 'localhost' },
    localStorage,
  });
  vi.stubGlobal('window', browser);
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    hidden: false, head: { appendChild }, createElement: () => ({}),
  }));
  const analytics = await import('../src/analytics');
  return {
    analytics, appendChild, client, browser,
    load: () => browser.posthog!._i[0][1].loaded(client),
  };
}

it('keeps the SDK and gameplay telemetry off until consent, and remembers refusal', async () => {
  const { analytics, appendChild, browser } = await openPage();
  expect(analytics.getConsent()).toBeNull();
  expect(analytics.telemetry).toBeUndefined();
  analytics.chooseConsent('declined');
  expect(browser.localStorage.getItem()).toBe('declined');
  expect(appendChild).not.toHaveBeenCalled();
});

it('withdraws and restores consent without reloading the SDK or duplicating views', async () => {
  const { analytics, appendChild, client, load } = await openPage('declined');
  expect(appendChild).not.toHaveBeenCalled();
  analytics.chooseConsent('accepted');
  load();
  analytics.chooseConsent('accepted');
  expect(client.capture.mock.calls).toEqual([['$pageview', {}]]);
  analytics.chooseConsent('declined');
  expect(analytics.telemetry).toBeUndefined();
  expect(client.opt_out_capturing).toHaveBeenCalledOnce();
  analytics.chooseConsent('accepted');
  expect(client.capture).toHaveBeenCalledTimes(2);
  expect(appendChild).toHaveBeenCalledOnce();
});

it('respects withdrawal in another tab while the SDK is loading', async () => {
  const { analytics, client, browser, load } = await openPage('accepted');
  expect(analytics.telemetry).toBeDefined();
  browser.localStorage.setItem('detourtd.analytics.v1', 'declined');
  browser.dispatchEvent(Object.assign(new Event('storage'), { key: 'detourtd.analytics.v1' }));
  load();
  expect(analytics.telemetry).toBeUndefined();
  expect(client.opt_out_capturing).toHaveBeenCalledOnce();
  expect(client.capture).not.toHaveBeenCalled();
});

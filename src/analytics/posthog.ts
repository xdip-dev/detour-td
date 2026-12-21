import { BufferedCapture } from './buffer';
import type { CaptureClient } from './buffer';
import { SCHEMA_VERSION } from './events';
import type { AnalyticsSink, Environment } from './events';

interface PostHogClient extends CaptureClient {
  opt_in_capturing(options: { captureEventName: false }): void;
  opt_out_capturing(): void;
  register(properties: Record<string, unknown>): void;
}

const HOSTS = ['https://eu.i.posthog.com'];

function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.localhost');
}

const token = import.meta.env.VITE_POSTHOG_PROJECT_TOKEN?.trim();
const host = import.meta.env.VITE_POSTHOG_HOST?.trim().replace(/\/$/, '');
const debug = import.meta.env.VITE_POSTHOG_DEBUG === 'true';
const local = !import.meta.env.PROD || isLocalHost(window.location.hostname);
export const analyticsAvailable = Boolean(
  token?.startsWith('phc_') && token !== 'phc_replace_me' && host && HOSTS.includes(host) && (!local || debug),
);

let buffer: BufferedCapture | null = null;
let client: PostHogClient | null = null;

let metadata: Record<string, unknown> = {};

function connect(): void {
  if (!client) return;
  try {
    if (!buffer) {
      client.opt_out_capturing();
      return;
    }
    client.opt_in_capturing({ captureEventName: false });
    client.register(metadata);
    client.capture('$pageview', {});
    buffer.ready(client);
  } catch {
    buffer?.fail();
  }
}

export function stopPostHog(): void {
  buffer?.fail();
  buffer = null;
  connect();
}

export function startPostHog(meta: { gameVersion: string; environment: Environment }): AnalyticsSink {
  const sink: AnalyticsSink = event => buffer?.capture(event.name, { ...event.properties });
  if (!analyticsAvailable || !host || buffer) return sink;
  metadata = { schema_version: SCHEMA_VERSION, game_version: meta.gameVersion, environment: meta.environment };
  buffer = new BufferedCapture();
  if (client) {
    connect();
    return sink;
  }
  if ('posthog' in window) return sink;

  const options = {
    api_host: host,
    request_batching: false,
    before_send: (event: unknown) => buffer ? event : null,
    person_profiles: 'identified_only',
    autocapture: false,
    // Sent by hand once the environment is registered, so the page view carries it too.
    capture_pageview: false,
    capture_pageleave: false,
    capture_performance: false,
    capture_dead_clicks: false,
    capture_exceptions: false,
    capture_heatmaps: false,
    rageclick: false,
    disable_session_recording: true,
    disable_surveys: true,
    debug,
    loaded(sdk: PostHogClient) {
      client = sdk;
      connect();
    },
  };

  // PostHog's CDN loader reads queued initializations from window.posthog._i.
  const queue = Object.assign([], { __SV: 1, _i: [[token, options, undefined]] });
  Object.assign(window, { posthog: queue });

  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = host.replace('.i.posthog.com', '-assets.i.posthog.com') + '/static/array.js';
  script.onerror = () => buffer?.fail();
  document.head.appendChild(script);
  return sink;
}

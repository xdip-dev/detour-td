import { BufferedCapture } from './buffer';
import type { CaptureClient } from './buffer';
import { SCHEMA_VERSION } from './events';
import type { AnalyticsSink, Environment } from './events';

interface PostHogClient extends CaptureClient {
  register(properties: Record<string, unknown>): void;
}

const HOSTS = ['https://eu.i.posthog.com'];

function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.localhost');
}

/**
 * Loads PostHog from its CDN and returns the sink game events go to. Collection stays off
 * without a real token, and off on a local build unless `VITE_POSTHOG_DEBUG=true`. The
 * returned sink is always safe to call, whether the SDK loads late, fails or never starts.
 */
export function startPostHog(meta: { gameVersion: string; environment: Environment }): AnalyticsSink {
  const buffer = new BufferedCapture();
  const sink: AnalyticsSink = (event) => buffer.capture(event.name, { ...event.properties });

  const token = import.meta.env.VITE_POSTHOG_PROJECT_TOKEN?.trim();
  const host = import.meta.env.VITE_POSTHOG_HOST?.trim().replace(/\/$/, '');
  const debug = import.meta.env.VITE_POSTHOG_DEBUG === 'true';
  const local = !import.meta.env.PROD || isLocalHost(window.location.hostname);
  if (!token || !token.startsWith('phc_') || token === 'phc_replace_me' || !host || !HOSTS.includes(host) || (local && !debug) || 'posthog' in window) {
    buffer.fail();
    return sink;
  }

  const options = {
    api_host: host,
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
    loaded(client: PostHogClient) {
      try {
        client.register({ schema_version: SCHEMA_VERSION, game_version: meta.gameVersion, environment: meta.environment });
        client.capture('$pageview', {});
      } catch {
        buffer.fail();
        return;
      }
      buffer.ready(client);
    },
  };

  // PostHog's CDN loader reads queued initializations from window.posthog._i.
  const queue = Object.assign([], { __SV: 1, _i: [[token, options, undefined]] });
  Object.assign(window, { posthog: queue });

  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = host.replace('.i.posthog.com', '-assets.i.posthog.com') + '/static/array.js';
  script.onerror = () => buffer.fail();
  document.head.appendChild(script);
  return sink;
}

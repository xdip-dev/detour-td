export function initPostHog(): void {
  const token = import.meta.env.VITE_POSTHOG_PROJECT_TOKEN?.trim();
  const host = import.meta.env.VITE_POSTHOG_HOST?.trim().replace(/\/$/, '');
  if (!token || token === 'phc_replace_me' || 'posthog' in window) return;
  if (host !== 'https://eu.i.posthog.com' && host !== 'https://us.i.posthog.com') return;

  const options = {
    api_host: host,
    autocapture: false,
    capture_pageview: true,
    capture_pageleave: false,
    disable_session_recording: true,
    disable_surveys: true,
  };

  // PostHog's CDN loader reads queued initializations from window.posthog._i.
  const queue = Object.assign([], { __SV: 1, _i: [[token, options, undefined]] });
  Object.assign(window, { posthog: queue });

  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = host.replace('.i.posthog.com', '-assets.i.posthog.com') + '/static/array.js';
  document.head.appendChild(script);
}

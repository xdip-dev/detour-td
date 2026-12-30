// @ts-nocheck -- Node's types are not installed: the game never needs them.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PATIENCE_MS = 10_000;

/**
 * Drives the installed Chrome over its debugging protocol: no window, real mouse clicks, and a
 * profile thrown away at the end. Everything is found by the name a player reads or hears,
 * wherever it is on the page, and given some time to show up.
 */
export async function openChrome(width: number, height: number) {
  const profile = mkdtempSync(join(tmpdir(), 'detour-e2e-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--accept-lang=fr-FR',
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--mute-audio', 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] });
  const gone = new Promise<void>(resolve => {
    chrome.once('exit', resolve);
    chrome.once('error', resolve);
  });

  async function close(): Promise<void> {
    chrome.kill();
    await gone;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }

  const address = await new Promise<string | undefined>(resolve => {
    let output = '';
    chrome.stderr.on('data', data => {
      output += data;
      const listening = output.match(/DevTools listening on (ws:\S+)/);
      if (listening) resolve(listening[1]);
    });
    void gone.then(() => resolve(undefined));
  });
  if (!address) {
    await close();
    throw new Error(`Chrome did not start from ${CHROME}. Set CHROME_PATH to where it is installed.`);
  }

  const socket = new WebSocket(address);
  await new Promise(resolve => { socket.onopen = resolve; });
  /** Errors nobody caught in the page. */
  const errors: string[] = [];
  const pending = new Map();
  let calls = 0;
  let sessionId: string | undefined;
  const send = (method: string, params = {}) => new Promise<any>((resolve, reject) => {
    pending.set(++calls, { resolve, reject });
    socket.send(JSON.stringify({ id: calls, method, params, sessionId }));
  });
  socket.onmessage = ({ data }) => {
    const { id, method, params, result, error } = JSON.parse(data);
    if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (!id) return;
    if (error) pending.get(id).reject(new Error(error.message));
    else pending.get(id).resolve(result);
    pending.delete(id);
  };
  socket.onclose = () => pending.forEach(({ reject }) => reject(new Error('Chrome is gone.')));

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }));
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

  async function evaluate(expression: string): Promise<any> {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  async function until(what: string, expression: string): Promise<void> {
    const deadline = Date.now() + PATIENCE_MS;
    while (!await evaluate(`Boolean(${expression})`)) {
      if (Date.now() > deadline) throw new Error(`Never seen: ${what}.`);
      await new Promise(resolve => setTimeout(resolve, 30));
    }
  }

  const labelled = (label: string) => `document.querySelector(${JSON.stringify(`[aria-label="${label}"]`)})`;
  const button = (name: string) => `[...document.querySelectorAll('button')].find(button => button.checkVisibility()
    && (button.getAttribute('aria-label') ?? button.innerText).toLowerCase().includes(${JSON.stringify(name.toLowerCase())}))`;

  /** Clicks a point of an element, in fractions of its size, unless something else covers it. */
  async function press(what: string, element: string, across = 0.5, down = 0.5): Promise<void> {
    const { x, y, cover } = await evaluate(`(() => {
      const element = ${element};
      element.scrollIntoView({ block: 'center', behavior: 'instant' });
      const box = element.getBoundingClientRect();
      const x = box.x + box.width * ${across}, y = box.y + box.height * ${down};
      const top = document.elementFromPoint(x, y);
      return { x, y, cover: element.contains(top) ? null : top?.outerHTML.slice(0, 80) ?? 'the edge of the screen' };
    })()`);
    if (cover) throw new Error(`“${what}” cannot be clicked, covered by ${cover}.`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
    }
    // Nobody clicks twice within a frame: without this, the board would skip states every player sees.
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))');
  }

  const canClick = (name: string) => until(`a button “${name}” to click`, `${button(name)}?.disabled === false`);

  return {
    errors, canClick, close,
    async visit(url: string): Promise<void> {
      await send('Page.navigate', { url });
    },
    async click(name: string): Promise<void> {
      await canClick(name);
      await press(name, button(name));
    },
    async clickIn(label: string, across: number, down: number): Promise<void> {
      await until(`“${label}”`, labelled(label));
      await press(label, labelled(label), across, down);
    },
    /** Some text, anywhere on the page. Styles may break its lines or change its case. */
    sees: (text: string) => until(`“${text}”`, `document.body.innerText.replace(/\\s+/g, ' ').toLowerCase().includes(${JSON.stringify(text.replace(/\s+/g, ' ').toLowerCase())})`),
    /** A figure, by its label. */
    reads: (label: string, value: number) => until(`“${label}” at ${value}`, `${labelled(label)}?.innerText.trim() === '${value}'`),
    isOn: (name: string) => until(`“${name}” selected`, `${button(name)}?.getAttribute('aria-pressed') === 'true'`),
    async screenshot(file: string): Promise<void> {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(file, data, 'base64');
    },
  };
}

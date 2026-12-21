export interface CaptureClient {
  capture(name: string, properties: Record<string, unknown>): void;
}

/** Events kept while the SDK loads; any beyond are dropped rather than held without bound. */
export const BUFFER_LIMIT = 50;

/**
 * Holds events until the analytics client is ready, then hands them over once, in order.
 * If the client fails to load, everything is dropped and later events are ignored. No call
 * ever throws: analytics must not interrupt the game.
 */
export class BufferedCapture {
  private pending: [string, Record<string, unknown>][] = [];
  private client: CaptureClient | null = null;
  private failed = false;

  constructor(private readonly limit = BUFFER_LIMIT) {}

  capture(name: string, properties: Record<string, unknown>): void {
    if (this.failed) return;
    if (this.client) this.send(this.client, name, properties);
    else if (this.pending.length < this.limit) this.pending.push([name, properties]);
  }

  ready(client: CaptureClient): void {
    if (this.failed || this.client) return;
    this.client = client;
    const pending = this.pending;
    this.pending = [];
    for (const [name, properties] of pending) this.send(client, name, properties);
  }

  fail(): void {
    if (this.client) return;
    this.failed = true;
    this.pending = [];
  }

  private send(client: CaptureClient, name: string, properties: Record<string, unknown>): void {
    try {
      client.capture(name, properties);
    } catch {
      // A failing client loses the event, never the game.
    }
  }
}

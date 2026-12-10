/**
 * Server-Sent Events bus — pushes engine updates to /pantau and /admin in real time.
 * Uses a ReadableStream so it works identically on Node and Cloudflare Workers.
 */

export type SseChannel = 'engine' | 'admin' | 'notification' | 'demo';

interface Client {
  channel: SseChannel;
  controller: ReadableStreamDefaultController<Uint8Array>;
  filter?: (data: unknown) => boolean;
}

class SseBusImpl {
  private clients = new Set<Client>();

  add(channel: SseChannel, controller: ReadableStreamDefaultController<Uint8Array>, filter?: (d: unknown) => boolean): () => void {
    const client: Client = { channel, controller, filter };
    this.clients.add(client);
    return () => {
      this.clients.delete(client);
      try { controller.close(); } catch { /* already closed */ }
    };
  }

  broadcast(channel: SseChannel, data: unknown): void {
    for (const c of this.clients) {
      if (c.channel !== channel) continue;
      if (c.filter && !c.filter(data)) continue;
      const payload = `data: ${JSON.stringify(data)}\n\n`;
      try {
        c.controller.enqueue(new TextEncoder().encode(payload));
      } catch {
        this.clients.delete(c);
      }
    }
  }

  subscriberCount(channel: SseChannel): number {
    let n = 0;
    for (const c of this.clients) if (c.channel === channel) n++;
    return n;
  }
}

export const SseBus = new SseBusImpl();
export type { Client };

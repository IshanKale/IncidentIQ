import type { ServerResponse } from "node:http";
import type { FastifyReply, FastifyRequest } from "fastify";

export type StreamEvent = "telemetry" | "incident" | "service" | "recovery" | "scenario";

interface Message {
  id: number;
  event: StreamEvent;
  data: string;
}

/** A slow client that falls this far behind is disconnected instead of growing memory without bound. */
const MAX_CLIENT_BUFFER_BYTES = 1_048_576;

/**
 * Server-sent events fan-out with a bounded replay buffer. Clients that
 * reconnect with `Last-Event-ID` receive what they missed; clients that fell
 * out of the buffer receive a `reset` event and should reload the snapshot.
 */
export class EventHub {
  private sequence = 0;
  private readonly history: Message[] = [];
  private readonly clients = new Map<ServerResponse, ReturnType<typeof setInterval>>();

  constructor(
    private readonly historySize = 500,
    private readonly heartbeatMs = 15_000
  ) {}

  get clientCount(): number {
    return this.clients.size;
  }

  publish(event: StreamEvent, data: unknown): void {
    const message: Message = { id: ++this.sequence, event, data: JSON.stringify(data) };
    this.history.push(message);
    if (this.history.length > this.historySize) this.history.shift();
    const payload = format(message);
    for (const client of this.clients.keys()) {
      if (client.writableLength > MAX_CLIENT_BUFFER_BYTES) {
        this.detach(client);
        client.destroy();
        continue;
      }
      client.write(payload);
    }
  }

  attach(request: FastifyRequest, reply: FastifyReply): void {
    const lastEventId = parseLastEventId(request.headers["last-event-id"]);
    reply.hijack();
    const raw = reply.raw;
    // Hijacked replies skip Fastify's send pipeline, so headers that plugins
    // such as CORS already set on the reply have to be copied by hand.
    raw.writeHead(200, {
      ...definedHeaders(reply.getHeaders()),
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no"
    });
    raw.write("retry: 3000\n\n");

    if (lastEventId !== undefined) {
      const oldest = this.history[0]?.id ?? this.sequence + 1;
      if (lastEventId + 1 < oldest) raw.write(`event: reset\ndata: {}\n\n`);
      else for (const message of this.history) if (message.id > lastEventId) raw.write(format(message));
    }
    raw.write(`event: ready\ndata: ${JSON.stringify({ sequence: this.sequence })}\n\n`);

    const heartbeat = setInterval(() => raw.write(": heartbeat\n\n"), this.heartbeatMs);
    heartbeat.unref();
    this.clients.set(raw, heartbeat);
    request.raw.on("close", () => this.detach(raw));
  }

  close(): void {
    for (const client of [...this.clients.keys()]) {
      this.detach(client);
      client.end();
    }
  }

  private detach(client: ServerResponse): void {
    const heartbeat = this.clients.get(client);
    if (heartbeat) clearInterval(heartbeat);
    this.clients.delete(client);
  }
}

function format(message: Message): string {
  return `id: ${message.id}\nevent: ${message.event}\ndata: ${message.data}\n\n`;
}

function parseLastEventId(value: string | string[] | undefined): number | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined || !/^\d+$/u.test(raw)) return undefined;
  return Number(raw);
}

function definedHeaders(headers: ReturnType<FastifyReply["getHeaders"]>): Record<string, string | number | string[]> {
  const result: Record<string, string | number | string[]> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined) result[key] = value;
  }
  return result;
}

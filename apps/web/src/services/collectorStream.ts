export interface StreamMessage {
  event: string;
  data: string;
  id: string | undefined;
}

/**
 * Incremental parser for the `text/event-stream` format. Chunks can split
 * lines and messages anywhere; a message is dispatched on a blank line.
 */
export function createEventStreamParser(onMessage: (message: StreamMessage) => void) {
  let buffer = "";
  let event = "";
  let data: string[] = [];
  let id: string | undefined;

  const dispatch = () => {
    if (data.length) onMessage({ event: event || "message", data: data.join("\n"), id });
    event = "";
    data = [];
  };

  const handleLine = (line: string) => {
    if (line === "") return dispatch();
    if (line.startsWith(":")) return;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /u, "");
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
    else if (field === "id" && !value.includes("\0")) id = value;
  };

  return {
    push(chunk: string) {
      buffer += chunk;
      // Hold back a trailing "\r": the next chunk may start with the "\n" of a "\r\n".
      const held = buffer.endsWith("\r") ? "\r" : "";
      const lines = buffer.slice(0, buffer.length - held.length).split(/\r\n|\r|\n/u);
      buffer = (lines.pop() ?? "") + held;
      for (const line of lines) handleLine(line);
    }
  };
}

export class StreamError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
  }
}

/**
 * Reads the collector's server-sent events with `fetch`, because
 * `EventSource` cannot send the `x-incidentiq-token` header. Resolves when the
 * server closes the stream and rejects on network or HTTP errors.
 */
export async function readCollectorStream(
  url: string,
  token: string,
  options: { lastEventId?: string | undefined; signal: AbortSignal; onOpen: () => void; onMessage: (message: StreamMessage) => void }
): Promise<void> {
  const response = await fetch(url, {
    headers: {
      accept: "text/event-stream",
      "x-incidentiq-token": token,
      ...(options.lastEventId ? { "last-event-id": options.lastEventId } : {})
    },
    cache: "no-store",
    signal: options.signal
  });
  if (!response.ok || !response.body) {
    throw new StreamError(response.status === 401 ? "Collector token rejected" : `Stream returned HTTP ${response.status}`, response.status);
  }
  options.onOpen();
  const parser = createEventStreamParser(options.onMessage);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      parser.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

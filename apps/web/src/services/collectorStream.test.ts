import { describe, expect, it } from "vitest";
import { createEventStreamParser, type StreamMessage } from "./collectorStream";

function parse(chunks: string[]): StreamMessage[] {
  const messages: StreamMessage[] = [];
  const parser = createEventStreamParser((message) => messages.push(message));
  for (const chunk of chunks) parser.push(chunk);
  return messages;
}

describe("createEventStreamParser", () => {
  it("parses named events with IDs and ignores comments and retry hints", () => {
    expect(parse(["retry: 3000\n\n: heartbeat\n\nid: 7\nevent: incident\ndata: {\"a\":1}\n\n"])).toEqual([
      { event: "incident", data: '{"a":1}', id: "7" }
    ]);
  });

  it("reassembles messages split across chunks, including a split CRLF", () => {
    expect(parse(["id: 1\r", "\nevent: tele", "metry\r\ndata: x\r", "\n\r\n"])).toEqual([{ event: "telemetry", data: "x", id: "1" }]);
  });

  it("joins multi-line data, defaults the event name, and keeps the last ID", () => {
    expect(parse(["data: one\ndata: two\n\n", "id: 9\n\n", "data:three\n\n"])).toEqual([
      { event: "message", data: "one\ntwo", id: undefined },
      { event: "message", data: "three", id: "9" }
    ]);
  });

  it("waits for the blank line before dispatching", () => {
    expect(parse(["event: ready\ndata: {}\n"])).toEqual([]);
  });
});

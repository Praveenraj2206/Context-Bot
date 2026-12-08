import { describe, expect, it, vi, beforeEach } from "vitest";
import { createSSEParser, streamChat, StreamError } from "../utils/stream";

function sseResponse(chunks, { status = 200 } = {}) {
  const enc = new TextEncoder();
  let i = 0;
  return {
    ok: status < 400,
    status,
    json: async () => JSON.parse(chunks.join("")),
    body: {
      getReader: () => ({
        read: async () => (i < chunks.length ? { value: enc.encode(chunks[i++]), done: false } : { done: true }),
      }),
    },
  };
}

describe("createSSEParser", () => {
  it("handles events split across chunks", () => {
    const feed = createSSEParser();
    expect(feed('event: delta\ndata: {"te')).toEqual([]);
    expect(feed('xt":"Hi"}\n\nevent: done\ndata: {}\n\n')).toEqual([
      { event: "delta", data: { text: "Hi" } },
      { event: "done", data: {} },
    ]);
  });

  it("normalises CRLF line endings", () => {
    const feed = createSSEParser();
    expect(feed('event: meta\r\ndata: {"a":1}\r\n\r\n')).toEqual([{ event: "meta", data: { a: 1 } }]);
  });
});

describe("streamChat", () => {
  beforeEach(() => localStorage.setItem("token", "tkn"));

  it("dispatches events in order and sends auth header", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      sseResponse(['event: meta\ndata: {"session_id":"s1"}\n\n', 'event: delta\ndata: {"text":"Hel"}\n\nevent: delta\ndata: {"text":"lo"}\n\n', "event: done\ndata: {}\n\n"])
    );
    vi.stubGlobal("fetch", fetchMock);
    const events = [];
    await streamChat({ message: "hi" }, { onEvent: (e) => events.push(e.event) });
    expect(events).toEqual(["meta", "delta", "delta", "done"]);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer tkn");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ message: "hi" });
  });

  it("raises server error events", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(sseResponse(['event: delta\ndata: {"text":"x"}\n\n', 'event: error\ndata: {"error":"AI down","code":"ai_unavailable","partial_saved":true}\n\n'])));
    await expect(streamChat({ message: "hi" })).rejects.toMatchObject({ message: "AI down", partialSaved: true });
  });

  it("detects interrupted streams", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(sseResponse(['event: delta\ndata: {"text":"x"}\n\n'])));
    await expect(streamChat({ message: "hi" })).rejects.toMatchObject({ code: "interrupted" });
  });

  it("surfaces JSON errors such as rate limits", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(sseResponse(['{"error":"Too many requests","code":"rate_limited"}'], { status: 429 })));
    const err = await streamChat({ message: "hi" }).catch((e) => e);
    expect(err).toBeInstanceOf(StreamError);
    expect(err.status).toBe(429);
    expect(err.message).toBe("Too many requests");
  });

  it("reports network failures clearly", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(streamChat({ message: "hi" })).rejects.toMatchObject({ code: "network" });
  });
});

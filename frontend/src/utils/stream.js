import { API_BASE_URL, getToken, handleUnauthorized } from "./api";

/** Incremental Server-Sent-Events parser. Feed it text; it returns complete events. */
export function createSSEParser() {
  let buffer = "";
  return function feed(chunk) {
    buffer += chunk.replace(/\r\n/g, "\n");
    const events = [];
    let idx;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      let event = "message";
      const data = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      if (!data.length) continue;
      try {
        events.push({ event, data: JSON.parse(data.join("\n")) });
      } catch {
        events.push({ event, data: data.join("\n") });
      }
    }
    return events;
  };
}

export class StreamError extends Error {
  constructor(message, { status, code, partialSaved } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.partialSaved = partialSaved;
  }
}

/**
 * POST to the streaming chat endpoint and dispatch SSE events.
 * EventSource cannot send a POST body or Authorization header, so this uses
 * fetch() + ReadableStream.
 */
export async function streamChat(payload, { onEvent, signal } = {}) {
  let res;
  try {
    res = await fetch(`${API_BASE_URL}/chat/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new StreamError("Can't reach the server. Check your connection.", { code: "network" });
  }

  if (!res.ok) {
    let body = {};
    try {
      body = await res.json();
    } catch {
      /* not JSON */
    }
    if (res.status === 401) handleUnauthorized();
    throw new StreamError(body.error || `Request failed (${res.status})`, {
      status: res.status,
      code: body.code,
    });
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const feed = createSSEParser();
  let finished = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const evt of feed(decoder.decode(value, { stream: true }))) {
        if (evt.event === "error") {
          throw new StreamError(evt.data.error, {
            code: evt.data.code,
            partialSaved: evt.data.partial_saved,
          });
        }
        if (evt.event === "done") finished = true;
        onEvent?.(evt);
      }
    }
  } catch (err) {
    if (err.name === "AbortError" || err instanceof StreamError) throw err;
    if (!finished) {
      throw new StreamError("The connection was interrupted. Part of the reply may be missing.", {
        code: "interrupted",
      });
    }
  }
  if (!finished) {
    throw new StreamError("The connection was interrupted before the reply finished.", {
      code: "interrupted",
    });
  }
}

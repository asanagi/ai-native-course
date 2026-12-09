// tests/helpers/http.js — fetch wrappers for the streaming lesson.
// postSse drains a whole server-sent-events response, which is enough for the
// happy paths. sseEvents yields events as they arrive so a test can act in the
// middle of a run — cancelling it, or approving a card.
export async function getJson(base, route) {
  const res = await fetch(`${base}${route}`);
  return { status: res.status, json: await res.json() };
}

export async function postJson(base, route, body) {
  const res = await fetch(`${base}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

function parseBlock(block) {
  let name = null;
  let data = null;
  for (const line of block.split("\n")) {
    if (line.startsWith("event: ")) name = line.slice(7).trim();
    else if (line.startsWith("data: ")) data = JSON.parse(line.slice(6));
  }
  return name ? { event: name, data } : null;
}

export async function postSse(base, route, body) {
  const res = await fetch(`${base}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  const events = text
    .split("\n\n")
    .map(parseBlock)
    .filter(Boolean);
  return { status: res.status, contentType: res.headers.get("content-type"), events };
}

const TERMINAL = new Set(["complete", "aborted", "error"]);

// Streams a run and stops at the first terminal event, so a test can never hang
// on a socket the server already finished describing.
export async function* sseEvents(base, route, body) {
  const res = await fetch(`${base}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      let cut = buffer.indexOf("\n\n");
      while (cut >= 0) {
        const parsed = parseBlock(buffer.slice(0, cut));
        buffer = buffer.slice(cut + 2);
        cut = buffer.indexOf("\n\n");
        if (parsed) {
          yield parsed;
          if (TERMINAL.has(parsed.event)) return;
        }
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

// Drives sseEvents to completion and returns the ordered event names.
export async function collectSse(base, route, body) {
  const events = [];
  for await (const ev of sseEvents(base, route, body)) events.push(ev);
  return events;
}

export { TERMINAL };

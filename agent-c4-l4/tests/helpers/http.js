// tests/helpers/http.js — fetch wrappers. sseEvents yields events as they arrive,
// which is the only way a test can click an approval card while the run that
// raised it is still open.
import { sleep } from "./workspace.js";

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

const TERMINAL = new Set(["complete", "aborted", "error"]);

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

// Drives a stream, answering every approval_required card with `decide`, and
// returns the full ordered event list.
export async function runStream(base, route, body, decide = () => ({ approved: true })) {
  const events = [];
  for await (const ev of sseEvents(base, route, body)) {
    events.push(ev);
    if (ev.event === "approval_required") {
      await postJson(base, "/api/approve", { approvalId: ev.data.approvalId, ...decide(ev.data) });
      // Give the server a tick to resume; the decision is delivered over a
      // separate socket, exactly as in the browser.
      await sleep(20);
    }
    if (TERMINAL.has(ev.event)) break;
  }
  return events;
}

// tests/helpers/stub_llm.js
// An OpenAI-compatible /chat/completions stand-in that runs on 127.0.0.1, so the sample's
// client is exercised against a real socket instead of a mocked fetch. Replies come from a
// scripted queue (or a function of the request body, which then repeats); every request is
// recorded so a test can assert exactly what a real provider would have received.
import http from "node:http";

export async function startStubLLM() {
  let queue = [];
  let repeat = null;
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    let body = {};
    try {
      body = JSON.parse(raw || "{}");
    } catch {
      body = { __unparsable: raw };
    }
    requests.push({ url: req.url, method: req.method, body, headers: req.headers, raw });

    const next = queue.length ? queue.shift() : repeat;
    const resolved = typeof next === "function" ? await next(body) : next;
    // {__status} answers with an error status so callers can assert how an outage
    // propagates; {__raw} answers 200 with an arbitrary body so a malformed success
    // payload (the thing a real provider does return) can be tested too.
    if (resolved && resolved.__status) {
      res.writeHead(resolved.__status, { "Content-Type": "text/plain" });
      return res.end(String(resolved.__body ?? "provider down"));
    }
    if (resolved && resolved.__raw !== undefined) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(typeof resolved.__raw === "string" ? resolved.__raw : JSON.stringify(resolved.__raw));
    }
    const message = resolved ?? { role: "assistant", content: "stub exhausted" };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message, finish_reason: "stop" }] }));
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () =>
      resolve({
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        requests,
        setScript(list) {
          if (typeof list === "function") {
            repeat = list;
            queue = [];
          } else {
            repeat = null;
            queue = list ? [...list] : [];
          }
        },
        reset() {
          requests.length = 0;
        },
        close: () =>
          new Promise((r) => {
            server.closeAllConnections?.();
            server.close(r);
          }),
      })
    );
  });
}

export const chat = (content) => ({ role: "assistant", content });

// An assistant message that asks for one tool call, shaped the way the OpenAI-compatible
// providers answer when a tool is due.
export function toolCallMessage(name, args, id = `call_${name}`) {
  return {
    role: "assistant",
    content: null,
    tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }],
  };
}

export function toolCallsMessage(calls) {
  return {
    role: "assistant",
    content: null,
    tool_calls: calls.map(([name, args], i) => ({
      id: `call_${name}${i}`,
      type: "function",
      function: { name, arguments: JSON.stringify(args) },
    })),
  };
}

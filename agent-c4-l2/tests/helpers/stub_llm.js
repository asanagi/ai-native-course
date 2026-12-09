// tests/helpers/stub_llm.js
// OpenAI-compatible /chat/completions stand-in: zero network, zero LLM
// randomness. Scripts are a queue of assistant messages, or functions of the
// request body. A function may be async, which is how the cancellation tests
// hold a request open long enough to abort it. Passing a bare function instead
// of an array never runs dry, which is how the step-budget tests loop.
import http from "node:http";

export async function startStubLLM() {
  let queue = [];
  let repeat = null;
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    requests.push({ url: req.url, body, auth: req.headers.authorization });

    if (req.url === "/embeddings") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(
        JSON.stringify({ data: (body.input || []).map(() => ({ embedding: [0, 0, 0] })) })
      );
    }

    const next = queue.length ? queue.shift() : repeat;
    const resolved = typeof next === "function" ? await next(body) : next;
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
            queue = [...list];
          }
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

export function toolCallMessage(name, args, id = randomId(name)) {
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
      id: randomId(`${name}${i}`),
      type: "function",
      function: { name, arguments: JSON.stringify(args) },
    })),
  };
}

export function randomId(prefix) {
  return `call_${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

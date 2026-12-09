// tests/helpers/stub_llm.js
// OpenAI-compatible /chat/completions stand-in so the agent loop and the
// server can be tested with zero network and zero LLM randomness.
// Responses are scripted as a queue; each entry is either an assistant
// message object or a (reqBody) => message function. Every request is
// recorded so tests can assert exactly what the real provider would see.
import http from "node:http";

export async function startStubLLM() {
  let queue = [];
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

    const next = queue.shift();
    const message =
      typeof next === "function" ? next(body) : next ?? { role: "assistant", content: "stub exhausted" };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message, finish_reason: "stop" }] }));
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () =>
      resolve({
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        requests,
        setScript(list) {
          queue = [...list];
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

// Assistant message that carries a single tool call.
export function toolCallMessage(name, args, id = randomId(name)) {
  return {
    role: "assistant",
    content: null,
    tool_calls: [
      { id, type: "function", function: { name, arguments: JSON.stringify(args) } },
    ],
  };
}

export function randomId(prefix) {
  return `call_${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

// tests/helpers/stub_llm.js
// OpenAI-compatible /chat/completions stand-in: a scripted queue of assistant
// messages, or an (reqBody) => message function (async allowed); a bare function
// repeats forever. Every request is recorded so a test can assert exactly what the
// real provider would have received.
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

    const next = queue.length ? queue.shift() : repeat;
    const resolved = typeof next === "function" ? await next(body) : next;
    // A scripted { __status } entry makes the provider fail, so callers can assert
    // how an outage propagates instead of only testing the happy path.
    if (resolved && resolved.__status) {
      res.writeHead(resolved.__status, { "Content-Type": "text/plain" });
      return res.end(String(resolved.__body ?? "provider down"));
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

// src/compaction.js asks for a summary with callLLM([system, transcript]) and no
// tool list, so the absence of `tools` plus the compress-instruction header is what
// separates a summarization call from an agent call. llm.js omits the key entirely
// when the tool array is empty, which is what this relies on.
export const SUMMARIZER_HEAD = "Compress the conversation transcript below";

export function isSummaryRequest(body) {
  return (
    !body.tools && String(body.messages?.[0]?.content || "").startsWith(SUMMARIZER_HEAD)
  );
}

// One script for a whole CLI session: agent turns pop `chatReplies` in order, every
// summarization call pops `summaryReplies` (repeating the last one once drained), and
// both request families are captured separately for turn-order assertions.
export function llmRouter({ chatReplies = [], summaryReplies = [] }) {
  const seen = { chat: [], summary: [] };
  const take = (list, n) =>
    n <= list.length ? list[n - 1] : (list.at(-1) ?? { role: "assistant", content: "(unscripted)" });
  const script = (body) => {
    if (isSummaryRequest(body)) {
      seen.summary.push(body);
      return take(summaryReplies, seen.summary.length);
    }
    seen.chat.push(body);
    return take(chatReplies, seen.chat.length);
  };
  script.seen = seen;
  return script;
}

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

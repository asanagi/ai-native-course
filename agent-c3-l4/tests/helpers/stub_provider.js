// tests/helpers/stub_provider.js
// One local HTTP server standing in for the OpenAI-compatible provider on both
// endpoints the lesson touches: /chat/completions (scripted assistant turns) and
// /embeddings (deterministic vectors). Determinism is the point — a real embedding
// model cannot be asserted against, so identical chunk text must always produce
// identical floats here, and every request body is recorded for inspection.
import http from "node:http";

// Content-seeded pseudo-random vector: same text -> same floats, every run.
export function hashVector(text, dims) {
  const s = String(text ?? "");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  let seed = (h || 987654321) >>> 0;
  const out = new Array(dims);
  for (let i = 0; i < dims; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    out[i] = ((seed % 2001) - 1000) / 1000;
  }
  return out;
}

// Bag-of-words vector over a fixed vocabulary: makes cosine ranking assertable
// by meaning instead of by hash noise (used by the 3.3 scoring suites).
export function bagVector(text, vocab) {
  const lower = String(text ?? "").toLowerCase();
  return vocab.map((term) => {
    let count = 0;
    let at = lower.indexOf(term);
    while (at !== -1) {
      count += 1;
      at = lower.indexOf(term, at + term.length);
    }
    return count;
  });
}

export async function startStubProvider({
  dims = 8,
  vocab = null,
  scramble = false,
  embedDelayMs = 0,
} = {}) {
  let chatQueue = [];
  let chatRepeat = null;
  let embedFailure = null; // { status, body }
  let embedOverride = null; // (texts) => vectors | { __status, __body }
  let scrambledNext = false; // answer one call with out-of-order indices
  const chats = [];
  const embeds = [];

  const vectorFor = (text) => (vocab ? bagVector(text, vocab) : hashVector(text, dims));

  const server = http.createServer(async (req, res) => {
    try {
      await route(req, res);
    } catch (err) {
      // A malformed stub interaction must answer 500 rather than crash the runner
      // with an unhandled rejection.
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end(`stub error: ${err.message}`);
    }
  });

  const route = async (req, res) => {
    const raw = await new Promise((resolve) => {
      const parts = [];
      req.on("data", (c) => parts.push(c));
      req.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
    });
    const body = JSON.parse(raw || "{}");

    if (req.url.endsWith("/embeddings")) {
      embeds.push({ url: req.url, body, auth: req.headers.authorization });
      if (embedFailure) {
        res.writeHead(embedFailure.status, { "Content-Type": "text/plain" });
        return res.end(String(embedFailure.body));
      }
      const texts = Array.isArray(body.input) ? body.input : [body.input];
      const custom = typeof embedOverride === "function" ? await embedOverride(texts) : null;
      if (custom && custom.__status) {
        res.writeHead(custom.__status, { "Content-Type": "text/plain" });
        return res.end(String(custom.__body ?? "embed down"));
      }
      const vectors = custom || texts.map(vectorFor);
      const data = vectors.map((embedding, index) => ({ index, embedding }));
      if (scramble || scrambledNext) {
        data.reverse();
        scrambledNext = false;
      }
      if (embedDelayMs) await new Promise((r) => setTimeout(r, embedDelayMs));
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ object: "list", model: body.model, data }));
    }

    chats.push({ url: req.url, body, auth: req.headers.authorization });
    const next = chatQueue.length ? chatQueue.shift() : chatRepeat;
    const resolved = typeof next === "function" ? await next(body) : next;
    if (resolved && resolved.__status) {
      res.writeHead(resolved.__status, { "Content-Type": "text/plain" });
      return res.end(String(resolved.__body ?? "provider down"));
    }
    const message = resolved ?? { role: "assistant", content: "stub exhausted" };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message, finish_reason: "stop" }] }));
  };

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () =>
      resolve({
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        chats,
        embeds,
        setChat(list) {
          if (typeof list === "function") {
            chatRepeat = list;
            chatQueue = [];
          } else {
            chatRepeat = null;
            chatQueue = [...list];
          }
        },
        setEmbed(fn) {
          embedOverride = fn;
        },
        failNextEmbed(status = 503, body = "embed quota exceeded") {
          embedFailure = { status, body };
          return () => {
            embedFailure = null;
          };
        },
        // embedTexts() sorts by `index`, so an out-of-order answer must not
        // misalign chunks and vectors.
        scrambleNextEmbedding() {
          scrambledNext = true;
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

export function toolCallMessage(name, args, id = `call_${name}`) {
  return {
    role: "assistant",
    content: null,
    tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }],
  };
}

export function textMessage(content) {
  return { role: "assistant", content };
}

// tests/3_embed_client.test.js  (Layer 2 — lesson 3.2 delta: src/llm.js embedTexts)
// callLLM() is byte-identical to lesson 3.1 and is covered there; this file only
// exercises the new /embeddings client added in 3.2.
import test from "node:test";
import assert from "node:assert/strict";
import { startStubProvider, hashVector } from "./helpers/stub_provider.js";

const stub = await startStubProvider({ dims: 5 });

process.env.LLM_BASE_URL = stub.baseUrl;
process.env.LLM_API_KEY = "sk-test-123";
process.env.LLM_MODEL = "stub-chat";
process.env.EMBEDDING_MODEL = "stub-embed-9";
const { embedTexts, EMBEDDING_MODEL } = await import("../src/llm.js");

test.after(async () => {
  await stub.close();
});

test("EMBEDDING_MODEL is exported for the index provenance field", () => {
  assert.equal(EMBEDDING_MODEL, "stub-embed-9");
});

test("an empty batch short-circuits before any HTTP call", async () => {
  const before = stub.embeds.length;
  assert.deepEqual(await embedTexts([]), []);
  assert.equal(stub.embeds.length, before);
});

test("the request targets /embeddings with the documented body and bearer token", async () => {
  await embedTexts(["refund policy"]);
  const call = stub.embeds.at(-1);
  assert.equal(call.url, "/embeddings");
  assert.deepEqual(call.body, { model: "stub-embed-9", input: ["refund policy"] });
  assert.equal(call.auth, "Bearer sk-test-123");
});

test("only the numeric vectors come back, in input order", async () => {
  const texts = ["alpha refund", "beta uptime", "gamma onboarding"];
  const vectors = await embedTexts(texts);
  assert.equal(vectors.length, 3);
  vectors.forEach((v, i) => {
    assert.equal(v.length, 5);
    assert.deepEqual(v, hashVector(texts[i], 5));
  });
});

test("vectors are pure numbers so JSON round-trips them losslessly", async () => {
  const [vector] = await embedTexts(["numeric check"]);
  assert.ok(vector.every((n) => typeof n === "number" && Number.isFinite(n)));
  assert.deepEqual(JSON.parse(JSON.stringify(vector)), vector);
});

test("a provider answer out of index order is re-sorted to match the input", async () => {
  stub.scrambleNextEmbedding();
  const texts = ["one", "two", "three", "four"];
  const vectors = await embedTexts(texts);
  assert.deepEqual(vectors, texts.map((t) => hashVector(t, 5)));
});

test("distinct text produces a distinct vector, identical text does not", async () => {
  const [a, b, c] = await embedTexts(["refund clause", "uptime clause", "refund clause"]);
  assert.deepEqual(a, c);
  assert.notDeepEqual(a, b);
});

test("a failed embedding call reports status and provider body", async () => {
  const disarm = stub.failNextEmbed(429, "rate limited, retry later");
  await assert.rejects(() => embedTexts(["anything"]), (err) => {
    assert.equal(err.constructor.name, "Error");
    assert.equal(err.message, "Embed HTTP 429: rate limited, retry later");
    return true;
  });
  disarm();
});

test("the outage message is namespaced apart from the chat path's HTTP error", async () => {
  const disarm = stub.failNextEmbed(500, "boom");
  await assert.rejects(
    () => embedTexts(["x"]),
    (err) => err.message === "Embed HTTP 500: boom"
  );
  disarm();
  // callLLM() throws "HTTP 500: boom" without the Embed prefix, so the two
  // failure modes stay distinguishable in logs.
  stub.setChat([{ __status: 500, __body: "boom" }]);
  const { callLLM } = await import("../src/llm.js");
  await assert.rejects(
    () => callLLM([{ role: "user", content: "hi" }]),
    (err) => err.message === "HTTP 500: boom"
  );
});

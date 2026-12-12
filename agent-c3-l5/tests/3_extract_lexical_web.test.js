// tests/3_extract_lexical_web.test.js  (Layer 3 — lesson 3.5 delta: lexical & web cards)
// The search_files and fetch_url branches of extractSources() parse plain tool
// strings, so the seeded-session route gives exact control over every byte the
// parser sees, including the malformed outputs a real model can produce.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { startStudio, toolStep } from "./helpers/studio.js";
import { startStubProvider } from "./helpers/stub_provider.js";

let stub;
let studio;
let seq = 0;
let callSeq = 0;

before(async () => {
  stub = await startStubProvider({ dims: 3 });
  studio = await startStudio({ llmBaseUrl: stub.baseUrl });
});

after(async () => {
  await studio?.stop();
  await stub?.close();
});

async function sourcesOf(steps) {
  const id = `w${++seq}`;
  await studio.seedSession({
    id,
    messages: [
      { role: "system", content: "sys" },
      { role: "user", content: "question" },
      ...steps,
      { role: "assistant", content: "done" },
    ],
  });
  const res = await studio.get(`/api/sessions/${id}`);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return res.json.session.sources;
}

const lex = (output) =>
  toolStep(`l${++callSeq}`, "search_files", { query: "CLAUSE-REF-30" }, output);
const web = (output) => toolStep(`f${++callSeq}`, "fetch_url", { url: "https://example.com" }, output);

test("a lexical hit becomes a lines card keyed on the matched file", async () => {
  const sources = await sourcesOf([lex('docs/billing-policy.md:3:  refund follows CLAUSE-REF-30')]);
  assert.deepEqual(sources, [
    {
      id: "docs/billing-policy.md",
      source: "docs/billing-policy.md",
      kind: "lexical",
      range: "lines",
      score: null,
      snippet: "docs/billing-policy.md:3:  refund follows CLAUSE-REF-30",
    },
  ]);
});

test("the snippet keeps every matching line of the tool output", async () => {
  const out = "docs/a.md:3: one\ndocs/a.md:11: two\ndocs/b.md:5: three";
  const sources = await sourcesOf([lex(out)]);
  assert.equal(sources.length, 1, "only the first line decides the card id");
  assert.equal(sources[0].snippet, out);
});

test("PIN: matches across two files still produce a single card for the first one", async () => {
  const sources = await sourcesOf([lex("docs/a.md:1: hit\ndocs/b.md:2: hit too")]);
  assert.deepEqual(sources.map((s) => s.source), ["docs/a.md"]);
});

test("a no-match answer files no card", async () => {
  const sources = await sourcesOf([lex('(no matches for "CLAUSE-REF-30")')]);
  assert.deepEqual(sources, []);
});

test("an empty or missing tool output never reaches the parser", async () => {
  assert.deepEqual(await sourcesOf([lex("")]), []);
});

test("PIN: the guard only rejects a leading parenthesis, so a colon-less line still cards", async () => {
  // A line without a colon becomes its own id - the parser never checks that the
  // first segment looks like a path.
  const odd = await sourcesOf([lex("readme without colon")]);
  assert.equal(odd[0].id, "readme without colon");
  assert.equal(odd[0].kind, "lexical");
});

test("PIN: the id is split on the first colon, so a drive-letter path collapses", async () => {
  const sources = await sourcesOf([lex("C:\\docs\\billing.md:3: clause")]);
  assert.equal(sources[0].id, "C");
  assert.equal(sources[0].source, "C");
});

test("a lexical snippet is capped at 600 characters", async () => {
  const sources = await sourcesOf([lex(`docs/a.md:1:${"m".repeat(900)}`)]);
  assert.equal(sources[0].snippet.length, 600);
});

test("the same file retrieved twice stays one card with the newest output", async () => {
  const sources = await sourcesOf([
    lex("docs/a.md:1: first wording"),
    lex("docs/a.md:9: second wording"),
  ]);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].snippet, "docs/a.md:9: second wording");
});

test("a fetched page becomes a live web card with its body as snippet", async () => {
  const sources = await sourcesOf([web("[Source: https://example.com/]\nExample Domain\n\nIllustrative examples.")]);
  assert.deepEqual(sources, [
    {
      id: "https://example.com/",
      source: "https://example.com/",
      kind: "web",
      range: "live",
      score: null,
      snippet: "Example Domain\n\nIllustrative examples.",
    },
  ]);
});

test("the web body is trimmed before it is stored as the preview", async () => {
  const sources = await sourcesOf([web("[Source: https://example.com/]   \n\n  padded body  \n\n  ")]);
  assert.equal(sources[0].snippet, "padded body");
});

test("a web snippet is capped at 600 characters too", async () => {
  const sources = await sourcesOf([web(`[Source: https://example.com/]\n${"b".repeat(900)}`)]);
  assert.equal(sources[0].snippet, "b".repeat(600));
});

test("two different urls produce two cards", async () => {
  const sources = await sourcesOf([
    web("[Source: https://a.example/]body a"),
    web("[Source: https://b.example/]body b"),
  ]);
  assert.deepEqual(sources.map((s) => s.id), ["https://a.example/", "https://b.example/"]);
});

test("a blocked or failed fetch is not a source", async () => {
  assert.deepEqual(
    await sourcesOf([web("Tool Error (fetch_url): Blocked local or private host: 127.0.0.1")]),
    []
  );
  assert.deepEqual(await sourcesOf([web("")]), []);
});

test("PIN: the url ends at the first closing bracket, so brackets in the url corrupt the card", async () => {
  const sources = await sourcesOf([web("[Source: https://example.com/a]b]\nleftover body")]);
  assert.equal(sources[0].id, "https://example.com/a");
  // slice(endBracket + 2) skips "]" plus one more character, which is the newline
  // in well-formed output but a body character here.
  assert.equal(sources[0].snippet, "]\nleftover body");
});

test("PIN: an unterminated citation header yields a nonsense id rather than no card", async () => {
  const sources = await sourcesOf([web("[Source: https://x")]);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].id, "https://");
  assert.equal(sources[0].snippet, "Source: https://x");
});

test("lexical, web and file cards keep step order in the drawer payload", async () => {
  const sources = await sourcesOf([
    web("[Source: https://example.com/]web body"),
    lex("docs/a.md:1: lexical body"),
    toolStep("r9", "read_file", { path: "docs/b.md" }, "file body"),
  ]);
  assert.deepEqual(sources.map((s) => s.kind), ["web", "lexical", "file"]);
});

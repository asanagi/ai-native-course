// tests/1_chunking.test.js  (Layer 1 — lesson 3.2 delta: src/rag.js chunkText)
// Every assertion here is derived from the shipped algorithm, not from the lesson
// prose; the prose numbers are pinned separately in 5_transcript_golden.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chunkText } from "../src/rag.js";
import { PKG_ROOT } from "./helpers/workspace.js";

test("a document under the chunk budget stays a single chunk", () => {
  const chunks = chunkText("alpha\nbeta\ngamma");
  assert.deepEqual(chunks, [{ startLine: 1, endLine: 3, text: "alpha\nbeta\ngamma" }]);
});

test("an empty document yields no chunks", () => {
  assert.deepEqual(chunkText(""), []);
});

test("a whitespace-only tail is dropped instead of indexed", () => {
  const chunks = chunkText("aaaa\nbbbb\n   ", { chunkSize: 9, overlap: 0 });
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].text, "aaaa\nbbbb");
});

test("PIN: the default budget is 480 characters, measured against a shipped doc", async () => {
  const text = await fs.readFile(path.join(PKG_ROOT, "docs", "billing-policy.md"), "utf8");
  const chunks = chunkText(text);
  assert.ok(chunks.every((c) => c.text.length <= 480), "no chunk exceeds 480 chars");
  assert.ok(
    chunks.some((c) => c.text.length > 400),
    "chunks fill the 480-char budget rather than stopping at some smaller size"
  );
});

test("a single line longer than the budget is never snapped in half", () => {
  const text = `${"x".repeat(600)}\nyy`;
  const chunks = chunkText(text);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].text, "x".repeat(600));
  assert.deepEqual([chunks[0].startLine, chunks[0].endLine], [1, 1]);
  assert.deepEqual([chunks[1].startLine, chunks[1].endLine], [2, 2]);
  assert.equal(chunks[1].text, "yy");
});

test("splitting with zero overlap drops the boundary line from the next chunk", () => {
  const chunks = chunkText("aaaa\nbbbb\ncccc", { chunkSize: 9, overlap: 0 });
  assert.deepEqual(chunks, [
    { startLine: 1, endLine: 2, text: "aaaa\nbbbb" },
    { startLine: 3, endLine: 3, text: "cccc" },
  ]);
});

test("overlap repeats the trailing line and rolls startLine backwards", () => {
  const chunks = chunkText("aaaa\nbbbb\ncccc", { chunkSize: 9, overlap: 4 });
  assert.deepEqual(chunks, [
    { startLine: 1, endLine: 2, text: "aaaa\nbbbb" },
    { startLine: 2, endLine: 3, text: "bbbb\ncccc" },
  ]);
});

test("an overlap window that starts mid-word discards the partial word entirely", () => {
  // buf = "0123456789\nabcdefghij"; the last 5 chars are "fghij", which begins
  // inside a word, so the whole fragment is thrown away rather than indexed as
  // a broken token.
  const chunks = chunkText("0123456789\nabcdefghij\nnext", { chunkSize: 21, overlap: 5 });
  assert.deepEqual(chunks, [
    { startLine: 1, endLine: 2, text: "0123456789\nabcdefghij" },
    { startLine: 3, endLine: 3, text: "next" },
  ]);
});

test("PIN: an overlap larger than chunkSize still terminates, but the next chunk grows", () => {
  const chunks = chunkText("aaaa\nbbbb\ncccc", { chunkSize: 9, overlap: 500 });
  assert.equal(chunks.length, 2);
  assert.equal(chunks[1].text, "aaaa\nbbbb\ncccc");
  assert.deepEqual([chunks[1].startLine, chunks[1].endLine], [1, 3]);
});

test("CRLF sources are split on \\r?\\n and rejoined with LF", () => {
  const chunks = chunkText("alpha\r\nbeta\r\ngamma");
  assert.deepEqual(chunks, [{ startLine: 1, endLine: 3, text: "alpha\nbeta\ngamma" }]);
});

test("chunk lines keep their original indentation and punctuation", () => {
  const src = "  - indented point\n\t- tab point\n**bold** marker";
  const chunks = chunkText(src);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].text, src);
});

test("endLine is inclusive and points at the line before the overflow", () => {
  // Adding "cccc" (index 2) overflows, so the emitted chunk ends at line 2.
  const chunks = chunkText("aaaa\nbbbb\ncccc", { chunkSize: 9, overlap: 0 });
  assert.equal(chunks[0].endLine, 2);
  assert.equal(chunks[0].text.split("\n").length, chunks[0].endLine - chunks[0].startLine + 1);
});

test("every source line lands in at least one chunk (no silent gaps)", async () => {
  const text = await fs.readFile(path.join(PKG_ROOT, "docs", "sla-terms.md"), "utf8");
  const lines = text.split(/\r?\n/);
  const chunks = chunkText(text);
  const indexed = new Set(chunks.flatMap((c) => c.text.split("\n").map((l) => l.trim())));
  const missing = lines.filter((l) => l.trim() && !indexed.has(l.trim()));
  assert.deepEqual(missing, [], `lines dropped by chunking: ${JSON.stringify(missing)}`);
});

test("consecutive default chunks overlap on at least one line number", async () => {
  const text = await fs.readFile(path.join(PKG_ROOT, "docs", "plans.md"), "utf8");
  const chunks = chunkText(text);
  assert.ok(chunks.length > 1);
  for (let i = 1; i < chunks.length; i++) {
    assert.ok(
      chunks[i].startLine <= chunks[i - 1].endLine,
      `chunk ${i + 1} starts at line ${chunks[i].startLine}, after the previous chunk ended at ${chunks[i - 1].endLine}`
    );
  }
});

test("PIN: the overlap window is character-based, so a chunk can open mid-line", async () => {
  // Measured on the shipped policy: the 80-character window lands inside line 7,
  // so startLine 7 is the line the fragment came from, not a clean line start.
  const text = await fs.readFile(path.join(PKG_ROOT, "docs", "billing-policy.md"), "utf8");
  const [, second] = chunkText(text);
  assert.equal(second.startLine, 7);
  assert.equal(second.text.split("\n")[0], "Manager countersignature before refund settlement.");
  assert.ok(!second.text.startsWith("- **Exclusions:**"));
});

test("overlapping chunks never run backwards past line 1", async () => {
  const text = await fs.readFile(path.join(PKG_ROOT, "docs", "onboarding-guide.md"), "utf8");
  for (const c of chunkText(text)) {
    assert.ok(c.startLine >= 1);
    assert.ok(c.endLine >= c.startLine, `chunk ${c.startLine}-${c.endLine} is inverted`);
  }
});

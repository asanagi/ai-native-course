// tests/1_diff.test.js — Layer 1: lesson 4.3 diff previews.
// src/diff.js is brand new in this lesson and is pure string work, so it needs no
// workspace and no provider. The preview is what a human reads before approving,
// so its shape and its never-throw guarantee are the contract.
import test from "node:test";
import assert from "node:assert/strict";
import { buildDiffPreview } from "../src/diff.js";

test("write_file previews a header with the true line count plus additions", () => {
  // Agent tool arguments always arrive as a JSON string, never an object.
  const args = JSON.stringify({ path: "notes/x.md", content: "# Title\nline a\nline b" });
  const out = buildDiffPreview("write_file", args);
  assert.match(out, /^\+\+\+ Write: notes\/x\.md \(3 lines\)$/m);
  assert.equal(out.split("\n")[0], "+++ Write: notes/x.md (3 lines)");
  assert.ok(out.includes("\n+ # Title\n"), "every content line must carry a + prefix");
  assert.ok(out.endsWith("+ line b"));
});

test("a long write caps the visible preview but still reports the real size", () => {
  const content = Array.from({ length: 55 }, (_, i) => `line ${i + 1}`).join("\n");
  const out = buildDiffPreview("write_file", JSON.stringify({ path: "big.md", content }));
  assert.match(out, /\(55 lines\)/, "the header must count all lines, not just shown ones");
  const shown = out.split("\n").filter((l) => l.startsWith("+ line "));
  assert.equal(shown.length, 40, "the terminal preview must stay bounded");
  assert.equal(shown.at(-1), "+ line 40");
});

test("patch_file shows removals above additions under a patch header", () => {
  const out = buildDiffPreview("patch_file", JSON.stringify({ path: "config.json", oldText: "dark", newText: "light" }));
  assert.equal(out.split("\n")[0], "--- Patch: config.json");
  const minus = out.indexOf("- dark");
  const plus = out.indexOf("+ light");
  assert.ok(minus > 0 && plus > minus, "the old text must read as removed before the new text");
});

test("multi-line patches keep exactly one prefix per line", () => {
  const out = buildDiffPreview(
    "patch_file",
    JSON.stringify({ path: "a.md", oldText: "one\ntwo", newText: "uno\ndos" })
  );
  assert.ok(out.includes("\n- one\n- two\n"), "each removed line is its own row");
  assert.ok(out.includes("\n+ uno\n+ dos"), "each added line is its own row");
});

test("malformed model JSON falls back to a content preview instead of throwing", () => {
  const raw = '{"path": "broken.md", content: not even json';
  const out = buildDiffPreview("write_file", raw);
  assert.match(out, /^\+\+\+ Write: /);
  assert.ok(out.includes("+ "), "the unparsable payload is still shown for review");
});

test("any other tool gets a pretty argument dump rather than nothing", () => {
  const out = buildDiffPreview("search_files", JSON.stringify({ query: "sla", maxResults: 5 }));
  assert.equal(out.split("\n")[0], "Tool: search_files");
  assert.match(out, /"query": "sla"/);
  assert.match(out, /"maxResults": 5/);
});

test("an empty argument set never crashes the gate", () => {
  for (const name of ["write_file", "patch_file", "unknown_tool"]) {
    const out = buildDiffPreview(name, "{}");
    assert.equal(typeof out, "string");
    assert.ok(out.length > 0, `${name} must still produce something to review`);
  }
});

// tests/4_transcript_golden.test.js — the lesson 3.1 CLI transcript, reproduced.
// lesson_page.md §4 puts concrete [Result] lines on screen and then claims
// CLAUSE-REF-30 lives at billing-policy.md lines 3-8 while SKU-ENT-99 spans three
// docs. These tests run the shipped tool against the shipped docs/ and fail if the
// page ever drifts from the code — the deterministic equivalent of a live golden.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, PKG_ROOT } from "./helpers/workspace.js";
import { startStubLLM, toolCallMessage } from "./helpers/stub_llm.js";

// Verbatim from agent_class3/lesson3_1/lesson_page.md.
const SHOWN_LINE_1 = "docs/billing-policy.md:3: ## `CLAUSE-REF-30`";
const SHOWN_LINE_2_PREFIX =
  "docs/billing-policy.md:7: - **Exclusions:** Accounts on legacy tier `SKU-ENT-99`";

let ws;
let prevCwd;
let stub;
let executeTool;
let runAgentTurn;

before(async () => {
  prevCwd = process.cwd();
  stub = await startStubLLM();
  ws = await makeWorkspace();
  process.env.LLM_BASE_URL = stub.baseUrl;
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_MODEL = "stub-model";
  process.chdir(ws.root);
  ({ executeTool } = await import("../src/tools.js"));
  ({ runAgentTurn } = await import("../src/agent.js"));
});

after(async () => {
  process.chdir(prevCwd);
  await stub.close();
  await removeWorkspace(ws.root);
});

const search = async (query) =>
  (await executeTool("search_files", JSON.stringify({ query }))).split("\n").filter(Boolean);

const filesOf = (lines) => [...new Set(lines.map((l) => l.replace(/:\d+:.*$/, "")))].sort();

test("transcript line 1 is returned verbatim", async () => {
  assert.ok((await search("CLAUSE-REF-30")).includes(SHOWN_LINE_1), "page drifted from the tool");
});

test("transcript line 2 is a verbatim prefix of a real hit", async () => {
  const line = (await search("SKU-ENT-99")).find((l) => l.startsWith(SHOWN_LINE_2_PREFIX));
  assert.ok(line, `expected a hit starting with:\n${SHOWN_LINE_2_PREFIX}`);
  assert.ok(line.length > SHOWN_LINE_2_PREFIX.length, "the page abridges the tail, not the head");
});

test("SKU-ENT-99 spans exactly the three docs the page names", async () => {
  const lines = await search("SKU-ENT-99");
  assert.deepEqual(filesOf(lines), [
    "docs/billing-policy.md",
    "docs/plans.md",
    "docs/sla-terms.md",
  ]);
  for (const expected of [
    "docs/billing-policy.md:7: ",
    "docs/plans.md:8: ",
    "docs/sla-terms.md:6: ",
  ]) {
    assert.ok(
      lines.some((l) => l.startsWith(expected)),
      `missing ${expected} in:\n${lines.join("\n")}`
    );
  }
});

test("the refund clause really occupies billing-policy.md lines 3-8", async () => {
  const raw = await fs.readFile(path.join(PKG_ROOT, "docs", "billing-policy.md"), "utf8");
  const lines = raw.split(/\r?\n/);
  assert.equal(lines[2], "## `CLAUSE-REF-30`", "the clause heading is on line 3");
  const nextHeading = lines.findIndex((l, i) => i > 2 && l.startsWith("## "));
  assert.equal(nextHeading, 8, "the next clause starts on line 9, so the section is lines 3-8");
  assert.match(lines[4], /30 calendar days/);
  assert.match(lines[4], /prorated reimbursement/, "the page's one-line summary is accurate");
});

test("the whole transcript replays through the agent loop in the printed order", async () => {
  stub.setScript([
    toolCallMessage("search_files", { query: "CLAUSE-REF-30" }, "call_ref30"),
    toolCallMessage("search_files", { query: "SKU-ENT-99" }, "call_ent99"),
    {
      role: "assistant",
      content:
        "`CLAUSE-REF-30` is defined in `docs/billing-policy.md` (lines 3-8). " +
        "`SKU-ENT-99` appears in three docs.",
    },
  ]);
  const events = [];
  const messages = [{ role: "user", content: "Where is CLAUSE-REF-30 defined?" }];
  const reply = await runAgentTurn({
    messages,
    onEvent: (ev) => events.push(ev),
  });

  assert.deepEqual(
    events.filter((e) => e.type.startsWith("tool_")).map((e) => `${e.type}:${e.name}`),
    ["tool_start:search_files", "tool_end:search_files", "tool_start:search_files", "tool_end:search_files"]
  );
  const results = events.filter((e) => e.type === "tool_end").map((e) => e.output);
  assert.ok(results[0].includes(SHOWN_LINE_1), results[0]);
  assert.ok(results[1].includes(SHOWN_LINE_2_PREFIX), results[1]);
  assert.match(reply, /three docs/);
});

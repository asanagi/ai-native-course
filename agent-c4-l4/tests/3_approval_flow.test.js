// tests/3_approval_flow.test.js — Layer 3: lesson 4.4's approval bridge.
// The agent already knew how to ask (4.3); what is new here is the server side:
// pendingApprovals, the card-bearing approval_required event written over the
// still-open SSE socket, /api/approve, and the abort listener that settles an
// unanswered card. Everything below drives a real child server over HTTP.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { sleep } from "./helpers/workspace.js";
import { startStubLLM, toolCallMessage } from "./helpers/stub_llm.js";
import { startFixtureServer } from "./helpers/server.js";
import { postJson, sseEvents, runStream } from "./helpers/http.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FINAL = { role: "assistant", content: "All set." };

let stub;
let srv;
let prevCwd;

before(async () => {
  prevCwd = process.cwd();
  stub = await startStubLLM();
  srv = await startFixtureServer({ llmBaseUrl: stub.baseUrl });
});

after(async () => {
  process.chdir(prevCwd);
  await srv.stop();
  await stub.close();
});

const names = (events) => events.map((e) => e.event);
const cards = (events) => events.filter((e) => e.event === "approval_required");
const cardWithId = (events) => cards(events).filter((e) => e.data?.approvalId);
const toolEnd = (events, name) =>
  events.filter((e) => e.event === "tool_end" && e.data?.name === name).at(-1);
const read = (rel) => fs.readFile(path.join(srv.ws.root, rel), "utf8");
const exists = async (rel) => {
  try {
    await fs.access(path.join(srv.ws.root, rel));
    return true;
  } catch {
    return false;
  }
};

test("an approved card lets the write through and the stream ends in complete", async () => {
  stub.setScript([
    toolCallMessage("write_file", { path: "appr_ok.txt", content: "approved by human\n" }),
    FINAL,
  ]);
  const events = await runStream(srv.base, "/api/chat/stream", {
    sessionId: "ap-ok",
    message: "create appr_ok.txt",
  });

  const [card] = cardWithId(events);
  assert.ok(card, `no approval card was written: ${names(events).join(", ")}`);
  assert.match(card.data.approvalId, UUID, "card id must be a server-minted uuid");
  assert.equal(card.data.name, "write_file");
  assert.match(card.data.preview, /^\+\+\+ Write: appr_ok\.txt \(2 lines\)/);
  assert.match(toolEnd(events, "write_file").data.output, /^Wrote \d+ bytes to appr_ok\.txt$/);
  assert.equal(names(events).at(-1), "complete");
  assert.equal(await read("appr_ok.txt"), "approved by human\n");
});

test("a denied card blocks the write and hands the reason back to the model", async () => {
  stub.setScript([
    toolCallMessage("write_file", { path: "appr_no.txt", content: "nope\n" }),
    FINAL,
  ]);
  const events = await runStream(
    srv.base,
    "/api/chat/stream",
    { sessionId: "ap-no", message: "create appr_no.txt" },
    () => ({ approved: false, feedback: "wrong directory" })
  );

  const end = toolEnd(events, "write_file");
  assert.equal(end.data.output, "[NOT EXECUTED] User rejected: wrong directory");
  assert.equal(await exists("appr_no.txt"), false, "a rejected write must leave no trace");
  assert.equal(names(events).at(-1), "complete", "rejection continues the turn, it does not kill it");

  // The provider must actually see the refusal so it can replan.
  const toolMsg = stub.requests.at(-1).body.messages.filter((m) => m.role === "tool").at(-1);
  assert.match(toolMsg.content, /NOT EXECUTED/);
});

test("a patch card renders a +/- preview and approval applies it", async () => {
  stub.setScript([
    toolCallMessage("patch_file", {
      path: "config.json",
      oldText: '"theme": "dark"',
      newText: '"theme": "light"',
    }),
    FINAL,
  ]);
  const events = await runStream(srv.base, "/api/chat/stream", {
    sessionId: "ap-patch",
    message: "switch the theme to light",
  });

  const [card] = cardWithId(events);
  assert.match(card.data.preview, /^--- Patch: config\.json$/m);
  assert.match(card.data.preview, /^- "theme": "dark"$/m);
  assert.match(card.data.preview, /^\+ "theme": "light"$/m);
  assert.match(toolEnd(events, "patch_file").data.output, /^Patched config\.json successfully\.$/);
  assert.match(await read("config.json"), /"theme": "light"/);
});

test("the agent's id-less approval event and the card are distinguishable", async () => {
  // agent.js emits its own approval_required before the server bridge answers,
  // so the same gate hits the wire twice; public/index.html renders only cards
  // carrying approvalId. Pinned because a client that forgets the filter shows
  // two buttons per write.
  stub.setScript([
    toolCallMessage("write_file", { path: "appr_dup.txt", content: "dup\n" }),
    FINAL,
  ]);
  const events = await runStream(srv.base, "/api/chat/stream", {
    sessionId: "ap-dup",
    message: "create appr_dup.txt",
  });

  const all = cards(events);
  assert.equal(all.length, 2, `expected the agent event plus the card, saw ${all.length}`);
  assert.equal(cardWithId(events).length, 1, "exactly one event may be clickable");
  assert.ok(
    all.findIndex((e) => e.data?.approvalId) > all.findIndex((e) => !e.data?.approvalId),
    "the agent announces the gate before the server opens a card"
  );
  assert.equal(cards(events).filter((e) => e.data?.preview).length, 2, "both carry a preview");
});

test("read-only turns never raise a card", async () => {
  stub.setScript([
    toolCallMessage("read_file", { path: "AGENTS.md" }),
    FINAL,
  ]);
  const events = await runStream(srv.base, "/api/chat/stream", {
    sessionId: "ap-read",
    message: "read AGENTS.md",
  });
  assert.deepEqual(cards(events), []);
  assert.match(toolEnd(events, "read_file").data.output, /Prefer concise answers\./);
  assert.equal(names(events).at(-1), "complete");
});

test("a non-read-only tool without requiresApproval is still gated", async () => {
  // agent.js gates on policy.readOnly, not policy.requiresApproval, so
  // save_memory (requiresApproval: false) pauses just like write_file does.
  stub.setScript([
    toolCallMessage("save_memory", { key: "ap-style", value: "tabs over spaces" }),
    FINAL,
  ]);
  const events = await runStream(
    srv.base,
    "/api/chat/stream",
    { sessionId: "ap-mem", message: "remember my indent style" },
    () => ({ approved: false, feedback: "not now" })
  );
  assert.equal(cardWithId(events).length, 1, "save_memory raises a card too");
  assert.match(cardWithId(events)[0].data.preview, /^Tool: save_memory\n\{/);
  assert.match(toolEnd(events, "save_memory").data.output, /User rejected: not now/);
});

test("an unknown approvalId is rejected", async () => {
  const res = await postJson(srv.base, "/api/approve", {
    approvalId: "00000000-0000-0000-0000-000000000000",
    approved: true,
  });
  assert.equal(res.status, 404);
  assert.equal(res.json.error, "Approval not found or already resolved");
});

test("a card can only be answered once", async () => {
  stub.setScript([
    toolCallMessage("write_file", { path: "appr_once.txt", content: "once\n" }),
    FINAL,
  ]);
  const events = [];
  let doubleResolve;
  for await (const ev of sseEvents(srv.base, "/api/chat/stream", {
    sessionId: "ap-once",
    message: "create appr_once.txt",
  })) {
    events.push(ev);
    if (ev.event === "approval_required" && ev.data.approvalId) {
      const first = await postJson(srv.base, "/api/approve", {
        approvalId: ev.data.approvalId,
        approved: true,
      });
      // Same socket, same id, second click — the registry entry must be gone.
      const second = await postJson(srv.base, "/api/approve", {
        approvalId: ev.data.approvalId,
        approved: false,
      });
      doubleResolve = { first, second, id: ev.data.approvalId };
      await sleep(20);
    }
    if (["complete", "aborted", "error"].includes(ev.event)) break;
  }

  assert.equal(doubleResolve.first.status, 200);
  assert.equal(doubleResolve.second.status, 404, "resolved cards must not accept a second vote");
  assert.equal(await read("appr_once.txt"), "once\n", "the first answer is the binding one");

  // And it stays gone after the turn finished — no pendingApprovals leak.
  const late = await postJson(srv.base, "/api/approve", {
    approvalId: doubleResolve.id,
    approved: true,
  });
  assert.equal(late.status, 404);
});

test("cancelling with an open card settles it as a rejection", async () => {
  stub.setScript([
    toolCallMessage("write_file", { path: "appr_cancel.txt", content: "never\n" }),
    FINAL,
  ]);
  const events = [];
  let openCardId;
  for await (const ev of sseEvents(srv.base, "/api/chat/stream", {
    sessionId: "ap-cancel",
    message: "create appr_cancel.txt",
  })) {
    events.push(ev);
    if (ev.event === "approval_required" && ev.data.approvalId) {
      openCardId = ev.data.approvalId;
      await postJson(srv.base, "/api/chat/cancel", { sessionId: "ap-cancel" });
      await sleep(20);
    }
    if (["complete", "aborted", "error"].includes(ev.event)) break;
  }

  assert.ok(openCardId, "the run never reached the gate");
  assert.match(
    toolEnd(events, "write_file").data.output,
    /\[NOT EXECUTED\] User rejected: Run cancelled/,
    `the open card must be rejected on abort: ${names(events).join(", ")}`
  );
  assert.equal(names(events).at(-1), "aborted");
  assert.equal(await exists("appr_cancel.txt"), false);

  const stray = await postJson(srv.base, "/api/approve", { approvalId: openCardId, approved: true });
  assert.equal(stray.status, 404, "abort must remove the pending entry, not orphan it");
});

test("an approved turn is replayable from the session endpoint", async () => {
  stub.setScript([
    toolCallMessage("write_file", { path: "appr_hist.txt", content: "persisted\n" }),
    FINAL,
  ]);
  await runStream(srv.base, "/api/chat/stream", {
    sessionId: "ap-hist",
    message: "create appr_hist.txt",
  });

  const loaded = await fetch(`${srv.base}/api/sessions/ap-hist`).then((r) => r.json());
  const tools = loaded.session.entries.filter((e) => e.kind === "tool");
  assert.equal(tools.at(-1).name, "write_file");
  assert.match(tools.at(-1).output, /^Wrote \d+ bytes to appr_hist\.txt$/, "the approved output persists");
  assert.equal(loaded.session.entries.at(-1).kind, "assistant");
  assert.equal(await read("appr_hist.txt"), "persisted\n");
});

test("LEGACY /api/chat executes a write with no approval channel at all", async () => {
  // Documented asymmetry of lesson 4.4: the JSON endpoint passes neither
  // onApproval nor signal, so runAgentTurn's gate is skipped entirely. The web
  // studio never calls this route; anything else that does gets an ungated agent.
  stub.setScript([
    toolCallMessage("write_file", { path: "appr_legacy.txt", content: "ungated\n" }),
    FINAL,
  ]);
  const res = await postJson(srv.base, "/api/chat", {
    sessionId: "ap-legacy",
    message: "create appr_legacy.txt",
  });

  assert.equal(res.status, 200);
  assert.deepEqual(
    res.json.steps.map((s) => s.name),
    ["write_file"],
    "the write ran straight through"
  );
  assert.equal(await read("appr_legacy.txt"), "ungated\n", "PIN: /api/chat bypasses HITL");
});

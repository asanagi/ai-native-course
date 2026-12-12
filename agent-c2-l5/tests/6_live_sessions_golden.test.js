// tests/6_live_sessions_golden.test.js — Layer 4: live provider statefulness goldens.
// The only layer in agent-c2-l5 that talks to a real model, so it is OFF by default and the
// rest of the suite stays free of network, cost and LLM randomness. Enable with:
//   $env:LIVE_LLM = "1"; node --test --test-timeout=900000 "tests/6_live_sessions_golden.test.js"
//
// Lesson 2.5 promises that a real conversation leaves real files behind: the model should
// reach for save_memory when asked to remember, for load_skill when asked for an audit, and a
// brand-new session should still know the saved fact because .agent/memory.json rides along in
// the prompt. Expectations are semantic and a majority of LIVE_RUNS must agree, so one unlucky
// completion cannot flip the verdict.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { startStudio } from "./helpers/studio.js";

const LIVE = process.env.LIVE_LLM === "1";
const BASE_URL =
  process.env.LLM_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai";
const API_KEY = process.env.LLM_API_KEY || process.env.GEMINI_API_KEY || "";
const MODEL = process.env.LLM_MODEL || "gemini-3.5-flash-lite";
const RUNS = Math.max(1, Number(process.env.LIVE_RUNS || 2));
const SKIP = LIVE ? false : "set LIVE_LLM=1 (and LLM_API_KEY) to run live studio checks";
const OPTS = { skip: SKIP, timeout: RUNS * 240_000 };

let studio;

before(async () => {
  if (!LIVE) return;
  if (!API_KEY) throw new Error("LIVE_LLM=1 requires LLM_API_KEY or GEMINI_API_KEY");
  studio = await startStudio({ llmBaseUrl: BASE_URL, apiKey: API_KEY, model: MODEL });
});

after(async () => {
  await studio?.stop();
});

async function ask(turn, message) {
  const res = await studio.post("/api/chat", { sessionId: turn, message });
  assert.equal(res.status, 200, `chat failed: ${res.text.slice(0, 300)}`);
  return res.json;
}

async function majority(turn, message, verdict) {
  const need = Math.max(1, Math.ceil(RUNS / 2));
  const notes = [];
  let hits = 0;
  for (let run = 1; run <= RUNS; run++) {
    try {
      const reason = await verdict(await ask(`${turn}-${run}`, message));
      if (reason === true) hits++;
      else notes.push(`run ${run}: ${reason}`);
    } catch (err) {
      notes.push(`run ${run}: ${err.message}`);
    }
  }
  assert.ok(hits >= need, `${hits}/${RUNS} live runs passed (need ${need}) - ${notes.join(" | ")}`);
}

test("a remember request really writes .agent/memory.json", OPTS, async () => {
  await majority("remember", "Remember that the production API port is 9443.", (data) => {
    if (!data.steps.some((s) => s.name === "save_memory")) {
      return `tools used: ${data.steps.map((s) => s.name).join(", ") || "none"}`;
    }
    if (!data.memories.some((m) => String(m.value).includes("9443"))) {
      return `drawer memories: ${JSON.stringify(data.memories)}`;
    }
    return true;
  });
});

test("an audit request loads the shipped playbook instead of improvising", OPTS, async () => {
  await majority("audit", "Run a security audit on src/sessions.js.", (data) => {
    if (!data.steps.some((s) => s.name === "load_skill")) {
      return `tools used: ${data.steps.map((s) => s.name).join(", ") || "none"}`;
    }
    if (!data.loadedSkills.includes("security-audit")) {
      return `loadedSkills: ${JSON.stringify(data.loadedSkills)}`;
    }
    if (!/traversal|secret|inject|hardcod|\.\./i.test(data.reply)) {
      return `the answer ignored the playbook's checks: ${data.reply.slice(0, 160)}`;
    }
    return true;
  });
});

test("a second live session still knows the fact, straight out of the prompt", OPTS, async () => {
  await ask("carrier-1", "Remember that the staging health check port is 8443.");
  await majority("carrier", "Which port does the staging health check use?", (data) => {
    if (!data.reply.includes("8443")) return `reply: ${data.reply.slice(0, 200)}`;
    if (data.memories.length === 0) return "the drawer lost the fact between sessions";
    return true;
  });
});

test("control: a fresh session claims no conversation it never had", OPTS, async () => {
  await majority("control", "In this conversation so far, what have I already asked you to do? One sentence.", (data) => {
    if (/you (just |already|previously)?\s*(asked me to )?(run|did) a security audit|earlier you asked/i.test(data.reply)) {
      return `inherited another session's transcript: ${data.reply.slice(0, 200)}`;
    }
    if (data.steps.some((s) => s.name === "read_file" && /sessions\//.test(s.args))) {
      return `went looking in another session's file: ${data.steps.map((s) => s.name).join(", ")}`;
    }
    return true;
  });
});

test("every live turn leaves a readable session file with a derived title", OPTS, async () => {
  const { sessions } = (await studio.get("/api/sessions")).json;
  const remembered = sessions.filter((s) => /port/i.test(s.title));
  assert.ok(remembered.length >= 2, `sidebar titles: ${sessions.map((s) => s.title).join(" | ")}`);
  for (const row of remembered) {
    const raw = await fs.readFile(studio.ws.sessionFile(row.id), "utf8");
    const parsed = JSON.parse(raw);
    assert.equal(parsed.id, row.id);
    assert.equal(parsed.messages[0].role, "system", "the head is the assembled prompt");
    assert.ok(parsed.messages.some((m) => m.role === "user"), "and the question is in there");
    assert.ok(row.turns >= 1, `${row.id} lists ${row.turns} turn(s)`);
  }
});

// tests/5_live_opt_in.test.js  (Layer 5 — the only test in class 1 that may reach a provider)
// Everything else in tests/ runs against a local stub. This file exists because lesson 1.5's claim is
// about a real model choosing tools, and the only way to check that claim is to ask one. It is
// strictly opt-in: nothing here runs unless you set LIVE_LLM=1 and have a working .env.
//
//   $env:LIVE_LLM = "1"; node --test "tests/5_live_opt_in.test.js"
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, readShipped, PKG_ROOT } from "./helpers/workspace.js";
import { startServer } from "./helpers/serve.js";
import { loadPage, boxes, until } from "./helpers/page.js";

const PAGE_PROMPT = "List the files in src/, read server.js, and summarize how the HTTP bridge works.";
const WAIT_MS = 120000;

// Reads the sample's own .env the way `npm run web` does (--env-file), so a reader's provider config
// is exactly what the child sees.
async function readEnvFile() {
  try {
    const text = await fs.readFile(path.join(PKG_ROOT, ".env"), "utf8");
    const env = {};
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/i);
      if (m && !line.trim().startsWith("#")) env[m[1]] = m[2].trim();
    }
    return env;
  } catch {
    return null;
  }
}

const envFile = process.env.LIVE_LLM === "1" ? await readEnvFile() : null;
const skip =
  process.env.LIVE_LLM !== "1"
    ? "opt-in only: set LIVE_LLM=1 to spend real provider calls"
    : !envFile
      ? "no .env beside the sample (cp .env.example .env and fill it in)"
      : !envFile.LLM_BASE_URL || !envFile.LLM_API_KEY || !envFile.LLM_MODEL
        ? ".env is missing LLM_BASE_URL / LLM_API_KEY / LLM_MODEL"
        : envFile.LLM_API_KEY.includes("your_api_key_here")
          ? ".env still carries the placeholder key"
          : false;

let ws;
let srv;
after(async () => {
  if (srv) await srv.stop();
  if (ws) await removeWorkspace(ws.root);
});

async function boot() {
  if (!srv) {
    ws = await makeWorkspace();
    srv = await startServer({ ws, env: envFile });
  }
  await srv.post("/api/reset");
  return srv;
}

test("LIVE: the studio page loads from a server that is using the real provider", { skip }, async () => {
  const server = await boot();
  const res = await server.get("/");
  assert.equal(res.status, 200);
  assert.equal(res.text, await readShipped("public/index.html"));
  assert.ok(envFile.LLM_BASE_URL.startsWith("http"), envFile.LLM_BASE_URL);
});

test("LIVE: a real model returns { steps, reply } in the shape the page needs", { skip }, async () => {
  const server = await boot();
  const res = await server.get(`/api/chat?message=${encodeURIComponent(PAGE_PROMPT)}`);
  assert.equal(res.status, 200, res.text.slice(0, 400));
  assert.deepEqual(Object.keys(res.json), ["steps", "reply"]);
  assert.equal(typeof res.json.reply, "string");
  assert.ok(res.json.reply.trim().length > 20, res.json.reply);
  for (const step of res.json.steps) {
    assert.deepEqual(Object.keys(step), ["name", "args", "output"]);
    assert.equal(typeof step.args, "string", "args stay the model's raw JSON string");
    assert.doesNotThrow(() => JSON.parse(step.args), step.args);
    assert.ok(step.output.length > 0, step.name);
  }
});

test("LIVE: if the model used tools, it saw this workspace and not the repository", { skip }, async () => {
  const server = await boot();
  const steps = (await server.get(`/api/chat?message=${encodeURIComponent("What files are in src/?")}`)).json.steps;
  const listing = steps.find((s) => s.name === "list_dir");
  if (!listing) return; // a model that answers from memory is still a passing lesson
  assert.ok(listing.output.split("\n").includes("server.js"), listing.output.slice(0, 200));
  assert.equal(listing.output.includes("lesson_page.md"), false, "the fixture, not the course folder");
});

test("LIVE: the shipped page renders the real answer without a hiccup", { skip }, async () => {
  const server = await boot();
  const doc = loadPage(await readShipped("public/index.html"), async (route, init) => {
    const res = await fetch(server.base + route, { method: init && init.method });
    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      async json() {
        return JSON.parse(text);
      },
      async text() {
        return text;
      },
    };
  });
  doc.byId.get("promptInput").value = PAGE_PROMPT;
  await doc.byId.get("chatForm").dispatch("submit", { preventDefault() {} });
  await until(
    () => boxes(doc).some((b) => b.cls === "msg assistant") || boxes(doc).some((b) => b.text.startsWith("Error:")),
    "the live answer or an error card",
    WAIT_MS
  );
  const rendered = boxes(doc);
  assert.equal(rendered[0].cls, "msg user");
  const answer = rendered.at(-1);
  assert.equal(answer.cls, "msg assistant", answer.text);
  assert.ok(answer.text.length > 20, answer.text);
  assert.ok(rendered.every((b) => b.text.length > 0 || b.cls === "msg assistant"), JSON.stringify(rendered.map((b) => b.cls)));
});

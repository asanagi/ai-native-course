// tests/4_vision_golden.test.js — Layer 4: live vision golden checks.
// The only layer that talks to a real multimodal provider, so it is OFF by
// default and the rest of `npm test` stays free of network, cost and LLM
// randomness. Enable with:  LIVE_LLM=1 npm run test:live
//
// Ground truth is the text printed inside the diagram (see the matching
// assets/architecture-diagram.svg source). Expectations are semantic (label
// recall) instead of exact strings, so normal phrasing drift passes while a
// genuine vision failure cannot.
//
// Two workspaces are deliberate. A run agent that cannot see an attachment
// will fall back to inspect_image and read the file off disk (observed live),
// which would make an "attachment works" claim vacuous. So the attachment and
// control cases run against a workspace where the diagram file does NOT exist:
// there, the attached bytes are the only possible source of the labels.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PNG_1X1 } from "./helpers/workspace.js";
import { startFixtureServer } from "./helpers/server.js";
import { postSse } from "./helpers/http.js";

const LIVE = process.env.LIVE_LLM === "1";
const BASE_URL =
  process.env.LLM_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai";
const API_KEY = process.env.LLM_API_KEY || process.env.GEMINI_API_KEY || "";
const MODEL = process.env.LLM_MODEL || "gemini-3.5-flash-lite";
const RUNS = Math.max(1, Number(process.env.LIVE_RUNS || 2));
const SKIP = LIVE ? false : "set LIVE_LLM=1 (and LLM_API_KEY) to run live vision checks";
const TIMEOUT_MS = 300_000;

// Labels printed inside the diagram, left to right.
const TITLE = "Multimodal Vision Flow";
const STAGES = ["Browser Web Studio", "Agent Server", "Vision Bridge", "Multimodal LLM"];
const IMG = "assets/architecture-diagram.png";

const norm = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[\u2014\u2013]/g, "-")
    .replace(/\s+/g, " ")
    .trim();

const recall = (answer) => {
  const a = norm(answer);
  return STAGES.filter((s) => a.includes(norm(s)));
};

// A majority of runs must agree, so one unlucky completion cannot flip the
// verdict while a systematically blind model still fails.
const need = () => Math.max(1, Math.ceil(RUNS / 2));

const dataUrlOf = async (file) =>
  `data:image/png;base64,${(await fs.readFile(file)).toString("base64")}`;

let srvDiagram; // workspace containing the real diagram (disk path)
let srvBlind; // workspace with the diagram deleted (attachment-only path)
let diagramUrl;
let blankUrl;

before(async () => {
  if (!LIVE) return;
  if (!API_KEY) throw new Error("LIVE_LLM=1 requires LLM_API_KEY or GEMINI_API_KEY");
  srvDiagram = await startFixtureServer({ llmBaseUrl: BASE_URL, apiKey: API_KEY, model: MODEL, realDiagram: true });
  srvBlind = await startFixtureServer({ llmBaseUrl: BASE_URL, apiKey: API_KEY, model: MODEL, realDiagram: true });
  await fs.rm(srvBlind.ws.png);
  diagramUrl = await dataUrlOf(srvDiagram.ws.png);
  blankUrl = `data:image/png;base64,${PNG_1X1.toString("base64")}`;
});

after(async () => {
  await srvDiagram?.stop();
  await srvBlind?.stop();
});

// `allowMaxSteps` is for the deliberately confusing control run: an agent that
// cannot see anything may burn every step instead of answering, and the
// max-steps guard surfacing that is a clean outcome, not a broken stream.
async function chat(srv, sessionId, message, images, { allowMaxSteps = false } = {}) {
  const events = await postSse(srv.base, "/api/chat/stream", { sessionId, message, images });
  const names = events.map((e) => e.event);
  const err = events.find((e) => e.event === "error");
  if (err) {
    assert.ok(
      allowMaxSteps && /maxSteps/.test(String(err.data?.error)),
      `stream reported an error (provider likely rejected the payload): ${JSON.stringify(err?.data)}`
    );
    return { events, names, reply: "", truncated: true };
  }
  assert.equal(names.at(-1), "complete", `SSE must end in complete, saw: ${names.join(", ")}`);
  return { events, names, reply: String(events.at(-1).data?.reply || ""), truncated: false };
}

test("live: attached image is understood with no file on disk to fall back on", { skip: SKIP, timeout: TIMEOUT_MS }, async () => {
  const misses = [];
  for (let i = 0; i < RUNS; i++) {
    const { reply } = await chat(
      srvBlind,
      `live-attach-${i}`,
      "Explain the components in this image and point out any visual issues.",
      [diagramUrl]
    );
    const hit = recall(reply);
    if (hit.length < 3) misses.push(`run ${i}: recalled ${JSON.stringify(hit)} from: ${reply.slice(0, 240)}`);
  }
  assert.deepEqual(misses, [], "the attachment alone must convey at least 3 diagram stages");
});

test("live: inspect_image reads the diagram from disk and the tool is really called", { skip: SKIP, timeout: TIMEOUT_MS }, async () => {
  let toolRuns = 0;
  const misses = [];
  for (let i = 0; i < RUNS; i++) {
    const { events, reply } = await chat(
      srvDiagram,
      `live-disk-${i}`,
      `Inspect ${IMG} from disk and summarize the data flow.`
    );
    const tool = events.find((e) => e.event === "tool_start" && e.data?.name === "inspect_image");
    if (tool) {
      toolRuns += 1;
      assert.match(tool.data.args || "", /architecture-diagram\.png/, "tool args must carry the diagram path");
      assert.ok(events.some((e) => e.event === "tool_end"), "tool_end must follow tool_start");
    }
    const hit = recall(reply);
    if (hit.length < 3) misses.push(`run ${i}: recalled ${JSON.stringify(hit)} from: ${reply.slice(0, 240)}`);
  }
  assert.ok(toolRuns >= need(), `inspect_image was invoked in ${toolRuns}/${RUNS} runs; need >= ${need()}`);
  assert.deepEqual(misses, [], "the disk path must convey at least 3 diagram stages");
});

test("live: the exact diagram title is OCR-readable from disk", { skip: SKIP, timeout: TIMEOUT_MS }, async () => {
  const hits = [];
  for (let i = 0; i < RUNS; i++) {
    const { reply } = await chat(
      srvDiagram,
      `live-title-${i}`,
      `Read the title text at the very top of ${IMG}. Answer with the title only.`
    );
    if (norm(reply).includes(norm(TITLE))) hits.push(reply.trim());
  }
  assert.ok(hits.length >= need(), `"${TITLE}" reproduced in ${hits.length}/${RUNS} runs; need >= ${need()}`);
});

test("control: a blank image with no diagram on disk does not yield the labels", { skip: SKIP, timeout: TIMEOUT_MS }, async () => {
  const leaked = [];
  const truncated = [];
  for (let i = 0; i < RUNS; i++) {
    const { reply, truncated: cut } = await chat(
      srvBlind,
      `live-foil-${i}`,
      "Explain the components in this image and point out any visual issues.",
      [blankUrl],
      { allowMaxSteps: true }
    );
    if (cut) truncated.push(i);
    // If the model still names the stages here, it is inventing them, so every
    // golden check above would be void. Giving up without an answer is safe.
    const hit = recall(reply);
    if (hit.length >= 3) leaked.push(`run ${i}: hallucinated ${JSON.stringify(hit)} from: ${reply.slice(0, 240)}`);
  }
  assert.deepEqual(leaked, [], `a blank attachment must not reproduce the diagram's stage labels (runs ${truncated} hit the max-steps guard instead)`);
});

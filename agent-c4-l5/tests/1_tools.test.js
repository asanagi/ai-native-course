// tests/1_tools.test.js — Layer 1: pure tool-layer contract.
// No LLM, no server, no randomness: every expected string below is the exact
// string the lesson video and lesson_page.md show, so this file doubles as the
// doc-to-code alignment guard for the Lesson 4.5 vision feature.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, PNG_1X1 } from "./helpers/workspace.js";

const ORIG_CWD = process.cwd();
const ws = await makeWorkspace();
// tools.js snapshots process.cwd() into WORKSPACE at module load.
process.chdir(ws.root);
const { executeTool, getToolPolicy, IMAGE_MARKER, TOOL_DEFINITIONS } = await import(
  "../src/tools.js"
);

after(async () => {
  process.chdir(ORIG_CWD);
  await removeWorkspace(ws.root);
});

test("IMAGE_MARKER equals the lesson contract string", () => {
  assert.equal(IMAGE_MARKER, "[IMAGE_ATTACHMENT]");
});

test("inspect_image returns `${IMAGE_MARKER} ${rel}\\n${dataUrl}`", async () => {
  const rel = "assets/architecture-diagram.png";
  const out = await executeTool("inspect_image", `{"path":"${rel}"}`);
  const [header, dataUrl, ...rest] = out.split("\n");
  assert.equal(header, `${IMAGE_MARKER} ${rel}`);
  assert.equal(rest.length, 0, "marker line and exactly one data URL line");
  assert.equal(dataUrl, `data:image/png;base64,${PNG_1X1.toString("base64")}`);
});

test("inspect_image refuses non-allowlisted extensions", async () => {
  const out = await executeTool("inspect_image", '{"path":"docs/pricing.md"}');
  assert.equal(
    out,
    "Tool Error (inspect_image): inspect_image only supports .png, .jpg, .jpeg, .webp files."
  );
});

test("inspect_image refuses an empty path", async () => {
  const out = await executeTool("inspect_image", '{"path":"  "}');
  assert.match(out, /Tool Error \(inspect_image\): inspect_image requires a non-empty path\./);
});

test("inspect_image enforces the 4 MB cap and reports both sizes", async () => {
  const big = path.join(ws.root, "assets", "huge.png");
  await fs.writeFile(big, Buffer.alloc(4 * 1024 * 1024 + 1024, 1));
  const out = await executeTool("inspect_image", '{"path":"assets/huge.png"}');
  assert.match(out, /Tool Error \(inspect_image\): Image too large: 4\.2MB exceeds the 4MB cap\./);
});

test("image reads cannot escape the workspace (resolveSafePath)", async () => {
  const out = await executeTool("inspect_image", '{"path":"../../outside/secret.png"}');
  assert.match(out, /Tool Error \(inspect_image\): Access denied: "\.\.\/\.\.\/outside\/secret\.png" escapes workspace\./);
  const viaRead = await executeTool("read_file", '{"path":"../escape.txt"}');
  assert.match(viaRead, /Access denied: "\.\.\/escape\.txt" escapes workspace\./);
});

test("unknown tools fail as typed error strings, never throw", async () => {
  assert.equal(await executeTool("teleport", "{}"), 'Tool Error: Unknown tool "teleport"');
});

test("malformed JSON arguments surface as a Tool Error string, never a crash", async () => {
  // executeTool JSON.parses inside its try block, so broken model output is
  // reported back to the loop instead of throwing past it.
  assert.match(await executeTool("get_local_time", "not-json"), /^Tool Error \(get_local_time\):/);
});

test("tool policies match the lesson: inspect is read-only, writes are gated", () => {
  assert.deepEqual(getToolPolicy("inspect_image"), { readOnly: true, requiresApproval: false });
  assert.equal(getToolPolicy("write_file").requiresApproval, true);
  assert.equal(getToolPolicy("patch_file").requiresApproval, true);
  // Unknown tools fail closed.
  assert.deepEqual(getToolPolicy("mystery"), { readOnly: false, requiresApproval: true });
});

test("inspect_image schema example points at assets/ (video/page alignment)", () => {
  const def = TOOL_DEFINITIONS.find((t) => t.function.name === "inspect_image");
  assert.ok(def, "inspect_image is advertised to the model");
  assert.ok(
    def.function.parameters.properties.path.description.includes("assets/architecture-diagram.png"),
    "tool description must name the folder the diagram actually lives in"
  );
});

test("write_file reports bytes; patch_file demands a unique match", async () => {
  const wrote = await executeTool("write_file", JSON.stringify({ path: "notes.txt", content: "hello" }));
  assert.equal(wrote, "Wrote 5 bytes to notes.txt");
  assert.match(
    await executeTool("patch_file", JSON.stringify({ path: "notes.txt", oldText: "zzz", newText: "x" })),
    /Tool Error \(patch_file\): oldText not found in notes\.txt\./
  );
  await fs.writeFile(path.join(ws.root, "notes.txt"), "aa aa", "utf8");
  assert.match(
    await executeTool("patch_file", JSON.stringify({ path: "notes.txt", oldText: "aa", newText: "b" })),
    /oldText matched 2 times in notes\.txt; provide more context\./
  );
});

// tests/1_tools_unit.test.js  (Layer 1 — src/tools.js against a real filesystem)
// Lesson 1.3's "deterministic hands" live here. Every workspace is a throwaway copy, imported
// fresh so WORKSPACE (= process.cwd() at module load) points at it, and nothing is ever mocked:
// the handlers hit real files.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makeWorkspace, removeWorkspace, readShipped } from "./helpers/workspace.js";

const roots = [];

// One fixture + one fresh module instance, because src/tools.js freezes process.cwd() on load.
async function loadTools(files = {}) {
  const ws = await makeWorkspace(files);
  roots.push(ws.root);
  process.chdir(ws.root);
  const tools = await import(`${pathToFileURL(ws.file("src", "tools.js")).href}?t=${roots.length}`);
  process.chdir(path.dirname(ws.root));
  return { ws, ...tools };
}

after(async () => {
  for (const root of roots) await removeWorkspace(root);
});

test("the shipped tools.js is the page's §1 listing, line for line", async () => {
  // Copied verbatim from agent_class1/lesson1_3/lesson_page.md.
  const listing = `// src/tools.js
import fs from "node:fs/promises";
import path from "node:path";

const WORKSPACE = process.cwd();
const MAX_OUTPUT_CHARS = 8000;

function resolveSafePath(relPath = ".") {
  const target = path.resolve(WORKSPACE, relPath);
  const rel = path.relative(WORKSPACE, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(\`Access denied: "\${relPath}" escapes workspace.\`);
  }
  return target;
}

export const TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "list_dir",
      description: "List files and folders inside a workspace directory.",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read a UTF-8 text file inside the workspace.",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
    },
  },
  {
    type: "function",
    function: {
      name: "get_local_time",
      description: "Return the user's current local ISO timestamp.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
];

const handlers = {
  async list_dir({ path: rel = "." }) {
    const entries = await fs.readdir(resolveSafePath(rel), { withFileTypes: true });
    return entries.map((e) => (e.isDirectory() ? \`\${e.name}/\` : e.name)).join("\\n") || "(empty)";
  },
  async read_file({ path: rel }) {
    const content = await fs.readFile(resolveSafePath(rel), "utf8");
    return content.length > MAX_OUTPUT_CHARS
      ? content.slice(0, MAX_OUTPUT_CHARS) + "\\n...(truncated)"
      : content;
  },
  get_local_time() {
    return new Date().toISOString();
  },
};

export async function executeTool(name, rawArgs) {
  try {
    const fn = handlers[name];
    if (!fn) return \`Tool Error: Unknown tool "\${name}"\`;
    const args = typeof rawArgs === "string" ? JSON.parse(rawArgs || "{}") : (rawArgs ?? {});
    return String(await fn(args));
  } catch (err) {
    return \`Tool Error (\${name}): \${err.message}\`;
  }
}
`;
  assert.equal((await readShipped("src/tools.js")).replace(/\r\n/g, "\n"), listing);
});

test("exactly the three tools the loop advertises, in the page's order", async () => {
  const { TOOL_DEFINITIONS } = await loadTools();
  assert.deepEqual(TOOL_DEFINITIONS.map((t) => t.function.name), ["list_dir", "read_file", "get_local_time"]);
});

test("each definition is a valid OpenAI function contract", async () => {
  const { TOOL_DEFINITIONS } = await loadTools();
  for (const tool of TOOL_DEFINITIONS) {
    assert.equal(tool.type, "function");
    assert.equal(typeof tool.function.description, "string");
    assert.ok(tool.function.description.length > 10);
    assert.equal(tool.function.parameters.type, "object");
    assert.ok(Array.isArray(tool.function.parameters.required));
  }
  // read_file is the only tool that cannot work without an argument.
  assert.deepEqual(TOOL_DEFINITIONS.map((t) => t.function.parameters.required), [[], ["path"], []]);
});

test("list_dir tags directories with a trailing slash and joins with newlines", async () => {
  const { executeTool } = await loadTools({
    "project/src/app.js": "// app\n",
    "project/notes.md": "# notes\n",
  });
  const out = await executeTool("list_dir", '{"path":"project"}');
  assert.deepEqual(out.split("\n").sort(), ["notes.md", "src/"]);
});

test("list_dir with no argument at all still means the workspace root", async () => {
  const { executeTool } = await loadTools({ "a.txt": "a" });
  // The fixture root is the copied sample plus whatever the test added.
  const rootRows = [".env.example", ".gitignore", "a.txt", "package.json", "README.md", "src/"];
  assert.deepEqual((await executeTool("list_dir", "{}")).split("\n").sort(), [...rootRows].sort());
  assert.deepEqual((await executeTool("list_dir", "")).split("\n").sort(), [...rootRows].sort(), "an empty args string is {}");
});

test("list_dir of an empty folder reports (empty) rather than an empty string", async () => {
  const { ws, executeTool } = await loadTools();
  await fs.mkdir(ws.file("vacuum"), { recursive: true });
  // A bare "" would read to the model as a failed call, so the handler picks a word.
  assert.equal(await executeTool("list_dir", '{"path":"vacuum"}'), "(empty)");
});

test("read_file hands back the file exactly as stored", async () => {
  const { ws, executeTool } = await loadTools({ "notes.md": "# Title\n\nbody line\n" });
  assert.equal(await executeTool("read_file", '{"path":"notes.md"}'), "# Title\n\nbody line\n");
});

test("read_file cuts at MAX_OUTPUT_CHARS and says it truncated", async () => {
  const big = "x".repeat(9000);
  const { ws, executeTool } = await loadTools({ "big.txt": big });
  const out = await executeTool("read_file", '{"path":"big.txt"}');
  assert.equal(out.length, 8000 + "\n...(truncated)".length);
  assert.ok(out.endsWith("\n...(truncated)"), out.slice(-40));
  assert.ok(!out.includes("xxxxx".repeat(1601)), "the tail never reaches the model");
});

test("a path that walks out of the workspace is refused, as a string", async () => {
  const { ws, executeTool } = await loadTools({ "notes.md": "safe" });
  const out = await executeTool("read_file", '{"path":"../../etc/passwd"}');
  assert.match(out, /^Tool Error \(read_file\): Access denied: "\.\.\/\.\.\/etc\/passwd" escapes workspace\.$/);
});

test("an absolute path outside the workspace is refused too", async () => {
  const { ws, executeTool } = await loadTools({ "notes.md": "safe" });
  const outside = path.resolve(path.dirname(ws.root), "..").split(path.sep).join("/");
  const out = await executeTool("read_file", JSON.stringify({ path: outside }));
  assert.match(out, /^Tool Error \(read_file\): Access denied: .* escapes workspace\.$/, out);
});

test("PIN: the guard is about containment, not about the .. token", async () => {
  // "src/../notes.md" resolves back inside, so it is allowed - a naive substring check on ".."
  // would have blocked a perfectly legitimate nested path.
  const { ws, executeTool } = await loadTools({ "src/app.js": "// app\n", "notes.md": "safe" });
  assert.equal(await executeTool("read_file", '{"path":"src/../notes.md"}'), "safe");
});

test("a missing file is an observation, never an exception", async () => {
  const { ws, executeTool } = await loadTools({ "notes.md": "safe" });
  const out = await executeTool("read_file", '{"path":"nope.md"}');
  assert.match(out, /^Tool Error \(read_file\): ENOENT: no such file or directory/);
});

test("get_local_time returns a valid ISO instant, close to now", async () => {
  const { executeTool } = await loadTools();
  const before = Date.now();
  const out = await executeTool("get_local_time", "{}");
  assert.match(out, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  const at = Date.parse(out);
  assert.ok(at >= before - 5000 && at <= Date.now() + 5000, out);
});

test("PIN: get_local_time reports UTC, not the machine's local time", async () => {
  // toISOString() always ends in "Z". The tool name, the lesson's prose and the schema
  // description all say "local"; the clock is the machine's, the offset is not.
  const { executeTool } = await loadTools();
  const out = await executeTool("get_local_time", "{}");
  assert.ok(out.endsWith("Z"), out);
  assert.equal(out.slice(11, 13), String(new Date().getUTCHours()).padStart(2, "0"));
});

test("an unknown tool is reported, not thrown - fetch_url does not exist", async () => {
  // Lesson 1.2's closing teaser promises fetch_url and calculate; 1.3 ships neither.
  const { executeTool } = await loadTools();
  assert.equal(await executeTool("fetch_url", '{"url":"https://x.dev"}'), 'Tool Error: Unknown tool "fetch_url"');
  assert.equal(await executeTool("calculate", "{}"), 'Tool Error: Unknown tool "calculate"');
});

test("malformed JSON from the model is caught and returned as text", async () => {
  const { executeTool } = await loadTools({ "notes.md": "safe" });
  const out = await executeTool("read_file", '{"path": ');
  assert.match(out, /^Tool Error \(read_file\): (Unexpected|Expected|Bad JSON|JSON)/, out);
});

test("PIN: nothing validates the schema, so a wrong type reaches node:fs", async () => {
  // The page claims "Your Node.js code validates arguments", but executeTool only parses JSON.
  // The JSON Schema in TOOL_DEFINITIONS is advisory - a hint for the model, not a gate.
  const { executeTool } = await loadTools({ "notes.md": "safe" });
  assert.match(await executeTool("read_file", '{"path": 42}'), /Tool Error \(read_file\)/);
  // read_file declares path as required, yet omitting it silently reads the workspace directory.
  assert.match(await executeTool("read_file", "{}"), /Tool Error \(read_file\): EISDIR/);
});

test("executeTool also accepts an already-parsed args object", async () => {
  const { executeTool } = await loadTools({ "notes.md": "safe" });
  assert.equal(await executeTool("read_file", { path: "notes.md" }), "safe");
  assert.match(await executeTool("get_local_time", undefined), /^\d{4}-\d{2}-\d{2}T/, "undefined args become {}");
});

test("PIN: WORKSPACE is frozen at import, so a later chdir does not move the guard", async () => {
  const { ws, executeTool } = await loadTools({ "notes.md": "safe" });
  const other = await makeWorkspace({ "elsewhere.md": "other" });
  roots.push(other.root);
  process.chdir(other.root);
  try {
    // Still reading the original workspace, and the new one's file is invisible to it.
    assert.equal(await executeTool("read_file", '{"path":"notes.md"}'), "safe");
    const rows = (await executeTool("list_dir", '{"path":"."}')).split("\n").sort();
    assert.ok(rows.includes("notes.md"), rows.join(","));
    assert.ok(!rows.includes("elsewhere.md"), "the new cwd never leaks into the guard");
  } finally {
    process.chdir(path.dirname(other.root));
  }
});

// tests/4_fetch_url_tool.test.js  (Layer 2 — lesson 3.4 delta: tools.js + context.js)
// fetch_url's wiring is the contract the model actually sees: catalog position,
// schema, the [Source: ...] prefix the citation rule demands, and the error text
// that lands in messages[] when the guard fires.
import test from "node:test";
import assert from "node:assert/strict";
import { TOOL_DEFINITIONS, executeTool } from "../src/tools.js";
import { installFakeFetch } from "./helpers/fake_fetch.js";
import { buildSystemPrompt } from "../src/context.js";

const NAMES = TOOL_DEFINITIONS.map((t) => t.function.name);
const defFor = (name) => TOOL_DEFINITIONS.find((t) => t.function.name === name)?.function;

const PAGE = {
  body: "<h1>Example</h1><script>tracking()</script><p>Reserved for documentation examples.</p>",
  contentType: "text/html; charset=utf-8",
};

test("fetch_url joins the catalog right after search_knowledge", () => {
  assert.deepEqual(NAMES, [
    "list_dir",
    "read_file",
    "search_files",
    "search_knowledge",
    "fetch_url",
    "get_local_time",
    "save_memory",
    "recall_memories",
    "load_skill",
  ]);
});

test("its schema needs only url and types it as a string", () => {
  const fn = defFor("fetch_url");
  assert.deepEqual(fn.parameters.properties.url.type, "string");
  assert.deepEqual(fn.parameters.required, ["url"]);
  assert.deepEqual(Object.keys(fn.parameters.properties), ["url"]);
});

test("the advertised description names all three guards the lesson teaches", () => {
  const d = defFor("fetch_url").description;
  assert.match(d, /public http\/https/);
  assert.match(d, /timeout/);
  assert.match(d, /clean HTML text extraction/);
});

test("a successful fetch is one [Source: url] line plus the cleaned text", async () => {
  const fake = installFakeFetch(() => PAGE);
  try {
    const out = await executeTool("fetch_url", { url: "https://example.com/docs" });
    const [first, ...rest] = out.split("\n");
    assert.equal(first, "[Source: https://example.com/docs]");
    assert.equal(rest.join("\n"), "Example\n Reserved for documentation examples.");
    assert.ok(!out.includes("tracking"));
  } finally {
    fake.restore();
  }
});

test("the citation line uses the normalised url, matching the lesson transcript", async () => {
  const fake = installFakeFetch(() => PAGE);
  try {
    const out = await executeTool("fetch_url", { url: "https://example.com" });
    assert.ok(out.startsWith("[Source: https://example.com/]\n"), out.slice(0, 60));
  } finally {
    fake.restore();
  }
});

test("the tool output line is exactly the pattern context.js orders", async () => {
  const fake = installFakeFetch(() => PAGE);
  try {
    const out = await executeTool("fetch_url", { url: "https://example.com/a/b?c=1" });
    assert.match(out.split("\n")[0], /^\[Source: https:\/\/example\.com\/a\/b\?c=1\]$/);
  } finally {
    fake.restore();
  }
});

test("a private target surfaces the guard as a tool error, never as page text", async () => {
  const fake = installFakeFetch(() => PAGE);
  try {
    const out = await executeTool("fetch_url", { url: "http://127.0.0.1:3000/" });
    assert.equal(out, "Tool Error (fetch_url): Blocked local or private host: 127.0.0.1");
    assert.equal(fake.calls.length, 0);
  } finally {
    fake.restore();
  }
});

test("the metadata address and a non-web scheme are refused the same way", async () => {
  const fake = installFakeFetch(() => PAGE);
  try {
    assert.equal(
      await executeTool("fetch_url", { url: "http://169.254.169.254/latest/meta-data/" }),
      "Tool Error (fetch_url): Blocked local or private host: 169.254.169.254"
    );
    assert.equal(
      await executeTool("fetch_url", { url: "file:///etc/passwd" }),
      "Tool Error (fetch_url): Unsupported URL protocol: file:"
    );
    assert.equal(fake.calls.length, 0);
  } finally {
    fake.restore();
  }
});

test("an argument the model forgot becomes a readable tool error", async () => {
  const fake = installFakeFetch(() => PAGE);
  try {
    assert.equal(await executeTool("fetch_url", {}), "Tool Error (fetch_url): Invalid URL");
    assert.equal(await executeTool("fetch_url", '{"path":"x"}'), "Tool Error (fetch_url): Invalid URL");
  } finally {
    fake.restore();
  }
});

test("a fetched page is capped before it enters messages[]", async () => {
  const fake = installFakeFetch(() => ({
    body: `<p>${"z".repeat(20000)}</p>`,
    contentType: "text/html",
  }));
  try {
    const out = await executeTool("fetch_url", { url: "https://example.com/huge" });
    const text = out.slice("[Source: https://example.com/huge]\n".length);
    assert.equal(text.length, 8000 + "\n...(truncated)".length);
    assert.ok(text.endsWith("\n...(truncated)"));
  } finally {
    fake.restore();
  }
});

test("PIN: a broken origin still reports through fetch_url by name", async () => {
  const fake = installFakeFetch(() => {
    throw new TypeError("fetch failed");
  });
  try {
    assert.equal(
      await executeTool("fetch_url", { url: "https://unreachable.example" }),
      "Tool Error (fetch_url): fetch failed"
    );
  } finally {
    fake.restore();
  }
});

test("context.js gains the routing rule and the citation order together", async () => {
  const prompt = (await buildSystemPrompt()).content;
  assert.ok(
    prompt.includes("Use fetch_url for public web documentation URLs when needed."),
    "fetch_url routing rule missing"
  );
  assert.ok(
    prompt.includes(
      "Cite every retrieved fact inline as [Source: path_or_url]. Never invent sources."
    ),
    "citation rule missing"
  );
});

test("the new guidance is ordered after search_knowledge and before load_skill", async () => {
  const prompt = (await buildSystemPrompt()).content;
  const at = (needle) => prompt.indexOf(needle);
  assert.ok(
    at("Use search_files") < at("Use search_knowledge") &&
      at("Use search_knowledge") < at("Use fetch_url") &&
      at("Use fetch_url") < at("Cite every retrieved fact") &&
      at("Cite every retrieved fact") < at("When a task matches a skill"),
    "tool guidance order changed"
  );
});

// tests/5_studio_html.test.js  (Layer 2+ — lesson 3.5 delta: public/index.html)
// The drawer cannot be driven headlessly in a student checkout, so the page is
// checked two ways: structurally, for the hooks the lesson names, and behaviorally
// for the two pieces that define the pill/card contract - the citation regex and
// the focusSourceCard matching expression are lifted out of the shipped file and
// run here, so a drift in either one fails loudly instead of silently.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { startStudio } from "./helpers/studio.js";
import { startStubProvider, toolCallMessage } from "./helpers/stub_provider.js";
import { PKG_ROOT } from "./helpers/workspace.js";

const HTML = await fs.readFile(path.join(PKG_ROOT, "public", "index.html"), "utf8");
const stub = await startStubProvider({ dims: 3 });
let studio;

before(async () => {
  studio = await startStudio({ llmBaseUrl: stub.baseUrl });
});

after(async () => {
  await studio?.stop();
  await stub.close();
});

// Pulls the /literal/flags regex declared on a shipped line out of the page.
function shippedRegex(declaration) {
  const line = HTML.split(/\r?\n/).find((l) => l.includes(declaration));
  assert.ok(line, `regex declaration not found: ${declaration}`);
  const literal = line.match(/=\s*(\/.*\/[gimsuy]*)/);
  assert.ok(literal, `no regex literal on the ${declaration} line`);
  const text = literal[1];
  const split = text.lastIndexOf("/");
  return new RegExp(text.slice(1, split), text.slice(split + 1));
}

test("the header badge and drawer containers the lesson names exist", () => {
  assert.ok(HTML.includes('id="ragBadge"'), "missing #ragBadge");
  assert.ok(HTML.includes("RAG: checking..."), "the badge has no pre-load text");
  assert.ok(HTML.includes("Retrieved Sources"), "the drawer lost its title");
  assert.ok(HTML.includes('id="sourceList"'), "missing #sourceList");
  assert.ok(HTML.includes('id="sourceCount"'), "missing #sourceCount");
});

test("the three named functions are all defined", () => {
  for (const fn of [
    "function appendAssistantWithCitations(text)",
    "function renderSources(sources)",
    "function focusSourceCard(target)",
  ]) {
    assert.ok(HTML.includes(fn), `${fn} is missing`);
  }
});

test("the page renders untrusted text through nodes only, never innerHTML", () => {
  assert.equal(HTML.includes("innerHTML"), false, "innerHTML returned to the page");
  assert.equal(HTML.includes("document.write"), false, "document.write returned to the page");
  assert.ok(HTML.includes("document.createTextNode(text.slice(last, m.index))"));
  assert.ok(HTML.includes("sourceList.replaceChildren()"), "the drawer must not leak old cards");
});

test("the pill is a real button with the cyan cited style", () => {
  assert.ok(HTML.includes('btn.className = "cite-pill"'));
  assert.ok(HTML.includes("btn.type = \"button\""), "pills must not submit the composer form");
  assert.match(HTML, /\.cite-pill\s*\{[^}]*cursor: pointer/);
  assert.match(HTML, /\.card\.source-card\.active\s*\{[^}]*#22d3ee/);
  assert.match(HTML, /\.card\.source-card\.expanded \.snippet-pre\s*\{\s*display: block/);
});

test("clicking a pill highlights, expands and scrolls to the matching card", () => {
  assert.ok(HTML.includes('btn.addEventListener("click", () => focusSourceCard(target));'));
  assert.ok(HTML.includes('hit.classList.add("active", "expanded")'));
  assert.ok(HTML.includes("hit.scrollIntoView("));
});

test("the drawer badge shows kind plus score, or kind plus range", () => {
  assert.match(HTML, /badge\.textContent = s\.score !== null && s\.score !== undefined/);
  // The separator is a literal middle dot (U+00B7), not an arbitrary character.
  assert.match(HTML, /`\$\{s\.kind\} \u00b7 \$\{s\.score\}`/);
  assert.match(HTML, /`\$\{s\.kind\} \u00b7 \$\{s\.range\}`/);
});

test("the header text is exactly the lesson's RAG badge", () => {
  assert.match(HTML, /`RAG: \$\{ragStats\.chunkCount\} chunks`/);
  assert.ok(HTML.includes('"RAG: run npm run index-docs"'), "the unindexed state has a hint");
});

test("session load and chat both feed the drawer", () => {
  assert.ok(HTML.includes("renderSources(session.sources || [])"), "F5 path must refill cards");
  assert.ok(HTML.includes("renderSources(data.sources || [])"), "the chat path must refill cards");
  assert.ok(HTML.includes("renderDrawer(data.memories || [], data.skills || [], data.ragStats)"));
});

test("the shipped citation regex turns a real reply into the lesson's pill labels", async () => {
  await studio.writeIndex({
    chunks: [
      { id: "docs/billing-policy.md#1", source: "docs/billing-policy.md", startLine: 1, endLine: 10, text: "prorated reimbursement", embedding: [1, 0, 0] },
    ],
    dims: 3,
  });
  stub.setChat([
    toolCallMessage("search_knowledge", { query: "money back cancel early" }),
    {
      role: "assistant",
      content:
        "A prorated reimbursement applies after CLAUSE-REF-30 [Source: docs/billing-policy.md#L1-10], see also [Source: https://example.com/].",
    },
  ]);
  const res = await studio.post("/api/chat", {
    sessionId: "pills",
    message: "How can a customer get their money back if they cancel early?",
  });
  assert.equal(res.status, 200, res.text);

  const re = shippedRegex("const re = ");
  re.lastIndex = 0;
  const targets = [];
  for (let m; (m = re.exec(res.json.reply)); ) targets.push(m[1].trim());
  assert.deepEqual(targets, ["docs/billing-policy.md#L1-10", "https://example.com/"]);

  // The card side of the join: dataset.source is s.id || s.source.
  const ids = res.json.sources.map((s) => s.id || s.source);
  assert.ok(ids.includes("docs/billing-policy.md#L1-10"), `server ids: ${ids.join(", ")}`);
});

// The pill/card join rule is pinned as text and mirrored below; the mirror is the
// executable contract, the pin is what makes a silent rewrite fail loudly.
const SHIPPED_MATCH_RULE =
  "return target === src || target.startsWith(src) || src.startsWith(target.split('#')[0]);";

function shippedMatchRule() {
  const line = HTML.split(/\r?\n/).find((l) => l.trim().startsWith("return target === src"));
  assert.ok(line, "the pill-to-card matching rule moved; update this golden");
  const normalized = line.trim().replace(/"/g, "'");
  assert.equal(normalized, SHIPPED_MATCH_RULE, "focusSourceCard matching rule changed");
  return (target, src) => target === src || target.startsWith(src) || src.startsWith(target.split("#")[0]);
}

test("the shipped focusSourceCard rule links both pill styles to a card", () => {
  const isMatch = shippedMatchRule();
  // Chunk-level pill, and the file-level pill the model often writes instead.
  assert.equal(isMatch("docs/billing-policy.md#L1-10", "docs/billing-policy.md#L1-10"), true);
  assert.equal(isMatch("docs/billing-policy.md", "docs/billing-policy.md#L1-10"), true);
  assert.equal(isMatch("https://example.com/", "https://example.com/"), true);
  assert.equal(isMatch("docs/unrelated.md", "docs/billing-policy.md#L1-10"), false);
});

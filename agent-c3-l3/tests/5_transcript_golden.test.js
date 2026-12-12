// tests/5_transcript_golden.test.js  (Layer 1 — lesson 3.3 claims vs. shipped reality)
// The vec= figures need a live embedding model, but the hit identities, the lex=
// figures and the blend arithmetic are reproducible offline from the shipped code.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chunkText, keywordScore } from "../src/rag.js";
import { PKG_ROOT } from "./helpers/workspace.js";

const QUERY = "How can a customer get their money back if they cancel early?";
// The three hits printed on screen, in order.
const CITED = [
  { id: "docs/billing-policy.md#1", file: "billing-policy.md", index: 0, span: "L1-10", lex: 0.2727 },
  { id: "docs/support-escalation.md#2", file: "support-escalation.md", index: 1, span: "L6-12", lex: 0.4545 },
  { id: "docs/sla-terms.md#2", file: "sla-terms.md", index: 1, span: "L10-16", lex: 0.3636 },
];

async function citedChunk(c) {
  const text = await fs.readFile(path.join(PKG_ROOT, "docs", c.file), "utf8");
  const chunk = chunkText(text)[c.index];
  assert.ok(chunk, `${c.file} has no chunk #${c.index + 1}`);
  return chunk;
}

test("each cited hit is a real chunk of the shipped corpus at the shown line span", async () => {
  for (const c of CITED) {
    const chunk = await citedChunk(c);
    assert.equal(`L${chunk.startLine}-${chunk.endLine}`, c.span, `${c.id} span drifted`);
  }
});

test("the lexical scores on screen are exactly what keywordScore produces", async () => {
  for (const c of CITED) {
    const chunk = await citedChunk(c);
    const lex = Number(keywordScore(QUERY, `${c.id.split("#")[0]}\n${chunk.text}`).toFixed(4));
    assert.equal(lex, c.lex, `${c.id} lexical score differs from the transcript`);
  }
});

test("the denominator behind those fractions is the 11 surviving query tokens", () => {
  assert.equal(keywordScore(QUERY, ""), 0);
  assert.equal(Number((3 / 11).toFixed(4)), 0.2727);
  assert.equal(Number((5 / 11).toFixed(4)), 0.4545);
  assert.equal(Number((4 / 11).toFixed(4)), 0.3636);
});

test("two of the three displayed blends recompute exactly from their printed parts", () => {
  const blend = (vec, lex) => Number((0.7 * vec + 0.3 * lex).toFixed(4));
  assert.equal(blend(0.5675, 0.4545), 0.5336);
  assert.equal(blend(0.5779, 0.3636), 0.5136);
});

test("PIN: the top hit's 0.5466 needs the unrounded cosine, because rounding is last", () => {
  const blend = (vec, lex) => Number((0.7 * vec + 0.3 * lex).toFixed(4));
  // Feeding the display-rounded vec back in loses one unit in the last place,
  // which is why searchKnowledge() rounds only after the 0.7/0.3 mix.
  assert.equal(blend(0.6639, 0.2727), 0.5465);
  assert.equal(blend(0.66393, 0.2727), 0.5466);
});

test("the transcript's ordering story holds: a weaker vec still loses to a stronger lex", () => {
  const blend = (vec, lex) => Number((0.7 * vec + 0.3 * lex).toFixed(4));
  const hit2 = blend(0.5675, 0.4545);
  const hit3 = blend(0.5779, 0.3636);
  assert.ok(hit2 > hit3, "the lesson claims Hit #2 outranks Hit #3 on keyword overlap");
});

test("the answer shown on screen is grounded in the top chunk's own text", async () => {
  const chunk = await citedChunk(CITED[0]);
  for (const token of ["CLAUSE-REF-30", "FRM-CANCEL-07", "SKU-ENT-99", "prorated reimbursement"]) {
    assert.ok(chunk.text.includes(token), `${token} is outside billing-policy.md#1`);
  }
});

test("the reply's wording still dodges the literal question phrasing", async () => {
  const chunk = await citedChunk(CITED[0]);
  assert.doesNotMatch(chunk.text, /money back/i);
  assert.doesNotMatch(chunk.text, /cancel early/i);
  // "cancel" does appear as a stem, which is what lifts the lexical score.
  assert.match(chunk.text.toLowerCase(), /cancel/);
});

test("the guidance line the lesson adds is in the system prompt source", async () => {
  const ctx = await fs.readFile(path.join(PKG_ROOT, "src", "context.js"), "utf8");
  assert.ok(
    ctx.includes('"Use search_knowledge for conceptual docs, policies, or how-to questions."'),
    "the guidance sentence is absent from context.js"
  );
});

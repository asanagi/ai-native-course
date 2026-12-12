// tests/1_scoring.test.js  (Layer 1 — lesson 3.3 delta: cosineSimilarity + keywordScore)
import test from "node:test";
import assert from "node:assert/strict";
import { cosineSimilarity, keywordScore } from "../src/rag.js";

const LESSON_QUERY = "How can a customer get their money back if they cancel early?";

test("an identical direction scores 1 regardless of magnitude", () => {
  assert.equal(cosineSimilarity([3, 4], [3, 4]), 1);
  assert.equal(cosineSimilarity([1, 2], [2, 4]).toFixed(10), "1.0000000000");
});

test("orthogonal vectors score 0", () => {
  assert.equal(cosineSimilarity([1, 0], [0, 5]), 0);
});

test("opposite directions score -1", () => {
  assert.equal(cosineSimilarity([1, 1], [-1, -1]).toFixed(10), "-1.0000000000");
});

test("a 45 degree angle is the documented sqrt(1/2)", () => {
  assert.equal(cosineSimilarity([1, 1], [1, 0]).toFixed(10), (1 / Math.SQRT2).toFixed(10));
});

test("ranking follows the angle, not the raw dot product", () => {
  const near = cosineSimilarity([1, 0], [1, 0.1]);
  const far = cosineSimilarity([1, 0], [0.1, 1]);
  assert.ok(near > far);
});

test("a zero vector scores 0 instead of dividing by zero", () => {
  assert.equal(cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
  assert.equal(cosineSimilarity([1, 2, 3], [0, 0, 0]), 0);
});

test("PIN: only a.length dimensions are compared, so extra chunk dimensions are invisible", () => {
  // The query has 2 dims, the chunk has 3: both the dot product and the chunk
  // norm stop at dimension 2, so 999 never affects the score.
  assert.equal(
    cosineSimilarity([1, 0], [1, 1, 999]).toFixed(10),
    (1 / Math.SQRT2).toFixed(10)
  );
});

test("PIN: a shorter chunk vector yields NaN rather than a guard, so mixed-dim indexes poison scoring", () => {
  assert.ok(Number.isNaN(cosineSimilarity([1, 1], [1])));
});

test("keywordScore is the fraction of query tokens present in the text", () => {
  assert.equal(keywordScore("refund annual policy", "an annual refund clause and its policy"), 1);
  assert.equal(keywordScore("refund annual", "nothing relevant here"), 0);
  assert.equal(keywordScore("refund uptime", "we mention refund once"), 0.5);
});

test("matching ignores case", () => {
  assert.equal(keywordScore("REFUND ReFuNd", "a refund"), 1);
});

test("single-character tokens are dropped before scoring", () => {
  // "a", "i", "o" never survive the length > 1 filter, so a 2-token query of
  // "a i" has zero tokens and scores 0.
  assert.equal(keywordScore("a i o", "a i o"), 0);
  assert.equal(keywordScore("a refund", "refund"), 1);
});

test("an empty or punctuation-only query scores 0", () => {
  assert.equal(keywordScore("", "anything"), 0);
  assert.equal(keywordScore("?!.,", "anything"), 0);
});

test("punctuation splits tokens but numbers stay tokens", () => {
  assert.equal(keywordScore("refund, policy", "refund policy"), 1);
  assert.equal(keywordScore("sla-99.9", "the sla is 99.9 percent"), 1);
});

test("PIN: matching is substring, not word-boundary", () => {
  // The "if" token hits inside "notification" and "form" hits inside "platform",
  // which is why short query tokens inflate lexical scores.
  assert.equal(keywordScore("if", "please send a notification"), 1);
  assert.equal(keywordScore("form", "our platform docs"), 1);
});

test("the lesson's question tokenizes to 11 scored terms", () => {
  // Split on non-word chars then drop length <= 1: "a" disappears, leaving 11.
  const tokens = LESSON_QUERY.toLowerCase().split(/\W+/).filter((t) => t.length > 1);
  assert.deepEqual(tokens, [
    "how",
    "can",
    "customer",
    "get",
    "their",
    "money",
    "back",
    "if",
    "they",
    "cancel",
    "early",
  ]);
  // "cancel early" scores 3/11 rather than 2/11 because the "can" token also
  // matches inside "cancel".
  assert.equal(keywordScore(LESSON_QUERY, "cancel early"), 3 / 11);
});

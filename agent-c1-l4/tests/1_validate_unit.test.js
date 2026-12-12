// tests/1_validate_unit.test.js  (Layer 1 — src/validate.js, the deterministic half of 1.4)
// validate.js is pure: no env, no network, no fs. Everything the self-correction loop can react
// to is decided here, so this file is where the lesson's "strict validation" claim is measured.
import test from "node:test";
import assert from "node:assert/strict";
import { parseJsonLoose, validateRepoAudit } from "../src/validate.js";
import { readShipped } from "./helpers/workspace.js";

const GOOD = {
  projectName: "local-agent",
  runtime: "node",
  scripts: ["cli", "repo-audit"],
  findings: [{ severity: "low", summary: "Workspace uses Node >=22 ESM." }],
};

const clone = () => JSON.parse(JSON.stringify(GOOD));

test("plain raw JSON parses and validates clean", () => {
  const parsed = parseJsonLoose(JSON.stringify(GOOD, null, 2));
  assert.deepEqual(validateRepoAudit(parsed), []);
});

test("```json fences are stripped before parsing, which is the whole point", () => {
  const fenced = "```json\n" + JSON.stringify(GOOD) + "\n```";
  assert.equal(parseJsonLoose(fenced).projectName, "local-agent");
});

test("a bare ``` fence pair works too, and so does uppercase JSON", () => {
  assert.equal(parseJsonLoose("```\n" + JSON.stringify(GOOD) + "\n```").runtime, "node");
  assert.equal(parseJsonLoose("```JSON\n" + JSON.stringify(GOOD) + "\n```").runtime, "node");
});

test("leading and trailing whitespace, including newlines, is forgiven", () => {
  assert.equal(parseJsonLoose("\n\n   " + JSON.stringify(GOOD) + "  \n").projectName, "local-agent");
});

test("PIN: prose outside the fence is not rescued - the fence regex is anchored", () => {
  // "Here is your JSON:" before the fence survives the strip attempt and kills the parse, which
  // is exactly the failure the lesson says the loop is there to repair.
  const withPreamble = "Here is your JSON:\n```json\n" + JSON.stringify(GOOD) + "\n```";
  assert.throws(() => parseJsonLoose(withPreamble), SyntaxError);
  // Trailing prose after the closing fence behaves the same way.
  assert.throws(() => parseJsonLoose(JSON.stringify(GOOD) + "\n\nLet me know if you need more."), SyntaxError);
});

test("invalid JSON throws a SyntaxError the loop turns into an observation", () => {
  assert.throws(() => parseJsonLoose("{oops"), SyntaxError);
  assert.equal(parseJsonLoose("{}").projectName, undefined);
});

test("the four runtimes the schema hint names are the four that pass", () => {
  for (const runtime of ["node", "go", "python", "unknown"]) {
    assert.deepEqual(validateRepoAudit({ ...clone(), runtime }), []);
  }
  assert.deepEqual(validateRepoAudit({ ...clone(), runtime: "rust" }), [
    "`runtime` must be one of: 'node', 'go', 'python', 'unknown'.",
  ]);
  // Case matters, and null is not "unknown".
  assert.equal(validateRepoAudit({ ...clone(), runtime: "Node" }).length, 1);
  assert.equal(validateRepoAudit({ ...clone(), runtime: null }).length, 1);
});

test("projectName must be a non-empty string", () => {
  const message = "`projectName` must be a non-empty string.";
  assert.deepEqual(validateRepoAudit({ ...clone(), projectName: "" }), [message]);
  assert.deepEqual(validateRepoAudit({ ...clone(), projectName: 42 }), [message]);
  assert.deepEqual(validateRepoAudit({ ...clone(), projectName: null }), [message]);
  assert.deepEqual(validateRepoAudit(clone()).filter((e) => e === message), []);
});

test("a missing key is reported by name, which is what the repair prompt needs", () => {
  const report = clone();
  delete report.scripts;
  assert.deepEqual(validateRepoAudit(report), ["`scripts` must be an array of strings."]);
});

test("findings are checked item by item, with the index in the message", () => {
  const report = clone();
  report.findings = [
    { severity: "critical", summary: "This one has a bad severity value." },
    { severity: "medium", summary: "too short" },
    { severity: "high", summary: "ok length" },
  ];
  assert.deepEqual(validateRepoAudit(report), [
    "findings[0].severity must be 'low' | 'medium' | 'high'.",
  ]);
  // "too short" is 9 characters, so it clears the 5-character floor.
  report.findings[1].summary = "tiny";
  assert.deepEqual(validateRepoAudit(report), [
    "findings[0].severity must be 'low' | 'medium' | 'high'.",
    "findings[1].summary must be a descriptive string.",
  ]);
});

test("the summary floor is exactly five characters, and severity is a closed set", () => {
  const item = (severity, summary) => ({ severity, summary });
  assert.deepEqual(validateRepoAudit({ ...clone(), findings: [item("high", "fivec")] }), []);
  assert.deepEqual(validateRepoAudit({ ...clone(), findings: [item("high", "four")] }), [
    "findings[0].summary must be a descriptive string.",
  ]);
  for (const severity of ["low", "medium", "high"]) {
    assert.deepEqual(validateRepoAudit({ ...clone(), findings: [item(severity, "long enough")] }), []);
  }
  assert.equal(validateRepoAudit({ ...clone(), findings: [item("LOW", "long enough")] }).length, 1);
});

test("a null or malformed finding reports both of its fields", () => {
  // item?.severity / item.summary are the only reason this does not throw mid-validation.
  assert.deepEqual(validateRepoAudit({ ...clone(), findings: [null] }), [
    "findings[0].severity must be 'low' | 'medium' | 'high'.",
    "findings[0].summary must be a descriptive string.",
  ]);
});

test("an empty findings array is a valid report", () => {
  // Nothing in the validator requires at least one finding - lesson §4 has to add that rule by
  // hand to get a repair to demonstrate.
  assert.deepEqual(validateRepoAudit({ ...clone(), findings: [] }), []);
});

test("PIN: the error text promises more checking than the code performs", () => {
  // "must be an array of strings" is only tested with Array.isArray, and the schema hint's
  // "findings must be an array of objects" never checks that an item is an object either.
  assert.deepEqual(validateRepoAudit({ ...clone(), scripts: ["cli", 7, true, null] }), []);
  assert.deepEqual(validateRepoAudit({ ...clone(), scripts: [] }), []);
});

test("PIN: unknown extra keys sail through", () => {
  const report = { ...clone(), confidence: 0.9, todo: ["ship it"] };
  assert.deepEqual(validateRepoAudit(report), []);
});

test("a non-object root short-circuits, and returns immediately", () => {
  const message = "Root value must be a JSON object.";
  assert.deepEqual(validateRepoAudit([GOOD]), [message]);
  assert.deepEqual(validateRepoAudit(null), [message]);
  assert.deepEqual(validateRepoAudit(undefined), [message]);
  assert.deepEqual(validateRepoAudit("node"), [message]);
  // The early return means a bad root never reports its other problems as well.
  assert.deepEqual(validateRepoAudit([{ projectName: 1 }]), [message]);
});

test("an empty object reports four errors, in source order", () => {
  assert.deepEqual(validateRepoAudit({}), [
    "`projectName` must be a non-empty string.",
    "`runtime` must be one of: 'node', 'go', 'python', 'unknown'.",
    "`scripts` must be an array of strings.",
    "`findings` must be an array of objects.",
  ]);
});

test("PIN: the shipped validator has lost the page's doc comments", async () => {
  // lesson_page.md §2 shows /** ... */ above both exports; the sample ships them bare, so a
  // reader diffing their file against the page sees a difference that is only comments.
  const shipped = await readShipped("src/validate.js");
  assert.ok(!shipped.includes("/**"), "no JSDoc in the sample");
  assert.ok(shipped.includes("export function parseJsonLoose(rawText) {"));
  assert.ok(shipped.includes("export function validateRepoAudit(data) {"));
});

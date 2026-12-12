// tests/1_skills_unit.test.js  (Layer 1 — lesson 2.4 delta: src/skills.js)
// The 72 new lines only touch the filesystem, so these run against real throwaway
// folders. listSkills/loadSkill accept an explicit rootDir, so no import-order tricks
// are needed here (unlike src/tools.js in test 2).
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  makeWorkspace,
  removeWorkspace,
  PKG_ROOT,
  SKILL_CATALOG_PLACEHOLDER,
  SKILL_TRUNC_MARKER,
  MAX_SKILL_CHARS,
} from "./helpers/workspace.js";

const { parseFrontmatter, listSkills, formatSkillCatalog, loadSkill } = await import(
  pathToFileURL(path.join(PKG_ROOT, "src", "skills.js")).href
);

const made = [];
const ws = async (opts) => {
  const w = await makeWorkspace(opts);
  made.push(w.root);
  return w;
};

test.after(async () => {
  for (const root of made) await removeWorkspace(root);
});

test("parseFrontmatter splits the shipped header from the playbook", () => {
  const raw = `---\nname: security-audit\ndescription: Audit Node.js code.\n---\n\n# Security Audit Workflow\n1. step\n`;
  const { meta, body } = parseFrontmatter(raw);
  assert.deepEqual(meta, { name: "security-audit", description: "Audit Node.js code." });
  assert.equal(body, "# Security Audit Workflow\n1. step");
});

test("parseFrontmatter survives CRLF files, which is what Windows writes", () => {
  const { meta, body } = parseFrontmatter("---\r\nname: crlf\r\n---\r\n\r\nbody line\r\n");
  assert.equal(meta.name, "crlf");
  assert.equal(body, "body line");
});

test("wrapping quotes around a value are stripped", () => {
  const { meta } = parseFrontmatter('---\nname: "quoted"\ndescription: \'single\'\n---\nx');
  assert.deepEqual(meta, { name: "quoted", description: "single" });
});

test("only the first colon splits, so a description may contain more", () => {
  const { meta } = parseFrontmatter("---\ndescription: use $1: never strings\n---\nx");
  assert.equal(meta.description, "use $1: never strings");
});

test("PIN: malformed header lines are dropped instead of raising", () => {
  const { meta } = parseFrontmatter("---\nno colon here\n: value-only\nname: ok\n---\nx");
  assert.deepEqual(meta, { name: "ok" }, "a keyless line and a colonless line are ignored");
});

test("PIN: text with no closing fence is a body, not a header", () => {
  const raw = "---\nname: unclosed\njust prose after the fence";
  const { meta, body } = parseFrontmatter(raw);
  assert.deepEqual(meta, {});
  assert.equal(body, raw.trim());
});

test("PIN: frontmatter values are always strings", () => {
  const { meta } = parseFrontmatter("---\nname: numeric\npriority: 5\nflag: true\n---\nx");
  assert.deepEqual(meta, { name: "numeric", priority: "5", flag: "true" });
});

test("a folder without skills/ catalogs as empty rather than failing", async () => {
  const bare = await ws({ skills: null });
  assert.deepEqual(await listSkills(bare.root), []);
  assert.equal(formatSkillCatalog([]), SKILL_CATALOG_PLACEHOLDER);
});

test("the shipped playbooks are cataloged by name, sorted", async () => {
  const shipped = await ws({});
  const catalog = await listSkills(shipped.root);
  assert.deepEqual(
    catalog.map((s) => s.name),
    ["migration-check", "security-audit"]
  );
  assert.equal(
    catalog[1].description,
    "Audit Node.js code for secret leaks, SQL risks & path escapes."
  );
  assert.equal(catalog[0].path, path.join(shipped.root, "skills", "migration-check", "SKILL.md"));
});

test("only directories holding a SKILL.md make the catalog", async () => {
  const w = await ws({
    skills: { "real": "---\nname: real\ndescription: D.\n---\nbody" },
    files: {
      [path.join("skills", "stray.md")]: "---\nname: stray\n---\nbody",
      [path.join("skills", "empty-folder", "README.md")]: "not a skill",
    },
  });
  const catalog = await listSkills(w.root);
  assert.deepEqual(catalog.map((s) => s.name), ["real"]);
});

test("PIN: a missing frontmatter falls back to the folder name", async () => {
  const w = await ws({ skills: { "bare-folder": "# Just a checklist\n1. do it\n" } });
  const [skill] = await listSkills(w.root);
  assert.equal(skill.name, "bare-folder");
  assert.equal(skill.description, "No description provided.");
});

test("the catalog sorts by declared name, not folder name", async () => {
  const w = await ws({
    skills: {
      zeta: "---\nname: alpha-skill\ndescription: Z folder, A name.\n---\nbody",
      aaa: "---\nname: omega-skill\ndescription: A folder, Z name.\n---\nbody",
    },
  });
  assert.deepEqual((await listSkills(w.root)).map((s) => s.name), ["alpha-skill", "omega-skill"]);
});

test("formatSkillCatalog renders one compact menu line per skill", async () => {
  const w = await ws({
    skills: {
      one: "---\nname: one\ndescription: First.\n---\nbody",
      two: "---\nname: two\ndescription: Second.\n---\nbody",
    },
  });
  assert.equal(formatSkillCatalog(await listSkills(w.root)), "- one: First.\n- two: Second.");
});

test("loadSkill hands back the body with the frontmatter stripped", async () => {
  const w = await ws({});
  const loaded = await loadSkill("security-audit", w.root);
  assert.equal(loaded.found, true);
  assert.equal(loaded.name, "security-audit");
  assert.ok(loaded.instructions.startsWith("# Security Audit Workflow"));
  assert.ok(loaded.instructions.includes("parameterized placeholders (`$1`)"));
  assert.ok(!loaded.instructions.includes("name: security-audit"), "the header stays out of the guide");
  assert.ok(!loaded.instructions.includes(SKILL_TRUNC_MARKER), "12 lines are nowhere near the cap");
});

test("matching trims and ignores case, so a sloppy call still resolves", async () => {
  const w = await ws({ skills: { "Mixed": "---\nname: Mixed\ndescription: D.\n---\nbody" } });
  assert.equal((await loadSkill("  mixed ", w.root)).found, true);
  assert.equal((await loadSkill("MIXED", w.root)).found, true);
});

test("an unknown skill answers with the catalog instead of throwing", async () => {
  const w = await ws({
    skills: {
      beta: "---\nname: beta\ndescription: B.\n---\nbody",
      alpha: "---\nname: alpha\ndescription: A.\n---\nbody",
    },
  });
  assert.deepEqual(await loadSkill("release-checklist", w.root), {
    found: false,
    error: 'Skill "release-checklist" not found.',
    available: ["alpha", "beta"],
  });
});

test("PIN: an empty skill name is simply not found", async () => {
  const w = await ws({ skills: { alpha: "---\nname: alpha\n---\nbody" } });
  const missing = await loadSkill("", w.root);
  assert.equal(missing.found, false);
  assert.deepEqual(missing.available, ["alpha"]);
  assert.equal((await loadSkill(undefined, w.root)).found, false);
});

test("the 6,000-character cap does not touch a boundary-length guide", async () => {
  const exact = "x".repeat(MAX_SKILL_CHARS - 10) + "ENDENDEND!";
  assert.equal(exact.length, MAX_SKILL_CHARS);
  const w = await ws({ skills: { big: `---\nname: big\n---\n\n${exact}` } });
  assert.equal((await loadSkill("big", w.root)).instructions, exact);
});

test("an oversized guide keeps its head and marks the cut", async () => {
  const head = "H".repeat(3000);
  const tail = "T".repeat(3000);
  const w = await ws({ skills: { huge: `---\nname: huge\n---\n\n${head}\nMIDDLE-LINE\n${tail}` } });
  const { instructions } = await loadSkill("huge", w.root);
  assert.ok(instructions.startsWith(head));
  assert.ok(instructions.includes("MIDDLE-LINE"), "the cut lands past the middle");
  assert.ok(!instructions.includes(tail), "the overflow never reaches the model");
  assert.ok(instructions.endsWith(`\n\n${SKILL_TRUNC_MARKER}`), instructions.slice(-40));
  assert.equal(instructions.length, MAX_SKILL_CHARS + SKILL_TRUNC_MARKER.length + 2);
});

test("PIN: trailing whitespace at the cut is trimmed before the marker", async () => {
  const w = await ws({ skills: { pad: `---\nname: pad\n---\n\n${"y".repeat(5995)}     ${"z".repeat(50)}` } });
  const { instructions } = await loadSkill("pad", w.root);
  assert.ok(instructions.endsWith(`${"y".repeat(5)}\n\n${SKILL_TRUNC_MARKER}`), instructions.slice(-40));
});

test("the catalog is re-scanned on every call, so edits need no restart", async () => {
  const w = await ws({ skills: null });
  assert.deepEqual(await listSkills(w.root), []);
  await w.writeSkill("late", "---\nname: late\ndescription: Arrived after boot.\n---\nbody");
  assert.deepEqual((await listSkills(w.root)).map((s) => s.name), ["late"]);
  assert.equal((await loadSkill("late", w.root)).found, true);
});

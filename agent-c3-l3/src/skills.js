// src/skills.js
import fs from "node:fs/promises";
import path from "node:path";

const MAX_SKILL_CHARS = 6000;

export function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: raw.trim() };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    if (key) meta[key] = val;
  }
  return { meta, body: match[2].trim() };
}

export async function listSkills(rootDir = process.cwd()) {
  const skillsDir = path.join(rootDir, "skills");
  let entries;
  try {
    entries = await fs.readdir(skillsDir, { withFileTypes: true });
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }

  const catalog = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skillPath = path.join(skillsDir, entry.name, "SKILL.md");
    try {
      const raw = await fs.readFile(skillPath, "utf8");
      const { meta } = parseFrontmatter(raw);
      catalog.push({
        name: meta.name || entry.name,
        description: meta.description || "No description provided.",
        path: skillPath,
      });
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
  }
  return catalog.sort((a, b) => a.name.localeCompare(b.name));
}

export function formatSkillCatalog(skills) {
  if (!skills.length) return "(No skills found in skills/*/SKILL.md)";
  return skills.map((s) => `- ${s.name}: ${s.description}`).join("\n");
}

export async function loadSkill(name, rootDir = process.cwd()) {
  const skills = await listSkills(rootDir);
  const target = String(name || "").trim().toLowerCase();
  const hit = skills.find((s) => s.name.toLowerCase() === target);
  if (!hit) {
    return {
      found: false,
      error: `Skill "${name}" not found.`,
      available: skills.map((s) => s.name),
    };
  }
  const raw = await fs.readFile(hit.path, "utf8");
  const { body } = parseFrontmatter(raw);
  const instructions = body.length <= MAX_SKILL_CHARS
    ? body
    : `${body.slice(0, MAX_SKILL_CHARS).trimEnd()}\n\n[Truncated]`;
  return { found: true, name: hit.name, instructions };
}

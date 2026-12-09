// src/memory.js
import fs from "node:fs/promises";
import path from "node:path";

export const MEMORY_DIR = path.resolve(process.cwd(), ".agent");
export const MEMORY_FILE = path.join(MEMORY_DIR, "memory.json");

export async function readMemories() {
  try {
    const raw = await fs.readFile(MEMORY_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

export async function saveMemory({ key, value, category = "fact" }) {
  const items = await readMemories();
  const entry = {
    key: String(key).trim(),
    value: String(value).trim(),
    category: String(category || "fact").trim(),
    updatedAt: new Date().toISOString(),
  };

  const idx = items.findIndex((m) => m.key === entry.key);
  if (idx >= 0) items[idx] = entry;
  else items.push(entry);

  await fs.mkdir(MEMORY_DIR, { recursive: true });
  await fs.writeFile(MEMORY_FILE, JSON.stringify(items, null, 2) + "\n", "utf8");
  return { status: "saved", entry, total: items.length };
}

const STOP_WORDS = new Set(["a", "an", "and", "or", "the", "for", "of", "to", "in", "on", "with"]);

export async function recallMemories(query = "") {
  const items = await readMemories();
  const tokens = String(query || "")
    .trim()
    .toLowerCase()
    .split(/[\s_,;]+/)
    .filter((t) => t && !STOP_WORDS.has(t));
  if (!tokens.length) return items;
  return items
    .map((m) => {
      const hay = `${m.key} ${m.value} ${m.category}`.toLowerCase().replace(/_/g, " ");
      const hits = tokens.filter((t) => hay.includes(t)).length;
      return { item: m, hits };
    })
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .map((x) => x.item);
}

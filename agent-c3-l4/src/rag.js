// src/rag.js
import fs from "node:fs/promises";
import path from "node:path";
import { EMBEDDING_MODEL, embedTexts } from "./llm.js";

const DOCS_DIR = "docs";
const INDEX_DIR = ".agent";
const INDEX_FILE = path.join(INDEX_DIR, "rag_index.json");
const INDEX_EXTS = new Set([".md", ".txt"]);

export function chunkText(text, { chunkSize = 480, overlap = 80 } = {}) {
  const lines = text.split(/\r?\n/);
  const chunks = [];
  let buf = "";
  let startLine = 1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = buf ? `${buf}\n${line}` : line;
    if (next.length > chunkSize && buf) {
      chunks.push({ startLine, endLine: i, text: buf });
      let tail = overlap > 0 ? buf.slice(-overlap) : "";
      if (tail.length === overlap && buf.length > overlap && !/\s/.test(buf.at(-overlap - 1))) {
        tail = tail.replace(/^\S+/, "");
      }
      tail = tail.trimStart();
      const overlapLines = tail ? tail.split("\n").length : 0;
      startLine = Math.max(1, i + 1 - overlapLines);
      buf = tail ? `${tail}\n${line}` : line;
    } else {
      buf = next;
    }
  }
  if (buf.trim()) {
    chunks.push({ startLine, endLine: lines.length, text: buf });
  }
  return chunks;
}

export async function collectIndexFiles(rootDir = process.cwd()) {
  const docsRoot = path.join(rootDir, DOCS_DIR);
  const files = [];
  async function walk(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (!INDEX_EXTS.has(ext)) continue;
      files.push(path.relative(rootDir, full).replace(/\\/g, "/"));
    }
  }
  await walk(docsRoot);
  return files.sort();
}

export async function readRagIndex(rootDir = process.cwd()) {
  const fullPath = path.join(rootDir, INDEX_FILE);
  try {
    const raw = await fs.readFile(fullPath, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

export async function buildRagIndex(rootDir = process.cwd()) {
  const files = await collectIndexFiles(rootDir);
  const rawChunks = [];

  for (const rel of files) {
    const content = await fs.readFile(path.join(rootDir, rel), "utf8");
    const pieces = chunkText(content);
    pieces.forEach((p, idx) => {
      rawChunks.push({
        id: `${rel}#${idx + 1}`,
        source: rel,
        startLine: p.startLine,
        endLine: p.endLine,
        text: p.text,
      });
    });
  }

  const batchSize = 16;
  const vectors = [];
  for (let i = 0; i < rawChunks.length; i += batchSize) {
    const batch = rawChunks.slice(i, i + batchSize).map((c) => c.text);
    const embs = await embedTexts(batch);
    vectors.push(...embs);
  }

  const chunks = rawChunks.map((c, i) => ({ ...c, embedding: vectors[i] }));
  const index = {
    model: EMBEDDING_MODEL,
    createdAt: new Date().toISOString(),
    fileCount: files.length,
    chunkCount: chunks.length,
    dimensions: chunks[0]?.embedding?.length || 0,
    chunks,
  };

  await fs.mkdir(path.join(rootDir, INDEX_DIR), { recursive: true });
  await fs.writeFile(
    path.join(rootDir, INDEX_FILE),
    JSON.stringify(index, null, 2) + "\n",
    "utf8"
  );
  return index;
}

export function cosineSimilarity(a, b) {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function keywordScore(query, text) {
  const tokens = query.toLowerCase().split(/\W+/).filter((t) => t.length > 1);
  if (!tokens.length) return 0;
  const hay = text.toLowerCase();
  const hits = tokens.filter((t) => hay.includes(t)).length;
  return hits / tokens.length;
}

export async function searchKnowledge(
  query,
  { topK = 4, rootDir = process.cwd() } = {}
) {
  const index = await readRagIndex(rootDir);
  if (!index?.chunks?.length) {
    throw new Error("No .agent/rag_index.json found. Run npm run index-docs first.");
  }
  const [queryVec] = await embedTexts([query]);
  const ranked = index.chunks.map((chunk) => {
    const vectorScore = cosineSimilarity(queryVec, chunk.embedding);
    const lexicalScore = keywordScore(query, `${chunk.source}\n${chunk.text}`);
    const score = 0.7 * vectorScore + 0.3 * lexicalScore;
    return {
      id: chunk.id,
      source: chunk.source,
      startLine: chunk.startLine,
      endLine: chunk.endLine,
      score: Number(score.toFixed(4)),
      vectorScore: Number(vectorScore.toFixed(4)),
      lexicalScore: Number(lexicalScore.toFixed(4)),
      text: chunk.text,
    };
  });
  return ranked.sort((a, b) => b.score - a.score).slice(0, topK);
}

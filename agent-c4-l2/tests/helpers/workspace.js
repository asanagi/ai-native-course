// tests/helpers/workspace.js
// Throwaway workspace under node_modules/.cache. tools.js / memory.js /
// sessions.js / server.js snapshot process.cwd() at module load, so callers must
// chdir (or spawn) into this directory BEFORE importing src/*.js.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PKG_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const SCRATCH = path.join(PKG_ROOT, "node_modules", ".cache", "ac4-l2-tests");

// "dark" occurs exactly twice so patch_file ambiguity is testable; the longer
// "language": "en" anchor stays unique.
const CONFIG_JSON = `{
  "theme": "dark",
  "language": "en",
  "note": "dark theme only"
}
`;

export async function makeWorkspace() {
  await fs.mkdir(SCRATCH, { recursive: true });
  const root = await fs.mkdtemp(path.join(SCRATCH, "ws-"));
  await fs.mkdir(path.join(root, "docs"), { recursive: true });
  await fs.writeFile(
    path.join(root, "AGENTS.md"),
    "# Test Workspace\nPrefer concise answers.\n",
    "utf8"
  );
  await fs.writeFile(path.join(root, "config.json"), CONFIG_JSON, "utf8");
  await fs.writeFile(
    path.join(root, "docs", "pricing.md"),
    "# Pricing\nPro plan costs 29 dollars monthly.\nEnterprise plan is custom.\n",
    "utf8"
  );
  await fs.writeFile(
    path.join(root, "docs", "sla.md"),
    "# SLA\nUptime target is 99.9 percent.\n",
    "utf8"
  );
  return { root, config: path.join(root, "config.json") };
}

export async function removeWorkspace(root) {
  await fs.rm(root, { recursive: true, force: true });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

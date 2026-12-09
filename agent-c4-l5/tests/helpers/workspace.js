// tests/helpers/workspace.js
// Builds a throwaway workspace under node_modules/.cache so tests never
// pollute the sample repo. tools.js / server.js snapshot process.cwd() at
// module load, so callers must chdir (or spawn) into this dir BEFORE import.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PKG_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const SCRATCH = path.join(PKG_ROOT, "node_modules", ".cache", "ac4-l5-tests");

// A 1x1 transparent PNG. Small enough to inline, real enough to exercise the
// base64/marker pipeline without shipping a binary test fixture.
export const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);
export const PNG_1X1_DATA_URL = `data:image/png;base64,${PNG_1X1.toString("base64")}`;

export async function makeWorkspace() {
  await fs.mkdir(SCRATCH, { recursive: true });
  const root = await fs.mkdtemp(path.join(SCRATCH, "ws-"));
  await fs.mkdir(path.join(root, "docs"), { recursive: true });
  await fs.mkdir(path.join(root, "assets"), { recursive: true });
  await fs.writeFile(
    path.join(root, "AGENTS.md"),
    "# Test Workspace\nPrefer concise answers.\n",
    "utf8"
  );
  await fs.writeFile(
    path.join(root, "docs", "pricing.md"),
    "# Pricing\nPro plan costs 29 dollars monthly.\n",
    "utf8"
  );
  const png = path.join(root, "assets", "architecture-diagram.png");
  await fs.writeFile(png, PNG_1X1);
  return { root, png };
}

export async function removeWorkspace(root) {
  await fs.rm(root, { recursive: true, force: true });
}

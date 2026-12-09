// src/diff.js
// Human-readable diff preview for the approval gate (Lesson 4.3).
// Turns a write_file / patch_file tool call into a compact +/- preview so a
// human can review the intent BEFORE the tool touches the disk.
export function buildDiffPreview(name, args) {
  // Tool arguments arrive as a JSON string; fall back to the raw string if the
  // model emitted malformed JSON so the preview never throws.
  let parsed;
  try {
    parsed = JSON.parse(args);
  } catch {
    parsed = { content: args };
  }

  if (name === "patch_file") {
    const oldLines = String(parsed.oldText || "").split("\n").map((l) => "- " + l);
    const newLines = String(parsed.newText || "").split("\n").map((l) => "+ " + l);
    return ["--- Patch: " + parsed.path, "", ...oldLines, ...newLines].join("\n");
  }

  if (name === "write_file") {
    const lines = String(parsed.content || "").split("\n");
    // Cap the preview so a large file does not flood the terminal / chat.
    const preview = lines.slice(0, 40).map((l) => "+ " + l).join("\n");
    return `+++ Write: ${parsed.path} (${lines.length} lines)\n\n${preview}`;
  }

  // Any other tool: show the parsed arguments pretty-printed.
  return `Tool: ${name}\n${JSON.stringify(parsed, null, 2)}`;
}

// src/validate.js

export function parseJsonLoose(rawText) {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  return JSON.parse(cleaned);
}

export function validateRepoAudit(data) {
  const errors = [];
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return ["Root value must be a JSON object."];
  }
  if (typeof data.projectName !== "string" || data.projectName.length === 0) {
    errors.push("`projectName` must be a non-empty string.");
  }
  if (!["node", "go", "python", "unknown"].includes(data.runtime)) {
    errors.push("`runtime` must be one of: 'node', 'go', 'python', 'unknown'.");
  }
  if (!Array.isArray(data.scripts)) {
    errors.push("`scripts` must be an array of strings.");
  }
  if (!Array.isArray(data.findings)) {
    errors.push("`findings` must be an array of objects.");
  } else {
    data.findings.forEach((item, idx) => {
      if (!["low", "medium", "high"].includes(item?.severity)) {
        errors.push(`findings[${idx}].severity must be 'low' | 'medium' | 'high'.`);
      }
      if (typeof item?.summary !== "string" || item.summary.length < 5) {
        errors.push(`findings[${idx}].summary must be a descriptive string.`);
      }
    });
  }
  return errors;
}

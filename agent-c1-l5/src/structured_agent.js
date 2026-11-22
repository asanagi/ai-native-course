// src/structured_agent.js
import { runAgentTurn } from "./agent.js";
import { parseJsonLoose, validateRepoAudit } from "./validate.js";

const AUDIT_SCHEMA_HINT = `{
  "projectName": "string",
  "runtime": "node | go | python | unknown",
  "scripts": ["string"],
  "findings": [{ "severity": "low | medium | high", "summary": "string" }]
}`;

export async function runRepoAudit(goal, { maxRepairs = 2 } = {}) {
  const messages = [
    {
      role: "system",
      content:
        "You are a code auditing agent. First inspect the workspace using your tools. When ready to give your final response, output ONLY raw valid JSON matching this schema:\n" +
        AUDIT_SCHEMA_HINT,
    },
    { role: "user", content: goal },
  ];

  let rawOutput = await runAgentTurn({
    messages,
    maxSteps: 14,
    onEvent(ev) {
      if (ev.type === "tool_start") {
        console.log(`[Audit Tool] ${ev.name}(${ev.args})`);
      }
    },
  });

  for (let attempt = 0; attempt <= maxRepairs; attempt++) {
    let parsed;
    let errors = [];

    try {
      parsed = parseJsonLoose(rawOutput);
      errors = validateRepoAudit(parsed);
    } catch (err) {
      errors = [`Invalid JSON syntax: ${err.message}`];
    }

    if (errors.length === 0) {
      console.log(`[Validation] Passed on attempt ${attempt + 1}.`);
      return parsed;
    }

    if (attempt === maxRepairs) {
      throw new Error(`Structured output failed after ${maxRepairs + 1} attempts:\n- ${errors.join("\n- ")}`);
    }

    console.warn(`[Validation] Attempt ${attempt + 1} failed. Asking agent to self-correct:\n- ${errors.join("\n- ")}`);
    messages.push({
      role: "user",
      content:
        "Your JSON failed validation with these exact errors:\n" +
        errors.map((e) => `- ${e}`).join("\n") +
        "\nReturn ONLY the corrected raw JSON object matching the schema.",
    });

    rawOutput = await runAgentTurn({ messages, tools: [], maxSteps: 1 });
  }
}

const report = await runRepoAudit("Inspect the current repository and return a structured audit.");
console.log("\nVALIDATED STRUCTURED REPORT:\n", JSON.stringify(report, null, 2));

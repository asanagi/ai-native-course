// src/agent.js
import { callLLM } from "./llm.js";
import { TOOL_DEFINITIONS, executeTool, getToolPolicy } from "./tools.js";
import { buildDiffPreview } from "./diff.js";

function throwIfAborted(signal) {
  if (signal?.aborted) {
    const err = new Error("Aborted by user");
    err.name = "AbortError";
    throw err;
  }
}

export async function runAgentTurn({
  messages,
  tools = TOOL_DEFINITIONS,
  maxSteps = 8,
  signal,
  onEvent,
  onApproval,
}) {
  for (let step = 1; step <= maxSteps; step++) {
    throwIfAborted(signal);
    onEvent?.({ type: "step_start", step, maxSteps });

    const assistantMsg = await callLLM(messages, tools, { signal });
    messages.push(assistantMsg);

    if (!assistantMsg.tool_calls || assistantMsg.tool_calls.length === 0) {
      onEvent?.({ type: "done", step, content: assistantMsg.content || "" });
      return assistantMsg.content || "";
    }

    const calls = assistantMsg.tool_calls;
    const allReadOnly = calls.every((c) => getToolPolicy(c.function.name).readOnly);

    if (allReadOnly && calls.length > 1) {
      for (const call of calls) {
        throwIfAborted(signal);
        onEvent?.({
          type: "tool_start",
          step,
          name: call.function.name,
          args: call.function.arguments || "{}",
          parallel: true,
        });
      }
      const outputs = await Promise.all(
        calls.map((call) => executeTool(call.function.name, call.function.arguments || "{}"))
      );
      throwIfAborted(signal);
      calls.forEach((call, idx) => {
        const output = outputs[idx];
        onEvent?.({ type: "tool_end", step, name: call.function.name, output, parallel: true });
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: output,
        });
      });
    } else {
      for (const call of calls) {
        throwIfAborted(signal);
        const name = call.function.name;
        const args = call.function.arguments || "{}";
        onEvent?.({ type: "tool_start", step, name, args, parallel: false });

        // Human-in-the-loop gate: any non-read-only tool pauses for review
        // before executeTool ever touches the disk.
        const policy = getToolPolicy(name);
        if (!policy.readOnly && onApproval) {
          const preview = buildDiffPreview(name, args);
          onEvent?.({ type: "approval_required", step, name, args, preview });
          const decision = await onApproval({ name, args, preview });
          if (!decision.approved) {
            const note = `[NOT EXECUTED] User rejected: ${decision.feedback || "no reason given"}`;
            onEvent?.({ type: "tool_end", step, name, output: note, parallel: false });
            messages.push({ role: "tool", tool_call_id: call.id, content: note });
            // Skip execution; the loop continues so the model reads the
            // rejection and plans a corrected next step.
            continue;
          }
        }

        const output = await executeTool(name, args);
        throwIfAborted(signal);
        onEvent?.({ type: "tool_end", step, name, output, parallel: false });

        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: output,
        });
      }
    }
  }

  throw new Error(`Agent reached maxSteps (${maxSteps}) without a final answer.`);
}

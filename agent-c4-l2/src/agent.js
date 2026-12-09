// src/agent.js
import { callLLM } from "./llm.js";
import { TOOL_DEFINITIONS, executeTool, getToolPolicy } from "./tools.js";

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

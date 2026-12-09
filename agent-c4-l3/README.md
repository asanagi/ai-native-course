# Agent Class 4 · Lesson 4.3 — Human-in-the-Loop Approval Gate

Extends `agent-c4-l2` with a **human approval gate** so the agent pauses before any
file modification and shows a diff preview for review. Read-only tools (search, read)
still run freely and in parallel; only `write_file` / `patch_file` are gated.

**What's new in this lesson**

| File | Change |
|---|---|
| `src/diff.js` | **New** — `buildDiffPreview(name, args)` renders a compact `+`/`-` preview for a pending write/patch, capped to the first 40 lines. |
| `src/agent.js` | `runAgentTurn` now accepts an optional `onApproval` callback. Before executing any non-read-only tool it emits an `approval_required` event and awaits a `{ approved, feedback? }` decision; on rejection it pushes a `[NOT EXECUTED] …` tool message and continues the loop so the model can course-correct. |
| `src/cli.js` | Wires `onApproval` to an interactive terminal prompt: prints the colorized diff, then asks `Approve this change? [y/n/f]` (y = approve, n = decline, f = decline with free-form redirect). |

```bash
cp .env.example .env
# Add your LLM_API_KEY in .env
npm run index-docs
npm run cli     # interactive CLI with the [y/n/f] approval gate
npm run web     # Web Studio
```

Try it: ask the agent to add a `Review Status: Draft` line to a note. Watch it plan a
`patch_file`, stop with a diff preview, and wait for your decision before touching the disk.

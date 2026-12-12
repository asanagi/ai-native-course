# agent-c2-l3 - test harness (Lesson 2.3)

Run everything from this sample's root. No npm script and no dependencies are
required - the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test --test-timeout=30000 "tests/**/*.test.js"
```

On Windows pass the glob rather than the directory: `node --test "tests"` reports
a phantom failure there. Expected: `tests 35 / pass 35 / fail 0`.

Lesson 2.3 adds `src/context.js` (rules + runtime + memories assembled into one
prompt), rewrites the `src/cli.js` banner and adds `/context`, and grows
`AGENTS.md`. The memory store and compaction window from 2.1-2.2 are inherited and
only appear where the new prompt draws on them.

## What each file covers

- `1_context_loader.test.js` (16) - Layer 1 + 2: `src/context.js` against real
  files. A missing `AGENTS.md` being a clean miss, the shipped guide loading
  verbatim with surrounding whitespace trimmed, the 4000-character cap and its
  boundary, truncation keeping the head, `rootDir` being honored, the four labelled
  runtime lines describing the machine that is actually running, the empty-store
  placeholder, memories becoming bullets in stored order, and the prompt being one
  system message carrying three titled sections in order.
- `2_context_cli.test.js` (10) - Layer 3: the real `src/cli.js` as a child process.
  The banner reporting the discovered guide and the memory count, a folder without
  `AGENTS.md` saying so instead of failing to start, the first request carrying the
  assembled prompt, `/context` printing that same prompt with its exact character
  count, rules and facts being answered with zero tool calls, a fact saved
  mid-session reaching the very next prompt, a mid-session `AGENTS.md` edit being
  picked up without a restart, and the dynamic prompt surviving compaction at index
  0.
- `3_transcript_golden.test.js` (9) - the "Verify in Terminal" steps of
  `agent_class2/lesson2_3/lesson_page.md` replayed across two processes: the guide
  on disk matching the page byte for byte, the durable fact landing on disk, the
  restart reporting it in the banner, and the restart answering rules plus facts
  without a single tool call. `PIN` cases cover the silent 80-character `[Result]`
  cut and the runtime date the page cannot pin.

## Helpers

`helpers/workspace.js` builds a throwaway workspace under `node_modules/.cache`
(copies `src/`, writes the `AGENTS.md` the test needs), `helpers/stub_llm.js` is the
scripted provider that records every request body so prompt contents can be asserted,
and `helpers/cli.js` spawns the shipped `src/cli.js` with `LLM_BASE_URL` on the stub.

`src/memory.js` and `src/tools.js` snapshot `process.cwd()` at module load while
`src/context.js` takes an explicit `rootDir`, so the loader is testable in-process and
the CLI layers still need a child. Hence separate files.

## PIN cases

A `PIN:` test name locks the behaviour the code actually has, including where it
drifts from the lesson page, so a future edit turns into a failing test instead of a
silent difference between the sample and the video.

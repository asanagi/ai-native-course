# agent-c1-l3 - test harness (Lesson 1.3)

Run everything from this sample's root. No npm script and no dependencies are
required - the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test "tests/**/*.test.js"
```

On Windows pass the glob rather than the directory: `node --test "tests"` reports
a phantom failure there. Expected: `tests 60 / pass 60 / fail 0`, entirely offline
- the provider is a local `node:http` stub.

Lesson 1.3 is where the loop appears: a new `src/tools.js` (`list_dir`,
`read_file`, `get_local_time`), a new `src/agent.js` (`runAgentTurn` with
`maxSteps` and `onEvent`), `callLLM` returning the whole assistant message so
`tool_calls` survive, and `src/cli.js` printing `[Tool]` / `[Result]` lines.
`trimMessages` is gone, which is a drift worth a test of its own.

## What each file covers

- `1_tools_unit.test.js` (19) - Layer 1: `tools.js` against real files in a
  throwaway workspace. The three tool definitions in the page's order and each
  being a valid OpenAI function contract; `list_dir` tagging directories with a
  trailing slash, defaulting to the root and reporting `(empty)`; `read_file`
  returning bytes as stored and cutting at `MAX_OUTPUT_CHARS` with its
  `...(truncated)` note; both escape attempts (relative and absolute) refused as
  strings; `get_local_time` returning a valid ISO instant; and the design rule
  that nothing throws - unknown tools, missing files and malformed model JSON all
  come back as observations. `PIN` cases: the guard is about containment rather
  than the `..` token, no schema is validated before `node:fs` sees the argument,
  the clock reports UTC, and `WORKSPACE` is frozen at import.
- `2_agent_loop.test.js` (17) - Layer 2: the shipped loop driven in-process
  against the stub. Both files compared to the page's listings line for line, the
  `tools` spread only appearing for a non-empty array, `callLLM` now resolving the
  whole message, one text answer being one request, an empty `tool_calls` array
  counting as final, one tool call producing two requests and a `role: "tool"`
  message keyed by `tool_call_id`, three calls in one step running in order, the
  full `step_start`/`tool_start`/`tool_end`/`done` event sequence, a turn working
  with no `onEvent` at all (what lesson 1.4 leans on), `maxSteps` bounding the loop
  and the tools on the busting step still executing, a provider failure rejecting
  instead of retrying, and the array being mutated in place.
- `3_cli_tools.test.js` (14) - Layer 3: the real `src/cli.js` as a child process.
  The new banner, a plain question costing one request and no tool lines, the
  three definitions riding along, `[Tool] name(raw args)` followed by the first
  line of `[Result]` cut at 80 characters, the page's three-call chain printing six
  interleaved lines, a failed tool or an escape attempt neither killing the session
  nor the process, `/clear` answering `Cleared.`, `maxSteps` ending the CLI with
  `Error:` and a non-zero exit, and a mid-turn outage behaving the same.
- `4_transcript_golden.test.js` (10) - the page's §4 session replayed verbatim:
  the `[Tool]` lines byte for byte, the `[Result]` lines byte for byte apart from
  the timestamp, the answer exactly as the model wrote it, and the grounded turn
  provably having read the workspace. The golden recomputes the page's seven
  `/history` rows from the recorded request and pins the four rows that cannot come
  from this sample.

## Helpers

`workspace.js` copies `src/` into a scratch folder per test and exposes
`readShipped` for contract tests that must read the sample itself; `stub_llm.js`
records every request body; `run.js` spawns `src/cli.js`.

Two facts shape the file split: `tools.js` freezes `process.cwd()` at import, so
Layer 1 chdirs into the fixture and re-imports a fresh copy per scenario, and the
stub server has to be closed in `after` or the runner never exits.

## PIN cases

A `PIN:` test name locks the behaviour the code actually has, including where it
drifts from the lesson page, so a future edit turns into a failing test instead of
a silent difference between the sample and the video. Two are worth naming here:
lesson 1.2's context trimming is simply gone, and how a killed CLI surfaces its
exit code depends on pipe timing on Windows rather than on the error.

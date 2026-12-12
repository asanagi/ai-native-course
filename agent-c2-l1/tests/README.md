# agent-c2-l1 - test harness (Lesson 2.1)

Run everything from this sample's root. No npm script and no dependencies are
required - the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test --test-timeout=30000 "tests/**/*.test.js"
```

On Windows pass the glob rather than the directory: `node --test "tests"` reports
a phantom failure there. Expected: `tests 37 / pass 37 / fail 0`.

Lesson 2.1 adds `src/compaction.js` and the `/compact` wiring in `src/cli.js`, and
nothing else, so this suite does not re-run class 1. The tool catalog, the memory
store and the skill loader do not exist in this sample yet.

## What each file covers

- `1_compaction_unit.test.js` (16) - Layer 1 + 2: `src/compaction.js` against the
  stub provider. The `[Conversation Summary]:` prefix contract,
  `isSummaryMessage`, the gate that costs no request at exactly `maxMessages = 6`,
  folding one message past it, the split walking back over tool traffic so the
  kept tail starts on a user turn, the clamping of a `keepRecent` larger than the
  conversation, the summarizer request carrying no `tools`, how the transcript
  names tool calls instead of pasting their payloads, a checkpoint rolling into
  the next summary, and the caller's array never being mutated.
- `2_cli_compaction.test.js` (13) - Layer 3: the real `src/cli.js` as a child
  process. The banner advertising `/compact`, `/history` counting the window and
  badging the checkpoint, a quiet turn costing zero summarization, a two-call tool
  turn tripping the gate exactly as the lesson shows, the aged tool chain still
  reaching the provider intact, `/clear` dropping the checkpoint along with the
  window, and `PIN` cases for the unguarded summarizer hook.
- `3_transcript_golden.test.js` (8) - the terminal session printed in
  `agent_class2/lesson2_1/lesson_page.md` replayed turn by turn, including the
  "8 messages into 7" arithmetic and `/history` output rendering.

## Helpers

`helpers/workspace.js` copies `src/` into a throwaway folder under
`node_modules/.cache`, `helpers/stub_llm.js` is an OpenAI-compatible scripted
provider that records every request, and `helpers/cli.js` spawns the shipped
`src/cli.js` inside that folder with `LLM_BASE_URL` pointed at the stub.

`src/llm.js` reads `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` at module load
and `src/tools.js` snapshots `process.cwd()`, so each file has to chdir (or spawn)
before importing `src/*.js` - which is also why these suites stay in separate
files instead of one big one.

## PIN cases

A `PIN:` test name means the assertion locks the behaviour the code actually has,
including where it drifts from the lesson page, so a future edit that changes it
shows up as a failing test rather than a silent difference between the sample and
the video.

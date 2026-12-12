# agent-c2-l2 - test harness (Lesson 2.2)

Run everything from this sample's root. No npm script and no dependencies are
required - the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test --test-timeout=30000 "tests/**/*.test.js"
```

On Windows pass the glob rather than the directory: `node --test "tests"` reports
a phantom failure there. Expected: `tests 47 / pass 47 / fail 0`.

Lesson 2.2 adds `src/memory.js`, the `save_memory` / `recall_memories` pair in
`src/tools.js` and the `/memories` command. Compaction (2.1) is inherited and only
touched where a memory turn interacts with the window gate.

## What each file covers

- `1_memory_store.test.js` (18) - Layer 1: the disk store against the real
  filesystem. `.agent/memory.json` living under the launch directory, the store
  reading as empty before the first save, `mkdir` on demand, the file being
  two-space-indented and newline-terminated, ISO timestamps, `category` defaulting
  to `fact`, trimming, update-in-place instead of duplication, recall matching
  `db_engine` for a `db engine` query, stop words being dropped, and ranking by
  token hits - with `PIN` cases for coercion instead of validation and for a JSON
  object on disk reading as empty while a corrupt file throws.
- `2_memory_tools.test.js` (10) - Layer 2: the tool surface. The catalog growing by
  exactly two entries, what each schema promises the model, the receipt a
  `save_memory` call answers with, `recall_memories` making the query optional, the
  friendly `(no matching memories saved yet)` line shared by an empty store and a
  missed query, and `PIN` cases for `executeTool` parsing before it validates.
- `3_cli_memories.test.js` (10) - Layer 3: the real `src/cli.js` as a child process.
  The banner announcing an empty store and `/memories`, the count coming from disk
  rather than the chat, `[category] key: value` rendering, the system prompt telling
  the model to save and recall on its own, a save turn writing through the child, a
  recall turn handing disk facts back as a tool result, and a second process
  starting with the memories the first one saved.
- `4_transcript_golden.test.js` (9) - the two-session walkthrough printed in
  `agent_class2/lesson2_2/lesson_page.md`: three facts saved in one turn, the
  restart that already knows the count, and the recall turn that follows, with
  `PIN` cases for the 80-character result preview and the empty-query payload.

## Helpers

`helpers/workspace.js` builds a throwaway workspace under `node_modules/.cache`
(copies `src/`, optional `AGENTS.md`, optional fixture files), `helpers/stub_llm.js`
is the scripted OpenAI-compatible provider that records every request, and
`helpers/cli.js` spawns the shipped `src/cli.js` inside that workspace with
`LLM_BASE_URL` pointed at the stub.

`src/memory.js` resolves `MEMORY_DIR` and `src/tools.js` snapshots the working
directory at module load, so unit files chdir before importing `src/*.js` while the
CLI files spawn instead. That is also why these suites stay in separate files.

## PIN cases

A `PIN:` test name locks the behaviour the code actually has, including where it
drifts from the lesson page, so a future edit turns into a failing test instead of a
silent difference between the sample and the video.

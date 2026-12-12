# agent-c3-l3 — test harness (Lesson 3.3)

Run everything from this sample's root. No npm script and no dependencies are
required — the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test --test-timeout=30000 "tests/**/*.test.js"
```

Expected: `tests 53 / pass 53 / fail 0` in about two seconds, fully offline.
Lessons 3.1 and 3.2 are not re-run here; this suite only covers what 3.3 adds
(`cosineSimilarity`, `keywordScore`, `searchKnowledge`, the `search_knowledge`
tool, and the CLI's RAG surface).

## What each file covers

- `1_scoring.test.js` — Layer 1: the two pure scoring functions —
  `cosineSimilarity()` for identical / orthogonal / opposite / mismatched-length /
  zero-vector inputs, and `keywordScore()` for term overlap, casing, punctuation,
  repeated terms and a term that appears nowhere.
- `2_search_knowledge.test.js` — Layer 2: `searchKnowledge()` ranking against a
  hand-written `.agent/rag_index.json` and a scripted query vector, so every
  `vector` / `lexical` / blended `score` figure is exact — top-K cut, tie order,
  overlap-chunk de-duplication per file, the `No .agent/rag_index.json found`
  failure, and `PIN` cases for the weights the lesson does not mention.
- `3_tool_surface.test.js` — Layer 2/3: the `search_knowledge` contract the model
  actually sees — catalog entry and description, `query` / `topK` argument parsing,
  the JSON hit list the tool returns, a missing index surfacing as
  `Tool Error (search_knowledge): ...`, and the 3.3 rules added to the system
  prompt.
- `4_cli_rag.test.js` — Layer 3: the real `src/cli.js` as a child process — the
  startup banner, the `/rag` slash command, the `[Hit #n]` renderer the lesson
  introduces, a multi-turn conversation staying usable, and clean exit. Input is
  paced on re-printed `You > ` prompts, because `rl.question()` listens for one
  line at a time and anything typed during a reply is dropped.
- `5_transcript_golden.test.js` — the transcript of
  `agent_class3/lesson3_3/lesson_page.md`: hit identities and `lex=` figures
  reproduced offline (the `vec=` figures need a live embedding model, so the
  golden pins their shape instead of their value).

`helpers/` copies the sample's real `docs/` and `skills/` into a throwaway
workspace under `node_modules/.cache` and serves deterministic content-hash
embeddings. `tools.js` snapshots `WORKSPACE = process.cwd()` at import while
`searchKnowledge()` takes a per-call `rootDir`, and `llm.js` snapshots the provider
env at module load — so each file chdirs (or spawns) before importing `src/*.js`,
which is also why these suites must stay in separate files.

# agent-c3-l2 — test harness (Lesson 3.2)

Run everything from this sample's root. No npm script and no dependencies are
required — the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test --test-timeout=30000 "tests/**/*.test.js"
```

Expected: `tests 60 / pass 60 / fail 0` in about a second, fully offline. Lesson
3.1's contract is not re-run here; this suite only covers what 3.2 adds
(`chunkText`, index discovery/persistence, `embedTexts`, `src/index_docs.js`).

## What each file covers

- `1_chunking.test.js` — Layer 1: `src/rag.js` `chunkText()` as pure string
  contract — the 480-char budget with an 80-char overlap tail, `startLine` /
  `endLine` tracking across the overlap, a single over-long line never being
  dropped, blank-line collapse, and the empty-input cases.
- `2_index_build.test.js` — Layer 1/2: `collectIndexFiles()` discovery (docs only,
  `.md`/`.txt` only, dotfiles skipped, sorted, nested folders reached) and
  `buildRagIndex()` persistence against the deterministic `/embeddings` stub —
  `rel#n` chunk ids, `model` / `fileCount` / `chunkCount` / `dimensions` fields,
  the `.agent/rag_index.json` shape, and a rebuild replacing a stale index.
- `3_embed_client.test.js` — Layer 2: the `embedTexts()` delta in `src/llm.js`
  only (`callLLM()` is byte-identical to 3.1 and covered there) — request body,
  `Authorization` header, vector order and count, the empty-input short circuit,
  and a provider error surfacing as `Embed HTTP 500`.
- `4_index_docs_cli.test.js` — Layer 3: `src/index_docs.js` as a real child
  process — the `Indexed N files into M chunks (D dims via model)` line, exit
  code 1 with `Indexing failed:` when the provider is unreachable, and the
  `npm run index-docs` idempotency claim.
- `5_transcript_golden.test.js` — the on-screen figures of
  `agent_class3/lesson3_2/lesson_page.md` reproduced from the shipped `docs/`
  corpus, so the page cannot drift from the indexer silently.

`helpers/` copies the sample's real `docs/` and `skills/` into a throwaway
workspace under `node_modules/.cache`, and `stub_provider.js` serves deterministic
content-hash embeddings. `rag.js` resolves `docs/` and `.agent/` from a per-call
`rootDir` but `llm.js` snapshots `LLM_BASE_URL` / `LLM_API_KEY` / `EMBEDDING_MODEL`
at module load, so each file chdirs (or spawns) before importing `src/*.js` —
which is also why these suites must stay in separate files.

# agent-c3-l1 — test harness (Lesson 3.1)

Run everything from this sample's root. No npm script and no dependencies are
required — the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test "tests/**/*.test.js"
```

Expected: `tests 48 / pass 48 / fail 0` in about a second. Adding
`--test-timeout=20000` is worthwhile while editing helpers: a stub server that is
never closed in `after()` keeps its child process alive, and the runner then waits
on it forever instead of reporting anything.

## What each file covers

- `1_search.test.js` — Layer 1: the lesson's delta. `search_files` jailing inside
  `docs/` (`resolveSafeDocPath`), dotfile and `DOC_EXTS` filtering, case-insensitive
  exact matching, the `rel:line: snippet` label with forward slashes on every
  host, the 140-char snippet cut, the `maxResults` clamp maths, and the
  zero-stale-index promise (write a doc, find it on the next call).
- `2_agent.test.js` — Layer 2: the loop this tool plugs into. `src/agent.js` is
  byte-identical across all five class-3 samples, so this is the inherited
  baseline: sequential execution, `tool_call_id` pairing, errors as model-visible
  text, the step budget, and a provider outage surfacing as `HTTP 503`.
- `3_server.test.js` — Layer 3: the real `src/server.js` as a child process — JSON
  `/api/chat` only (SSE arrives in class 4), `steps[]`, session self-healing,
  reset, 400/404/500 bodies.
- `4_transcript_golden.test.js` — the CLI transcript printed in
  `agent_class3/lesson3_1/lesson_page.md` reproduced against the shipped `docs/`
  corpus, so the page cannot drift from the tool silently.

`helpers/` copies the sample's real `docs/` and `skills/` into a throwaway
workspace under `node_modules/.cache`, then adds the edge-case fixtures the shipped
corpus deliberately lacks (a dotfile, a `.csv`, a nested folder, a 220-char line, a
60-line bulk file). `tools.js`, `context.js`, `memory.js` and `sessions.js`
snapshot `process.cwd()` at module load, so each file chdirs (or spawns) before
importing `src/*.js` — which is also why these suites must stay in separate files.

# agent-c3-l5 — test harness (Lesson 3.5)

Run everything from this sample's root. No npm script and no dependencies are
required — the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test --test-timeout=30000 "tests/**/*.test.js"
```

Expected: `tests 67 / pass 62 / skipped 5 / fail 0` in about a second. The five
skips are the live layer: it is off by default so a normal run stays free of
network, cost and model randomness. Lessons 3.1–3.4 are not re-run here; this
suite only covers what 3.5 adds (`extractSources()`, `getRagStats()`, the
`sources` payload and the citation drawer in `public/index.html`).

## What each file covers

- `1_api_surface.test.js` — Layer 3: the real `src/server.js` as a child process —
  the new `Cited Knowledge Studio running at` banner, `ragStats` on `/api/state`,
  `sources: []` on `POST /api/sessions`, the key set of `POST /api/chat`, the
  session detail route, and the 3.5 routing rules reaching the system prompt.
- `2_extract_rag.test.js` — Layer 3: the `search_knowledge` and `read_file`
  branches of `extractSources()`, driven through seeded session files because the
  function is module-private — the exact six card fields and their order, the
  `source#Lstart-end` id the lesson's pill writes, one card per hit, last-write-wins
  de-duplication, the 600-character snippet cap, and `PIN` cases for the bare
  `catch {}` that swallows a malformed tool payload.
- `3_extract_lexical_web.test.js` — Layer 3: the `search_files` and `fetch_url`
  branches, which parse plain strings — the first output line deciding a lexical
  card's id, `(no matches ...)` filing nothing, and `PIN` cases for the bracket
  split (`]` inside a URL, an unterminated header, the character `+ 2` skips).
- `4_reload_golden.test.js` — Layer 3+: the two headline claims — the header badge
  counting the shipped corpus at exactly 16 chunks over six docs, and sources
  surviving an `F5` because they are re-derived from stored tool messages rather
  than cached on disk.
- `5_studio_html.test.js` — Layer 2+: `public/index.html` structurally (badge,
  drawer, pill styles, `createTextNode` and zero `innerHTML`) plus the two pieces
  that define the pill/card contract, lifted out of the shipped file and pinned:
  the citation regex and the `focusSourceCard` matching expression.
- `6_live_citation_golden.test.js` — Layer 4: **opt-in**, see below.

`helpers/studio.js` boots `src/server.js` in a throwaway workspace under
`node_modules/.cache` (real `docs/`, `skills/`, `AGENTS.md`, copied `public/`),
waits for the banner, and exposes `get` / `post` / `seedSession` / `readSession` /
`writeIndex` / `indexDocs` / `stop`. `sessions.js`, `server.js` and `llm.js`
snapshot `process.cwd()` or the provider env at module load, which is why the
child needs an explicit `cwd` + env and why these suites stay in separate files.
`web_fixture.mjs` (preloaded with `node --import`) keeps layers 1–3 offline.

## Live citation goldens (opt-in)

```
$env:LIVE_LLM="1"; $env:LIVE_RUNS="2"; node --test "tests/6_live_citation_golden.test.js"
```

Needs a real provider (`LLM_API_KEY` or `GEMINI_API_KEY`, plus `LLM_BASE_URL`,
`LLM_MODEL`, `EMBEDDING_MODEL` if not using the Gemini defaults) and network
access — the studio child starts **without** the offline shim so `fetch_url`
reaches the real `https://example.com`, and `indexDocs()` runs the shipped
`src/index_docs.js` to build a genuine embedding index.

Five checks: the live index reproducing the lesson's `RAG: 16 chunks` badge, the
conceptual refund question routing to `search_knowledge`, the exact clause id
routing to `search_files`, a public URL producing a live web card, and a control
question about a product that does not exist. Expectations are semantic and a
majority of `LIVE_RUNS` must agree, so one unlucky completion cannot flip a verdict.

Observed while writing them, and reflected in the verdicts: a live model will
happily write `[Source: docs/plans.md]` for a file the turn never retrieved, and
sometimes packs several files into one citation
(`[Source: docs/a.md, docs/b.md]`). Both render as pills that open no card, so the
goldens split citation lists, require at least one citation to resolve against a
card, and reject any citation pointing outside the shipped corpus instead of
requiring every pill to have a card.
